/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { syncPeople, isDue, MARK, shouldSync, syncSummary } from "../src/core/sync.js";
import { decodeEntry } from "../src/core/entry.js";
import { contactsAdapter } from "../src/adapters/addressbook.js";
import { rawEntry, JPEG, PNG, fakeAddressBooks } from "./helpers.js";

const person = (uid, name, photo = JPEG) => decodeEntry(rawEntry({ entryUUID: [uid], displayName: [name], jpegPhoto: [photo] }));
const anna = person("u-anna", "Anna");
const bruno = person("u-bruno", "Bruno");
const book = () => fakeAddressBooks([{ id: "b", name: "People", readOnly: false, remote: false }]);

test("the first run copies everyone, with the sync mark", async () => {
  const ab = book();
  assert.deepEqual(await syncPeople(contactsAdapter(ab), "People", [anna, bruno]),
    { created: 2, updated: 0, moved: 0, unchanged: 0, removed: 0, held: 0, skipped: 0, failed: 0, failures: [], picturesLeft: 0 });
  assert.match(ab.store.get("u-anna").vCard, new RegExp(`\\r\\n${MARK}:[0-9a-f]{16}\\r\\n`));
  assert.equal(ab.store.get("u-anna").photo.type, "image/jpeg");
});

test("a second run with nothing changed writes nothing", async () => {
  const ab = book();
  await syncPeople(contactsAdapter(ab), "People", [anna, bruno]);
  ab.calls.length = 0;
  assert.deepEqual(await syncPeople(contactsAdapter(ab), "People", [anna, bruno]),
    { created: 0, updated: 0, moved: 0, unchanged: 2, removed: 0, held: 0, skipped: 0, failed: 0, failures: [], picturesLeft: 0 });
  assert.deepEqual(ab.calls, []);
});

test("a new picture alone counts as a change", async () => {
  const ab = book();
  await syncPeople(contactsAdapter(ab), "People", [anna]);
  const result = await syncPeople(contactsAdapter(ab), "People", [person("u-anna", "Anna", PNG)]);
  assert.equal(result.updated, 1);
  assert.equal(ab.store.get("u-anna").photo.type, "image/png");
});

test("people gone from the directory are removed from the book", async () => {
  const ab = book();
  await syncPeople(contactsAdapter(ab), "People", [anna, bruno]);
  assert.equal((await syncPeople(contactsAdapter(ab), "People", [anna])).removed, 1);
  assert.deepEqual([...ab.store.keys()], ["u-anna"]);
});

test("nobody is removed when the directory answer was cut short or removal is off", async () => {
  const ab = book();
  await syncPeople(contactsAdapter(ab), "People", [anna, bruno]);
  assert.equal((await syncPeople(contactsAdapter(ab), "People", [anna], { complete: false })).removed, 0);
  assert.equal((await syncPeople(contactsAdapter(ab), "People", [anna], { prune: false })).removed, 0);
  assert.equal(ab.store.size, 2);
});

test("contacts the user added by hand are never removed", async () => {
  const ab = book();
  await ab.contacts.create("b", "BEGIN:VCARD\r\nVERSION:4.0\r\nUID:mine\r\nFN:Mine\r\nEND:VCARD\r\n");
  await syncPeople(contactsAdapter(ab), "People", [anna]);
  assert.ok(ab.store.has("mine"));
});

test("people without a stable id are skipped, not duplicated", async () => {
  const ab = book();
  const noId = decodeEntry(rawEntry({ displayName: ["Nobody"] }));
  assert.equal((await syncPeople(contactsAdapter(ab), "People", [noId])).skipped, 1);
  assert.equal(ab.store.size, 0);
});

test("a run is due when there was none, or the interval has passed", () => {
  const hour = 3600e3;
  assert.ok(isDue(undefined, 10 * hour, 24));
  assert.ok(!isDue(1 * hour, 24 * hour, 24));
  assert.ok(isDue(1 * hour, 25 * hour, 24));
});

test("the summary names the book and every count that is not zero", async () => {
  const counts = { created: 3, updated: 1, moved: 0, unchanged: 586, removed: 2, skipped: 0 };
  assert.equal(syncSummary(counts, "People"),
    'Copied 590 people to "People": 3 new, 1 updated, 586 unchanged, 2 removed.');
  assert.equal(syncSummary({ ...counts, removed: 0, skipped: 1 }, "People", { truncated: true }),
    'Copied 590 people to "People": 3 new, 1 updated, 586 unchanged, 1 without an id skipped. The directory stopped early, so nobody was removed; narrow the scope filter.');
  assert.equal(syncSummary({ ...counts, created: 0, updated: 0, unchanged: 1, removed: 0 }, "People"),
    'Copied 1 person to "People": 1 unchanged.');
});

