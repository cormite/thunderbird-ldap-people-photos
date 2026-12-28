/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { searchStore } from "../src/adapters/storage.js";

let stored;
let calls;
beforeEach(() => {
  stored = {};
  calls = [];
  globalThis.messenger = { storage: { local: {
    async get(key) { return key in stored ? { [key]: stored[key] } : {}; },
    async set(values) { calls.push("set"); Object.assign(stored, values); },
    async remove(keys) { calls.push("remove"); keys.forEach(k => delete stored[k]); },
  } } };
});
afterEach(() => { delete globalThis.messenger; });

test("two pages that change the index at once do so one after the other", async () => {
  const add = id => searchStore.exclusive(async () => {
    const index = await searchStore.index();
    await new Promise(resolve => setTimeout(resolve, 5));
    await searchStore.write({ index: [...index, { id }], add: null, remove: [] });
  });
  await Promise.all([add("a"), add("b")]);
  assert.deepEqual(await searchStore.index(), [{ id: "a" }, { id: "b" }]);
});

test("deleting everything is counted, and nothing else changes the count", async () => {
  assert.equal(await searchStore.clears(), 0);
  await searchStore.write({ index: [], add: null, remove: [], clears: 1 });
  await searchStore.write({ index: [], add: null, remove: [] });
  assert.equal(await searchStore.clears(), 1);
});

test("kept searches live under their own keys, next to an index", async () => {
  assert.deepEqual(await searchStore.index(), []);
  await searchStore.write({ index: [{ id: "a" }], add: { id: "a", answers: [1] }, remove: [] });
  assert.deepEqual(stored, { searchIndex: [{ id: "a" }], "search:a": [1] });
  assert.deepEqual(await searchStore.index(), [{ id: "a" }]);
  assert.deepEqual(await searchStore.record("a"), [1]);
  assert.equal(await searchStore.record("b"), undefined);
});

test("records are deleted before the index forgets them, so none is left behind", async () => {
  stored = { searchIndex: [{ id: "a" }], "search:a": [1], settings: {} };
  await searchStore.write({ index: [], add: null, remove: ["a"] });
  assert.deepEqual(calls, ["remove", "set"]);
  assert.deepEqual(stored, { searchIndex: [], settings: {} });
});
