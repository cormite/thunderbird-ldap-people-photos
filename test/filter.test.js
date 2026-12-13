/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { escapeFilterValue, buildPeopleFilter, parseFilter } from "../src/core/filter.js";

test("escapes every RFC 4515 special character", () => {
  assert.equal(escapeFilterValue("a*b(c)\\d\0"), "a\\2ab\\28c\\29\\5cd\\00");
});

test("injection attempt stays a literal value", () => {
  const f = buildPeopleFilter("x)(objectClass=*", "");
  assert.ok(!f.includes("(objectClass=*"));
  assert.ok(f.includes("x\\29\\28objectClass=\\2a"));
});

test("combines scope filter with name, mail and account lookups", () => {
  assert.equal(
    buildPeopleFilter("  Rossi ", "(objectClass=user)"),
    "(&(objectClass=user)(|(displayName=*Rossi*)(cn=*Rossi*)(sn=Rossi*)(givenName=Rossi*)(mail=Rossi*)(sAMAccountName=Rossi*)))"
  );
});

test("wraps a scope filter given without parentheses", () => {
  assert.match(buildPeopleFilter("Rossi", "objectClass=user"), /^\(&\(objectClass=user\)\(\|/);
});

test("without scope filter returns only the lookup clause", () => {
  assert.match(buildPeopleFilter("Rossi", ""), /^\(\|\(displayName=\*Rossi\*\)/);
});

test("refuses queries under two characters to protect the directory", () => {
  assert.throws(() => buildPeopleFilter(" a ", ""), /at least 2/);
  assert.throws(() => buildPeopleFilter("", ""), /at least 2/);
});

test("two characters are enough", () => {
  assert.match(buildPeopleFilter("Li", ""), /displayName=\*Li\*/);
});

test("DN lookups ask both distinguishedName and entryDN, values escaped", async () => {
  const { dnFilter } = await import("../src/core/filter.js");
  assert.equal(dnFilter(["CN=A (x),DC=y", "CN=B,DC=y"]),
    "(|(distinguishedName=CN=A \\28x\\29,DC=y)(entryDN=CN=A \\28x\\29,DC=y)(distinguishedName=CN=B,DC=y)(entryDN=CN=B,DC=y))");
});

test("an e-mail address is looked up only in the e-mail attributes", () => {
  assert.equal(buildPeopleFilter(" Anna.Rossi@example.org ", ""),
    "(|(mail=Anna.Rossi@example.org*)(userPrincipalName=Anna.Rossi@example.org*))");
});

test("parseFilter accepts the filters administrators use and names where a bad one breaks", () => {
  assert.equal(parseFilter("(userAccountControl:1.2.840.113556.1.4.803:=2)"), "(userAccountControl:1.2.840.113556.1.4.803:=2)");
  assert.equal(parseFilter("(&(objectCategory=person)(objectClass=user)(!(userAccountControl:1.2.840.113556.1.4.803:=2)))").length > 0, true);
  assert.equal(parseFilter("(|(a=b)(c>=5)(d~=x)(e=))"), "(|(a=b)(c>=5)(d~=x)(e=))");
  assert.throws(() => parseFilter("(a=b))"), /end of the filter at character 6/);
});

test("old-style escapes become hex escapes; an extensible match may name only its rule", async () => {
  const { parseFilter } = await import("../src/core/filter.js");
  assert.equal(parseFilter("(cn=a\\*b)"), "(cn=a\\2ab)");
  assert.equal(parseFilter("(cn=a\\(b\\))"), "(cn=a\\28b\\29)");
  assert.equal(parseFilter("(cn=a\\\\5c)"), "(cn=a\\5c5c)", "an escaped backslash, then the text 5c");
  assert.equal(parseFilter("(cn=\\2a)"), "(cn=\\2a)", "hex escapes stay");
  assert.equal(parseFilter("(:dn:2.5.13.5:=x)"), "(:dn:2.5.13.5:=x)");
  assert.throws(() => parseFilter("(:2.5.13.5=x)"), /Expected attribute/);
});
