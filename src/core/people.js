/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// The two things the add-on does with the directory: find a few people for the people
// page, and copy everyone in scope into the local book. Both pages and the background
// page call these; they only bring the search, the address books and the edition.
import { decodeEntry } from "./entry.js";
import { buildPeopleFilter } from "./filter.js";
import { requestedAttributes } from "./attributes.js";
import { referenceResolver } from "./references.js";
import { displayName } from "./vcard.js";
import { searchAll } from "./partition.js";
import { syncPeople, syncSummary } from "./sync.js";
import { serverOf, scopeOf } from "./settings.js";

export const RESULT_LIMIT = 50;
// Active Directory answers at most 1000 per search; the partition splits below that.
export const SYNC_LIMIT = 5000;

// searchDirectory(server, filter, attributes, limit) from the edition ->
// search(filter, limit) at the settings' server, for the attributes they need.
export const directorySearch = (searchDirectory, settings, attributes = requestedAttributes(settings)) =>
  (filter, limit) => searchDirectory(serverOf(settings), filter, attributes, limit);

// Without card rows (the standard edition) own rows can only go into the notes.
export const copyOptions = (settings, cardRowsAvailable) =>
  ({ fields: settings.fields, labelledInNotes: settings.labelledInNotes || !cardRowsAvailable });

const decodeAll = (entries, settings) => entries.map(e => decodeEntry(e, settings.photoAttributes));

// -> { people sorted by name, resolve(dn) for names on their cards, truncated }
export async function findPeople(search, settings, query) {
  const { entries, truncated } = await search(buildPeopleFilter(query, settings.scopeFilter), RESULT_LIMIT);
  const found = decodeAll(entries, settings);
  const resolve = await referenceResolver(search, found, settings.fields);
  const nameOf = person => displayName(person, settings.fields, resolve);
  return { people: found.toSorted((a, b) => nameOf(a).localeCompare(nameOf(b))), resolve, truncated };
}

const ANONYMOUS = " Signed in anonymously (no bind DN): many directories then show only some people, or no pictures.";

// Copies everyone in scope and returns the sentence that says what happened.
export async function copyEveryone(search, contacts, settings, cardRowsAvailable) {
  const { entries, truncated } = await searchAll(filter => search(filter, SYNC_LIMIT), scopeOf(settings));
  const people = decodeAll(entries, settings);
  const counts = await syncPeople(contacts, settings.bookName, people, {
    ...copyOptions(settings, cardRowsAvailable), prune: settings.prune, complete: !truncated,
    resolve: await referenceResolver(search, people, settings.fields),
  });
  return syncSummary(counts, settings.bookName, { truncated, prune: settings.prune }) + (settings.bindDn ? "" : ANONYMOUS);
}
