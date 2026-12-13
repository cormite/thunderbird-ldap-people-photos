/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test } from "node:test";
import assert from "node:assert/strict";

test("search summary counts photos and warns when the result was cut", async () => {
  const { searchSummary } = await import("../src/core/details.js");
  const people = [{ photo: {} }, { photo: null }, { photo: {} }];
  assert.equal(searchSummary(people, false, 50), "3 found, 2 with photo.");
  assert.equal(searchSummary(people, true, 3), "3 found, 2 with photo. Only the first 3 are shown; refine the search.");
});

test("errorText shows an Error's message and anything else as text", async () => {
  const { errorText } = await import("../src/core/details.js");
  assert.equal(errorText(new Error("boom")), "boom");
  assert.equal(errorText("plain"), "plain");
  assert.equal(errorText({ message: "" }), "[object Object]");
});

test("errorText survives undefined", async () => {
  const { errorText } = await import("../src/core/details.js");
  assert.equal(errorText(undefined), "undefined");
});

test("the settings page's line about the last automatic copy", async () => {
  const { lastSyncText } = await import("../src/core/details.js");
  const time = at => `T${at}`;
  assert.equal(lastSyncText(undefined, time), "No automatic copy has run yet.");
  assert.equal(lastSyncText({ at: 5, ok: true, text: "Copied 1 person." }, time), "Last automatic copy T5: Copied 1 person.");
  assert.equal(lastSyncText({ at: 5, ok: false, text: "No route." }, time), "Last automatic copy T5: failed. No route.");
});
