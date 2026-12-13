/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { attributeKey, uniqueAttributes } from "../src/core/names.js";
import {
  parseAttributeName, parseAttributeList, requestedAttributes, discoverAttributes,
  DISCOVERY_ATTRIBUTES,
} from "../src/core/attributes.js";
import { rawEntry, JPEG, GUID_BYTES } from "./helpers.js";

test("attribute names: plain names and OIDs pass, options are stripped", () => {
  assert.equal(parseAttributeName(" jpegPhoto "), "jpegPhoto");
  assert.equal(parseAttributeName("userCertificate;binary"), "userCertificate");
  assert.equal(parseAttributeName("member;range=0-1499"), "member");
  assert.equal(parseAttributeName("2.5.4.3"), "2.5.4.3");
});

test("attribute names that could change the request are refused", () => {
  for (const bad of ["", "a,b", "mail)", "1abc", "a b", "*"]) {
    assert.throws(() => parseAttributeName(bad), /attribute name/, bad);
  }
});

test("attribute lists drop duplicates regardless of case, keeping the first spelling", () => {
  assert.deepEqual(parseAttributeList(["mail", "Mail", "title", "MAIL"]), ["mail", "title"]);
});

test("a search asks for the DN, the id, the picture attributes and the mapped attributes, nothing else", () => {
  const fields = [{ attribute: "mail", field: "emailWork", label: "" }, { attribute: "manager", field: "labelled", label: "Manager" }];
  assert.deepEqual(requestedAttributes({ fields, photoAttributes: ["thumbnailPhoto", "jpegPhoto"] }),
    ["distinguishedName", "entryDN", "objectGUID", "entryUUID", "thumbnailPhoto", "jpegPhoto", "mail", "manager"]);
  assert.deepEqual(requestedAttributes({ fields }), ["distinguishedName", "entryDN", "objectGUID", "entryUUID", "mail", "manager"]);
});

test("discovery asks for every user attribute plus the operational ids", () => {
  assert.deepEqual(DISCOVERY_ATTRIBUTES, ["*", "entryDN", "entryUUID"]);
});

test("discovery lists every attribute seen, how often, and what kind of value it holds", () => {
  const found = discoverAttributes([
    rawEntry({ mail: ["a@x"], jpegPhoto: [JPEG], objectGUID: [GUID_BYTES], objectSid: [[1, 5, 0, 0, 0xff, 0xfe]] }),
    rawEntry({ Mail: ["b@x"], title: ["T"] }),
  ]);
  assert.deepEqual(found, [
    { name: "jpegPhoto", count: 1, kind: "image" },
    { name: "mail", count: 2, kind: "text" },
    { name: "objectSid", count: 1, kind: "binary" },
    { name: "title", count: 1, kind: "text" },
  ]);
});

test("attribute names are one name whatever their case, the first spelling kept", () => {
  assert.equal(attributeKey("thumbnailPhoto"), attributeKey("THUMBNAILPHOTO"));
  assert.deepEqual(uniqueAttributes(["mail", "Mail", "cn", "MAIL"]), ["mail", "cn"]);
});
