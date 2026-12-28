/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The directory Experiment runs in Thunderbird's parent process; here it is loaded with
// stand-ins for the LDAP objects it uses, shaped as Thunderbird 162's (LDAPOperation.sys.mjs
// hands the listener plain { type, errorCode } messages).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const file = fileURLToPath(new URL("../src/api/ldapDirectory/implementation.js", import.meta.url));
const source = readFileSync(file, "utf8");

const Ci = {
  nsILDAPMessage: { RES_BIND: 0x61, RES_SEARCH_ENTRY: 0x64, RES_SEARCH_RESULT: 0x65 },
  nsILDAPErrors: { SUCCESS: 0, SIZELIMIT_EXCEEDED: 4, UNWILLING_TO_PERFORM: 53 },
  nsILDAPURL: {},
  nsIAbManager: { LDAP_DIRECTORY_TYPE: 0 },
};

class ExtensionError extends Error {}

// Thunderbird's base class binds and then calls the action hooks; the stand-in starts
// at the bind answer, which each test sends itself.
class LDAPListenerBase {
  async onLDAPInit() {
    this._operation.init(this._connection, this);
    const password = LDAPListenerBase.prompt ? await LDAPListenerBase.prompt() : null;
    this._operation.simpleBind(password);
  }
  async _onLDAPBind(msg) {
    if (msg.errorCode === 49) { this.onLDAPInit(); return; } // asks again, not awaited
    if (msg.errorCode === Ci.nsILDAPErrors.SUCCESS) this._actionOnBindSuccess();
    else this._actionOnBindFailure();
  }
}

function load({ directories = [], newURI = url => ({ spec: url, dn: "dc=example,dc=org", scope: 2, QueryInterface: () => ({ spec: url, prePath: "ldap://127.0.0.1:3389", dn: "dc=example,dc=org", scope: 2 }) }) } = {}) {
  const operations = [];
  const listeners = [];
  const deleted = [];
  const timers = [];
  const clients = [];
  const Cc = {
    "@mozilla.org/network/ldap-connection;1": { createInstance: () => {
      const client = { unbound: 0, unbind() { client.unbound += 1; }, closed: 0, _closing: false, _socket: { readyState: "open", close() { client.closed += 1; } } };
      clients.push(client);
      return { init(url, dn, listener) { listeners.push(listener); }, wrappedJSObject: { client } };
    } },
    "@mozilla.org/network/ldap-operation;1": {
      createInstance: () => {
        const op = { searches: [], abandoned: 0, binds: 0, init() {}, simpleBind() { op.binds += 1; }, searchExt(...a) { op.searches.push(a); }, abandonExt() { op.abandoned += 1; } };
        operations.push(op);
        return op;
      },
    },
  };
  const modules = {
    "resource://gre/modules/ExtensionUtils.sys.mjs": { ExtensionUtils: { ExtensionError } },
    "resource://gre/modules/Timer.sys.mjs": {
      setTimeout: (fn, ms) => timers.push({ fn, ms, running: true }),
      clearTimeout: id => { if (id) timers[id - 1].running = false; },
    },
    "resource:///modules/MailServices.sys.mjs": { MailServices: { ab: { directories, deleteAddressBook: uri => deleted.push(uri) } } },
    "resource:///modules/LDAPListenerBase.sys.mjs": { LDAPListenerBase },
  };
  const ChromeUtils = {
    importESModule: url => modules[url],
    // Like Thunderbird's: base64url, padded only when asked.
    base64URLEncode(bytes, { pad }) {
      const s = Buffer.from(bytes).toString("base64url");
      return pad ? s + "=".repeat((4 - (s.length % 4)) % 4) : s;
    },
  };
  const context = { ExtensionCommon: { ExtensionAPI: class {} }, Services: { io: { newURI } }, ChromeUtils, Cc, Ci };
  vm.runInNewContext(source, context, { filename: file });
  const held = [];
  const extension = { emit: (name, { promise }) => held.push(promise) };
  const api = new context.ldapDirectory().getAPI({ extension }).ldapDirectory;
  const running = () => timers.filter(t => t.running);
  return { api, operations, held, listeners, deleted, clients, running };
}

const SERVER = { url: "ldap://127.0.0.1:3389/dc=example,dc=org??sub", bindDn: "" };

// The search object of the latest search: the connection's init receives it as listener.
const grab = async env => { await Promise.resolve(); return env.listeners.at(-1); };

