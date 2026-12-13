/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Every file that names the current version, a package or a screenshot agrees with the
// manifest, so a release cannot leave a stale number or an unused image behind.
// History (the changelog, notes about what older versions did) is not checked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";

const read = path => readFileSync(path, "utf8");
const VERSION = JSON.parse(read("manifest.json")).version;
const [MAJOR, MINOR] = VERSION.split(".");
const TRACKED = execFileSync("git", ["ls-files"], { encoding: "utf8" }).split("\n").filter(Boolean);
const TEXT = TRACKED.filter(f => /\.(md|json|ya?ml|go|mjs|js|sh)$/.test(f));

test("package.json carries the manifest's version", () => {
  assert.equal(JSON.parse(read("package.json")).version, VERSION);
});

test("the changelog's newest release is the manifest's version, with its link", () => {
  const log = read("CHANGELOG.md");
  assert.equal(/^## \[(\d+\.\d+\.\d+)\]/m.exec(log)?.[1], VERSION);
  assert.match(log, new RegExp(`^\\[${VERSION.replaceAll(".", "\\.")}\\]: https://`, "m"));
});

test("the security policy supports the current release line and no older one", () => {
  const rows = [...read("SECURITY.md").matchAll(/^\| ([^|]+?) \| (Yes|No)[^|]*\|$/gm)].map(m => [m[1], m[2]]);
  assert.deepEqual(rows, [[`${MAJOR}.${MINOR}.x`, "Yes"], [`< ${MAJOR}.${MINOR}`, "No"]]);
});

test("the bug report form suggests the current version", () => {
  assert.match(read(".github/ISSUE_TEMPLATE/bug_report.yml"), new RegExp(`placeholder: "${VERSION}"`));
});

test("every package name outside the changelog carries the current version", () => {
  const stale = TEXT.filter(f => f !== "CHANGELOG.md").flatMap(f =>
    [...read(f).matchAll(/ldap-people-photos(?:-experiment|-helper)?-(\d+\.\d+\.\d+)[.-]/g)]
      .filter(m => m[1] !== VERSION).map(m => `${f}: ${m[0]}`));
  assert.deepEqual(stale, []);
});

test("examples of the helper's version show the current version", () => {
  assert.match(read("docs/helper-protocol.md"), new RegExp(`"version": "${VERSION}"`));
  assert.doesNotMatch(read("helper/main.go"), /main\.version=\d/);
});

test("the release steps tag the current version", () => {
  assert.match(read("docs/development.md"), new RegExp(`git tag v${VERSION}\\b`));
});

test("every image a document shows exists", () => {
  const missing = TRACKED.filter(f => f.endsWith(".md")).flatMap(f =>
    [...read(f).matchAll(/(?:\]\(|src=")((?:\.\.\/|\.\/)?[\w/.-]+\.(?:png|jpe?g|svg))/g)]
      .map(m => join(dirname(f), m[1])).filter(p => !existsSync(p)).map(p => `${f} → ${p}`));
  assert.deepEqual(missing, []);
});

test("the README shows the same screenshots as the addons.thunderbird.net listing", () => {
  const shots = text => new Set([...text.matchAll(/images\/[\w-]+\.png/g)].map(m => m[0]).filter(p => !p.includes("icon")));
  const listed = shots(read("docs/atn-listing.md").split("## Icon and screenshots")[1].split("\n## ")[0]);
  assert.ok(listed.size >= 3, "the listing names its screenshots");
  assert.deepEqual(shots(read("README.md")), listed);
});

test("every screenshot in docs/images is shown or listed somewhere", () => {
  const docs = TRACKED.filter(f => f.endsWith(".md")).map(read).join("\n");
  const unused = TRACKED.filter(f => f.startsWith("docs/images/"))
    .filter(f => !docs.includes(f.slice("docs/".length)));
  assert.deepEqual(unused, []);
});

// The Experiment edition's Thunderbird range is stated in words ("161 and 162"); every
// such statement follows the manifest, so moving the cap cannot leave a page behind.
test("every statement of the Experiment edition's Thunderbird range follows the manifest", () => {
  const gecko = JSON.parse(read("manifest.json")).browser_specific_settings.gecko;
  const [low, high] = [gecko.strict_min_version, gecko.strict_max_version].map(v => Number.parseInt(v, 10));
  const majors = Array.from({ length: high - low + 1 }, (_, i) => low + i);
  const range = majors.length === 1 ? `${low}` : `${majors.slice(0, -1).join(", ")} and ${high}`;
  const places = [
    ["README.md", `| 153 ESR and every later release | ${range} |`],
    ["README.md", `### Experiment edition (Thunderbird ${range})`],
    ["README.md", `runs on Thunderbird ${range} only`],
    ["docs/architecture.md", `runs on Thunderbird ${range}.`],
    ["docs/helper.md", `(Thunderbird ${range} only)`],
    ["docs/atn-listing.md", `on Thunderbird ${range} only`],
    ["src/editions/experiment.js", `for Thunderbird ${range}:`],
  ];
  for (const [file, text] of places) assert.ok(read(file).includes(text), `${file} should say "${text}"`);
});
