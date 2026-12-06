/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { labelOf } from "./labels.js";

// What the settings page offers while the user maps attributes and picks the picture.
//   Discovered = { name, count, kind: "text"|"binary"|"image" } from discoverAttributes.

const lower = s => s.toLowerCase();
const unique = names => names.filter((n, i) => names.findIndex(m => lower(m) === lower(n)) === i);
const USUAL_PHOTO_ATTRIBUTES = ["thumbnailPhoto", "jpegPhoto"];

// Suggestions for the attribute boxes: discovered text attributes, then those in use.
export function attributeSuggestions(discovered, inUse) {
  const text = discovered.filter(d => d.kind === "text").map(d => d.name);
  return unique([...text, ...inUse]).sort((a, b) => lower(a).localeCompare(lower(b)));
}

// The note shown next to a suggestion: readable name and what the sample showed.
export function suggestionText({ name, count, kind }, sampleSize) {
  const label = labelOf(lower(name));
  const readable = label === lower(name) ? "" : label;
  const seen = count === undefined || count === null ? "" : `${kind}, in ${count} of ${sampleSize}`;
  return [readable, seen].filter(Boolean).join(" · ");
}

export function photoCandidates(discovered, current = []) {
  const ofKind = kind => discovered.filter(d => d.kind === kind).map(d => d.name);
  return unique([...ofKind("image"), ...ofKind("binary"), ...USUAL_PHOTO_ATTRIBUTES, ...current]);
}

export function photoIssueText(person, photoAttributes) {
  const names = [photoAttributes].flat().filter(Boolean);
  if (!names.length) return "Pictures are switched off in the settings.";
  const list = names.join(" or ");
  return person.photoIssue === "not-image"
    ? `No picture: ${list} holds something that is not a JPEG or PNG image.`
    : `No picture: ${list} is empty for this person.`;
}
