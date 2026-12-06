/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { referenceResolver, BATCH } from "../src/core/references.js";
import { nameResolver } from "../src/core/resolve.js";
import { previewPerson } from "../src/core/preview.js";
import { decodeEntry } from "../src/core/entry.js";
import { rawEntry, JPEG } from "./helpers.js";

const fields = [{ attribute: "displayName", field: "displayName", label: "" }, { attribute: "manager", field: "labelled", label: "Manager" }];
const person = (name, dn, manager) => decodeEntry(rawEntry({ displayName: [name], ...(manager ? { manager: [manager] } : {}) }, dn));

test("people in the same set are named directly, DN case and spacing ignored", () => {
  const resolve = nameResolver([person("Bruno B.", "CN=Bruno,OU=S,DC=x")], fields);
  assert.equal(resolve("cn=bruno, ou=s,dc=x"), "Bruno B.");
  assert.equal(resolve("CN=Other,DC=x"), undefined);
});

test("people outside the set are looked up by DN, in batches, each DN once", async () => {
  const managers = Array.from({ length: BATCH + 1 }, (_, i) => `CN=M${i},OU=S,DC=x`);
  const people = managers.map((m, i) => person(`P${i}`, `CN=P${i},OU=S,DC=x`, m));
  people.push(person("Twin", "CN=T,OU=S,DC=x", managers[0].toLowerCase()));
  const calls = [];
  const search = async (filter, limit) => {
    calls.push([filter, limit]);
    const dns = [...filter.matchAll(/\(distinguishedName=([^)]*)\)/g)].map(m => m[1]);
    return { entries: dns.map(dn => rawEntry({ displayName: [`Boss ${dn.slice(3, dn.indexOf(","))}`] }, dn)) };
  };
  const resolve = await referenceResolver(search, people, fields);
  assert.equal(calls.length, 2);
  assert.equal(calls[0][1], BATCH);
  assert.equal(resolve(managers[3]), "Boss M3");
  assert.equal(resolve("CN=P1,OU=S,DC=x"), "P1");
});

test("no DN values: no lookup at all", async () => {
  let called = false;
  await referenceResolver(async () => { called = true; return { entries: [] }; }, [person("A", "CN=A,DC=x")], fields);
  assert.equal(called, false);
});

test("preview shows the first match as its card will look, with the manager's name", async () => {
  const search = async filter => filter.startsWith("(|(distinguishedName")
    ? { entries: [rawEntry({ displayName: ["Bruno B."] }, "CN=Bruno,OU=S,DC=x")] }
    : { entries: [rawEntry({ displayName: ["Anna"], manager: ["CN=Bruno,OU=S,DC=x"], jpegPhoto: [JPEG] }, "CN=Anna,OU=S,DC=x"),
      rawEntry({ displayName: ["Annabel"] })] };
  const r = await previewPerson(search, { scopeFilter: "", fields, photoAttributes: ["jpegPhoto"] }, "ann");
  assert.equal(r.name, "Anna");
  assert.deepEqual(r.rows, [["Display name", "Anna"], ["Manager", "Bruno B."]]);
  assert.equal(r.others, 1);
  assert.equal(r.person.photo.mime, "image/jpeg");
  assert.equal(await previewPerson(async () => ({ entries: [] }), { scopeFilter: "", fields, photoAttributes: [] }, "zz"), null);
});
