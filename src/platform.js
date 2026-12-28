/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Where the core meets Thunderbird: the edition's directory search, the address books,
// and what this edition can do. The background page and both pages take these from here.
import { contactsAdapter } from "./adapters/addressbook.js";
import { oldDirectoryId, forgetOldDirectory, searchStore, loadState } from "./adapters/storage.js";
import { directorySearch } from "./core/people.js";
import { searchCache } from "./core/search-cache.js";
import { searchDirectory, clearContactPhoto, removeOldDirectory } from "./edition.js";

export { cardRowsAvailable, usesHelper, helperStatus } from "./edition.js";

export const contacts = () => contactsAdapter(messenger.addressBooks, { clearPhoto: clearContactPhoto });

// search(filter, limit) at the settings' server, for their attributes or the ones given.
export const searchFor = (settings, attributes) => directorySearch(searchDirectory, settings, attributes);

// Earlier people searches, for the people page while the directory cannot be reached.
export const keptSearches = searchCache(searchStore, async () => (await loadState()).settings);

// Versions before 0.6 registered an LDAP address book ("LDAP: host") only to run their
// searches; next to the local book it looked like a duplicate. Remove that one, once.
export async function retireOldDirectory() {
  const directoryId = await oldDirectoryId();
  if (!directoryId) return;
  await removeOldDirectory(directoryId);
  await forgetOldDirectory();
}
