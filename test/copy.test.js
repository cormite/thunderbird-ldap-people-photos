/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { copyPerson } from "../src/core/copy.js";
import { syncPeople } from "../src/core/sync.js";
import { personToVCard } from "../src/core/vcard.js";
import { presetFields, DEFAULT_PRESET } from "../src/core/fields.js";
import { decodeEntry } from "../src/core/entry.js";
import { contactsAdapter } from "../src/adapters/addressbook.js";
import { rawEntry, GUID_BYTES, JPEG, fakeAddressBooks } from "./helpers.js";

// One person copied with the default card, the way the people page copies.
const copyOne = (ab, bookId, person) => {
  const vCard = personToVCard(person, { fields: presetFields(DEFAULT_PRESET) });
  return copyPerson(contactsAdapter(ab), bookId, person, { vCard, unfinished: vCard });
};

const anna = decodeEntry(rawEntry({ objectGUID: [GUID_BYTES], displayName: ["Anna"], jpegPhoto: [JPEG] }));

test("reuses an existing writable local book with the same name", async () => {
  const ab = fakeAddressBooks([
    { id: "ldap", name: "Example Directory", readOnly: true, remote: true },
    { id: "local", name: "Example Directory", readOnly: false, remote: false },
  ]);
  assert.equal(await contactsAdapter(ab).ensureBook("Example Directory"), "local");
  assert.equal(ab.books.length, 2);
});

test("creates the local book when only a remote one has that name", async () => {
  const ab = fakeAddressBooks([{ id: "ldap", name: "Example Directory", readOnly: true, remote: true }]);
  const id = await contactsAdapter(ab).ensureBook("Example Directory");
  assert.notEqual(id, "ldap");
  assert.equal(ab.books.find(b => b.id === id).name, "Example Directory");
});

test("copies the contact with its photo as a JPEG file", async () => {
  const ab = fakeAddressBooks([{ id: "local", name: "B", readOnly: false, remote: false }]);
  const result = await copyOne(ab, "local", anna);
  assert.deepEqual(result, { id: "04030201-0605-0807-090a-0b0c0d0e0f10", outcome: "created", pictureLeft: false });
  const c = ab.store.get(result.id);
  assert.match(c.vCard, /FN:Anna/);
  assert.equal(c.photo.type, "image/jpeg");
  assert.equal(c.photo.name, "photo.jpg");
  assert.deepEqual([...new Uint8Array(await c.photo.arrayBuffer())], JPEG);
});

test("copying twice updates the same contact instead of duplicating it", async () => {
  const ab = fakeAddressBooks([{ id: "local", name: "B", readOnly: false, remote: false }]);
  await copyOne(ab, "local", anna);
  const renamed = { ...anna, fields: { ...anna.fields, displayname: ["Anna B."] } };
  assert.deepEqual(await copyOne(ab, "local", renamed), { id: anna.uid, outcome: "updated", pictureLeft: false });
  assert.equal(ab.store.size, 1);
  assert.match(ab.store.get(anna.uid).vCard, /FN:Anna B\./);
});

test("a person without photo gets no photo call", async () => {
  const ab = fakeAddressBooks([{ id: "local", name: "B", readOnly: false, remote: false }]);
  const { id } = await copyOne(ab, "local", { ...anna, photo: null });
  assert.equal(ab.store.get(id).photo, undefined);
});

test("a PNG photo is stored as photo.png", async () => {
  const ab = fakeAddressBooks([{ id: "local", name: "B", readOnly: false, remote: false }]);
  const { id } = await copyOne(ab, "local", { ...anna, photo: { mime: "image/png", bytes: new Uint8Array([1]) } });
  assert.equal(ab.store.get(id).photo.name, "photo.png");
});

test("a copy creates the book once and counts new versus unchanged", async () => {
  const ab = fakeAddressBooks();
  const bruno = decodeEntry(rawEntry({ entryUUID: ["u-bruno"], sn: ["Bianchi"] }));
  assert.equal((await syncPeople(contactsAdapter(ab), "Book", [anna], { prune: false })).created, 1);
  const second = await syncPeople(contactsAdapter(ab), "Book", [anna, bruno], { prune: false });
  assert.deepEqual([second.created, second.unchanged], [1, 1]);
  assert.equal(ab.books.length, 1);
});

test("a writable local book with another name is not reused", async () => {
  const ab = fakeAddressBooks([{ id: "other", name: "Other", readOnly: false, remote: false }]);
  assert.notEqual(await contactsAdapter(ab).ensureBook("Example Directory"), "other");
});

test("a contact already in another book is moved into the chosen book", async () => {
  const ab = fakeAddressBooks([{ id: "old", name: "Old", readOnly: false, remote: false }, { id: "new", name: "New", readOnly: false, remote: false }]);
  await copyOne(ab, "old", anna);
  assert.deepEqual(await copyOne(ab, "new", anna), { id: anna.uid, outcome: "moved", pictureLeft: false });
  assert.equal(ab.store.get(anna.uid).parentId, "new");
  assert.equal(ab.store.size, 1);
  assert.equal(ab.store.get(anna.uid).photo.type, "image/jpeg");
});