test("a search binds, asks for the attributes with the limit, and returns entries in base64", async () => {
  const env = load();
  const { api, operations } = env;
  const pending = api.search(SERVER, "(cn=Anna*)", ["cn", "jpegPhoto"], 50);
  const search = await grab(env);
  search.onLDAPMessage({ type: Ci.nsILDAPMessage.RES_BIND, errorCode: 0 });
  assert.deepEqual(operations[0].searches[0].slice(2), ["(cn=Anna*)", "cn,jpegPhoto", 120, 50]);
  search.onLDAPMessage({
    type: Ci.nsILDAPMessage.RES_SEARCH_ENTRY,
    getAttributes: () => ["cn", "jpegPhoto"],
    getBinaryValues: name => (name === "cn" ? [{ get: () => [65, 110, 110, 97] }] : [{ get: () => [0xff, 0xd8, 0xff, 0xfe] }]),
  });
  search.onLDAPMessage({ type: Ci.nsILDAPMessage.RES_SEARCH_RESULT, errorCode: 0 });
  const result = await pending;
  assert.equal(JSON.stringify(result), JSON.stringify({ entries: [{ attributes: { cn: ["QW5uYQ=="], jpegPhoto: ["/9j//g=="] } }], truncated: false }));
  assert.equal(env.held.length, 1, "the background stays alive until the search settles");
});

test("the size limit marks the answer as cut off; another result code is an error", async () => {
  const env = load();
  let pending = env.api.search(SERVER, "(cn=*)", ["cn"], 1);
  let search = await grab(env);
  search.onLDAPMessage({ type: Ci.nsILDAPMessage.RES_SEARCH_RESULT, errorCode: Ci.nsILDAPErrors.SIZELIMIT_EXCEEDED });
  assert.equal((await pending).truncated, true);

  pending = env.api.search(SERVER, "(cn=*)", ["cn"], 1);
  search = await grab(env);
  search.onLDAPMessage({ type: Ci.nsILDAPMessage.RES_SEARCH_RESULT, errorCode: 32 });
  await assert.rejects(pending, e => e instanceof ExtensionError && /LDAP result code 32/.test(e.message));
});

test("a refused sign-in names the directory's result code", async () => {
  const env = load();
  const pending = env.api.search(SERVER, "(cn=*)", ["cn"], 1);
  (await grab(env)).onLDAPMessage({ type: Ci.nsILDAPMessage.RES_BIND, errorCode: Ci.nsILDAPErrors.UNWILLING_TO_PERFORM });
  await assert.rejects(pending, e => e instanceof ExtensionError
    && e.message === "The directory refused the sign-in (bind), LDAP result code 53. No password was given: search again and enter the password when Thunderbird asks.");
  assert.equal(env.clients[0].closed, 1);
});

test("a certificate failure is an error; another connection failure is reported as unreachable", async () => {
  const env = load();
  let pending = env.api.search(SERVER, "(cn=*)", ["cn"], 1);
  (await grab(env)).onLDAPError(0x805a2ff9, null, "ldaps://dc.example.org");
  await assert.rejects(pending, /certificate was not accepted/);
  pending = env.api.search(SERVER, "(cn=*)", ["cn"], 1);
  (await grab(env)).onLDAPError(0x804b000d, null, "ldap://dc.example.org");
  assert.match((await pending).unreachable, /^Cannot reach ldap:\/\/dc\.example\.org \(status 0x804b000d\)\. Check the server address and port/);
  pending = env.api.search(SERVER, "(cn=*)", ["cn"], 1);
  (await grab(env)).onLDAPError(0x804b0014, null, "");
  assert.match((await pending).unreachable, /^Cannot reach ldap:\/\/127\.0\.0\.1:3389 /, "Thunderbird does not always name the server");
});

test("a server that never lets us in is unreachable after 15 seconds, and is not signed in to later", async () => {
  const env = load();
  const pending = env.api.search(SERVER, "(cn=*)", ["cn"], 1);
  const search = await grab(env);
  assert.deepEqual(env.running().map(t => t.ms), [15_000]);
  env.running()[0].fn();
  assert.match((await pending).unreachable, /did not answer in time/);
  assert.deepEqual([env.clients[0].unbound, env.clients[0].closed], [0, 1], "nobody to say goodbye to yet");
  search.onLDAPInit();
  assert.equal(env.operations[0].binds, 0);
  assert.equal(env.clients[0].unbound, 1);
  search.onLDAPMessage({ type: Ci.nsILDAPMessage.RES_BIND, errorCode: 0 });
  assert.equal(env.operations[0].searches.length, 0);
});

test("the time limits follow the sign-in and the search, and none runs while the password is asked for", async () => {
  const env = load();
  const pending = env.api.search(SERVER, "(cn=*)", ["cn"], 1);
  const search = await grab(env);
  const { simpleBind } = search._operation;
  search._operation.simpleBind = () => {}; // Thunderbird is asking for the password
  search.onLDAPInit();
  assert.deepEqual(env.running(), []);
  simpleBind("test");
  assert.deepEqual(env.running().map(t => t.ms), [30_000]);
  search.onLDAPMessage({ type: Ci.nsILDAPMessage.RES_BIND, errorCode: 0 });
  assert.deepEqual(env.running().map(t => t.ms), [130_000]);
  env.running()[0].fn();
  assert.match((await pending).unreachable, /did not answer in time/);
  assert.deepEqual([env.clients[0].unbound, env.clients[0].closed, env.operations[0].abandoned], [1, 1, 1]);
  assert.deepEqual(env.running(), []);
});

