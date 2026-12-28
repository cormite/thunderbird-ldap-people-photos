/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { searchCache, cacheScope, KEEP_MS, KEEP_SIZE } from "../src/core/search-cache.js";
import { parseSettings } from "../src/core/settings.js";
import { rawEntry, fakeSearchStore } from "./helpers.js";

const settings = parseSettings({ url: "ldaps://dc.example.org:636", baseDn: "DC=example,DC=org", bookName: "People", bindDn: "CN=Reader,DC=example,DC=org" });
const answers = name => [["(cn=x)", { entries: [rawEntry({ displayName: [name] })], truncated: false }]];

function setup(at = 1_000_000) {
  const store = fakeSearchStore();
  const clock = { at };
  return { store, clock, cache: searchCache(store, () => clock.at) };
}

test("a kept search is found again with the time it was downloaded", async () => {
  const { cache, clock, store } = setup();
  await cache.keep(settings, "Anna", answers("Anna"));
  clock.at += 5000;
  assert.deepEqual(await cache.find(settings, " anna "), { at: 1_000_000, query: "Anna", answers: answers("Anna") });
  assert.equal(await cache.find(settings, "ann"), null, "another search is not answered");
  assert.equal(store.locks, 1);
});

test("a search kept twice is one record, the newer one", async () => {
  const { cache, clock, store } = setup();
  await cache.keep(settings, "anna", answers("Old"));
  clock.at += 1;
  await cache.keep(settings, "Anna", answers("New"));
  assert.equal(store.records.size, 1);
  assert.equal(store.current.length, 1);
  assert.deepEqual((await cache.find(settings, "anna")).answers, answers("New"));
});

test("nothing kept under one server, sign-in, filter or attribute list is shown under another", async () => {
  const { cache } = setup();
  await cache.keep(settings, "anna", answers("Anna"));
  for (const change of [{ url: "ldaps://other.example.org:636" }, { baseDn: "DC=other" }, { bindDn: "" }, { scopeFilter: "(ou=x)" },
    { photoAttributes: [] }, { fields: settings.fields.slice(1) }]) {
    assert.equal(await cache.find({ ...settings, ...change }, "anna"), null, JSON.stringify(change));
  }
  assert.equal(cacheScope({ ...settings, bookName: "Other", syncHours: 3 }), cacheScope(settings), "what does not change an answer keeps the cache");
});

test("keeping a search or saving under new settings removes what was read with the old ones", async () => {
  const other = { ...settings, bindDn: "CN=Someone,DC=example,DC=org" };
  const { cache, store } = setup();
  await cache.keep(settings, "anna", answers("Anna"));
  await cache.keep(other, "bruno", answers("Bruno"));
  assert.equal(store.records.size, 1);
  assert.equal(await cache.find(settings, "anna"), null);
  await cache.tidy(other);
  assert.equal(store.records.size, 1);
  await cache.tidy(settings);
  assert.equal(store.records.size, 0);
  assert.deepEqual(store.current, []);
});

test("a search is kept for 30 days, then neither shown nor stored", async () => {
  const { cache, clock, store } = setup();
  await cache.keep(settings, "anna", answers("Anna"));
  clock.at += KEEP_MS - 1;
  assert.ok(await cache.find(settings, "anna"));
  await cache.tidy();
  assert.equal(store.records.size, 1);
  clock.at += 1;
  assert.equal(await cache.find(settings, "anna"), null);
  await cache.tidy();
  assert.equal(store.records.size, 0);
  assert.equal(KEEP_MS, 30 * 24 * 3600e3);
});

test("the oldest searches make room, and one search over the limit is not kept", async () => {
  const { cache, clock, store } = setup();
  const big = part => [["(cn=x)", { entries: [{ attributes: { p: ["A".repeat(Math.floor(KEEP_SIZE * part / 4) * 4)] } }], truncated: false }]];
  for (const query of ["first", "second", "third"]) {
    await cache.keep(settings, query, big(0.4));
    clock.at += 1;
  }
  assert.equal(await cache.find(settings, "first"), null);
  assert.ok(await cache.find(settings, "second"));
  assert.ok(await cache.find(settings, "third"));
  assert.equal(store.records.size, 2);
  await cache.keep(settings, "huge", big(1));
  assert.equal(await cache.find(settings, "huge"), null);
  assert.ok(await cache.find(settings, "third"), "and it pushes nothing out");
});

test("a damaged or missing record counts as no record", async t => {
  t.mock.method(console, "warn", () => {});
  const { cache, store } = setup();
  await cache.keep(settings, "anna", answers("Anna"));
  const id = store.current[0].id;
  for (const bad of ['"text"', "[1]", '[["(cn=x)",{"entries":[{}],"truncated":false}]]', '[["(cn=x)",null]]']) {
    store.records.set(id, bad);
    assert.equal(await cache.find(settings, "anna"), null, bad);
  }
  store.records.delete(id);
  assert.equal(await cache.find(settings, "anna"), null);
});

test("clear removes everything, and tidying nothing writes nothing", async () => {
  const { cache, store } = setup();
  await cache.keep(settings, "anna", answers("Anna"));
  await cache.clear();
  assert.equal(store.records.size, 0);
  assert.deepEqual(store.current, []);
  store.write = () => assert.fail("nothing to write");
  await cache.tidy(settings);
});
