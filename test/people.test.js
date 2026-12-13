/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { findPeople, copyEveryone, copyOptions, directorySearch, RESULT_LIMIT } from "../src/core/people.js";
import { parseSettings } from "../src/core/settings.js";
import { contactsAdapter } from "../src/adapters/addressbook.js";
import { rawEntry, JPEG, fakeAddressBooks } from "./helpers.js";

const settings = parseSettings({ url: "ldaps://dc.example.org:636", baseDn: "DC=example,DC=org", bookName: "People", bindDn: "CN=Reader,DC=example,DC=org" });
const entry = (uid, name) => rawEntry({ entryUUID: [uid], displayName: [name], jpegPhoto: [JPEG] }, `CN=${name},DC=example,DC=org`);
const directory = entries => {
  const calls = [];
  const search = async (filter, limit) => { calls.push({ filter, limit }); return { entries, truncated: false }; };
  return { search, calls };
};

test("findPeople asks for at most RESULT_LIMIT people and returns them sorted by name", async () => {
  const { search, calls } = directory([entry("u-b", "Bruno"), entry("u-a", "Anna")]);
  const { people, truncated } = await findPeople(search, settings, "an");
  assert.deepEqual(people.map(p => p.uid), ["u-a", "u-b"]);
  assert.equal(truncated, false);
  assert.equal(calls[0].limit, RESULT_LIMIT);
});

test("copyEveryone copies the scope into the book and says when it signed in anonymously", async () => {
  const { search, calls } = directory([entry("u-a", "Anna")]);
  const ab = fakeAddressBooks([{ id: "b", name: "People", readOnly: false, remote: false }]);
  const text = await copyEveryone(search, contactsAdapter(ab), { ...settings, bindDn: "" }, true);
  assert.match(text, /Copied 1 person to "People"/);
  assert.match(text, /anonymously/);
  assert.equal(calls[0].filter, "(objectClass=person)");
  assert.doesNotMatch(await copyEveryone(search, contactsAdapter(ab), settings, true), /anonymously/);
});

test("the standard edition, without card rows, always lists own rows in the notes", () => {
  assert.equal(copyOptions(settings, false).labelledInNotes, true);
  assert.equal(copyOptions(settings, true).labelledInNotes, false);
});

test("directorySearch asks for the attributes the settings need, at the settings' server", async () => {
  const seen = [];
  const search = directorySearch(async (...args) => { seen.push(args); return { entries: [], truncated: false }; }, settings);
  await search("(cn=a*)", 7);
  assert.equal(seen[0][0].bindDn, "CN=Reader,DC=example,DC=org");
  assert.equal(seen[0][1], "(cn=a*)");
  assert.ok(seen[0][2].includes("jpegPhoto"));
  assert.equal(seen[0][3], 7);
});

test("a full copy asks for everyone in the scope filter", async () => {
  const { search, calls } = directory([]);
  const ab = fakeAddressBooks([{ id: "b", name: "People", readOnly: false, remote: false }]);
  await copyEveryone(search, contactsAdapter(ab), { ...settings, scopeFilter: "(ou=x)" }, true);
  assert.equal(calls[0].filter, "(ou=x)");
});

test("a full copy whose answer was cut short removes nobody", async () => {
  const ab = fakeAddressBooks([{ id: "b", name: "People", readOnly: false, remote: false }]);
  await copyEveryone(directory([entry("u-a", "Anna"), entry("u-b", "Bruno")]).search, contactsAdapter(ab), settings, true);
  // Every part of the split search is cut short too, so the answer never becomes complete.
  const cut = async filter => ({ entries: filter === "(objectClass=person)" ? [entry("u-a", "Anna")] : [], truncated: true });
  const text = await copyEveryone(cut, contactsAdapter(ab), settings, true);
  assert.equal(ab.store.size, 2, "Bruno, missing from a cut-short answer, stays");
  assert.match(text, /stopped early, so nobody was removed/);
});
