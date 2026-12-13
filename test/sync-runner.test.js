/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { syncIfDue, syncNow, lastAttemptToCount } from "../src/sync-runner.js";

const HOUR = 3600e3;
const SETTINGS = { url: "ldaps://dc.example.org:636", baseDn: "dc=example,dc=org", bindDn: "", scopeFilter: "", bookName: "People", autoSync: true, syncHours: 24 };
let stored;
let searches;
let managed;

beforeEach(() => {
  stored = { settings: SETTINGS };
  searches = 0;
  managed = async () => { throw new Error("Managed storage manifest not found"); };
  globalThis.messenger = {
    storage: {
      local: {
        async get(keys) { return Object.fromEntries([keys].flat().filter(k => k in stored).map(k => [k, stored[k]])); },
        async set(obj) { Object.assign(stored, obj); },
      },
      managed: { get: () => managed() },
    },
    ldapDirectory: { async search() { searches += 1; throw new Error("Invalid credentials"); } },
  };
});

test("a policy that cannot be read is recorded as a failed run, not silently skipped", async () => {
  managed = async () => { throw new Error("Invalid managed storage manifest"); };
  await syncIfDue(Date.now());
  assert.equal(stored.lastSync.ok, false);
  assert.match(stored.lastSync.text, /Invalid managed storage manifest/);
});

test("a failed run is retried after the interval, not at every hourly alarm", async () => {
  const start = Date.now();
  assert.equal((await syncIfDue(start)).ok, false, "the caller is told the run failed");
  assert.equal(searches, 1);
  assert.equal(stored.lastSync.ok, false);
  await syncIfDue(start + HOUR);
  assert.equal(searches, 1, "a wrong password must not be tried again an hour later");
  await syncIfDue(start + 24 * HOUR);
  assert.equal(searches, 2);
});

test("settings saved after a failed run make the next hourly check try again", () => {
  const lastSync = { at: 1000, ok: false };
  assert.equal(lastAttemptToCount({ lastSync, settingsSavedAt: 2000 }), undefined);
  assert.equal(lastAttemptToCount({ lastSync, settingsSavedAt: 500 }), 1000);
  assert.equal(lastAttemptToCount({ lastSync, settingsSavedAt: 1000 }), 1000, "saved by the failed run's own clock tick is not after it");
  assert.equal(lastAttemptToCount({ lastSync: { at: 1000, ok: true }, settingsSavedAt: 2000 }), 1000, "after a success the interval holds");
  assert.equal(lastAttemptToCount({ lastSuccessAt: 900 }), 900, "records from before this version still count");
});

test("saving the settings after a failed run lets the next hourly check try again", async () => {
  const start = Date.now();
  await syncIfDue(start);
  assert.equal(searches, 1);
  stored.settingsSavedAt = start + HOUR / 2; // what the settings page's save() stores
  await syncIfDue(start + HOUR);
  assert.equal(searches, 2, "the corrected settings are tried at the next check");
  await syncIfDue(start + 2 * HOUR);
  assert.equal(searches, 2, "a second failure waits for the interval again");
});

test("a result that cannot be stored is still reported as it was, not as a failed copy", async t => {
  const logged = t.mock.method(console, "error", () => {});
  messenger.ldapDirectory.search = async () => ({ entries: [], truncated: false });
  messenger.addressBooks = { list: async () => [{ id: "b", name: "People", readOnly: false, remote: false }], contacts: { list: async () => [] } };
  messenger.storage.local.set = async () => { throw new Error("NS_ERROR_STORAGE_BUSY"); };
  const result = await syncIfDue(Date.now());
  assert.equal(result.ok, true);
  assert.equal(logged.mock.callCount(), 1);
});

// A directory with nobody in scope and an empty local book: the run succeeds.
function succeeding() {
  messenger.ldapDirectory.search = async () => { searches += 1; return { entries: [], truncated: false }; };
  messenger.addressBooks = {
    list: async () => [{ id: "b", name: "People", readOnly: false, remote: false }],
    contacts: { list: async () => [] },
  };
}

test("the first check copies at once; a success is recorded and holds the interval", async () => {
  succeeding();
  const start = Date.now();
  const result = await syncIfDue(start);
  assert.equal(result.ok, true);
  assert.equal(searches > 0, true, "nothing stored yet means the copy is due");
  assert.deepEqual([stored.lastSync.at, stored.lastSync.ok, stored.lastSuccessAt], [start, true, start]);
  const after = searches;
  assert.equal(await syncIfDue(start + 23 * HOUR), null, "not due before the interval");
  assert.equal(searches, after);
  assert.equal((await syncIfDue(start + 24 * HOUR)).ok, true);
});

test("with automatic copying off, nothing runs", async () => {
  succeeding();
  stored.settings = { ...SETTINGS, autoSync: false };
  assert.equal(await syncIfDue(Date.now()), null);
  assert.equal(searches, 0);
});

test("two requests at once share one run", async () => {
  succeeding();
  await syncNow(1);
  const oneRun = searches;
  searches = 0;
  const [a, b] = await Promise.all([syncNow(2), syncNow(2)]);
  assert.equal(a, b, "both callers get the same result");
  assert.equal(searches, oneRun, "the directory is searched once, not twice");
});
