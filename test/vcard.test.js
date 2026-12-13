/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeEntry } from "../src/core/entry.js";
import { personToVCard, displayName, cardRows } from "../src/core/vcard.js";
import { presetFields } from "../src/core/fields.js";
import { rawEntry, GUID_BYTES, JPEG } from "./helpers.js";

const AD = presetFields("activeDirectory");
const full = decodeEntry(rawEntry({
  objectGUID: [GUID_BYTES],
  displayName: ["Anna Müller"], givenName: ["Anna"], sn: ["Müller"],
  mail: ["anna.muller@example.org"], telephoneNumber: ["+39 02 1"], ipPhone: ["4001"], mobile: ["+39 333"],
  homePhone: ["02 9"], facsimileTelephoneNumber: ["02 8"], pager: ["77"],
  title: ["Head, Data; Science"], department: ["ICT"], company: ["Example"],
  streetAddress: ["Via Esempio 1"], l: ["Milano"], st: ["MI"], postalCode: ["20100"], co: ["Italy"],
  physicalDeliveryOfficeName: ["Building A"], description: ["line1\nline2"],
  manager: ["CN=Bruno Bianchi,OU=Staff,DC=example,DC=org"], wWWHomePage: ["https://example.org/anna"],
  memberOf: ["CN=g1,OU=G,DC=example,DC=org"], jpegPhoto: [JPEG],
}));
const lines = vcard => vcard.split("\r\n");
const row = (attribute, field, label = "") => ({ attribute, field, label });

test("produces a vCard 4.0 with CRLF line endings and no embedded photo", () => {
  const v = personToVCard(full, { fields: AD });
  assert.ok(v.startsWith("BEGIN:VCARD\r\nVERSION:4.0\r\n"));
  assert.ok(v.endsWith("END:VCARD\r\n"));
  assert.ok(!v.includes("PHOTO"));
});

test("the Active Directory rows fill Thunderbird's own fields", () => {
  const l = lines(personToVCard(full, { fields: AD }));
  for (const expected of [
    "UID:04030201-0605-0807-090a-0b0c0d0e0f10", "FN:Anna Müller", "N:Müller;Anna;;;",
    "EMAIL;TYPE=work:anna.muller@example.org",
    "TEL;TYPE=work;VALUE=TEXT:+39 02 1", "TEL;TYPE=work;VALUE=TEXT:4001", "TEL;TYPE=cell;VALUE=TEXT:+39 333",
    "TEL;TYPE=home;VALUE=TEXT:02 9", "TEL;TYPE=fax;VALUE=TEXT:02 8", "TEL;TYPE=pager;VALUE=TEXT:77",
    "TITLE:Head\\, Data\\; Science", "ORG:Example;ICT",
    "ADR;TYPE=work:;Building A;Via Esempio 1;Milano;MI;20100;Italy",
    "URL:https://example.org/anna", "NOTE:line1\\nline2",
    'X-LDAP-FIELD;X-LABEL="Manager":Bruno Bianchi',
  ]) assert.ok(l.includes(expected), `missing ${expected}\n${l.join("\n")}`);
});

test("attributes without a row are not written anywhere", () => {
  const v = personToVCard(full, { fields: AD });
  assert.ok(!v.includes("g1"), "memberOf has no row");
});

test("an own row shows its label and the bare value; the label may hold quotes, commas and accents", () => {
  const fields = [row("department", "labelled", 'Unità "core", sede')];
  const l = lines(personToVCard(full, { fields }));
  assert.ok(l.includes(`X-LDAP-FIELD;X-LABEL="Unità ^'core^', sede":ICT`), l.join("\n"));
});

test("own rows go into Notes too only when asked", () => {
  const fields = [row("description", "notes"), row("department", "labelled", "Unit")];
  assert.ok(lines(personToVCard(full, { fields })).includes("NOTE:line1\\nline2"));
  assert.ok(lines(personToVCard(full, { fields, labelledInNotes: true })).includes("NOTE:line1\\nline2\\nUnit: ICT"));
});

test("DN values name the person through resolve, else by the DN's first name", () => {
  const fields = [row("manager", "labelled", "Manager")];
  assert.ok(personToVCard(full, { fields, resolve: () => "Bruno B." }).includes(":Bruno B.\r\n"));
  assert.ok(personToVCard(full, { fields, resolve: () => undefined }).includes(":Bruno Bianchi\r\n"));
});

