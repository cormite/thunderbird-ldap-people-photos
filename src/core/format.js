/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Makes directory values readable on a contact card: DNs become their first name
// ("CN=Anna Rossi,OU=x" -> "Anna Rossi"), Windows timestamps and LDAP times become
// dates (YYYY-MM-DD), and "never" timestamps are dropped. Everything else is kept.
import { firstRdnValue } from "./dn.js";

// Active Directory stores these as 100-ns ticks since 1601-01-01 (FILETIME).
const FILETIME = new Set(["lastlogon", "lastlogontimestamp", "pwdlastset", "accountexpires",
  "lockouttime", "badpasswordtime"]);
const NEVER = new Set(["0", "9223372036854775807"]);
const EPOCH_GAP_MS = 11644473600000n; // 1601-01-01 to 1970-01-01
const GENERALIZED_TIME = /^(\d{4})(\d{2})(\d{2})\d{4,6}(?:[.,]\d+)?Z$/;
const DN = /^[A-Za-z][A-Za-z0-9-]*=(?:\\.|[^,\\])+,\s*[A-Za-z][A-Za-z0-9-]*=/;

export const isDn = value => DN.test(value);

const isoDate = ms => new Date(ms).toISOString().slice(0, 10);

function fileTime(value) {
  if (NEVER.has(value)) return null;
  return /^\d+$/.test(value) ? isoDate(Number(BigInt(value) / 10000n - EPOCH_GAP_MS)) : value;
}

// name: attribute name in lower case. Returns null for a value not worth showing.
// resolve(dn), when given, names the person a DN points to (their display name).
export function readableValue(name, value, resolve) {
  if (FILETIME.has(name)) return fileTime(value);
  const time = GENERALIZED_TIME.exec(value);
  if (time) return `${time[1]}-${time[2]}-${time[3]}`;
  return DN.test(value) ? (resolve?.(value) || firstRdnValue(value)) : value;
}

export const readableValues = (name, values, resolve) => values.map(v => readableValue(name, v, resolve)).filter(Boolean);
