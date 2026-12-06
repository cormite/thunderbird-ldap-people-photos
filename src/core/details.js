/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

export function searchSummary(people, truncated, limit) {
  const withPhoto = people.filter(p => p.photo).length;
  const cut = truncated ? ` Only the first ${limit} are shown; refine the search.` : "";
  return `${people.length} found, ${withPhoto} with photo.${cut}`;
}

// Thunderbird may reject with values that are not Errors; never show an empty message.
export function errorText(e) {
  return e?.message || String(e);
}
