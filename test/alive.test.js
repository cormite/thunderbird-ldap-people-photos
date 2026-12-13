/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { answers, PING, pong, SYNC, isSyncRequest } from "../src/core/alive.js";

test("a page of the installed version is current", async () => {
  assert.equal(await answers(async () => pong(PING, "0.5.2"), "0.5.2"), true);
});

test("a page left open across an update is out of date", async () => {
  assert.equal(await answers(async () => pong(PING, "0.6.0"), "0.5.2"), false);
});

test("no answer, a refused one or a wrong one also count as out of date", async () => {
  assert.equal(await answers(() => new Promise(() => {}), "0.5.2", 20), false);
  assert.equal(await answers(() => Promise.reject(new Error("gone")), "0.5.2"), false);
  assert.equal(await answers(async () => ({ other: 1 }), "0.5.2"), false);
  assert.equal(await answers(async () => undefined, "0.5.2"), false, "a background that does not answer the ping");
});

test("only the ping message gets the reply", () => {
  assert.deepEqual(pong(PING, "1.0"), { version: "1.0" });
  assert.equal(pong({ sync: true }, "1.0"), undefined);
  assert.equal(pong(undefined, "1.0"), undefined);
});

test("only the settings page's sync message starts a copy", () => {
  assert.equal(isSyncRequest(SYNC), true);
  for (const other of [null, undefined, PING, { sync: "true" }, { sync: 1 }]) assert.equal(isSyncRequest(other), false);
});
