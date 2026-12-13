/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Copies a Person into a local Thunderbird address book through the contacts
// port (adapters/addressbook.js): { ensureBook, find, create, update, remove, setPhoto }.
import { personToVCard } from "./vcard.js";
import { nameResolver } from "./resolve.js";
import { hasStableId } from "./entry.js";

export const OUTCOMES = ["created", "updated", "moved"];

// The contact copied earlier for this person, or null when there is none to find.
async function earlierCopy(contacts, person) {
  return hasStableId(person) ? contacts.find(person.uid) : null;
}

// Contact ids are unique across all books, so the old contact has to go before the
// new one can take its id. If the new one cannot be written, the old one is put back.
async function move(contacts, bookId, old, vCard) {
  await contacts.remove(old.id);
  try {
    return await contacts.create(bookId, vCard);
  } catch (error) {
    await restore(contacts, old, error);
    throw error;
  }
}

async function restore(contacts, old, cause) {
  try {
    await contacts.create(old.parentId, old.vCard);
  } catch (restoreError) {
    throw new Error(`The contact could not be moved (${cause.message}) and could not be put back (${restoreError.message}).`, { cause });
  }
}

// Idempotent when the person has a stable id: the vCard UID becomes the contact id,
// so a second copy updates the first one, and a copy in another book is moved here.
export async function copyPerson(contacts, bookId, person, vCard) {
  const old = await earlierCopy(contacts, person);
  let id = old?.id;
  let outcome;
  if (!old) {
    outcome = "created";
    id = await contacts.create(bookId, vCard);
  } else if (old.parentId === bookId) {
    outcome = "updated";
    await contacts.update(id, vCard);
  } else {
    outcome = "moved";
    id = await move(contacts, bookId, old, vCard);
  }
  if (person.photo) await contacts.setPhoto(id, person.photo);
  return { id, outcome };
}

export const noCounts = () => Object.fromEntries(OUTCOMES.map(o => [o, 0]));

// Copies one after another into the named local book; returns the counts.
// options: { fields, labelledInNotes } from the settings; resolve names DN values.
export async function copyPeople(contacts, bookName, people, { fields = [], labelledInNotes, resolve } = {}) {
  const card = { fields, labelledInNotes, resolve: resolve ?? nameResolver(people, fields) };
  const bookId = await contacts.ensureBook(bookName);
  const counts = noCounts();
  for (const person of people) counts[(await copyPerson(contacts, bookId, person, personToVCard(person, card))).outcome] += 1;
  return counts;
}
