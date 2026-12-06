/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Repacks the built add-on under another id, so a managed-settings test cannot reach
// a Thunderbird where the real add-on is installed.
// Usage: node e2e/variant.mjs <in.xpi> <out.xpi> <newId>
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [input, output, id] = process.argv.slice(2);
const dir = mkdtempSync(join(tmpdir(), "variant-"));
execFileSync("unzip", ["-q", resolve(input), "-d", dir]);
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
manifest.browser_specific_settings.gecko.id = id;
writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));
rmSync(resolve(output), { force: true });
execFileSync("zip", ["-qr", "-X", resolve(output), "."], { cwd: dir });
rmSync(dir, { recursive: true });
console.log(output, id);
