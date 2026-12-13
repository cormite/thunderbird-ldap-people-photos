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

// A filter typed in the settings, checked against RFC 4515 and returned in
// parentheses: "objectClass=person" becomes "(objectClass=person)". Throws with the
// place it went wrong. Extensible matches such as Active Directory's
// (userAccountControl:1.2.840.113556.1.4.803:=2) are filters too. What Thunderbird's
// LDAP library (OpenLDAP's) also took, and 1.0.1 therefore saved, still passes:
// spaces between the parts (dropped) and the old \( \) \* \\ escapes.
const VALUE_CHAR = String.raw`(?:[^()\\\0]|\\[0-9A-Fa-f]{2}|\\[()*\\])`;
const ITEM = new RegExp(String.raw`^([A-Za-z0-9][A-Za-z0-9.;-]*(?::dn)?(?::[A-Za-z0-9.-]+)?)(=|~=|>=|<=|:=)(${VALUE_CHAR}*)$`);

export function parseFilter(text) {
  const compact = text.trim().replace(/\)\s+(?=[()])|([&|!])\s+(?=\()/g, (m, op) => (op ?? ")"));
  const source = compact.startsWith("(") ? compact : `(${compact})`;
  let at = 0;
  const fail = what => { throw new Error(`${what} at character ${at + 1}.`); };
  const filter = () => {
    if (source[at] !== "(") fail("Expected (");
    at += 1;
    const op = source[at];
    if (op === "&" || op === "|" || op === "!") {
      at += 1;
      let parts = 0;
      while (source[at] === "(") { filter(); parts += 1; }
      if (parts === 0 || (op === "!" && parts !== 1)) fail(op === "!" ? "! takes exactly one filter" : `${op} takes at least one filter`);
    } else {
      const end = itemEnd(source, at);
      if (!ITEM.test(source.slice(at, end))) fail("Expected attribute, operator and value");
      at = end;
    }
    if (source[at] !== ")") fail("Expected )");
    at += 1;
  };
  filter();
  if (at !== source.length) fail("Expected the end of the filter");
  return source;
}

// The end of an item: the next parenthesis that is not escaped with a backslash.
function itemEnd(source, from) {
  for (let i = from; i < source.length; i += 1) {
    if (source[i] === "\\") i += 1;
    else if (source[i] === "(" || source[i] === ")") return i;
  }
  return source.length;
}
