/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Person + mapping rows -> vCard 4.0 text for messenger.addressBooks.contacts.create/update.
// The photo is not embedded; it is attached with addressBooks.contacts.setPhoto.
//
// Rows on Thunderbird's own fields become the standard vCard properties it shows.
// Rows with their own label become X-LDAP-FIELD;X-LABEL="Manager":value. The Experiment
// edition shows them on the card; Thunderbird otherwise and other apps ignore them, so
// labelledInNotes also lists them in the notes (always on in the standard edition).
import { firstRdnValue } from "./dn.js";
import { readableValues } from "./format.js";
import { rowLabel } from "./fields.js";
import { attributeKey } from "./names.js";

export const LABELLED = "X-LDAP-FIELD";

// Any line break in a value, a lone \r included, is escaped: directory data must not be
// able to start a line of its own, such as a forged X-LDAP-PEOPLE mark.
const escape = s => s.replace(/[\\,;]/g, c => "\\" + c).replace(/\r\n|\r|\n/g, "\\n");
const structured = parts => parts.map(p => escape(p ?? "")).join(";");
// RFC 6868: a parameter value may hold any character once ^, " and line breaks are encoded.
const paramValue = s => `"${s.replace(/\^/g, "^^").replace(/"/g, "^'").replace(/\r\n|\r|\n/g, "^n")}"`;

const TYPED = {
  emailWork: ["EMAIL;TYPE=work"], emailOther: ["EMAIL"],
  phoneWork: ["TEL;TYPE=work;VALUE=TEXT"], phoneMobile: ["TEL;TYPE=cell;VALUE=TEXT"],
  phoneHome: ["TEL;TYPE=home;VALUE=TEXT"], phoneFax: ["TEL;TYPE=fax;VALUE=TEXT"],
  phonePager: ["TEL;TYPE=pager;VALUE=TEXT"], webPage: ["URL"],
};
const TEXT = { nickname: "NICKNAME", jobTitle: "TITLE", role: "ROLE" };
const ADDRESS = ["office", "street", "city", "region", "postcode", "country"];

// Values of one row for this person, made readable; resolve(dn) names a referenced person.
// Directories may answer under another name for the same attribute ("street" is the
// standard name, "streetAddress" Active Directory's).
const ALIASES = { streetaddress: "street", street: "streetaddress" };

function valuesOf(person, row, resolve) {
  const name = attributeKey(row.attribute);
  const raw = person.fields[name] ?? person.fields[ALIASES[name]] ?? [];
  return readableValues(name, raw, resolve);
}

// field -> [values], in mapping order, rows without values left out.
function collect(person, fields, resolve) {
  const byField = new Map();
  const labelled = [];
  for (const row of fields) {
    const values = valuesOf(person, row, resolve);
    if (!values.length) continue;
    if (row.field === "labelled") labelled.push([row.label, values]);
    else byField.set(row.field, [...(byField.get(row.field) ?? []), ...values]);
  }
  return { one: f => byField.get(f)?.[0], all: f => byField.get(f) ?? [], labelled };
}

export function displayName(person, fields = [], resolve) {
  const { one } = collect(person, fields, resolve);
  const f = person.fields;
  const given = [one("firstName") ?? f.givenname?.[0], one("lastName") ?? f.sn?.[0]].filter(Boolean).join(" ");
  return one("displayName") ?? f.displayname?.[0] ?? (given || firstRdnValue(person.dn) || "(no name)");
}

function properties(person, fields, resolve, labelledInNotes) {
  const { one, all, labelled } = collect(person, fields, resolve);
  const typed = Object.entries(TYPED).flatMap(([field, [prop]]) => all(field).map(v => [prop, escape(v)]));
  const text = Object.entries(TEXT).map(([field, prop]) => [prop, one(field) && escape(one(field))]);
  const adr = ADDRESS.map(one);
  const notes = [...all("notes"), ...(labelledInNotes ? labelled.map(([l, v]) => `${l}: ${v.join(", ")}`) : [])];
  return [
    ["UID", person.uid && escape(person.uid)],
    ["FN", escape(displayName(person, fields, resolve))],
    ["N", (one("lastName") || one("firstName")) && structured([one("lastName"), one("firstName"), "", "", ""])],
    ...typed,
    ...text,
    ["ORG", (one("organisation") || one("department")) && structured([one("organisation"), one("department")])],
    ["ADR;TYPE=work", adr.some(Boolean) && structured(["", ...adr])],
    ...labelled.map(([label, values]) => [`${LABELLED};X-LABEL=${paramValue(label)}`, escape(values.join(", "))]),
    ["NOTE", notes.length && escape(notes.join("\n"))],
  ];
}

// extra: [property, value] pairs written after the card's own, such as the sync mark.
export function personToVCard(person, { fields = [], resolve, labelledInNotes = false } = {}, extra = []) {
  const body = [...properties(person, fields, resolve, labelledInNotes), ...extra]
    .filter(([, value]) => value).map(([prop, value]) => `${prop}:${value}`);
  return ["BEGIN:VCARD", "VERSION:4.0", ...body, "END:VCARD", ""].join("\r\n");
}

// [label, text] rows as the card will show them, for the preview in the settings.
export function cardRows(person, fields, resolve) {
  return fields.map(row => [rowLabel(row), valuesOf(person, row, resolve).join(", ")]).filter(([, v]) => v);
}
