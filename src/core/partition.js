/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Copies everyone even when the directory answers at most N entries per search
// (Active Directory: 1000). Thunderbird's LDAP client cannot page results, so a cut-off
// search is split by the first characters of the common name (cn=a*, cn=b*, ...) plus
// one search for every name starting with something else, and each part is split
// again while it is still cut off, down to MAX_DEPTH characters.
import { escapeFilterValue } from "./filter.js";

const CHARS = "abcdefghijklmnopqrstuvwxyz0123456789".split("");
export const MAX_DEPTH = 3;

const within = (scope, part) => `(&${scope}${part})`;

// search(filter) -> { entries, truncated }. Resolves to { entries, truncated, searches }.
export async function searchAll(search, scope, prefix = "", depth = 0) {
  const filter = prefix ? within(scope, `(cn=${escapeFilterValue(prefix)}*)`) : scope;
  const first = await search(filter);
  if (!first.truncated) return { entries: first.entries, truncated: false, searches: 1 };
  if (depth >= MAX_DEPTH) return { entries: first.entries, truncated: true, searches: 1 };
  let result = { entries: [], truncated: false, searches: 1 };
  for (const c of CHARS) {
    const part = await searchAll(search, scope, prefix + c, depth + 1);
    result = { entries: [...result.entries, ...part.entries], truncated: result.truncated || part.truncated,
      searches: result.searches + part.searches };
  }
  const others = await search(within(scope, `(cn=${escapeFilterValue(prefix)}*)(!(|${CHARS.map(c => `(cn=${escapeFilterValue(prefix + c)}*)`).join("")}))`));
  // The parts all ask for a common name; at the top, entries without one are asked for once.
  const nameless = prefix ? { entries: [], truncated: false } : await search(within(scope, "(!(cn=*))"));
  return { entries: [...result.entries, ...others.entries, ...nameless.entries],
    truncated: result.truncated || others.truncated || nameless.truncated, searches: result.searches + (prefix ? 1 : 2) };
}
