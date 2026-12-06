/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Reads the value of the first RDN of a DN, e.g. "CN=Rossi\, Anna,OU=x" -> "Rossi, Anna".
// A value runs until an unescaped "," or "+"; "\x" stands for x.
const FIRST_RDN = /^[^=]*=((?:\\.|[^,+\\])*)/;

export function firstRdnValue(dn) {
  const match = FIRST_RDN.exec(dn);
  return match ? match[1].replace(/\\(.)/g, "$1").trim() : "";
}
