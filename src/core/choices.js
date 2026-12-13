/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { PHOTO_ISSUE, MAX_PHOTO_BYTES } from "./entry.js";
import { labelOf } from "./labels.js";
import { attributeKey, uniqueAttributes } from "./names.js";

// What the settings page offers while the user maps attributes and picks the picture.
//   Discovered = { name, count, kind: "text"|"binary"|"image" } from discoverAttributes.

const USUAL_PHOTO_ATTRIBUTES = ["thumbnailPhoto", "jpegPhoto"];

// Suggestions for the attribute boxes: discovered text attributes, then those in use.
export function attributeSuggestions(discovered, inUse) {
  const text = discovered.filter(d => d.kind === "text").map(d => d.name);
  return uniqueAttributes([...text, ...inUse]).sort((a, b) => attributeKey(a).localeCompare(attributeKey(b)));
}

// The note shown next to a suggestion: readable name and what the sample showed.
export function suggestionText({ name, count, kind }, sampleSize) {
  const key = attributeKey(name);
  const label = labelOf(key);
  const readable = label === key ? "" : label;
  const seen = count === undefined || count === null ? "" : `${kind}, in ${count} of ${sampleSize}`;
  return [readable, seen].filter(Boolean).join(" · ");
}

export function photoCandidates(discovered, current = []) {
  const ofKind = kind => discovered.filter(d => d.kind === kind).map(d => d.name);
  return uniqueAttributes([...ofKind("image"), ...ofKind("binary"), ...USUAL_PHOTO_ATTRIBUTES, ...current]);
}

const ISSUE_TEXT = {
  [PHOTO_ISSUE.MISSING]: list => `No picture: ${list} is empty for this person.`,
  [PHOTO_ISSUE.NOT_IMAGE]: list => `No picture: ${list} holds something that is not a JPEG or PNG image.`,
  [PHOTO_ISSUE.TOO_LARGE]: list => `No picture: the image in ${list} is larger than ${MAX_PHOTO_BYTES / 1024 / 1024} MB.`,
};

export function photoIssueText(person, photoAttributes) {
  if (!photoAttributes.length) return "Pictures are switched off in the settings.";
  return ISSUE_TEXT[person.photoIssue](photoAttributes.join(" or "));
}
