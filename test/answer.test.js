/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkedAnswer } from "../src/core/answer.js";

test("a well-formed answer passes unchanged", () => {
  const answer = { entries: [{ attributes: { cn: ["QQ=="], empty: [] } }], truncated: true };
  assert.deepEqual(checkedAnswer(answer), answer);
});

test("a picture of many megabytes is checked without trouble", () => {
  const answer = { entries: [{ attributes: { jpegPhoto: ["A".repeat(40 * 1024 * 1024)] } }], truncated: false };
  assert.equal(checkedAnswer(answer), answer);
});

test("an answer the add-on cannot read is refused with one clear sentence", () => {
  for (const bad of [null, {}, { entries: {} , truncated: false }, { entries: [{}], truncated: false }, { entries: [null], truncated: false },
    { entries: [{ attributes: { cn: "QQ==" } }], truncated: false }, { entries: [{ attributes: { cn: ["not base64!"] } }], truncated: false },
    { entries: [{ attributes: { cn: ["QQ="] } }], truncated: false }, { entries: [{ attributes: { cn: ["Q==="] } }], truncated: false },
    { entries: [], truncated: "no" }]) {
    assert.throws(() => checkedAnswer(bad), /The directory's answer could not be read/, JSON.stringify(bad));
  }
});
