/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeEntry, PHOTO_ISSUE, MAX_PHOTO_BYTES } from "../src/core/entry.js";
import { rawEntry, JPEG, PNG, GUID_BYTES } from "./helpers.js";

test("decodes UTF-8 text attributes, keyed in lower case", () => {
  const p = decodeEntry(rawEntry({ sn: ["Müller"], givenName: ["Anna"], telephoneNumber: ["+39 1", "+39 2"] }));
  assert.deepEqual(p.fields, { sn: ["Müller"], givenname: ["Anna"], telephonenumber: ["+39 1", "+39 2"] });
  assert.equal(p.dn, "CN=Anna Müller,OU=Staff,DC=example,DC=org");
});

test("takes the photo from jpegPhoto and keeps the bytes", () => {
  const p = decodeEntry(rawEntry({ jpegPhoto: [JPEG] }));
  assert.equal(p.photo.mime, "image/jpeg");
  assert.deepEqual([...p.photo.bytes], JPEG);
  assert.equal(p.fields.jpegphoto, undefined);
  assert.equal(p.photoIssue, null);
});

test("the photo comes only from the chosen attribute", () => {
  const p = decodeEntry(rawEntry({ thumbnailPhoto: [PNG], jpegPhoto: [JPEG] }), ["thumbnailPhoto"]);
  assert.equal(p.photo.mime, "image/png");
  assert.equal(p.binaries.thumbnailphoto, undefined);
});

test("no silent fallback: an empty chosen attribute means no photo, reported as missing", () => {
  const p = decodeEntry(rawEntry({ thumbnailPhoto: [PNG] }), ["jpegPhoto"]);
  assert.equal(p.photo, null);
  assert.equal(p.photoIssue, PHOTO_ISSUE.MISSING);
});

test("a chosen attribute holding something that is not JPEG/PNG is reported as such", () => {
  const p = decodeEntry(rawEntry({ jpegPhoto: [[1, 2, 3]] }), ["jpegPhoto"]);
  assert.equal(p.photoIssue, "not-image");
});

test("no photo attribute chosen: no photo and no issue", () => {
  const p = decodeEntry(rawEntry({ jpegPhoto: [JPEG] }), []);
  assert.equal(p.photo, null);
  assert.equal(p.photoIssue, null);
});

test("non-text values go to binaries, never shown as garbled text", () => {
  const p = decodeEntry(rawEntry({ objectSid: [[1, 5, 0, 0, 0xff, 0xfe]], userCertificate: [[0x30, 0x82, 0x01]], note: ["ok\ttab"] }));
  assert.equal(p.fields.objectsid, undefined);
  assert.equal(p.binaries.objectsid[0].length, 6);
  assert.equal(p.binaries.usercertificate[0].length, 3);
  assert.deepEqual(p.fields.note, ["ok\ttab"]);
});

test("skips photo values that are not images and uses the first real one", () => {
  const p = decodeEntry(rawEntry({ jpegPhoto: [[1, 2, 3], JPEG] }));
  assert.deepEqual([...p.photo.bytes], JPEG);
});

test("no image at all gives photo null", () => {
  assert.equal(decodeEntry(rawEntry({ jpegPhoto: [[1, 2, 3]] })).photo, null);
  assert.equal(decodeEntry(rawEntry({ sn: ["X"] })).photo, null);
  assert.equal(decodeEntry(rawEntry({ sn: ["X"] })).photoIssue, PHOTO_ISSUE.MISSING);
});

test("objectGUID becomes the little-endian GUID string used as contact UID", () => {
  const p = decodeEntry(rawEntry({ objectGUID: [GUID_BYTES] }));
  assert.equal(p.uid, "04030201-0605-0807-090a-0b0c0d0e0f10");
  assert.equal(p.fields.objectguid, undefined);
});

test("entryUUID is the UID for non-AD directories", () => {
  const p = decodeEntry(rawEntry({ entryUUID: ["6f1c3f5e-2b0a-4c1e-9d55-0f7e1a2b3c4d"] }));
  assert.equal(p.uid, "6f1c3f5e-2b0a-4c1e-9d55-0f7e1a2b3c4d");
});

test("uid is null when the directory gives no stable identifier", () => {
  assert.equal(decodeEntry(rawEntry({ sn: ["X"] })).uid, null);
});

test("a malformed objectGUID is not used as UID", () => {
  assert.equal(decodeEntry(rawEntry({ objectGUID: [[1, 2, 3]] })).uid, null);
});

test("DN comes from entryDN on OpenLDAP and is not left in fields", () => {
  const p = decodeEntry(rawEntry({ entryDN: ["cn=x,dc=y"] }, ""));
  assert.equal(p.dn, "cn=x,dc=y");
  assert.equal(p.fields.entrydn, undefined);
  assert.equal(p.fields.distinguishedname, undefined);
});

test("DN is empty when the directory returns neither attribute", () => {
  assert.equal(decodeEntry(rawEntry({ sn: ["X"] }, "")).dn, "");
});

test("picture attributes are tried in order: the first JPEG or PNG wins", async () => {
  const { PNG } = await import("./helpers.js");
  const p = decodeEntry(rawEntry({ thumbnailPhoto: [[1, 2, 3]], jpegPhoto: [PNG] }), ["thumbnailPhoto", "jpegPhoto"]);
  assert.equal(p.photo.mime, "image/png");
  assert.ok(!p.binaries.thumbnailphoto && !p.binaries.jpegphoto);
  assert.equal(decodeEntry(rawEntry({}), ["thumbnailPhoto", "jpegPhoto"]).photoIssue, PHOTO_ISSUE.MISSING);
  assert.equal(decodeEntry(rawEntry({ jpegPhoto: [[1]] }), []).photoIssue, null);
});

test("a picture larger than the add-on stores is left out and named as too large", () => {
  const big = [...JPEG, ...new Array(MAX_PHOTO_BYTES).fill(0)];
  const p = decodeEntry(rawEntry({ jpegPhoto: [big] }), ["jpegPhoto"]);
  assert.equal(p.photo, null);
  assert.equal(p.photoIssue, PHOTO_ISSUE.TOO_LARGE);
});

test("decoding leaves the raw entry as it was", () => {
  const raw = rawEntry({ objectGUID: [GUID_BYTES], jpegPhoto: [JPEG], sn: ["X"] });
  const before = JSON.stringify(raw);
  decodeEntry(raw, ["jpegPhoto"]);
  assert.equal(JSON.stringify(raw), before);
});

test("a picture of exactly the size the add-on stores is kept", () => {
  const exact = [...JPEG, ...new Array(MAX_PHOTO_BYTES - JPEG.length).fill(0)];
  assert.equal(decodeEntry(rawEntry({ jpegPhoto: [exact] }), ["jpegPhoto"]).photoIssue, null);
});
