/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Rules learnt from review findings (December 2026). Each one stops a pattern that
// was found in this code and fixed; docs/development.md explains them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// The Experiment APIs (src/api) run in Thunderbird's parent process and cannot import
// the core modules, so they are outside these rules.
const DIRS = ["src", "src/core", "src/ui", "src/adapters", "src/editions"];
const files = DIRS.flatMap(dir => readdirSync(dir).filter(f => f.endsWith(".js")).map(f => join(dir, f)));
const lines = files.flatMap(file => readFileSync(file, "utf8").split("\n").map((text, i) => ({ where: `${file}:${i + 1}`, text })))
  .filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l.text));
// The code of a line without its strings, object keys and member accesses.
const identifiersOf = code => code.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, "").replace(/([{,]\s*)\w+\s*:/g, "$1").replace(/\.\w+/g, "");
const offending = (pattern, allowed = []) =>
  lines.filter(l => pattern.test(l.text) && !allowed.some(a => l.where.startsWith(a))).map(l => `${l.where}  ${l.text.trim()}`);

test("no catch block drops the error unseen: every catch names it and decides what it means", () => {
  assert.deepEqual(offending(/\bcatch\s*\{/), []);
  assert.deepEqual(offending(/\bcatch\s*\(\s*\w+\s*\)\s*\{\s*\}/), []);
  assert.deepEqual(offending(/\.catch\(\s*(\(\s*\)|\w+)\s*=>\s*(null|undefined|false|\[\]|\{\s*\}|\(\{)/), []);
});

test("letter case of LDAP names is decided in one place: attribute names in names.js, DNs in dn.js, typed searches in search-cache.js", () => {
  assert.deepEqual(offending(/\.toLowerCase\(|\.toUpperCase\(/, ["src/core/names.js", "src/core/dn.js", "src/core/search-cache.js"]), []);
});

test("no one-line alias for a built-in string method", () => {
  assert.deepEqual(offending(/^\s*(export\s+)?const \w+ = \(?\w+\)? => \w+\.(toLowerCase|toUpperCase|trim)\(\);/,
    ["src/core/names.js", "src/core/dn.js"]), []);
});

// Checked line by line: a constant whose initialiser spans several lines is not seen.
test("a constant is not used inside its own initialiser (the page's Copy button once called itself)", () => {
  const selfReferencing = lines.filter(l => {
    const m = /^\s*const (\w+) = (.*)$/.exec(l.text);
    return m && m[2].includes("=>") && new RegExp(`\\b${m[1]}\\b`).test(identifiersOf(m[2]));
  }).map(l => `${l.where}  ${l.text.trim()}`);
  assert.deepEqual(selfReferencing, []);
});

// Pages and entry points still call messenger.* directly for their own work (tabs,
// runtime); this rule covers the address book, storage and the core.
test("Thunderbird's API objects are reached only through the adapters, the editions and the entry points", () => {
  assert.deepEqual(offending(/messenger\.addressBooks/, ["src/adapters/", "src/platform.js"]), []);
  assert.deepEqual(offending(/from "[./]*edition\.js"/, ["src/platform.js"]), [], "the edition is reached through platform.js");
  assert.deepEqual(offending(/messenger\.storage/, ["src/adapters/storage.js"]), [], "storage keys are named only in storage.js");
  const core = pattern => offending(pattern).filter(l => l.startsWith("src/core/"));
  assert.deepEqual(core(/\bmessenger\./).filter(l => !l.startsWith("src/core/native.js")), [], "core logic gets ports, not messenger");
  assert.deepEqual(core(/\bnew File\(/), [], "platform types are built in the adapters");
  assert.deepEqual(core(/could not be found|manifest not found/), [], "platform error texts are matched in the adapters");
});

test("cached people are only shown: the automatic copy and the settings page search live", () => {
  assert.deepEqual(offending(/core\/offline\.js|\.\/offline\.js|findPeopleOrKept/, ["src/ui/people.js", "src/core/offline.js"]), []);
  assert.deepEqual(offending(/keptSearches|search-cache\.js|searchStore/, ["src/ui/people.js", "src/platform.js", "src/adapters/storage.js"])
    .filter(l => !/import |keptSearches\.(tidy|clear)\(/.test(l)), [], "elsewhere kept searches are only deleted");
});
