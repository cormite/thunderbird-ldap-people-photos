/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Packs both editions into dist/ (zips with manifest.json at the root):
//   ldap-people-photos-<version>.xpi             the addons.thunderbird.net edition: no Experiments,
//                                                reads the directory through the helper program
//   ldap-people-photos-experiment-<version>.xpi  the GitHub edition for Thunderbird 161: carries the
//                                                ldapDirectory and ldapCard Experiments, needs no helper
// manifest.json in the repository is the Experiment edition; the other is derived from it.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// The oldest Thunderbird the standard edition supports: the current ESR.
export const MIN_VERSION = "153.0";

export function standardManifest(experimentManifest) {
  const m = structuredClone(experimentManifest);
  delete m.experiment_apis;
  m.permissions = [...m.permissions, "nativeMessaging"];
  m.browser_specific_settings.gecko.strict_min_version = MIN_VERSION;
  delete m.browser_specific_settings.gecko.strict_max_version;
  // Listed add-ons update from addons.thunderbird.net, which refuses an own update_url.
  delete m.browser_specific_settings.gecko.update_url;
  return m;
}

function pack(out, manifest, { withExperiments }) {
  const stage = mkdtempSync(join(tmpdir(), "ldap-people-build-"));
  try {
    for (const f of ["src", "icons", "LICENSE"]) cpSync(f, join(stage, f), { recursive: true });
    if (!withExperiments) {
      rmSync(join(stage, "src", "api"), { recursive: true, force: true });
      rmSync(join(stage, "src", "editions", "experiment.js"));
      const edition = join(stage, "src", "edition.js");
      writeFileSync(edition, readFileSync(edition, "utf8").replace("./editions/experiment.js", "./editions/standard.js"));
    } else {
      rmSync(join(stage, "src", "editions", "standard.js"));
    }
    writeFileSync(join(stage, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
    rmSync(out, { force: true });
    execFileSync("zip", ["-qr", "-X", resolve(out), "manifest.json", "src", "icons", "LICENSE"], { cwd: stage, stdio: "inherit" });
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
  console.log(out);
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
  mkdirSync("dist", { recursive: true });
  pack(`dist/ldap-people-photos-${manifest.version}.xpi`, standardManifest(manifest), { withExperiments: false });
  pack(`dist/ldap-people-photos-experiment-${manifest.version}.xpi`, manifest, { withExperiments: true });
}
