/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Which LDAP attributes are asked for, and what discovery found.
// "Identity" attributes are always asked for, because the add-on needs the DN and a
// stable contact id. Everything else requested is exactly what the mapping names.
import { classifyValue } from "./values.js";
import { parseAttributeList, attributeKey } from "./names.js";
import { mappedAttributes } from "./fields.js";

export { parseAttributeName, parseAttributeList } from "./names.js";

export const IDENTITY_ATTRIBUTES = ["distinguishedName", "entryDN", "objectGUID", "entryUUID"];

// "*" returns every user attribute the bind may read; entryDN and entryUUID are
// operational on OpenLDAP, so they have to be named. Used only by Discover.
export const DISCOVERY_ATTRIBUTES = ["*", "entryDN", "entryUUID"];

export function requestedAttributes({ fields, photoAttributes = [] }) {
  return parseAttributeList([...IDENTITY_ATTRIBUTES, ...photoAttributes, ...mappedAttributes(fields)]);
}

const KIND_RANK = { text: 0, binary: 1, image: 2 };

// rawEntries: [{ attributes: { name: [base64] } }] -> [{ name, count, kind }], sorted by name.
export function discoverAttributes(rawEntries) {
  const found = new Map();
  const identity = new Set(IDENTITY_ATTRIBUTES.map(attributeKey));
  for (const { attributes } of rawEntries) {
    for (const [name, values] of Object.entries(attributes)) {
      if (identity.has(attributeKey(name))) continue;
      const entry = found.get(attributeKey(name)) ?? { name, count: 0, kind: "text" };
      entry.count++;
      for (const v of values) {
        const kind = classifyValue(v);
        if (KIND_RANK[kind] > KIND_RANK[entry.kind]) entry.kind = kind;
      }
      found.set(attributeKey(name), entry);
    }
  }
  return [...found.values()].sort((a, b) => attributeKey(a.name).localeCompare(attributeKey(b.name)));
}
