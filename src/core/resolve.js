/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Names the person a DN points to ("manager", "secretary", "directReports"), using the
// people of the same search: the referenced person's display name, as on their own card.
// DNs are compared without case and without spaces after commas.
import { displayName } from "./vcard.js";

const key = dn => dn.toLowerCase().replace(/,\s+/g, ",");

export function nameResolver(people, fields) {
  const names = new Map(people.filter(p => p.dn).map(p => [key(p.dn), displayName(p, fields)]));
  return dn => names.get(key(dn));
}
