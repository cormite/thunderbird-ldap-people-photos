/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { findPeopleOrKept } from "../src/core/offline.js";
import { searchCache } from "../src/core/search-cache.js";
import { UnreachableError } from "../src/core/unreachable.js";
import { cachedText } from "../src/core/details.js";
import { displayName } from "../src/core/vcard.js";
import { parseSettings } from "../src/core/settings.js";
import { rawEntry, fakeSearchStore, JPEG } from "./helpers.js";

const BOSS = "CN=Bruno Verdi,OU=Staff,DC=example,DC=org";
const settings = parseSettings({ url: "ldaps://dc.example.org:636", baseDn: "DC=example,DC=org", bookName: "People",
  fields: [{ attribute: "displayName", field: "displayName" }, { attribute: "manager", field: "labelled", label: "Manager" }] });
const anna = rawEntry({ entryUUID: ["u-a"], displayName: ["Anna"], manager: [BOSS], jpegPhoto: [JPEG] }, "CN=Anna,OU=Staff,DC=example,DC=org");
const bruno = rawEntry({ entryUUID: ["u-b"], displayName: ["Bruno Verdi"] }, BOSS);
const live = async filter => ({ entries: [filter.includes("Bruno") ? bruno : anna], truncated: !filter.includes("Bruno") });
const down = async () => { throw new UnreachableError("Cannot reach ldaps://dc.example.org:636."); };
const newCache = () => searchCache(fakeSearchStore(), async () => settings, () => 7000);

test("with the directory out of reach, the same search shows the same people, photos and manager names", async () => {
  const cache = newCache();
  const before = await findPeopleOrKept(live, cache, settings, "anna");
  assert.equal(before.cached, null);
  const after = await findPeopleOrKept(down, cache, settings, "Anna");
  assert.deepEqual(after.cached, { at: 7000, reason: "Cannot reach ldaps://dc.example.org:636." });
  assert.deepEqual(after.people, before.people);
  assert.equal(after.people[0].photo.mime, "image/jpeg");
  assert.equal(after.truncated, true);
  assert.equal(after.resolve(BOSS), "Bruno Verdi");
  assert.equal(displayName(after.people[0], settings.fields, after.resolve), "Anna");
});

test("a connection lost halfway also falls back, and keeps the complete earlier search", async () => {
  const cache = newCache();
  await findPeopleOrKept(live, cache, settings, "anna");
  const halfway = filter => (filter.includes("Bruno") ? down() : live(filter));
  for (let i = 0; i < 2; i += 1) {
    const { cached, resolve } = await findPeopleOrKept(halfway, cache, settings, "anna");
    assert.ok(cached);
    assert.equal(resolve(BOSS), "Bruno Verdi");
  }
});

test("a search never made before says why it failed and that nothing is kept", async () => {
  await assert.rejects(findPeopleOrKept(down, newCache(), settings, "anna"), e => e instanceof UnreachableError
    && e.message === "Cannot reach ldaps://dc.example.org:636. No earlier result of this search is kept on this computer.");
});

test("any other failure is shown, never covered by an earlier result", async () => {
  const cache = newCache();
  await findPeopleOrKept(live, cache, settings, "anna");
  const refused = async () => { throw new Error("The directory refused the sign-in (bind)."); };
  await assert.rejects(findPeopleOrKept(refused, cache, settings, "anna"), /^Error: The directory refused the sign-in \(bind\)\.$/);
  await assert.rejects(findPeopleOrKept(down, cache, settings, "a"), /at least 2 characters/);
});

test("a disk that cannot be written or read does not get in the way", async t => {
  const log = t.mock.method(console, "error", () => {});
  const broken = { start: async () => { throw new Error("corrupt"); }, keep: async () => { throw new Error("QuotaExceededError"); }, find: async () => { throw new Error("corrupt"); } };
  assert.equal((await findPeopleOrKept(live, broken, settings, "anna")).people.length, 1);
  await assert.rejects(findPeopleOrKept(down, broken, settings, "anna"), /Cannot reach/);
  assert.equal(log.mock.callCount(), 4);
});

test("a kept search that lacks an answer counts as none, and the reason is still shown", async t => {
  t.mock.method(console, "error", () => {});
  const cache = { start: async () => 0, find: async () => ({ at: 1, query: "anna", answers: [["(old=filter)", { entries: [], truncated: false }]] }) };
  await assert.rejects(findPeopleOrKept(down, cache, settings, "anna"),
    { message: "Cannot reach ldaps://dc.example.org:636. No earlier result of this search is kept on this computer." });
});

test("the notice names the cache, the time and the reason", () => {
  assert.equal(cachedText({ at: 7000, reason: "Cannot reach ldaps://h." }, at => `on day ${at}`),
    "These results come from the cache, because the directory could not be reached. They were downloaded on day 7000 and may be out of date.\nCannot reach ldaps://h.");
});
