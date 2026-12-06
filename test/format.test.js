/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readableValue, readableValues } from "../src/core/format.js";

test("Windows timestamps become dates", () => {
  assert.equal(readableValue("lastlogon", "134408700716619215"), "2026-12-04");
  assert.equal(readableValue("pwdlastset", "116444736000000000"), "1970-01-01");
});

test("'never' timestamps are dropped", () => {
  assert.equal(readableValue("lockouttime", "0"), null);
  assert.equal(readableValue("accountexpires", "9223372036854775807"), null);
  assert.deepEqual(readableValues("accountexpires", ["0", "9223372036854775807"]), []);
});

test("a timestamp attribute holding something else is kept as it is", () => {
  assert.equal(readableValue("lastlogon", "yesterday"), "yesterday");
});

test("LDAP generalized times become dates, with or without seconds and fractions", () => {
  assert.equal(readableValue("whencreated", "20240115083000.0Z"), "2024-01-15");
  assert.equal(readableValue("createtimestamp", "202401150830Z"), "2024-01-15");
  assert.equal(readableValue("x", "20240115083000,5Z"), "2024-01-15");
});

test("DNs become their first name, escaped commas included", () => {
  assert.equal(readableValue("manager", "CN=Rossi\\, Anna,OU=Users,DC=x"), "Rossi, Anna");
  assert.equal(readableValue("memberof", "cn=vpn,ou=g,dc=x"), "vpn");
});

test("plain text, a single RDN, numbers and e-mails are left alone", () => {
  for (const v of ["Director", "CN=only", "513", "a=b c", "anna@x.org", "Head, Data"]) {
    assert.equal(readableValue("description", v), v);
  }
});
