/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { labelOf, labelFor } from "../src/core/labels.js";

test("known attributes get a readable label", () => {
  assert.equal(labelOf("employeetype"), "Employee type");
  assert.equal(labelFor("street", "street"), "Street");
});

test("unknown attributes keep the directory's spelling, or the name when there is no person", () => {
  assert.equal(labelOf("carlicense", { names: { carlicense: "carLicense" } }), "carLicense");
  assert.equal(labelOf("carlicense"), "carlicense");
  assert.equal(labelFor("carlicense", "carLicense"), "carLicense");
});
