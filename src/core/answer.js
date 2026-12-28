/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// What a search hands back, checked where it enters, before anything decodes it:
// { entries: [{ attributes: { name: [base64, ...] } }], truncated: boolean }.
// One clear sentence instead of a failure deep inside decoding, for whichever edition
// (Experiment or helper program) produced the answer.
// No repeated group: on a picture of several megabytes that would overflow the stack.
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

const isValues = values => Array.isArray(values) && values.every(v => typeof v === "string" && v.length % 4 === 0 && BASE64.test(v));
const isEntry = entry => typeof entry?.attributes === "object" && entry.attributes !== null
  && Object.values(entry.attributes).every(isValues);

export function checkedAnswer(answer) {
  if (!Array.isArray(answer?.entries) || typeof answer.truncated !== "boolean" || !answer.entries.every(isEntry)) {
    throw new Error("The directory's answer could not be read. Update the add-on and the helper program, then try again.");
  }
  return answer;
}
