/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// The contacts port, implemented on Thunderbird's messenger.addressBooks (Manifest V3).
// Everything that depends on that API's shape lives here: book flags, the File a
// photo has to be wrapped in, and the message Thunderbird rejects an unknown id with.
// The core only sees { id, parentId, vCard } contacts and { mime, bytes } photos.
import { absentAsNull } from "./absent.js";

// Thunderbird rejects contacts.get for an id it does not know with
// "contact with id=<id> could not be found." (ext-addressBook.js, findContactById).
const CONTACT_NOT_FOUND = /contact with id=.* could not be found/;

const PHOTO_FILE_NAME = { "image/jpeg": "photo.jpg", "image/png": "photo.png" };

function photoFile({ mime, bytes }) {
  const name = PHOTO_FILE_NAME[mime];
  if (!name) throw new Error(`A ${mime} picture cannot be stored; only JPEG and PNG can.`);
  return new File([bytes], name, { type: mime });
}

// clearPhoto(id): removes a contact's picture, where the edition can (the Experiment);
// Thunderbird's own API has no way to, so without it clearPhoto answers false.
export function contactsAdapter(ab, { clearPhoto } = {}) {
  return {
    // The writable local book with this name; created when there is none.
    async ensureBook(name) {
      const books = await ab.list();
      const local = books.find(b => b.name === name && !b.remote && !b.readOnly);
      return local ? local.id : ab.create({ name });
    },
    list: bookId => ab.contacts.list(bookId),
    // The contact with this id, or null when Thunderbird has none. Any other failure is passed on.
    find: id => absentAsNull(ab.contacts.get(id), CONTACT_NOT_FOUND),
    create: (bookId, vCard) => ab.contacts.create(bookId, vCard),
    update: (id, vCard) => ab.contacts.update(id, vCard),
    remove: id => ab.contacts.delete(id),
    setPhoto: (id, photo) => ab.contacts.setPhoto(id, photoFile(photo)),
    async clearPhoto(id) {
      if (!clearPhoto) return false;
      await clearPhoto(id);
      return true;
    },
  };
}
