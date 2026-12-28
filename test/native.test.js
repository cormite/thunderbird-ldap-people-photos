/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { UnreachableError } from "../src/core/unreachable.js";
import { nativeSearch, nativeHello, searchRequest, passwordCommand, HELPER_NAME, PROTOCOL, HELLO_TIMEOUT_MS, SEARCH_TIMEOUT_MS } from "../src/core/native.js";

// A stand-in for a runtime.Port to the helper: answers each posted message with `script`.
function fakePort(script) {
  const listeners = { message: [], disconnect: [] };
  const port = {
    sent: [], disconnected: false,
    onMessage: { addListener: fn => listeners.message.push(fn) },
    onDisconnect: { addListener: fn => listeners.disconnect.push(fn) },
    disconnect() { port.disconnected = true; },
    postMessage(m) {
      port.sent.push(m);
      queueMicrotask(() => script({
        reply: msg => listeners.message.forEach(fn => fn(msg)),
        drop: error => listeners.disconnect.forEach(fn => fn({ error })),
      }, m));
    },
  };
  return port;
}
// Records each timer instead of running it; a test fires the ones it wants.
const fakeTimers = pending => ({
  setTimeout: (fn, ms) => { pending.push({ fn, ms }); return pending.length; },
  clearTimeout: id => { pending[id - 1].cleared = true; },
});
const connectTo = port => name => { port.name = name; return port; };
const server = { url: "ldaps://dc.example.org:636/DC=example,DC=org??sub?(objectclass=*)", bindDn: "CN=Reader,DC=example,DC=org" };

test("a search sends only the server, the filter, the attributes and the limit", async () => {
  const port = fakePort(({ reply }) => reply({ type: "done", truncated: false }));
  await nativeSearch(connectTo(port), server, "(cn=a*)", ["cn", "mail"], 50);
  assert.equal(port.name, HELPER_NAME);
  assert.deepEqual(port.sent, [{ protocol: PROTOCOL, type: "search", url: server.url, bindDn: server.bindDn, filter: "(cn=a*)", attributes: ["cn", "mail"], limit: 50 }]);
});

test("entries arriving in several batches are joined in order", async () => {
  const port = fakePort(({ reply }) => {
    reply({ type: "entries", entries: [{ cn: ["QQ=="] }] });
    reply({ type: "entries", entries: [{ cn: ["Qg=="] }, { cn: ["Qw=="] }] });
    reply({ type: "done", truncated: true });
  });
  const result = await nativeSearch(connectTo(port), server, "(cn=*)", ["cn"], 3);
  assert.deepEqual(result, { entries: [{ attributes: { cn: ["QQ=="] } }, { attributes: { cn: ["Qg=="] } }, { attributes: { cn: ["Qw=="] } }], truncated: true });
  assert.equal(port.disconnected, true);
});

test("an error from the helper rejects with its message", async () => {
  const port = fakePort(({ reply }) => reply({ type: "error", message: "The directory refused the sign-in (bind)." }));
  await assert.rejects(nativeSearch(connectTo(port), server, "(cn=*)", ["cn"], 1), /refused the sign-in/);
});

const failure = async error => {
  const port = fakePort(({ reply }) => reply({ type: "error", ...error }));
  return nativeSearch(connectTo(port), server, "(cn=*)", ["cn"], 1).then(() => assert.fail("it must reject"), e => e);
};

test("the helper's unreachable code is the failure that allows earlier results", async () => {
  const e = await failure({ code: "unreachable", message: "The connection to ldaps://h:636 was lost before the directory's answer was complete; try again." });
  assert.ok(e instanceof UnreachableError);
  assert.match(e.message, /was lost/);
});

test("helper 1.1.0 and older, without codes, is understood by its sentences", async () => {
  for (const message of [
    "Cannot reach ldaps://dc01.example.org:636; check the server address and port, and that this computer can reach the server.",
    "Unable to read LDAP response packet: EOF.",
    "The directory answered with LDAP result code 200.",
  ]) assert.ok(await failure({ message }) instanceof UnreachableError, message);
  for (const message of [
    "Cannot reach ldaps://dc01.example.org:636: the server certificate was not accepted; use the host name the certificate names, and make sure this computer trusts the authority that issued it.",
    "The directory answered with LDAP result code 50.",
    "The directory refused the sign-in (bind); check the bind DN, or store the password again with set-password.",
    undefined,
  ]) {
    const e = await failure({ message });
    assert.ok(!(e instanceof UnreachableError), String(message));
    assert.ok(e.message);
  }
});

test("an empty message from the helper is an unknown answer, not a crash", async () => {
  const search = fakePort(({ reply }) => reply(null));
  await assert.rejects(nativeSearch(connectTo(search), server, "(cn=*)", ["cn"], 1), /unknown answer/);
  const hello = fakePort(({ reply }) => reply(null));
  await assert.rejects(nativeHello(connectTo(hello)), /did not answer as expected/);
});

test("an unknown answer rejects instead of hanging", async () => {
  const port = fakePort(({ reply }) => reply({ type: "surprise" }));
  await assert.rejects(nativeSearch(connectTo(port), server, "(cn=*)", ["cn"], 1), /unknown answer \(surprise\)/);
});

