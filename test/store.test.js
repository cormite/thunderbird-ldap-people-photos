/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { loadState, saveState, retireOldDirectory } from "../src/ui/store.js";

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
