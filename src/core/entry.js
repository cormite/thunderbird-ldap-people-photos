/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Turns a raw LDAP entry, { attributes: { name: [base64] } }, into a Person:
//   { dn, uid, fields: { lowercaseName: [text] }, binaries: { lowercaseName: [bytes] },
//     names: { lowercaseName: nameAsTheDirectorySpellsIt },
//     photo: { mime, bytes } | null, photoIssue: null | "missing" | "not-image" }
// The photo comes from the picture attributes, tried in order (the first JPEG or PNG wins);
// those attributes never appear in fields or binaries.
import { fromBase64, sniffImage, asText } from "./values.js";
import { attributeKey } from "./names.js";

const ALWAYS_BINARY = new Set(["objectguid", "objectsid"]);

function hex(bytes) {
  return [...bytes].map(b => b.toString(16).padStart(2, "0")).join("");
}

// AD stores objectGUID with the first three groups little-endian.
function guidString(bytes) {
  if (bytes.length !== 16) return null;
  const le = (from, to) => hex(bytes.slice(from, to).reverse());
  return `${le(0, 4)}-${le(4, 6)}-${le(6, 8)}-${hex(bytes.slice(8, 10))}-${hex(bytes.slice(10, 16))}`;
}

function pickPhoto(candidates) {
  const values = candidates.flat();
  if (!values.length) return { photo: null, photoIssue: "missing" };
  for (const bytes of values) {
    const mime = sniffImage(bytes);
    if (mime) return { photo: { mime, bytes }, photoIssue: null };
  }
  return { photo: null, photoIssue: "not-image" };
}

// Thunderbird 161 hides the entry DN, so it is requested as an attribute:
// distinguishedName on Active Directory, entryDN on OpenLDAP.
const DN_ATTRIBUTES = ["distinguishedname", "entrydn"];

function takeDn(fields) {
  const dn = DN_ATTRIBUTES.map(a => fields[a]?.[0]).find(Boolean) ?? "";
  for (const a of DN_ATTRIBUTES) delete fields[a];
  return dn;
}

function split(attributes) {
  const fields = {};
  const binaries = {};
  const names = {};
  for (const [name, values] of Object.entries(attributes)) {
    const key = attributeKey(name);
    names[key] = name;
    const bytes = values.map(fromBase64);
    const texts = ALWAYS_BINARY.has(key) ? [null] : bytes.map(asText);
    if (texts.includes(null)) binaries[key] = bytes;
    else fields[key] = texts;
  }
  return { fields, binaries, names };
}

// photoAttributes: names tried in order; a single name is accepted too.
// Removes the picture attributes from fields and binaries and returns the picture.
function takePhoto(fields, binaries, photoAttributes) {
  const keys = [photoAttributes].flat().filter(Boolean).map(attributeKey);
  const valuesOf = key => binaries[key] ?? fields[key]?.map(t => new TextEncoder().encode(t)) ?? [];
  const result = keys.length ? pickPhoto(keys.map(valuesOf)) : { photo: null, photoIssue: null };
  for (const key of keys) {
    delete binaries[key];
    delete fields[key];
  }
  return result;
}

export function decodeEntry(raw, photoAttributes = ["jpegPhoto"]) {
  const { fields, binaries, names } = split(raw.attributes);
  const { photo, photoIssue } = takePhoto(fields, binaries, photoAttributes);
  const guid = binaries.objectguid?.[0];
  delete binaries.objectguid;
  const uid = (guid && guidString(guid)) || fields.entryuuid?.[0] || null;
  delete fields.entryuuid;
  return { dn: takeDn(fields), uid, fields, binaries, names, photo, photoIssue };
}

// A person can be matched with an earlier copy only through a non-empty uid.
export const hasStableId = person => typeof person.uid === "string" && person.uid !== "";
