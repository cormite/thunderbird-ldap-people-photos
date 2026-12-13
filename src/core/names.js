/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// LDAP attribute names as the user or the directory spells them.
const NAME = /^(?:[A-Za-z][A-Za-z0-9-]*|\d+(?:\.\d+)+)$/;

// Names are joined with commas for the search request, so only real attribute
// descriptors may pass. Options such as ";binary" or ";range=0-1499" are dropped.
export function parseAttributeName(raw) {
  const name = String(raw).split(";")[0].trim();
  if (!NAME.test(name)) throw new Error(`"${raw}" is not an LDAP attribute name.`);
  return name;
}

// LDAP compares attribute names without regard to case (RFC 4512, 2.5), so
// "thumbnailPhoto" and "THUMBNAILPHOTO" are one attribute. This key is the one
// place that rule is written; decoded people keep their values under it.
export const attributeKey = name => name.toLowerCase();

export const sameAttribute = (a, b) => attributeKey(a) === attributeKey(b);

// Each attribute once, in the order given, spelled as it first appeared.
export function uniqueAttributes(names) {
  const seen = new Set();
  return names.filter(name => {
    const key = attributeKey(name);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const parseAttributeList = raw => uniqueAttributes(raw.map(parseAttributeName));
