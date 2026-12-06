/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { FIELDS, PRESETS, parseFields, presetFields, fieldLabel, rowLabel, mappedAttributes } from "../src/core/fields.js";

test("every field has a plain label; no generic Custom N field is offered", () => {
  for (const f of FIELDS) assert.ok(f.label && !/custom/i.test(f.label), f.key);
  assert.equal(fieldLabel("phoneMobile"), "Phone (mobile)");
  assert.equal(fieldLabel("unknown"), "unknown");
});

test("presets only use fields that exist", () => {
  const keys = new Set(FIELDS.map(f => f.key));
  for (const p of Object.values(PRESETS)) for (const r of p.fields) assert.ok(keys.has(r.field), r.field);
});

test("presets are copies: changing one does not change the next", () => {
  presetFields("activeDirectory")[0].attribute = "changed";
  assert.equal(presetFields("activeDirectory")[0].attribute, "displayName");
  assert.deepEqual(presetFields("nope"), presetFields("activeDirectory"));
});

test("rows are checked: known field, attribute name, label for own rows", () => {
  assert.throws(() => parseFields([{ attribute: "mail", field: "custom1" }]), /Card row 1: "custom1" is not a contact field/);
  assert.throws(() => parseFields([{ attribute: "", field: "emailWork" }]), /Card row 1: enter the directory attribute/);
  assert.throws(() => parseFields([{ attribute: "a,b", field: "emailWork" }]), /not an LDAP attribute name/);
  assert.throws(() => parseFields([{ attribute: "manager", field: "labelled", label: "  " }]), /give the row a label/);
  assert.throws(() => parseFields([{ attribute: "manager", field: "labelled", label: "x".repeat(61) }]), /under 60/);
  assert.throws(() => parseFields([null]), /not a contact field/);
});

test("labels are trimmed, only own rows keep one, and identical rows are kept once", () => {
  const rows = parseFields([
    { attribute: " manager ", field: "labelled", label: "  Line\n manager " },
    { attribute: "mail", field: "emailWork", label: "ignored" },
    { attribute: "MAIL", field: "emailWork" },
  ]);
  assert.deepEqual(rows, [{ attribute: "manager", field: "labelled", label: "Line manager" }, { attribute: "mail", field: "emailWork", label: "" }]);
  assert.deepEqual(parseFields(undefined), []);
  assert.deepEqual(mappedAttributes(rows), ["manager", "mail"]);
});

test("a row shows its own label, or its field's label", () => {
  assert.equal(rowLabel({ field: "labelled", label: "Manager" }), "Manager");
  assert.equal(rowLabel({ field: "jobTitle", label: "" }), "Job title");
});

test("a label of exactly 60 characters is accepted", () => {
  assert.equal(parseFields([{ attribute: "m", field: "labelled", label: "x".repeat(60) }])[0].label.length, 60);
});