test("a person without a picture is synced and stays unchanged on the next run", async () => {
  const ab = book();
  const plain = decodeEntry(rawEntry({ entryUUID: ["u-p"], displayName: ["Plain"] }));
  assert.equal((await syncPeople(contactsAdapter(ab), "People", [plain])).created, 1);
  assert.equal((await syncPeople(contactsAdapter(ab), "People", [plain])).unchanged, 1);
});

test("moved people count as copied", async () => {
  assert.equal(syncSummary({ created: 0, updated: 0, moved: 2, unchanged: 1, removed: 0, skipped: 0 }, "P"),
    'Copied 3 people to "P": 2 moved from another book, 1 unchanged.');
});

test("only settings with automatic copy on, and due, start a run", () => {
  const now = 100 * 3600e3;
  assert.ok(shouldSync({ autoSync: true, syncHours: 24 }, undefined, now));
  assert.ok(!shouldSync({ autoSync: false, syncHours: 24 }, undefined, now));
  assert.ok(!shouldSync(null, undefined, now));
  assert.ok(!shouldSync({ autoSync: true, syncHours: 24 }, now - 3600e3, now));
});

test("changing the card rows rewrites the contact, picture kept; DN values name the person", async () => {
  const ab = book();
  const carla = decodeEntry(rawEntry({ entryUUID: ["u-carla"], displayName: ["Carla"], employeeType: ["Staff"], jpegPhoto: [JPEG],
    manager: ["CN=Bruno Bianchi,OU=Staff,DC=example,DC=org"] }, "CN=Carla,OU=Staff,DC=example,DC=org"));
  const boss = decodeEntry(rawEntry({ entryUUID: ["u-b"], displayName: ["Bruno B."] }, "CN=Bruno Bianchi, OU=Staff,DC=example,DC=org"));
  const fields = [{ attribute: "displayName", field: "displayName", label: "" }];
  await syncPeople(contactsAdapter(ab), "People", [carla, boss], { fields });
  const more = [...fields, { attribute: "employeeType", field: "role", label: "" }, { attribute: "manager", field: "labelled", label: "Manager" }];
  const result = await syncPeople(contactsAdapter(ab), "People", [carla, boss], { fields: more });
  assert.deepEqual([result.updated, result.unchanged], [1, 1]);
  assert.match(ab.store.get("u-carla").vCard, /\r\nROLE:Staff\r\n/);
  assert.match(ab.store.get("u-carla").vCard, /\r\nX-LDAP-FIELD;X-LABEL="Manager":Bruno B\.\r\n/);
  assert.equal(ab.store.get("u-carla").photo.type, "image/jpeg");
});

test("when no id can be read, nobody is removed (an unreadable id is not a leaver)", async () => {
  const ab = book();
  await syncPeople(contactsAdapter(ab), "People", [anna, bruno]);
  const counts = await syncPeople(contactsAdapter(ab), "People", [{ ...anna, uid: null }, { ...bruno, uid: null }]);
  assert.equal(counts.removed, 0);
  assert.equal(counts.skipped, 2);
  assert.equal(ab.store.size, 2);
  assert.match(syncSummary(counts, "People"), /Nobody was removed, because people without a readable id/);
});

test("an empty directory answer removes nobody", async () => {
  const ab = book();
  await syncPeople(contactsAdapter(ab), "People", [anna, bruno]);
  assert.equal((await syncPeople(contactsAdapter(ab), "People", [])).removed, 0);
  assert.equal(ab.store.size, 2);
});

test("an empty answer says why nobody was removed", () => {
  const counts = { created: 0, updated: 0, moved: 0, unchanged: 0, removed: 0, skipped: 0 };
  assert.match(syncSummary(counts, "People"), /Nobody was removed, because the directory answered with nobody/);
});

test("a picture that cannot be stored is tried again at the next run, and the others are still copied", async () => {
  const ab = book();
  const setPhoto = ab.contacts.setPhoto;
  ab.contacts.setPhoto = async id => { if (id === "u-anna") throw new Error("NS_ERROR_FILE_ACCESS_DENIED"); };
  const first = await syncPeople(contactsAdapter(ab), "People", [anna, bruno]);
  assert.equal(first.failed, 1);
  assert.equal(first.created, 1, "Bruno is copied although Anna's picture failed");
  assert.match(first.failures[0], /Anna.*NS_ERROR_FILE_ACCESS_DENIED/);
  assert.match(ab.store.get("u-anna").vCard, new RegExp(`${MARK}:`), "still marked as copied by the add-on");
  ab.contacts.setPhoto = setPhoto;
  const second = await syncPeople(contactsAdapter(ab), "People", [anna, bruno]);
  assert.equal(second.updated, 1, "Anna is written again");
  assert.equal(second.unchanged, 1);
  assert.equal(ab.store.get("u-anna").photo.type, "image/jpeg");
});

