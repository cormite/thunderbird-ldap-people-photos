/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { loadState, saveState, managedData, hasAnySettings } from "../src/adapters/storage.js";
import { retireOldDirectory } from "../src/platform.js";

let stored;
beforeEach(() => {
  stored = {};
  globalThis.messenger = {
    storage: {
      local: {
        async get(keys) { return Object.fromEntries([keys].flat().filter(k => k in stored).map(k => [k, stored[k]])); },
        async set(obj) { Object.assign(stored, obj); },
        async remove(key) { delete stored[key]; },
      },
      // Thunderbird's answer when no policy is deployed.
      managed: { async get() { throw new Error("Managed storage manifest not found"); } },
    },
  };
});

test("nothing saved yet gives empty state", async () => {
  assert.deepEqual(await loadState(), { settings: null });
});

test("saved state is read back and re-validated", async () => {
  await saveState({ settings: { url: "ldaps://h:636", baseDn: "dc=x", bindDn: "", scopeFilter: "", bookName: "B" } });
  const s = await loadState();
  assert.equal(s.settings.url, "ldaps://h:636");
});

test("tampered settings in storage are rejected, not trusted", async () => {
  stored.settings = { url: "ldap://remote.example.org", baseDn: "dc=x", bookName: "B" };
  await assert.rejects(loadState(), /ldaps/);
});

test("the LDAP address book an earlier version registered is removed once, then forgotten", async () => {
  const removed = [];
  globalThis.messenger.ldapDirectory = { async remove(id) { removed.push(id); return true; } };
  stored.directoryId = "ldap-uid-1";
  await retireOldDirectory();
  await retireOldDirectory();
  assert.deepEqual(removed, ["ldap-uid-1"]);
  assert.ok(!("directoryId" in stored));
});

test("nothing to remove on a fresh install", async () => {
  globalThis.messenger.ldapDirectory = { async remove() { throw new Error("must not be called"); } };
  await retireOldDirectory();
});

test("no deployed policy means no managed settings", async () => {
  messenger.storage.managed = { async get() { throw new Error("Managed storage manifest not found"); } };
  assert.equal(await managedData(), null);
});

test("a policy that cannot be read is an error, not a silent fall-back to the user's own settings", async () => {
  messenger.storage.managed = { async get() { throw new Error("Invalid managed storage manifest"); } };
  await assert.rejects(managedData(), /Invalid managed storage manifest/);
});

test("the toolbar knows whether there are settings to search with", async t => {
  assert.equal(await hasAnySettings(), false, "nothing saved and no policy");
  stored.settings = { url: "ldap://x" };
  assert.equal(await hasAnySettings(), true, "the user's own settings");
  delete stored.settings;
  messenger.storage.managed = { async get() { return { url: "ldap://x" }; } };
  assert.equal(await hasAnySettings(), true, "an administrator's policy");
  messenger.storage.managed = { async get() { throw new Error("Invalid managed storage manifest"); } };
  const logged = t.mock.method(console, "error", () => {});
  assert.equal(await hasAnySettings(), false, "an unreadable policy opens the settings page, which says why");
  assert.equal(logged.mock.callCount(), 1);
});
