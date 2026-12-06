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

const INSTALL_HINT = "The helper program is not installed or does not start. "
  + "Install it as described on the add-on's settings page, then try again.";

// What the helper is told: where to search and what to bring back. Nothing from
// Thunderbird's address books and no password ever goes to the helper.
export function searchRequest(server, filter, attributes, limit) {
  return { protocol: PROTOCOL, type: "search", url: server.url, bindDn: server.bindDn ?? "", filter, attributes, limit };
}

export function nativeSearch(connect, server, filter, attributes, limit) {
  return new Promise((resolve, reject) => {
    let port;
    try {
      port = connect(HELPER_NAME);
    } catch (e) {
      reject(new Error(`${INSTALL_HINT} (${e.message})`));
      return;
    }
    const entries = [];
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      try { port.disconnect(); } catch { /* already closed */ }
      fn(value);
    };
    port.onMessage.addListener(message => {
      switch (message?.type) {
        case "entries":
          for (const attributes of message.entries ?? []) entries.push({ attributes });
          break;
        case "done":
          finish(resolve, { entries, truncated: !!message.truncated });
          break;
        case "error":
          finish(reject, new Error(message.message || "The helper program reported an error."));
          break;
        default:
          finish(reject, new Error(`The helper program sent an unknown answer (${message?.type}).`));
      }
    });
    port.onDisconnect.addListener(p => {
      const why = p?.error?.message ?? "";
      finish(reject, new Error(why ? `${INSTALL_HINT} (${why})` : INSTALL_HINT));
    });
    port.postMessage(searchRequest(server, filter, attributes, limit));
  });
}

// Asks the helper who it is. Resolves to { version, protocol } or rejects like a search.
export function nativeHello(connect) {
  return new Promise((resolve, reject) => {
    let port;
    try {
      port = connect(HELPER_NAME);
    } catch (e) {
      reject(new Error(`${INSTALL_HINT} (${e.message})`));
      return;
    }
    let settled = false;
    port.onMessage.addListener(message => {
      settled = true;
      port.disconnect();
      if (message?.type === "hello") resolve({ version: message.version, protocol: message.protocol });
      else reject(new Error(message?.message || "The helper program did not answer as expected."));
    });
    port.onDisconnect.addListener(p => {
      if (!settled) reject(new Error(p?.error?.message ? `${INSTALL_HINT} (${p.error.message})` : INSTALL_HINT));
    });
    port.postMessage({ protocol: PROTOCOL, type: "hello" });
  });
}

// The command that stores the bind password in the system keychain. Single quotes work
// in POSIX shells and PowerShell alike; input that itself holds a single quote gets no
// command rather than one that would break or be misread.
export function passwordCommand(url, bindDn) {
  if (!url || !bindDn || /'/.test(url + bindDn)) return "";
  return `ldap-people-photos-helper set-password '${url}' '${bindDn}'`;
}
