/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// LDAP filter construction. Every user-typed value passes through
// escapeFilterValue, so a query can never change the filter's structure.

const LOOKUPS = [
  ["displayName", "contains"],
  ["cn", "contains"],
  ["sn", "prefix"],
  ["givenName", "prefix"],
  ["mail", "prefix"],
  ["sAMAccountName", "prefix"],
];

// An e-mail address can only match these; searching names for it costs the server
// a scan of every entry for nothing.
const MAIL_LOOKUPS = [
  ["mail", "prefix"],
  ["userPrincipalName", "prefix"],
];

export const MIN_QUERY_LENGTH = 2;

export function escapeFilterValue(value) {
  return value.replace(/[*()\\\0]/g, c => "\\" + c.charCodeAt(0).toString(16).padStart(2, "0"));
}

export function buildPeopleFilter(query, scopeFilter) {
  const q = query.trim();
  if (q.length < MIN_QUERY_LENGTH) {
    throw new Error(`Type at least ${MIN_QUERY_LENGTH} characters.`);
  }
  const v = escapeFilterValue(q);
  const lookups = q.includes("@") ? MAIL_LOOKUPS : LOOKUPS;
  const lookup = "(|" + lookups.map(([a, how]) => `(${a}=${how === "contains" ? `*${v}*` : `${v}*`})`).join("") + ")";
  const scope = scopeFilter.trim();
  if (!scope) return lookup;
  return `(&${scope.startsWith("(") ? scope : `(${scope})`}${lookup})`;
}

// Finds entries by DN: Active Directory answers on distinguishedName, OpenLDAP on entryDN;
// each server ignores the attribute it does not know.
export function dnFilter(dns) {
  const parts = dns.map(escapeFilterValue).map(v => `(distinguishedName=${v})(entryDN=${v})`);
  return `(|${parts.join("")})`;
}
