/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { searchAll, MAX_DEPTH } from "../src/core/partition.js";

// A fake directory of people by common name that answers at most `cap` entries.
function directory(names, cap) {
  const filters = [];
  const search = async filter => {
    filters.push(filter);
    if (filter.endsWith("(!(cn=*)))")) return { entries: names.filter(n => n === null).map(() => ({ cn: null })), truncated: false };
    const includes = [...filter.matchAll(/\(cn=([^*)]*)\*\)/g)].map(m => m[1]);
    const negated = /\(!\(\|(.*)\)\)\)$/.exec(filter)?.[1];
    const excluded = negated ? [...negated.matchAll(/\(cn=([^*)]*)\*\)/g)].map(m => m[1]) : [];
    const own = negated ? includes.slice(0, includes.length - excluded.length) : includes;
    const hit = names.filter(n => n !== null).filter(n => own.every(p => n.toLowerCase().startsWith(p)) && !excluded.some(p => n.toLowerCase().startsWith(p)));
    return { entries: hit.slice(0, cap).map(n => ({ cn: n })), truncated: hit.length > cap };
  };
  return { search, filters };
}

test("one search when the directory answers in full", async () => {
  const { search, filters } = directory(["anna", "bruno"], 10);
  const r = await searchAll(search, "(objectClass=person)");
  assert.deepEqual([r.entries.length, r.truncated, r.searches, filters], [2, false, 1, ["(objectClass=person)"]]);
});

test("a cut-off answer is split by first letter, everyone arrives once", async () => {
  const names = ["anna", "andrea", "bruno", "carla", "Élodie", "9lives"];
  const { search, filters } = directory(names, 3);
  const r = await searchAll(search, "(objectClass=person)");
  assert.deepEqual(r.entries.map(e => e.cn).sort(), [...names].sort());
  assert.equal(r.truncated, false);
  assert.equal(r.searches, 1 + 36 + 1 + 1);
  assert.ok(filters.includes("(&(objectClass=person)(cn=a*))"));
  assert.ok(filters.at(-2).startsWith("(&(objectClass=person)(cn=*)(!(|(cn=a*)"));
});

test("a letter that is still cut off is split again", async () => {
  const names = ["aa1", "aa2", "ab1", "b1"];
  const { search, filters } = directory(names, 2);
  const r = await searchAll(search, "(o=x)");
  assert.deepEqual(r.entries.map(e => e.cn).sort(), names);
  assert.ok(filters.includes("(&(o=x)(cn=aa*))"));
});

test("when even the deepest split is cut off the answer says so", async () => {
  const names = Array.from({ length: 5 }, (_, i) => `aaa${i}`);
  const { search } = directory(names, 2);
  const r = await searchAll(search, "(o=x)");
  assert.equal(r.truncated, true);
  assert.equal(MAX_DEPTH, 3);
});

test("splitting goes three characters deep before giving up", async () => {
  const names = ["aaa1", "aaa2", "aab1"];
  const { search, filters } = directory(names, 2);
  const r = await searchAll(search, "(o=x)");
  assert.deepEqual([r.truncated, r.entries.length], [false, 3]);
  assert.ok(filters.includes("(&(o=x)(cn=aaa*))"));
  const deep = directory(["aaaa", "aaab", "aaac"], 2);
  const cut = await searchAll(deep.search, "(o=x)");
  assert.equal(cut.truncated, true);
  assert.ok(!deep.filters.some(f => f.includes("(cn=aaaa*)")), "no fourth level");
  assert.ok(cut.searches > 3 * 37);
});

test("entries without a common name are fetched too when the answer was cut off", async () => {
  const names = ["anna", "andrea", "bruno", "carla", null];
  const { search, filters } = directory(names, 3);
  const r = await searchAll(search, "(objectClass=person)");
  assert.equal(r.entries.length, 5);
  assert.equal(filters.at(-1), "(&(objectClass=person)(!(cn=*)))");
});
