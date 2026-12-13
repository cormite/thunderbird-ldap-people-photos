/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// What a contact card shows and where each value comes from.
//
// A *mapping* is one row: { attribute, field, label }. `attribute` is the directory
// attribute read; `field` is a key of FIELDS, the place on Thunderbird's contact card;
// `label` is used only by the field "labelled": a row Thunderbird has no field for,
// shown on the card with that label ("Manager", "Employee ID").
// Only mapped attributes are requested from the directory, so the mapping is also
// the complete list of what the add-on reads.
import { parseAttributeName, attributeKey } from "./names.js";

// Order = order in the field menu. `many`: several attributes may fill it.
export const FIELDS = [
  { key: "displayName", label: "Display name" },
  { key: "firstName", label: "First name" },
  { key: "lastName", label: "Last name" },
  { key: "nickname", label: "Nickname" },
  { key: "emailWork", label: "E-mail (work)", many: true },
  { key: "emailOther", label: "E-mail (other)", many: true },
  { key: "phoneWork", label: "Phone (work)", many: true },
  { key: "phoneMobile", label: "Phone (mobile)", many: true },
  { key: "phoneHome", label: "Phone (home)", many: true },
  { key: "phoneFax", label: "Fax", many: true },
  { key: "phonePager", label: "Pager", many: true },
  { key: "jobTitle", label: "Job title" },
  { key: "role", label: "Role" },
  { key: "organisation", label: "Organisation" },
  { key: "department", label: "Department" },
  { key: "office", label: "Office (room or building)" },
  { key: "street", label: "Street" },
  { key: "city", label: "City" },
  { key: "region", label: "State or province" },
  { key: "postcode", label: "Postal code" },
  { key: "country", label: "Country" },
  { key: "webPage", label: "Web page", many: true },
  { key: "notes", label: "Notes", many: true },
  { key: "labelled", label: "Own row, with this label:", many: true },
];
const BY_KEY = new Map(FIELDS.map(f => [f.key, f]));
export const fieldLabel = key => BY_KEY.get(key)?.label ?? key;

const row = (attribute, field, label = "") => ({ attribute, field, label });

// Starting points; the user or the administrator changes them freely.
export const PRESETS = {
  activeDirectory: {
    label: "Active Directory",
    photoAttributes: ["thumbnailPhoto", "jpegPhoto"],
    fields: [
      row("displayName", "displayName"), row("givenName", "firstName"), row("sn", "lastName"),
      row("mail", "emailWork"), row("telephoneNumber", "phoneWork"), row("ipPhone", "phoneWork"),
      row("mobile", "phoneMobile"), row("homePhone", "phoneHome"), row("facsimileTelephoneNumber", "phoneFax"),
      row("pager", "phonePager"), row("title", "jobTitle"), row("company", "organisation"),
      row("department", "department"), row("physicalDeliveryOfficeName", "office"),
      row("streetAddress", "street"), row("l", "city"), row("st", "region"), row("postalCode", "postcode"),
      row("co", "country"), row("wWWHomePage", "webPage"), row("description", "notes"),
      row("manager", "labelled", "Manager"),
    ],
  },
  inetOrgPerson: {
    label: "Standard LDAP (inetOrgPerson, OpenLDAP and others)",
    photoAttributes: ["jpegPhoto"],
    fields: [
      row("displayName", "displayName"), row("givenName", "firstName"), row("sn", "lastName"),
      row("mail", "emailWork"), row("telephoneNumber", "phoneWork"), row("mobile", "phoneMobile"),
      row("homePhone", "phoneHome"), row("facsimileTelephoneNumber", "phoneFax"), row("pager", "phonePager"),
      row("title", "jobTitle"), row("o", "organisation"), row("ou", "department"),
      row("roomNumber", "office"), row("street", "street"), row("l", "city"), row("st", "region"),
      row("postalCode", "postcode"), row("description", "notes"), row("manager", "labelled", "Manager"),
    ],
  },
};
export const DEFAULT_PRESET = "activeDirectory";

const MAX_LABEL = 60;

// Only own rows carry a label; it is required there.
function parseLabel(input, where) {
  if (input.field !== "labelled") return "";
  const label = String(input.label ?? "").replace(/\s+/g, " ").trim();
  if (!label) throw new Error(`${where}: give the row a label, for example "Manager".`);
  if (label.length > MAX_LABEL) throw new Error(`${where}: keep the label under ${MAX_LABEL} characters.`);
  return label;
}

function parseRow(input, i) {
  const where = `Card row ${i + 1}`;
  const field = String(input?.field ?? "");
  if (!BY_KEY.has(field)) throw new Error(`${where}: "${field}" is not a contact field.`);
  const raw = String(input.attribute ?? "").trim();
  if (!raw) throw new Error(`${where}: enter the directory attribute it shows.`);
  return row(parseAttributeName(raw), field, parseLabel(input, where));
}

// Rows the user cannot see the difference between are kept once.
export function parseFields(input) {
  const rows = (input ?? []).map(parseRow);
  const key = r => `${attributeKey(r.attribute)}|${r.field}|${r.label}`;
  return rows.filter((r, i) => rows.findIndex(o => key(o) === key(r)) === i);
}

export const presetFields = name => (PRESETS[name] ?? PRESETS[DEFAULT_PRESET]).fields.map(r => ({ ...r }));

export const mappedAttributes = fields => fields.map(r => r.attribute);

// The label a row shows on the card.
export const rowLabel = r => (r.field === "labelled" ? r.label : fieldLabel(r.field));
