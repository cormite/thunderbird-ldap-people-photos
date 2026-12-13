/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Searches through the helper program (native messaging), for Thunderbird builds
// without the add-on's own LDAP Experiment. The helper speaks the protocol in
// docs/helper-protocol.md: one request per port, entries streamed back in batches
// (Thunderbird reads at most 1 MiB per message), then "done" or "error".
// The result has the same shape as the Experiment's: { entries, truncated }.

export const HELPER_NAME = "ldap_people_photos";
export const PROTOCOL = 1;

// The helper answers hello at once. A search may take the server's full 120-second
// time limit plus connecting and signing in. A program that never answers (macOS
// blocks an unsigned download it has quarantined, for example) must not leave a page
// or the automatic copy waiting forever.
export const HELLO_TIMEOUT_MS = 10_000;
export const SEARCH_TIMEOUT_MS = 180_000;

const INSTALL_HINT = "The helper program is not installed or does not start. "
  + "Install it as described on the add-on's settings page, then try again. "
  + "On macOS, release a downloaded helper from quarantine first (see the helper guide).";
const SILENT_HINT = "The helper program did not answer. On macOS, a downloaded helper must be "
  + "released from quarantine first (xattr -d com.apple.quarantine, see the helper guide); "
  + "otherwise run it by hand with the version command to see whether it starts.";

const defaultTimers = { set: (fn, ms) => setTimeout(fn, ms), clear: id => clearTimeout(id) };

// What the helper is told: where to search and what to bring back. Nothing from
// Thunderbird's address books and no password ever goes to the helper.
export function searchRequest(server, filter, attributes, limit) {
  return { protocol: PROTOCOL, type: "search", url: server.url, bindDn: server.bindDn ?? "", filter, attributes, limit };
}

// One request on one port. onMessage(message, finish) handles each answer and calls
// finish(error, value) when the exchange is over; connection failures, a closed port
// and silence past timeoutMs all end it with a sentence that says what to do.
function exchange(connect, request, onMessage, timeoutMs, timers) {
  return new Promise((resolve, reject) => {
    let port;
    try {
      port = connect(HELPER_NAME);
    } catch (e) {
      reject(new Error(`${INSTALL_HINT} (${e.message})`));
      return;
    }
    let settled = false;
    let timer;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      timers.clear(timer);
      try {
        port.disconnect();
      } catch (closeError) {
        console.warn("The helper connection could not be closed.", closeError);
      }
      if (error) reject(error);
      else resolve(value);
    };
    timer = timers.set(() => finish(new Error(SILENT_HINT)), timeoutMs);
    port.onMessage.addListener(message => onMessage(message, finish));
    port.onDisconnect.addListener(p => {
      const why = p?.error?.message ?? "";
      finish(new Error(why ? `${INSTALL_HINT} (${why})` : INSTALL_HINT));
    });
    port.postMessage(request);
  });
}

export function nativeSearch(connect, server, filter, attributes, limit, timers = defaultTimers) {
  const entries = [];
  return exchange(connect, searchRequest(server, filter, attributes, limit), (message, finish) => {
    switch (message?.type) {
      case "entries":
        for (const attributes of message.entries ?? []) entries.push({ attributes });
        break;
      case "done":
        finish(null, { entries, truncated: !!message.truncated });
        break;
      case "error":
        finish(new Error(message.message || "The helper program reported an error."));
        break;
      default:
        finish(new Error(`The helper program sent an unknown answer (${message?.type}).`));
    }
  }, SEARCH_TIMEOUT_MS, timers);
}

// Asks the helper who it is. Resolves to { version, protocol } or rejects like a search.
export function nativeHello(connect, timers = defaultTimers) {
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
