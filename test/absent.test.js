/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { absentAsNull } from "../src/adapters/absent.js";

const NONE = /could not be found/;

test("the documented 'there is none' answer becomes null", async () => {
  assert.equal(await absentAsNull(Promise.reject(new Error("contact with id=x could not be found.")), NONE), null);
});

test("an answer is passed through", async () => {
  assert.deepEqual(await absentAsNull(Promise.resolve({ id: "x" }), NONE), { id: "x" });
});

test("any other failure is passed on unchanged, even one that is not an Error", async () => {
  const locked = new Error("NS_ERROR_FILE_IS_LOCKED");
  await assert.rejects(absentAsNull(Promise.reject(locked), NONE), error => error === locked);
  await assert.rejects(absentAsNull(Promise.reject(undefined), NONE), error => error === undefined);
});
