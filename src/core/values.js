/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Raw attribute values arrive as base64. A value is text only when it is valid UTF-8
// without control characters (tab and line breaks allowed); anything else is binary.

const SIGNATURES = [
  ["image/jpeg", [0xff, 0xd8, 0xff]],
  ["image/png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
];
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const strictUtf8 = new TextDecoder("utf-8", { fatal: true });

export function fromBase64(b64) {
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
}

export function sniffImage(bytes) {
  const hit = SIGNATURES.find(([, sig]) => sig.every((b, i) => bytes[i] === b));
  return hit ? hit[0] : null;
}

// Returns the text, or null when the bytes are not text.
export function asText(bytes) {
  try {
    const text = strictUtf8.decode(bytes);
    return CONTROL.test(text) ? null : text;
  } catch (error) {
    if (error instanceof TypeError) return null; // the fatal decoder's answer to bytes that are not UTF-8
    throw error;
  }
}

export function classifyValue(b64) {
  const bytes = fromBase64(b64);
  if (sniffImage(bytes)) return "image";
  return asText(bytes) === null ? "binary" : "text";
}