test("a person who cannot be written is reported, the run goes on, and nobody is removed", async () => {
  const ab = book();
  await syncPeople(contactsAdapter(ab), "People", [anna, bruno, person("u-carla", "Carla")]);
  const create = ab.contacts.create;
  ab.contacts.create = async (parentId, vCard) => { if (vCard.includes("Dario")) throw new Error("NS_ERROR_FAILURE"); return create(parentId, vCard); };
  const counts = await syncPeople(contactsAdapter(ab), "People", [person("u-dario", "Dario"), anna, bruno]);
  assert.equal(counts.failed, 1);
  assert.equal(counts.removed, 0, "Carla stays: a run with failures proves nothing about leavers");
  assert.ok(ab.store.has("u-carla"));
  assert.match(syncSummary(counts, "People", { prune: true }), /1 could not be written: Dario \(NS_ERROR_FAILURE\)/);
});

test("a copy without removal still marks the contacts as the add-on's", async () => {
  const ab = book();
  const counts = await syncPeople(contactsAdapter(ab), "People", [anna], { prune: false });
  assert.equal(counts.created, 1);
  assert.match(ab.store.get("u-anna").vCard, new RegExp(`${MARK}:[0-9a-f]{16}`));
  assert.doesNotMatch(syncSummary(counts, "People", { prune: false }), /removed/);
});

