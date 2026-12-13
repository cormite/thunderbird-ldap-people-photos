/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// What the add-on knows about distinguished names, in one place.

const DN = /^[A-Za-z][A-Za-z0-9-]*=(?:\\.|[^,\\])+,\s*[A-Za-z][A-Za-z0-9-]*=/;

// A value that looks like a DN: at least two RDNs.
export const isDn = value => DN.test(value);

// Two spellings of one DN compare equal: case is ignored, and so are spaces after commas.
export const dnKey = dn => dn.toLowerCase().replace(/,\s+/g, ",");

// Each DN once, in the order given, spelled as it first appeared.
export function uniqueDns(dns) {
  const seen = new Set();
  return dns.filter(dn => {
    const key = dnKey(dn);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Reads the value of the first RDN of a DN, e.g. "CN=Rossi\, Anna,OU=x" -> "Rossi, Anna".
// A value runs until an unescaped "," or "+"; "\x" stands for x.
const FIRST_RDN = /^[^=]*=((?:\\.|[^,+\\])*)/;

export function firstRdnValue(dn) {
  const match = FIRST_RDN.exec(dn);
  return match ? match[1].replace(/\\(.)/g, "$1").trim() : "";
}
