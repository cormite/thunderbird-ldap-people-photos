/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Copies a Person into a local Thunderbird address book through the
// messenger.addressBooks API (Manifest V3), passed in as `ab`.
import { personToVCard } from "./vcard.js";
import { nameResolver } from "./resolve.js";
import { presetFields, DEFAULT_PRESET } from "./fields.js";

const EXTENSION = { "image/jpeg": "jpg", "image/png": "png" };

export async function ensureLocalBook(ab, name) {
  const books = await ab.list();
  const local = books.find(b => b.name === name && !b.remote && !b.readOnly);
  return local ? local.id : ab.create({ name });
}

async function existing(ab, id) {
  try {
    return await ab.contacts.get(id);
  } catch {
    return null;
  }
}

// Idempotent when the person has a UID: the vCard UID becomes the contact id,
// so a second copy updates the first one. Contact ids are unique across all
// books, so a contact copied earlier into another book is moved here.
export async function copyPerson(ab, bookId, person, vCard = personToVCard(person, { fields: presetFields(DEFAULT_PRESET) })) {
  const found = person.uid === null ? null : await existing(ab, person.uid);
  let outcome = "created";
  if (found && found.parentId === bookId) outcome = "updated";
  else if (found) outcome = "moved";
  if (outcome === "moved") await ab.contacts.delete(found.id);
  const id = outcome === "updated" ? found.id : await ab.contacts.create(bookId, vCard);
  if (outcome === "updated") await ab.contacts.update(id, vCard);
  if (person.photo) {
    const { mime, bytes } = person.photo;
    await ab.contacts.setPhoto(id, new File([bytes], `photo.${EXTENSION[mime]}`, { type: mime }));
  }
  return { id, outcome };
}

// Copies one after another into the named local book; returns the counts.
// options: { fields, labelledInNotes } from the settings; resolve names DN values.
export async function copyPeople(ab, bookName, people, { fields = [], labelledInNotes = false, resolve } = {}) {
  const card = { fields, labelledInNotes, resolve: resolve ?? nameResolver(people, fields) };
  const bookId = await ensureLocalBook(ab, bookName);
  const counts = { created: 0, updated: 0, moved: 0 };
  for (const person of people) counts[(await copyPerson(ab, bookId, person, personToVCard(person, card))).outcome] += 1;
  return counts;
}
