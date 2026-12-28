/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as experiment from "../src/editions/experiment.js";
import * as standard from "../src/editions/standard.js";
import * as repository from "../src/edition.js";
import { UnreachableError } from "../src/core/unreachable.js";
import { standardManifest, MIN_VERSION } from "../scripts/build.mjs";

afterEach(() => { delete globalThis.messenger; });

test("the repository is the Experiment edition", () => {
  assert.equal(repository.EDITION, "experiment");
});

test("both editions offer the same functions", () => {
  assert.deepEqual(Object.keys(experiment).sort(), Object.keys(standard).sort());
});

test("the Experiment edition searches through its Experiment and shows card rows", async () => {
  const calls = [];
  globalThis.messenger = {
    ldapDirectory: { search: async (...a) => { calls.push(a); return { entries: [], truncated: false }; }, remove: async id => id === "old" },
  };
  assert.equal(experiment.usesHelper, false);
  assert.equal(experiment.cardRowsAvailable, true);
  await experiment.searchDirectory({ url: "ldaps://h" }, "(cn=*)", ["cn"], 5);
  assert.deepEqual(calls, [[{ url: "ldaps://h" }, "(cn=*)", ["cn"], 5]]);
  assert.equal(await experiment.removeOldDirectory("old"), true);
  await assert.rejects(experiment.helperStatus(), /needs no helper/);
});

test("the Experiment edition turns an unreachable answer into the failure that allows earlier results", async () => {
  globalThis.messenger = { ldapDirectory: { search: async () => ({ unreachable: "Cannot reach ldaps://h." }) } };
  await assert.rejects(experiment.searchDirectory({ url: "ldaps://h" }, "(cn=*)", ["cn"], 5),
    e => e instanceof UnreachableError && e.message === "Cannot reach ldaps://h.");
});

test("the standard edition asks the helper and writes own rows to Notes", async () => {
  const log = [];
  globalThis.messenger = {
    runtime: {
      connectNative(name) {
        const on = [];
        return {
          onMessage: { addListener: fn => on.push(fn) },
          onDisconnect: { addListener() {} },
          disconnect() {},
          postMessage(m) {
            log.push([name, m.type]);
            const answer = m.type === "hello" ? { type: "hello", version: "1.0.0", protocol: 1 } : { type: "done", truncated: false };
            queueMicrotask(() => on.forEach(fn => fn(answer)));
          },
        };
      },
    },
  };
  assert.equal(standard.usesHelper, true);
  assert.equal(standard.cardRowsAvailable, false);
  assert.deepEqual(await standard.searchDirectory({ url: "ldaps://h" }, "(cn=*)", ["cn"], 5), { entries: [], truncated: false });
  assert.deepEqual(await standard.helperStatus(), { version: "1.0.0", protocol: 1 });
  assert.equal(await standard.removeOldDirectory("old"), false);
  assert.deepEqual(log, [["ldap_people_photos", "search"], ["ldap_people_photos", "hello"]]);
});

test("the standard manifest has no Experiments, asks for native messaging and no version cap", () => {
  const source = JSON.parse(readFileSync("manifest.json", "utf8"));
  const m = standardManifest(source);
  assert.equal(m.experiment_apis, undefined);
  assert.ok(m.permissions.includes("nativeMessaging"));
  assert.equal(m.browser_specific_settings.gecko.strict_min_version, MIN_VERSION);
  assert.equal(m.browser_specific_settings.gecko.strict_max_version, undefined);
  assert.equal(m.browser_specific_settings.gecko.update_url, undefined, "listed add-ons may not name their own update URL");
  assert.ok(source.experiment_apis, "the source manifest is left alone");
});

// Without its own update URL, Thunderbird asks addons.thunderbird.net for updates by
// add-on id, and would replace an Experiment install with the listed standard edition.
test("the Experiment edition updates only from this repository, and updates.json offers the current release", () => {
  const source = JSON.parse(readFileSync("manifest.json", "utf8"));
  const gecko = source.browser_specific_settings.gecko;
  assert.match(gecko.update_url, /^https:\/\/raw\.githubusercontent\.com\/cormite\/thunderbird-ldap-people-photos\/main\/updates\.json$/);
  const updates = JSON.parse(readFileSync("updates.json", "utf8")).addons[gecko.id].updates;
  const latest = updates.at(-1);
  assert.equal(latest.version, source.version);
  assert.equal(latest.update_link,
    `https://github.com/cormite/thunderbird-ldap-people-photos/releases/download/v${source.version}/ldap-people-photos-experiment-${source.version}.xpi`);
  assert.equal(latest.applications.gecko.strict_min_version, gecko.strict_min_version);
  assert.equal(latest.applications.gecko.strict_max_version, gecko.strict_max_version);
});

test("the build packs each edition with only its own code", t => {
  // Its own output directory, so test runs side by side never share packages.
  const out = mkdtempSync(join(tmpdir(), "ldap-people-test-"));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  execFileSync(process.execPath, ["scripts/build.mjs", out], { encoding: "utf8" });
  const { version } = JSON.parse(readFileSync("manifest.json", "utf8"));
  const list = f => execFileSync("unzip", ["-Z1", join(out, f)], { encoding: "utf8" });
  const show = (f, entry) => execFileSync("unzip", ["-p", join(out, f), entry], { encoding: "utf8" });
  const std = `ldap-people-photos-${version}.xpi`, exp = `ldap-people-photos-experiment-${version}.xpi`;
  assert.doesNotMatch(list(std), /src\/api\/|editions\/experiment\.js/);
  assert.match(show(std, "src/edition.js"), /editions\/standard\.js/);
  assert.doesNotMatch(execFileSync("unzip", ["-p", join(out, std)], { encoding: "utf8", maxBuffer: 1 << 26 }), /ldapDirectory|ldapCard/);
  assert.equal(JSON.parse(show(std, "manifest.json")).browser_specific_settings.gecko.update_url, undefined);
  assert.match(JSON.parse(show(exp, "manifest.json")).browser_specific_settings.gecko.update_url, /updates\.json$/);
  assert.match(list(exp), /src\/api\/ldapDirectory\/implementation\.js/);
  assert.doesNotMatch(list(exp), /editions\/standard\.js/);
});

test("building never changes the source tree, even through symbolic links", t => {
  const root = mkdtempSync(join(tmpdir(), "ldap-people-link-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const f of ["manifest.json", "LICENSE", "scripts", "icons"]) cpSync(f, join(root, f), { recursive: true });
  // The layout a mutation-testing worker uses: src/ a real directory whose subdirectories are links.
  const realSrc = join(root, "real-src");
  cpSync("src", realSrc, { recursive: true });
  mkdirSync(join(root, "src"));
  for (const name of readdirSync(realSrc)) symlinkSync(join(realSrc, name), join(root, "src", name));
  execFileSync(process.execPath, ["scripts/build.mjs", join(root, "out")], { cwd: root, encoding: "utf8" });
  assert.match(readFileSync(join(realSrc, "edition.js"), "utf8"), /editions\/experiment\.js/);
  assert.ok(existsSync(join(realSrc, "editions", "experiment.js")) && existsSync(join(realSrc, "editions", "standard.js")));
});
