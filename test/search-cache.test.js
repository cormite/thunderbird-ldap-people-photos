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
  const now = { settings }; // the settings in force
  const cache = searchCache(store, async () => now.settings, () => clock.at);
  // One search from start to end under the given settings, as the people page makes it.
  const keep = async (used, query, found) => {
    now.settings = used;
    await cache.keep(used, query, found, await cache.start());
  };
  return { store, clock, now, cache, keep };
}

test("a kept search is found again with the time it was downloaded", async () => {
  const { cache, keep, clock, store } = setup();
  await keep(settings, "Anna", answers("Anna"));
  clock.at += 5000;
  assert.deepEqual(await cache.find(settings, " anna "), { at: 1_000_000, query: "Anna", answers: answers("Anna") });
  assert.equal(await cache.find(settings, "ann"), null, "another search is not answered");
  assert.equal(store.locks, 1);
});

test("a search kept twice is one record, the newer one", async () => {
  const { cache, keep, clock, store } = setup();
  await keep(settings, "anna", answers("Old"));
  clock.at += 1;
  await keep(settings, "Anna", answers("New"));
  assert.equal(store.records.size, 1);
  assert.equal(store.current.length, 1);
  assert.deepEqual((await cache.find(settings, "anna")).answers, answers("New"));
});

test("nothing kept under one server, sign-in, filter or attribute list is shown under another", async () => {
  const { cache, keep } = setup();
  await keep(settings, "anna", answers("Anna"));
  for (const change of [{ url: "ldaps://other.example.org:636" }, { baseDn: "DC=other" }, { bindDn: "" }, { scopeFilter: "(ou=x)" },
    { photoAttributes: [] }, { fields: settings.fields.slice(1) }]) {
    assert.equal(await cache.find({ ...settings, ...change }, "anna"), null, JSON.stringify(change));
  }
  assert.equal(cacheScope({ ...settings, bookName: "Other", syncHours: 3 }), cacheScope(settings), "what does not change an answer keeps the cache");
});

test("keeping a search or saving under new settings removes what was read with the old ones", async () => {
  const other = { ...settings, bindDn: "CN=Someone,DC=example,DC=org" };
  const { cache, keep, store, now } = setup();
  await keep(settings, "anna", answers("Anna"));
  await keep(other, "bruno", answers("Bruno"));
  assert.equal(store.records.size, 1);
  assert.equal(await cache.find(settings, "anna"), null);
  await cache.tidy();
  assert.equal(store.records.size, 1);
  now.settings = settings;
  await cache.tidy();
  assert.equal(store.records.size, 0);
  assert.deepEqual(store.current, []);
});

test("a search is kept for 30 days, then neither shown nor stored", async () => {
  const { cache, keep, clock, store } = setup();
  await keep(settings, "anna", answers("Anna"));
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
  const { cache, keep, clock, store } = setup();
  const big = part => [["(cn=x)", { entries: [{ attributes: { p: ["A".repeat(Math.floor(KEEP_SIZE * part / 4) * 4)] } }], truncated: false }]];
  for (const query of ["first", "second", "third"]) {
    await keep(settings, query, big(0.4));
    clock.at += 1;
  }
  assert.equal(await cache.find(settings, "first"), null);
  assert.ok(await cache.find(settings, "second"));
  assert.ok(await cache.find(settings, "third"));
  assert.equal(store.records.size, 2);
  await keep(settings, "huge", big(1));
  assert.equal(await cache.find(settings, "huge"), null);
  assert.ok(await cache.find(settings, "third"), "and it pushes nothing out");
});

test("a damaged or missing record counts as no record", async t => {
  t.mock.method(console, "warn", () => {});
  const { cache, keep, store } = setup();
  await keep(settings, "anna", answers("Anna"));
  const id = store.current[0].id;
  for (const bad of ['"text"', "[1]", '[["(cn=x)",{"entries":[{}],"truncated":false}]]', '[["(cn=x)",null]]']) {
    store.records.set(id, bad);
    assert.equal(await cache.find(settings, "anna"), null, bad);
  }
  store.records.delete(id);
  assert.equal(await cache.find(settings, "anna"), null);
});

test("clear removes everything, and tidying nothing writes nothing", async () => {
  const { cache, keep, store } = setup();
  await keep(settings, "anna", answers("Anna"));
  await cache.clear();
  assert.equal(store.records.size, 0);
  assert.deepEqual(store.current, []);
  store.write = () => assert.fail("nothing to write");
  await cache.tidy();
});

test("a search still running when everything is deleted is not kept", async () => {
  const { cache, store } = setup();
  const started = await cache.start();
  await cache.clear();
  await cache.keep(settings, "anna", answers("Anna"), started);
  assert.equal(store.records.size, 0);
  await cache.keep(settings, "anna", answers("Anna"), await cache.start());
  assert.equal(store.records.size, 1, "the next search is kept again");
});

test("a search still running when the settings change is not kept, and removes nothing", async () => {
  const { cache, keep, store, now } = setup();
  const other = { ...settings, bindDn: "" };
  const started = await cache.start();
  await keep(other, "bruno", answers("Bruno"));
  await cache.keep(settings, "anna", answers("Anna"), started);
  assert.deepEqual(store.current.map(r => r.query), ["bruno"]);
  now.settings = null;
  await cache.tidy();
  assert.equal(store.records.size, 0, "without settings nothing is kept");
});

test("old searches are deleted even when the settings cannot be read", async () => {
  const { keep, store, clock } = setup();
  await keep(settings, "anna", answers("Anna"));
  clock.at += KEEP_MS;
  const cache = searchCache(store, async () => { throw new Error("policy"); }, () => clock.at);
  await assert.rejects(cache.tidy(), /policy/);
  assert.equal(store.records.size, 0);
});

test("keeping a search drops the ones that are too old", async () => {
  const { keep, store, clock } = setup();
  await keep(settings, "anna", answers("Anna"));
  clock.at += KEEP_MS;
  await keep(settings, "bruno", answers("Bruno"));
  assert.deepEqual(store.current.map(r => r.query), ["bruno"]);
});

test("searches fill the limit to the last character", async () => {
  const { keep, store, clock } = setup();
  const filler = size => [["", { entries: [], truncated: false, p: "A".repeat(size) }]];
  const frame = JSON.stringify(filler(0)).length;
  await keep(settings, "first", filler(KEEP_SIZE / 2 - frame));
  clock.at += 1;
  await keep(settings, "second", filler(KEEP_SIZE / 2 - frame));
  assert.equal(store.records.size, 2);
  clock.at += 1;
  await keep(settings, "third", filler(1));
  assert.deepEqual(store.current.map(r => r.query), ["third", "second"]);
  await keep(settings, "whole", filler(KEEP_SIZE - frame));
  assert.deepEqual(store.current.map(r => r.query), ["whole"]);
});
