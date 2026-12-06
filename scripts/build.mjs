/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Packs the add-on into dist/ldap-people-photos-<version>.xpi (a zip with manifest.json at the root).
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";

const { version } = JSON.parse(readFileSync("manifest.json", "utf8"));
const out = `dist/ldap-people-photos-${version}.xpi`;
mkdirSync("dist", { recursive: true });
rmSync(out, { force: true });
execFileSync("zip", ["-qr", "-X", out, "manifest.json", "src", "LICENSE"], { stdio: "inherit" });
console.log(out);
