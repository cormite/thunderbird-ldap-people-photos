/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Searches through the helper program (native messaging), for Thunderbird builds
// without the add-on's own LDAP Experiment. The helper speaks the protocol in
// docs/helper-protocol.md: one request per port, entries streamed back in batches
// (Thunderbird reads at most 1 MiB per message), then "done" or "error".
// The result has the same shape as the Experiment's: { entries, truncated }.

import { UnreachableError } from "./unreachable.js";

export const HELPER_NAME = "ldap_people_photos";
export const PROTOCOL = 1;

// The helper answers hello at once. A search may take the server's full 120-second
// time limit plus connecting and signing in. A program that never answers (macOS
// blocks an unsigned download it has quarantined, for example) must not leave a page
// or the automatic copy waiting forever.
export const HELLO_TIMEOUT_MS = 10_000;
export const SEARCH_TIMEOUT_MS = 200_000;

const INSTALL_HINT = "The helper program is not installed or does not start. "
  + "Install it as described on the add-on's settings page, then try again. "
  + "On macOS, release a downloaded helper from quarantine first (see the helper guide).";
const SILENT_HINT = "The helper program did not answer. On macOS, a downloaded helper must be "
  + "released from quarantine first (xattr -d com.apple.quarantine, see the helper guide); "
  + "otherwise run it by hand with the version command to see whether it starts.";
const STALLED = "The helper program stopped answering in the middle of the search. "
  + "The directory may be overloaded; try again, or narrow the scope filter.";

// Helpers up to 1.1.0 send no code with an error. These are their sentences for a server
// that is not there and for a connection that drops (200 is their LDAP library's own
// number for it, not a directory's). "Cannot reach" with a colon is about the certificate.
const OLD_UNREACHABLE = [
  /^Cannot reach \S+; check the server address and port, and that this computer can reach the server\.$/,
  /^Unable to read LDAP response packet: /,
  /^The directory answered with LDAP result code 200\.$/,
];

function helperError({ code, message }) {
  if (code === "unreachable" || (code === undefined && OLD_UNREACHABLE.some(sentence => sentence.test(message)))) return new UnreachableError(message);
  return new Error(message || "The helper program reported an error.");
}

// What the helper is told: where to search and what to bring back. Nothing from
// Thunderbird's address books and no password ever goes to the helper.
export function searchRequest(server, filter, attributes, limit) {
  return { protocol: PROTOCOL, type: "search", url: server.url, bindDn: server.bindDn ?? "", filter, attributes, limit };
}

function openPort(connect) {
  try {
    return connect(HELPER_NAME);
  } catch (error) {
    throw new Error(`${INSTALL_HINT} (${error.message})`, { cause: error });
  }
}

function closePort(port) {
  try {
    port.disconnect();
  } catch (error) {
    console.warn("The helper connection could not be closed.", error);
  }
}

// Why the port closed before the exchange was over.
function disconnectError(p, heard) {
  const why = p?.error?.message;
  if (heard) return new Error(`The helper program stopped during the search${why ? ` (${why})` : ""}.`);
  return new Error(why ? `${INSTALL_HINT} (${why})` : INSTALL_HINT);
}

// One request on one port. onMessage(message, finish) handles each answer and calls
// finish(error, value) when the exchange is over. The time limit counts from the last
// answer, so a long search that keeps sending entries is not cut off; a helper that
// never answers, or stops answering, ends the exchange with a sentence that says what to do.
function exchange(connect, request, onMessage, timeoutMs, timers) {
  return new Promise((resolve, reject) => {
    const port = openPort(connect);
    let settled = false;
    let heard = false;
    let timer;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) timers.clearTimeout(timer);
      closePort(port);
      if (error) reject(error);
      else resolve(value);
    };
    const wait = () => {
      if (timer !== undefined) timers.clearTimeout(timer);
      timer = timers.setTimeout(() => finish(new Error(heard ? STALLED : SILENT_HINT)), timeoutMs);
    };
    wait();
    port.onMessage.addListener(message => {
      heard = true;
      wait();
      try {
        onMessage(message, finish);
      } catch (error) {
        finish(new Error(`The helper program's answer could not be read (${error.message}).`, { cause: error }));
      }
    });
    port.onDisconnect.addListener(p => finish(disconnectError(p, heard)));
    port.postMessage(request);
  });
}

function entriesOf(message) {
  if (!Array.isArray(message.entries)) throw new Error("the entries are not a list");
  return message.entries.map(attributes => ({ attributes }));
}

export function nativeSearch(connect, server, filter, attributes, limit, timers = globalThis) {
  const entries = [];
  return exchange(connect, searchRequest(server, filter, attributes, limit), (message, finish) => {
    switch (message?.type) {
      case "entries":
        entries.push(...entriesOf(message));
        break;
      case "done":
        finish(null, { entries, truncated: message.truncated === true });
        break;
      case "error":
        finish(helperError(message));
        break;
      default:
        finish(new Error(`The helper program sent an unknown answer (${message?.type}).`));
    }
  }, SEARCH_TIMEOUT_MS, timers);
}

// Asks the helper who it is. Resolves to { version, protocol } or rejects like a search.
export function nativeHello(connect, timers = globalThis) {
  return exchange(connect, { protocol: PROTOCOL, type: "hello" }, (message, finish) => {
    if (message?.type === "hello") finish(null, { version: message.version, protocol: message.protocol });
    else finish(new Error(message?.message || "The helper program did not answer as expected."));
  }, HELLO_TIMEOUT_MS, timers);
}

// The command that stores the bind password in the system keychain. Single quotes work
// in POSIX shells and PowerShell alike; input that itself holds a single quote gets no
// command rather than one that would break or be misread.
export function passwordCommand(url, bindDn) {
  if (!url || !bindDn || /'/.test(url + bindDn)) return "";
  return `ldap-people-photos-helper set-password '${url}' '${bindDn}'`;
}
