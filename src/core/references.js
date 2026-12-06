/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Attributes such as manager hold a DN. On the card the DN becomes the name of the
// person it points to, as their own card shows it. People in the same search are
// named directly; the others are looked up by DN, BATCH at a time.
import { nameResolver } from "./resolve.js";
import { isDn } from "./format.js";
import { dnFilter } from "./filter.js";
import { decodeEntry } from "./entry.js";

export const BATCH = 50;

const referenced = (people, fields) => {
  const dns = people.flatMap(p => fields.flatMap(r => p.fields[r.attribute.toLowerCase()] ?? [])).filter(isDn);
  return dns.filter((d, i) => dns.findIndex(o => o.toLowerCase() === d.toLowerCase()) === i);
};

// search(filter, limit) -> { entries }. Resolves to resolve(dn) -> name | undefined.
export async function referenceResolver(search, people, fields) {
  const local = nameResolver(people, fields);
  const missing = referenced(people, fields).filter(dn => !local(dn));
  const found = [];
  for (let i = 0; i < missing.length; i += BATCH) {
    const { entries } = await search(dnFilter(missing.slice(i, i + BATCH)), BATCH);
    found.push(...entries.map(e => decodeEntry(e, [])));
  }
  const remote = nameResolver(found, fields);
  return dn => local(dn) ?? remote(dn);
}