test("a run that would remove more than half the copied people removes nobody and says why", async () => {
  const ab = book();
  const many = Array.from({ length: 12 }, (_, i) => person(`u-${i}`, `P${i}`));
  await syncPeople(contactsAdapter(ab), "People", many);
  const counts = await syncPeople(contactsAdapter(ab), "People", many.slice(0, 1));
  assert.deepEqual([counts.removed, counts.held], [0, 11]);
  assert.equal(ab.store.size, 12);
  assert.match(syncSummary(counts, "People"), /Nobody was removed: 11 of 12 copied people are not in the directory's answer/);
  const few = await syncPeople(contactsAdapter(ab), "People", many.slice(0, 10));
  assert.deepEqual([few.removed, few.held], [2, 0], "a normal number of leavers is removed");
});

test("a picture removed in the directory is cleared where the edition can, and reported where it cannot", async () => {
  const cleared = [];
  const ab = book();
  const withClear = contactsAdapter(ab, { clearPhoto: async id => { cleared.push(id); delete ab.store.get(id).photo; } });
  await syncPeople(withClear, "People", [anna]);
  assert.match(ab.store.get("u-anna").vCard, /\r\nX-LDAP-PHOTO:yes\r\n/);
  const noPicture = decodeEntry(rawEntry({ entryUUID: ["u-anna"], displayName: ["Anna"] }));
  const counts = await syncPeople(withClear, "People", [noPicture]);
  assert.deepEqual([counts.updated, counts.picturesLeft, cleared], [1, 0, ["u-anna"]]);
  assert.equal(ab.store.get("u-anna").photo, undefined);
  assert.doesNotMatch(ab.store.get("u-anna").vCard, /X-LDAP-PHOTO/);

  const ab2 = book();
  await syncPeople(contactsAdapter(ab2), "People", [anna]);
  const left = await syncPeople(contactsAdapter(ab2), "People", [noPicture]);
  assert.equal(left.picturesLeft, 1);
  assert.match(syncSummary(left, "People"), /1 picture removed in the directory is still on its card/);
  assert.equal((await syncPeople(contactsAdapter(ab2), "People", [noPicture])).picturesLeft, 0, "reported once");
});

test("a picture the user set on a contact the add-on copied without one stays", async () => {
  const ab = book();
  const plain = decodeEntry(rawEntry({ entryUUID: ["u-p"], displayName: ["Plain"] }));
  const clear = [];
  const contacts = contactsAdapter(ab, { clearPhoto: async id => clear.push(id) });
  await syncPeople(contacts, "People", [plain]);
  ab.store.get("u-p").photo = { type: "image/jpeg" };
  await syncPeople(contacts, "People", [{ ...plain, fields: { ...plain.fields, title: ["New"] } }], { fields: [{ attribute: "title", field: "jobTitle", label: "" }] });
  assert.deepEqual(clear, []);
});

test("the mass-removal guard holds only past both of its limits", async () => {
  const people = n => Array.from({ length: n }, (_, i) => person(`u-${i}`, `P${i}`));
  let ab = book();
  await syncPeople(contactsAdapter(ab), "People", people(11));
  let counts = await syncPeople(contactsAdapter(ab), "People", people(1));
  assert.deepEqual([counts.removed, counts.held], [10, 0], "ten leavers are few enough, even when they are most people");
  ab = book();
  await syncPeople(contactsAdapter(ab), "People", people(22));
  counts = await syncPeople(contactsAdapter(ab), "People", people(11));
  assert.deepEqual([counts.removed, counts.held], [11, 0], "exactly half is not more than half");
  ab = book();
  await syncPeople(contactsAdapter(ab), "People", people(22));
  counts = await syncPeople(contactsAdapter(ab), "People", people(10));
  assert.deepEqual([counts.removed, counts.held], [0, 12]);
});

test("the summary lists up to five failures and counts the rest", () => {
  const zero = { created: 0, updated: 0, moved: 0, unchanged: 0, removed: 0, held: 0, skipped: 0, picturesLeft: 0 };
  const names = n => Array.from({ length: n }, (_, i) => `P${i} (no)`);
  assert.doesNotMatch(syncSummary({ ...zero, failed: 5, failures: names(5) }, "People"), /more/);
  assert.match(syncSummary({ ...zero, failed: 7, failures: names(7) }, "People"), /P4 \(no\), and 2 more\./);
});

test("the pictures-left note reads right for one and for several", () => {
  const zero = { created: 0, updated: 0, moved: 0, unchanged: 0, removed: 0, held: 0, skipped: 0, failed: 0, failures: [] };
  assert.match(syncSummary({ ...zero, picturesLeft: 1 }, "People"), /is still on its card: .* remove it on the card if it should go\./);
  assert.match(syncSummary({ ...zero, picturesLeft: 3 }, "People"), /3 pictures .* are still on their cards: .* remove them on the card if they should go\./);
});

test("a picture removal that fails is tried again at the next run", async () => {
  const ab = book();
  let failNext = true;
  const contacts = contactsAdapter(ab, {
    clearPhoto: async id => {
      if (failNext) { failNext = false; throw new Error("NS_ERROR_FILE_ACCESS_DENIED"); }
      delete ab.store.get(id).photo;
    },
  });
  await syncPeople(contacts, "People", [anna]);
  const noPicture = decodeEntry(rawEntry({ entryUUID: ["u-anna"], displayName: ["Anna"] }));
  const first = await syncPeople(contacts, "People", [noPicture]);
  assert.equal(first.failed, 1);
  assert.ok(ab.store.get("u-anna").photo, "still there after the failure");
  assert.match(ab.store.get("u-anna").vCard, /X-LDAP-PHOTO:yes/, "the card still says the picture is the add-on's");
  const second = await syncPeople(contacts, "People", [noPicture]);
  assert.deepEqual([second.failed, second.updated], [0, 1]);
  assert.equal(ab.store.get("u-anna").photo, undefined);
});

test("the add-on's picture is recognised however Thunderbird spells the line back", async () => {
  const ab = book();
  const cleared = [];
  const contacts = contactsAdapter(ab, { clearPhoto: async id => { cleared.push(id); } });
  await syncPeople(contacts, "People", [anna]);
  const card = ab.store.get("u-anna");
  card.vCard = card.vCard.replace("X-LDAP-PHOTO:yes\r\n", "x-ldap-photo;VALUE=TEXT:yes\n");
  await syncPeople(contacts, "People", [decodeEntry(rawEntry({ entryUUID: ["u-anna"], displayName: ["Anna"] }))]);
  assert.deepEqual(cleared, ["u-anna"]);
});

test("a picture left out as too large is not taken for one removed in the directory", async () => {
  const ab = book();
  const cleared = [];
  const contacts = contactsAdapter(ab, { clearPhoto: async id => { cleared.push(id); } });
  await syncPeople(contacts, "People", [anna]);
  const tooLarge = { ...decodeEntry(rawEntry({ entryUUID: ["u-anna"], displayName: ["Anna"] })), photoIssue: "too-large" };
  const counts = await syncPeople(contacts, "People", [tooLarge]);
  assert.deepEqual([cleared, counts.picturesLeft], [[], 0]);
});
