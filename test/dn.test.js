/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { firstRdnValue } from "../src/core/dn.js";

test("reads the first RDN value and unescapes it", () => {
  assert.equal(firstRdnValue("CN=Rossi\\, Anna,OU=x,DC=y"), "Rossi, Anna");
});

test("a single-RDN DN is read to its end", () => {
  assert.equal(firstRdnValue("CN=Solo"), "Solo");
});

test("stops at a multi-valued RDN separator", () => {
  assert.equal(firstRdnValue("CN=A+UID=b,DC=y"), "A");
});

test("a string without '=' has no value", () => {
  assert.equal(firstRdnValue("not a dn"), "");
});

test("a dangling escape at the end is dropped", () => {
  assert.equal(firstRdnValue("CN=ab\\"), "ab");
});
