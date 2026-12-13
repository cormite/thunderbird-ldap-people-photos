/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Turns a raw LDAP entry, { attributes: { name: [base64] } }, into a Person:
//   { dn, uid, fields: { lowercaseName: [text] }, binaries: { lowercaseName: [bytes] },
//     names: { lowercaseName: nameAsTheDirectorySpellsIt },
//     photo: { mime, bytes } | null, photoIssue: null | PHOTO_ISSUE value }
// The photo comes from the picture attributes, tried in order (the first JPEG or PNG wins);
// those attributes never appear in fields or binaries.
import { fromBase64, sniffImage, asText } from "./values.js";
import { attributeKey } from "./names.js";

export const PHOTO_ISSUE = Object.freeze({ MISSING: "missing", NOT_IMAGE: "not-image", TOO_LARGE: "too-large" });
// Larger pictures are left out: Thunderbird keeps each one as a file in the profile,
// and a directory picture is a portrait, not a photograph to print (AD allows 100 KB).
// 640 KiB is 874 KB in base64, so an entry with its picture still fits the helper's
// messages to Thunderbird (1 MiB at most) with room for the other attributes; both
// editions then keep the same pictures.
export const MAX_PHOTO_BYTES = 640 * 1024;

const ALWAYS_BINARY = new Set(["objectguid", "objectsid"]);
// Thunderbird 161 hides the entry DN, so it is requested as an attribute:
// distinguishedName on Active Directory, entryDN on OpenLDAP.
const DN_ATTRIBUTES = ["distinguishedname", "entrydn"];
const ID_ATTRIBUTES = ["objectguid", "entryuuid"];

function hex(bytes) {
  return [...bytes].map(b => b.toString(16).padStart(2, "0")).join("");
}

// AD stores objectGUID with the first three groups little-endian.
function guidString(bytes) {
  if (bytes?.length !== 16) return null;
  const le = (from, to) => hex(bytes.slice(from, to).reverse());
  return `${le(0, 4)}-${le(4, 6)}-${le(6, 8)}-${hex(bytes.slice(8, 10))}-${hex(bytes.slice(10, 16))}`;
}

// values: the byte values of the picture attributes, in the order they are tried.
function pickPhoto(values) {
  if (!values.length) return { photo: null, photoIssue: PHOTO_ISSUE.MISSING };
  const images = values.map(bytes => ({ mime: sniffImage(bytes), bytes })).filter(v => v.mime);
  const fitting = images.find(v => v.bytes.length <= MAX_PHOTO_BYTES);
  if (fitting) return { photo: fitting, photoIssue: null };
  return { photo: null, photoIssue: images.length ? PHOTO_ISSUE.TOO_LARGE : PHOTO_ISSUE.NOT_IMAGE };
}

// [{ key, bytes }] -> text attributes in fields, the others in binaries.
function classify(attributes) {
  const fields = {};
  const binaries = {};
  for (const { key, bytes } of attributes) {
    const texts = ALWAYS_BINARY.has(key) ? [null] : bytes.map(asText);
    if (texts.includes(null)) binaries[key] = bytes;
    else fields[key] = texts;
  }
  return { fields, binaries };
}

const firstText = (byKey, keys) => keys.map(k => byKey.get(k)?.bytes[0]).filter(Boolean).map(asText).find(Boolean) ?? null;

// photoAttributes: the picture attributes, tried in order (the first JPEG or PNG wins);
// they, the DN and the id never appear in fields or binaries. raw is left unchanged.
export function decodeEntry(raw, photoAttributes = ["jpegPhoto"]) {
  const attributes = Object.entries(raw.attributes).map(([name, values]) => ({ name, key: attributeKey(name), bytes: values.map(fromBase64) }));
  const byKey = new Map(attributes.map(a => [a.key, a]));
  const photoKeys = photoAttributes.map(attributeKey);
  const taken = new Set([...photoKeys, ...DN_ATTRIBUTES, ...ID_ATTRIBUTES]);
  const { fields, binaries } = classify(attributes.filter(a => !taken.has(a.key)));
  const { photo, photoIssue } = photoKeys.length ? pickPhoto(photoKeys.flatMap(k => byKey.get(k)?.bytes ?? [])) : { photo: null, photoIssue: null };
  return {
    dn: firstText(byKey, DN_ATTRIBUTES) ?? "",
    uid: guidString(byKey.get("objectguid")?.bytes[0]) ?? firstText(byKey, ["entryuuid"]),
    fields, binaries,
    names: Object.fromEntries(attributes.map(a => [a.key, a.name])),
    photo, photoIssue,
  };
}

// A person can be matched with an earlier copy only through a non-empty uid.
export const hasStableId = person => typeof person.uid === "string" && person.uid !== "";
