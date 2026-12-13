/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { attributeSuggestions, suggestionText, photoCandidates, photoIssueText } from "../src/core/choices.js";

const discovered = [
  { name: "mail", count: 25, kind: "text" }, { name: "jpegPhoto", count: 3, kind: "image" },
  { name: "objectSid", count: 25, kind: "binary" }, { name: "employeeID", count: 20, kind: "text" },
];

test("suggestions: discovered text attributes and those in use, sorted, without duplicates", () => {
  assert.deepEqual(attributeSuggestions(discovered, ["Mail", "manager"]), ["employeeID", "mail", "manager"]);
  assert.deepEqual(attributeSuggestions([], []), []);
});

test("suggestion text names the readable label and what the sample showed", () => {
  assert.equal(suggestionText({ name: "mail", count: 25, kind: "text" }, 25), "E-mail · text, in 25 of 25");
  assert.equal(suggestionText({ name: "employeeID", count: 20, kind: "text" }, 25), "Employee ID · text, in 20 of 25");
  assert.equal(suggestionText({ name: "zz" }, 25), "");
});

test("photo candidates: images first, then other binaries, then the usual names and the current choice", () => {
  assert.deepEqual(photoCandidates(discovered, ["custom"]), ["jpegPhoto", "objectSid", "thumbnailPhoto", "custom"]);
  assert.deepEqual(photoCandidates([]), ["thumbnailPhoto", "jpegPhoto"]);
});

test("photo issue text explains why a contact has no picture", () => {
  assert.match(photoIssueText({ photoIssue: "missing" }, ["thumbnailPhoto", "jpegPhoto"]), /thumbnailPhoto or jpegPhoto is empty/);
  assert.match(photoIssueText({ photoIssue: "not-image" }, ["jpegPhoto"]), /not a JPEG or PNG/);
  assert.match(photoIssueText({}, []), /switched off/);
  assert.match(photoIssueText({ photoIssue: "too-large" }, ["jpegPhoto"]), /larger than 640 KB\./);
});
