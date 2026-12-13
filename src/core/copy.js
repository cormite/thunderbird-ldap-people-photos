/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Copies a Person into a local Thunderbird address book through the contacts
// port (adapters/addressbook.js): { ensureBook, find, create, update, remove, setPhoto }.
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
// card: { vCard, unfinished, dropPicture }. When the picture cannot be stored (or, with
// dropPicture, removed), the contact is left with the unfinished vCard, whose mark never
// matches, so the next run writes it again. pictureLeft: a picture that had to go and
// could not, because the edition cannot remove pictures.
export async function copyPerson(contacts, bookId, person, { vCard, unfinished, dropPicture = false }) {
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
  let pictureLeft = false;
  if (person.photo) await picture(contacts, id, unfinished, () => contacts.setPhoto(id, person.photo));
  else if (dropPicture && outcome === "updated") pictureLeft = !(await picture(contacts, id, unfinished, () => contacts.clearPhoto(id)));
  return { id, outcome, pictureLeft };
}

// Runs a picture change; on failure leaves the contact unfinished and says both what
// failed and, if that too failed, that the contact could not be marked for another try.
async function picture(contacts, id, unfinished, change) {
  try {
    return await change();
  } catch (error) {
    try {
      await contacts.update(id, unfinished);
    } catch (markError) {
      throw new Error(`the picture could not be changed (${error.message}), and the contact could not be marked to try again (${markError.message})`, { cause: error });
    }
    throw new Error(`the picture could not be changed (${error.message})`, { cause: error });
  }
}