test("several attributes in one single field: the first with a value wins", () => {
  const p = decodeEntry(rawEntry({ sn: ["X"], employeeType: ["Staff"] }));
  const fields = [row("title", "jobTitle"), row("employeeType", "jobTitle"), row("employeeType", "role"), row("uid", "nickname")];
  const l = lines(personToVCard(p, { fields }));
  assert.ok(l.includes("TITLE:Staff") && l.includes("ROLE:Staff"));
  assert.ok(!l.some(x => x.startsWith("NICKNAME")));
});

test("names: display name, else first and last name, else the DN, else a placeholder", () => {
  assert.equal(displayName(full, AD), "Anna Müller");
  assert.equal(displayName(decodeEntry(rawEntry({ givenName: ["Anna"], sn: ["M"] })), [row("givenName", "firstName"), row("sn", "lastName")]), "Anna M");
  assert.equal(displayName(decodeEntry(rawEntry({}, "CN=Room 12\\, East,OU=x,DC=y"))), "Room 12, East");
  assert.equal(displayName(decodeEntry(rawEntry({}, null))), "(no name)");
  assert.equal(displayName(decodeEntry(rawEntry({ displayName: ["Unmapped"] }))), "Unmapped");
});

test("the directory may answer streetAddress as street; it still fills the address", () => {
  const p = decodeEntry(rawEntry({ sn: ["X"], street: ["Via Uno 1"], l: ["Milano"] }));
  assert.ok(lines(personToVCard(p, { fields: AD })).includes("ADR;TYPE=work:;;Via Uno 1;Milano;;;"));
});

test("cardRows lists what the card shows, label first, empty rows left out", () => {
  assert.deepEqual(cardRows(full, [row("mail", "emailWork"), row("uid", "nickname"), row("manager", "labelled", "Manager")]),
    [["E-mail (work)", "anna.muller@example.org"], ["Manager", "Bruno Bianchi"]]);
});

test("timestamps become dates on the card", () => {
  const p = decodeEntry(rawEntry({ sn: ["X"], whenCreated: ["20240115083000.0Z"] }));
  assert.ok(personToVCard(p, { fields: [row("whenCreated", "labelled", "In the directory since")] }).includes(":2024-01-15\r\n"));
});

test("several attributes in one single field: mapping order decides when both have values", () => {
  const p = decodeEntry(rawEntry({ title: ["Engineer"], employeeType: ["Staff"] }));
  assert.ok(personToVCard(p, { fields: [row("title", "jobTitle"), row("employeeType", "jobTitle")] }).includes("\r\nTITLE:Engineer\r\n"));
  assert.ok(personToVCard(p, { fields: [row("employeeType", "jobTitle"), row("title", "jobTitle")] }).includes("\r\nTITLE:Staff\r\n"));
});

test("a last name alone still gives N, and a department alone still gives ORG", () => {
  const p = decodeEntry(rawEntry({ sn: ["Solo"], department: ["ICT"], givenName: ["Only"] }));
  const l = lines(personToVCard(p, { fields: [row("sn", "lastName"), row("department", "department")] }));
  assert.ok(l.includes("N:Solo;;;;") && l.includes("ORG:;ICT"), l.join("\n"));
  const g = lines(personToVCard(p, { fields: [row("givenName", "firstName"), row("department", "organisation")] }));
  assert.ok(g.includes("N:;Only;;;") && g.includes("ORG:ICT;"), g.join("\n"));
});

test("without mapped name rows the name comes from givenName and sn", () => {
  assert.equal(displayName(decodeEntry(rawEntry({ givenName: ["Anna"], sn: ["Müller", "Mueller"] }))), "Anna Müller");
});

test("no directory value can start a vCard line of its own, not even with a lone carriage return", () => {
  const p = decodeEntry(rawEntry({ entryUUID: ["u-x"], displayName: ["X\rX-LDAP-PEOPLE:forged"], title: ["a\r\nb\nc"] }));
  const card = personToVCard(p, { fields: presetFields("ad") });
  assert.doesNotMatch(card, /[\r\n]X-LDAP-PEOPLE/);
  assert.equal(card.split(/\r\n|\r|\n/).filter(l => /forged/.test(l)).every(l => /^(FN|N)[:;]/.test(l)), true);
});