test("a copy writes the rows chosen in the settings and uses the given name resolver", async () => {
  const ab = fakeAddressBooks([{ id: "b", name: "People", readOnly: false, remote: false }]);
  const p = decodeEntry(rawEntry({ entryUUID: ["u-1"], sn: ["X"], uid: ["xx"], manager: ["CN=Boss,OU=Staff,DC=x"] }));
  const fields = [{ attribute: "uid", field: "nickname", label: "" }, { attribute: "manager", field: "labelled", label: "Manager" }];
  await syncPeople(contactsAdapter(ab), "People", [p], { prune: false, fields, resolve: () => "The Boss" });
  assert.match(ab.store.get("u-1").vCard, /\r\nNICKNAME:xx\r\n/);
  assert.match(ab.store.get("u-1").vCard, /:The Boss\r\n/);
});

test("a failure to read the existing contact is reported with its own cause", async () => {
  const ab = fakeAddressBooks([{ id: "local", name: "B", readOnly: false, remote: false }]);
  await copyOne(ab, "local", anna);
  ab.contacts.get = async () => { throw new Error("NS_ERROR_FILE_IS_LOCKED"); };
  await assert.rejects(copyOne(ab, "local", anna), /NS_ERROR_FILE_IS_LOCKED/);
  assert.equal(ab.store.size, 1);
  assert.deepEqual(ab.calls, []);
});

test("a person without a stable id is always created, without looking anything up", async () => {
  const ab = fakeAddressBooks([{ id: "local", name: "B", readOnly: false, remote: false }]);
  ab.contacts.get = async () => { throw new Error("must not be called"); };
  assert.equal((await copyOne(ab, "local", { ...anna, uid: null })).outcome, "created");
});

test("an empty or missing id is treated like no id: created, nothing looked up", async () => {
  for (const uid of [undefined, ""]) {
    const ab = fakeAddressBooks([{ id: "local", name: "B", readOnly: false, remote: false }]);
    ab.contacts.get = async () => { throw new Error("must not be called"); };
    assert.equal((await copyOne(ab, "local", { ...anna, uid })).outcome, "created");
  }
});

test("a move whose new copy fails puts the contact back where it was", async () => {
  const ab = fakeAddressBooks([
    { id: "old", name: "Old", readOnly: false, remote: false },
    { id: "new", name: "New", readOnly: false, remote: false },
  ]);
  await copyOne(ab, "old", anna);
  const create = ab.contacts.create;
  ab.contacts.create = async (parentId, vCard) => {
    if (parentId === "new") throw new Error("NS_ERROR_FAILURE");
    return create(parentId, vCard);
  };
  await assert.rejects(copyOne(ab, "new", anna), /NS_ERROR_FAILURE/);
  assert.equal(ab.store.get(anna.uid).parentId, "old");
});

test("a photo of an unknown type is refused instead of stored as photo.undefined", async () => {
  const ab = fakeAddressBooks([{ id: "local", name: "B", readOnly: false, remote: false }]);
  await assert.rejects(copyOne(ab, "local", { ...anna, photo: { mime: "image/gif", bytes: new Uint8Array([1]) } }), /image\/gif/);
});

test("a move that cannot put the contact back says both causes", async () => {
  const ab = fakeAddressBooks([
    { id: "old", name: "Old", readOnly: false, remote: false },
    { id: "new", name: "New", readOnly: false, remote: false },
  ]);
  await copyOne(ab, "old", anna);
  ab.contacts.create = async parentId => { throw new Error(parentId === "new" ? "NS_ERROR_FAILURE" : "NS_ERROR_FILE_NO_DEVICE_SPACE"); };
  await assert.rejects(copyOne(ab, "new", anna), /could not be moved \(NS_ERROR_FAILURE\) and could not be put back \(NS_ERROR_FILE_NO_DEVICE_SPACE\)/);
});

test("a picture that fails, on a contact that then cannot be marked, reports both failures", async () => {
  const ab = fakeAddressBooks([{ id: "local", name: "B", readOnly: false, remote: false }]);
  ab.contacts.setPhoto = async () => { throw new Error("NS_ERROR_FILE_NO_DEVICE_SPACE"); };
  const update = ab.contacts.update;
  await assert.rejects(copyOne(ab, "local", anna), /picture could not be changed \(NS_ERROR_FILE_NO_DEVICE_SPACE\)$/);
  ab.contacts.update = async (id, vCard) => { if (vCard === "unfinished") throw new Error("NS_ERROR_FILE_IS_LOCKED"); return update(id, vCard); };
  const vCard = personToVCard(anna, { fields: presetFields(DEFAULT_PRESET) });
  await assert.rejects(copyPerson(contactsAdapter(ab), "local", anna, { vCard, unfinished: "unfinished" }), /NS_ERROR_FILE_NO_DEVICE_SPACE.*could not be marked to try again \(NS_ERROR_FILE_IS_LOCKED\)/);
  ab.contacts.update = update;
});