test("a helper that is missing or exits early points to the install steps", async () => {
  const gone = fakePort(({ drop }) => drop({ message: "No such native application ldap_people_photos" }));
  await assert.rejects(nativeSearch(connectTo(gone), server, "(cn=*)", ["cn"], 1), /not installed.*No such native application/s);
  const silent = fakePort(({ drop }) => drop(undefined));
  await assert.rejects(nativeSearch(connectTo(silent), server, "(cn=*)", ["cn"], 1), /not installed or does not start\. Install/);
  const throws = () => { throw new Error("connectNative denied"); };
  await assert.rejects(nativeSearch(throws, server, "(cn=*)", ["cn"], 1), /connectNative denied/);
});

test("a disconnect after the answer changes nothing", async () => {
  const port = fakePort(({ reply, drop }) => { reply({ type: "done" }); drop({ message: "closed" }); });
  assert.deepEqual(await nativeSearch(connectTo(port), server, "(cn=*)", ["cn"], 1), { entries: [], truncated: false });
});

test("a missing bind DN is sent as anonymous", () => {
  assert.equal(searchRequest({ url: "ldaps://h" }, "(cn=*)", [], 1).bindDn, "");
});

test("hello reports the helper version, or why it is not there", async () => {
  const port = fakePort(({ reply }, m) => reply({ type: "hello", version: "1.0.0", protocol: m.protocol }));
  assert.deepEqual(await nativeHello(connectTo(port)), { version: "1.0.0", protocol: PROTOCOL });
  const odd = fakePort(({ reply }) => reply({ type: "error", message: "unsupported protocol" }));
  await assert.rejects(nativeHello(connectTo(odd)), /unsupported protocol/);
  const odd2 = fakePort(({ reply }) => reply({}));
  await assert.rejects(nativeHello(connectTo(odd2)), /did not answer as expected/);
  const gone = fakePort(({ drop }) => drop({ message: "No such native application" }));
  await assert.rejects(nativeHello(connectTo(gone)), /No such native application/);
  const silent = fakePort(({ drop }) => drop());
  await assert.rejects(nativeHello(connectTo(silent)), /not installed or does not start\. Install/);
  await assert.rejects(nativeHello(() => { throw new Error("denied"); }), /denied/);
});

test("the password command quotes its arguments and refuses a single quote", () => {
  assert.equal(passwordCommand("ldaps://dc.example.org:636", "CN=Reader,DC=example,DC=org"),
    "ldap-people-photos-helper set-password 'ldaps://dc.example.org:636' 'CN=Reader,DC=example,DC=org'");
  assert.equal(passwordCommand("ldaps://h", ""), "");
  assert.equal(passwordCommand("", "CN=x"), "");
  assert.equal(passwordCommand("ldaps://h", "CN=O'Brien"), "");
});

test("a helper that never answers ends with a hint instead of waiting forever", async () => {
  const pending = [];
  const timers = fakeTimers(pending);
  const silent = () => fakePort(() => {});
  const search = nativeSearch(connectTo(silent()), server, "(cn=*)", ["cn"], 1, timers);
  const hello = nativeHello(connectTo(silent()), timers);
  assert.deepEqual(pending.map(p => p.ms), [SEARCH_TIMEOUT_MS, HELLO_TIMEOUT_MS]);
  pending.forEach(p => p.fn());
  await assert.rejects(search, /did not answer.*quarantine/);
  await assert.rejects(hello, /did not answer.*quarantine/);
});

test("an answer in time clears the timer", async () => {
  const pending = [];
  const timers = fakeTimers(pending);
  const port = fakePort(({ reply }) => reply({ type: "done" }));
  await nativeSearch(connectTo(port), server, "(cn=*)", ["cn"], 1, timers);
  assert.equal(pending[0].cleared, true);
});

test("an answer the add-on cannot read ends the search at once, with what was wrong", async () => {
  const port = fakePort(({ reply }) => reply({ type: "entries", entries: 42 }));
  await assert.rejects(nativeSearch(connectTo(port), server, "(cn=*)", ["cn"], 1), /could not be read/);
  assert.equal(port.disconnected, true);
});

test("a helper that stops during a search says so, not that it is missing", async () => {
  const port = fakePort(({ reply, drop }) => { reply({ type: "entries", entries: [{ cn: ["QQ=="] }] }); drop({ message: "exit 2" }); });
  await assert.rejects(nativeSearch(connectTo(port), server, "(cn=*)", ["cn"], 1), /stopped during the search \(exit 2\)/);
});

test("the time limit counts from the last answer, and a slow search is named as slow", async () => {
  const pending = [];
  const port = fakePort(({ reply }) => reply({ type: "entries", entries: [{ cn: ["QQ=="] }] }));
  const search = nativeSearch(connectTo(port), server, "(cn=*)", ["cn"], 1, fakeTimers(pending));
  await new Promise(setImmediate);
  assert.equal(pending.length, 2, "a new timer after the first batch");
  assert.equal(pending[0].cleared, true);
  pending[1].fn();
  await assert.rejects(search, /stopped answering in the middle of the search/);
});
