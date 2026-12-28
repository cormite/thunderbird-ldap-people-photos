/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// The people page, the settings page's part in the kept searches, and the background's
// hourly check, run with a small stand-in for the page and for Thunderbird. How they look
// and behave in Thunderbird is covered by e2e/.
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rawEntry } from "./helpers.js";

const settled = () => new Promise(resolve => setTimeout(resolve, 20));

function node(tag) {
  const listeners = {};
  return { tag, children: [], hidden: true, disabled: true, textContent: "", value: "", className: "",
    append(...c) { this.children.push(...c); },
    replaceChildren(...c) { this.children = c; },
    setAttribute() {},
    addEventListener(type, listen) { listeners[type] = listen; },
    fire: type => listeners[type]({ preventDefault() {} }) };
}

const ids = {};
const $ = id => (ids[id] ??= node(id));
const stored = {};
const answers = []; // one per search: a function that gives the Experiment's answer
let onAlarm;
const event = keep => ({ addListener: listen => keep?.(listen) });

before(async () => {
  globalThis.document = { getElementById: $, createElement: node, addEventListener() {}, visibilityState: "visible" };
  globalThis.messenger = {
    storage: { managed: { get: async () => { throw new Error("Managed storage manifest not found"); } }, onChanged: event(), local: {
      get: async keys => Object.fromEntries([keys].flat().filter(k => k in stored).map(k => [k, structuredClone(stored[k])])),
      set: async values => { Object.assign(stored, structuredClone(values)); },
      remove: async keys => [keys].flat().forEach(k => delete stored[k]),
    } },
    runtime: { getManifest: () => ({ version: "1" }), sendMessage: async () => ({ version: "1" }), onMessage: event(), onStartup: event(), onInstalled: event() },
    alarms: { get: async () => ({}), create() {}, onAlarm: event(listen => { onAlarm = listen; }) },
    action: { onClicked: event() },
    ldapDirectory: { search: () => answers.shift()() },
  };
  const { answers: alive, PING } = await import("../src/core/alive.js");
  const { pong } = await import("../src/core/alive.js");
  messenger.runtime.sendMessage = async message => pong(message, "1");
  assert.ok(await alive(() => messenger.runtime.sendMessage(PING), "1"));
  await import("../src/ui/people.js");
  await import("../src/background.js");
});

beforeEach(() => {
  Object.keys(stored).forEach(k => delete stored[k]);
  answers.length = 0;
  stored.settings = { url: "ldaps://dc.example.org:636", baseDn: "DC=example,DC=org", bookName: "People", autoSync: false,
    fields: [{ attribute: "displayName", field: "displayName" }] };
});

const found = name => async () => ({ entries: [rawEntry({ entryUUID: [name], displayName: [name] })], truncated: false });
const down = async () => ({ unreachable: "Cannot reach ldaps://dc.example.org:636." });
async function search(query, ...results) {
  answers.push(...results);
  $("query").value = query;
  $("search").fire("submit");
  await settled();
}
const names = () => $("results").children.map(li => li.children[1].textContent);

test("cached people come with a notice and cannot be copied; live ones clear the notice and can", async () => {
  await search("anna", found("Anna"));
  assert.deepEqual([names(), $("cached").hidden, $("copyAll").disabled], [["Anna"], true, false]);
  await search("anna", down);
  assert.deepEqual([names(), $("cached").hidden, $("copyAll").disabled], [["Anna"], false, true]);
  assert.match($("cached").textContent, /^These results come from the cache.*\nCannot reach ldaps:/s);
  $("results").children[0].onclick();
  const [copy] = $("detail").children[2].children;
  assert.equal(copy.disabled, true);
  assert.match(copy.title, /not copied/);
  await search("anna", found("Anna"));
  assert.deepEqual([$("cached").hidden, $("cached").textContent, $("copyAll").disabled], [true, "", false]);
});

test("a late failure of an earlier search does not cover the newer one's result", async t => {
  t.mock.method(console, "warn", () => {});
  let fail;
  await search("anna", () => new Promise((resolve, reject) => { fail = reject; }));
  await search("bruno", found("Bruno"));
  fail(new Error("too late"));
  await settled();
  assert.deepEqual(names(), ["Bruno"]);
  assert.match($("status").textContent, /^1 found/);
});

test("the hourly check deletes searches that are too old or were read with other settings", async () => {
  for (const change of [() => { stored.searchIndex[0].at = 0; }, () => { stored.settings.bindDn = "CN=Other"; }]) {
    await search("anna", found("Anna"));
    assert.equal(stored.searchIndex.length, 1);
    onAlarm({ name: "ldap-people-sync" });
    await settled();
    assert.equal(stored.searchIndex.length, 1, "a fresh one stays");
    change();
    onAlarm({ name: "ldap-people-sync" });
    await settled();
    assert.deepEqual(stored.searchIndex, []);
    assert.equal(Object.keys(stored).some(k => k.startsWith("search:")), false);
  }
});

// The settings page needs far more of a page than this stand-in; e2e/offline.mjs saves and
// clears in Thunderbird, and this keeps the call from getting lost.
test("saving the settings tidies the kept searches after the settings are stored", () => {
  const source = readFileSync("src/ui/options.js", "utf8");
  const save = source.slice(source.indexOf("async function save()"), source.indexOf("function renderPolicy"));
  assert.match(save, /await saveSettings\([\s\S]*await keptSearches\.tidy\(\)/);
});
