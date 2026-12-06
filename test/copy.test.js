/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { ensureLocalBook, copyPerson } from "../src/core/copy.js";
import { decodeEntry } from "../src/core/entry.js";
import { rawEntry, GUID_BYTES, JPEG, fakeAddressBooks } from "./helpers.js";

const anna = decodeEntry(rawEntry({ objectGUID: [GUID_BYTES], displayName: ["Anna"], jpegPhoto: [JPEG] }));

test("reuses an existing writable local book with the same name", async () => {
  const ab = fakeAddressBooks([
    { id: "ldap", name: "Example Directory", readOnly: true, remote: true },
    { id: "local", name: "Example Directory", readOnly: false, remote: false },
  ]);
  assert.equal(await ensureLocalBook(ab, "Example Directory"), "local");
  assert.equal(ab.books.length, 2);
});

test("creates the local book when only a remote one has that name", async () => {
  const ab = fakeAddressBooks([{ id: "ldap", name: "Example Directory", readOnly: true, remote: true }]);
  const id = await ensureLocalBook(ab, "Example Directory");
  assert.notEqual(id, "ldap");
  assert.equal(ab.books.find(b => b.id === id).name, "Example Directory");
});

test("copies the contact with its photo as a JPEG file", async () => {
  const ab = fakeAddressBooks([{ id: "local", name: "B", readOnly: false, remote: false }]);
  const result = await copyPerson(ab, "local", anna);
  assert.deepEqual(result, { id: "04030201-0605-0807-090a-0b0c0d0e0f10", outcome: "created" });
  const c = ab.store.get(result.id);
  assert.match(c.vCard, /FN:Anna/);
  assert.equal(c.photo.type, "image/jpeg");
  assert.equal(c.photo.name, "photo.jpg");
  assert.deepEqual([...new Uint8Array(await c.photo.arrayBuffer())], JPEG);
});

test("copying twice updates the same contact instead of duplicating it", async () => {
  const ab = fakeAddressBooks([{ id: "local", name: "B", readOnly: false, remote: false }]);
  await copyPerson(ab, "local", anna);
  const renamed = { ...anna, fields: { ...anna.fields, displayname: ["Anna B."] } };
  assert.deepEqual(await copyPerson(ab, "local", renamed), { id: anna.uid, outcome: "updated" });
  assert.equal(ab.store.size, 1);
  assert.match(ab.store.get(anna.uid).vCard, /FN:Anna B\./);
});

test("a person without photo gets no photo call", async () => {
  const ab = fakeAddressBooks([{ id: "local", name: "B", readOnly: false, remote: false }]);
  const { id } = await copyPerson(ab, "local", { ...anna, photo: null });
  assert.equal(ab.store.get(id).photo, undefined);
});

test("a PNG photo is stored as photo.png", async () => {
  const ab = fakeAddressBooks([{ id: "local", name: "B", readOnly: false, remote: false }]);
  const { id } = await copyPerson(ab, "local", { ...anna, photo: { mime: "image/png", bytes: new Uint8Array([1]) } });
  assert.equal(ab.store.get(id).photo.name, "photo.png");
});

test("copyPeople creates the book once and counts new versus updated", async () => {
  const { copyPeople } = await import("../src/core/copy.js");
  const ab = fakeAddressBooks();
  const bruno = decodeEntry(rawEntry({ entryUUID: ["u-bruno"], sn: ["Bianchi"] }));
  assert.deepEqual(await copyPeople(ab, "Book", [anna]), { created: 1, updated: 0, moved: 0 });
  assert.deepEqual(await copyPeople(ab, "Book", [anna, bruno]), { created: 1, updated: 1, moved: 0 });
  assert.equal(ab.books.length, 1);
});

test("a writable local book with another name is not reused", async () => {
  const ab = fakeAddressBooks([{ id: "other", name: "Other", readOnly: false, remote: false }]);
  assert.notEqual(await ensureLocalBook(ab, "Example Directory"), "other");
});

test("a contact already in another book is moved into the chosen book", async () => {
  const ab = fakeAddressBooks([{ id: "old", name: "Old", readOnly: false, remote: false }, { id: "new", name: "New", readOnly: false, remote: false }]);
  await copyPerson(ab, "old", anna);
  assert.deepEqual(await copyPerson(ab, "new", anna), { id: anna.uid, outcome: "moved" });
  assert.equal(ab.store.get(anna.uid).parentId, "new");
  assert.equal(ab.store.size, 1);
  assert.equal(ab.store.get(anna.uid).photo.type, "image/jpeg");
});

test("copyPeople writes the rows chosen in the settings and uses the given name resolver", async () => {
  const { copyPeople } = await import("../src/core/copy.js");
  const ab = fakeAddressBooks([{ id: "b", name: "People", readOnly: false, remote: false }]);
  const p = decodeEntry(rawEntry({ entryUUID: ["u-1"], sn: ["X"], uid: ["xx"], manager: ["CN=Boss,OU=Staff,DC=x"] }));
  const fields = [{ attribute: "uid", field: "nickname", label: "" }, { attribute: "manager", field: "labelled", label: "Manager" }];
  await copyPeople(ab, "People", [p], { fields, resolve: () => "The Boss" });
  assert.match(ab.store.get("u-1").vCard, /\r\nNICKNAME:xx\r\n/);
  assert.match(ab.store.get("u-1").vCard, /:The Boss\r\n/);
});
