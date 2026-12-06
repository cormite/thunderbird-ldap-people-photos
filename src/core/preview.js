/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// What one person's card will show with the current settings, before anything is copied.
import { buildPeopleFilter } from "./filter.js";
import { decodeEntry } from "./entry.js";
import { cardRows, displayName } from "./vcard.js";
import { referenceResolver } from "./references.js";

export const PREVIEW_LIMIT = 5;

// search(filter, limit) -> { entries }. Resolves to null when nobody matches.
export async function previewPerson(search, settings, query) {
  const { entries } = await search(buildPeopleFilter(query, settings.scopeFilter), PREVIEW_LIMIT);
  if (!entries.length) return null;
  const person = decodeEntry(entries[0], settings.photoAttributes);
  const resolve = await referenceResolver(search, [person], settings.fields);
  return {
    person,
    name: displayName(person, settings.fields, resolve),
    rows: cardRows(person, settings.fields, resolve),
    others: entries.length - 1,
  };
}