const person = { type: Ci.nsILDAPMessage.RES_SEARCH_ENTRY, getAttributes: () => [] };

test("every entry restarts the clock; an answer that stops halfway is an error, not a directory out of reach", async () => {
  const env = load();
  const pending = env.api.search(SERVER, "(cn=*)", ["cn"], 1);
  const search = await grab(env);
  search.onLDAPMessage({ type: Ci.nsILDAPMessage.RES_BIND, errorCode: 0 });
  const [first] = env.running();
  search.onLDAPMessage(person);
  assert.equal(first.running, false);
  assert.deepEqual(env.running().map(t => t.ms), [130_000]);
  env.running()[0].fn();
  await assert.rejects(pending, e => e instanceof ExtensionError && /did not finish its answer in time/.test(e.message));
});

test("a password prompt that fails ends the search, at the first sign-in and after a wrong password", async t => {
  t.after(() => { LDAPListenerBase.prompt = null; });
  for (const refusedFirst of [false, true]) {
    const env = load();
    const pending = env.api.search(SERVER, "(cn=*)", ["cn"], 1);
    const search = await grab(env);
    LDAPListenerBase.prompt = refusedFirst ? null : async () => { throw new Error("NS_ERROR_ABORT"); };
    search.onLDAPInit();
    if (refusedFirst) {
      LDAPListenerBase.prompt = async () => { throw new Error("NS_ERROR_ABORT"); };
      search.onLDAPMessage({ type: Ci.nsILDAPMessage.RES_BIND, errorCode: 49 });
    }
    await assert.rejects(pending, e => e instanceof ExtensionError && /sign-in could not be completed.*primary password.*NS_ERROR_ABORT/.test(e.message));
    assert.equal(env.clients[0].closed, 1);
    assert.deepEqual(env.running(), []);
  }
});

test("a failure that is not the network's is an error", async () => {
  const env = load();
  const pending = env.api.search(SERVER, "(cn=*)", ["cn"], 1);
  (await grab(env)).onLDAPError(0x80070057, null, "");
  await assert.rejects(pending, /status 0x80070057\)\. The cause is not the network/);
});

test("a connection that closed while the password was asked for is unreachable, whatever the status", async () => {
  const env = load();
  const pending = env.api.search(SERVER, "(cn=*)", ["cn"], 1);
  const search = await grab(env);
  env.clients[0]._socket.readyState = "closed";
  search.onLDAPError(0x80004005, null, "");
  assert.match((await pending).unreachable, /^Cannot reach/);
});

test("a directory that answered but refers to servers that do not is not unreachable", async () => {
  const env = load();
  const pending = env.api.search(SERVER, "(cn=*)", ["cn"], 1);
  const search = await grab(env);
  search.onLDAPMessage({ type: Ci.nsILDAPMessage.RES_BIND, errorCode: 0 });
  env.clients[0]._closing = true;
  env.running()[0].fn();
  await assert.rejects(pending, /did not finish its answer/);
});

test("an answer that cannot be read abandons the search and settles it", async () => {
  const env = load();
  const pending = env.api.search(SERVER, "(cn=*)", ["cn"], 1);
  const search = await grab(env);
  search.onLDAPInit();
  search.onLDAPMessage({ type: Ci.nsILDAPMessage.RES_SEARCH_ENTRY, getAttributes: () => { throw new Error("bad BER"); } });
  await assert.rejects(pending, e => e instanceof ExtensionError && /Reading the directory answer failed: bad BER/.test(e.message));
  assert.equal(env.operations[0].abandoned, 1);
});

test("a search that cannot start is an ExtensionError naming the server", async () => {
  const { api } = load({ newURI: () => { throw new Error("NS_ERROR_MALFORMED_URI"); } });
  await assert.rejects(api.search({ url: "ldap://", bindDn: "" }, "(cn=*)", ["cn"], 1),
    e => e instanceof ExtensionError && e.message === "Cannot start the search on ldap://: NS_ERROR_MALFORMED_URI");
});

test("remove deletes only the LDAP book an earlier version made: its id, its type and its name", async () => {
  const LDAP = Ci.nsIAbManager.LDAP_DIRECTORY_TYPE;
  const directories = [
    { UID: "old", dirType: LDAP, dirName: "LDAP: dc.example.org", URI: "moz-abldapdirectory://old" },
    { UID: "mine", dirType: LDAP, dirName: "Company directory", URI: "moz-abldapdirectory://mine" },
    { UID: "local", dirType: 101, dirName: "LDAP: copy", URI: "jsaddrbook://local" },
  ];
  const env = load({ directories });
  assert.equal(await env.api.remove("old"), true);
  assert.equal(await env.api.remove("mine"), false, "a book the user named is never touched");
  assert.equal(await env.api.remove("local"), false, "a local book is never touched");
  assert.equal(await env.api.remove("gone"), false);
  assert.deepEqual(env.deleted, ["moz-abldapdirectory://old"]);
});
