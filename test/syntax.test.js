/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

// Page and background scripts run only inside Thunderbird; a module that fails to parse
// (a name imported and declared twice, say) would leave a page with dead buttons.
const files = ["src/background.js", "src/sync-runner.js", ...["src/ui", "src/adapters"].flatMap(dir => readdirSync(dir).filter(f => f.endsWith(".js")).map(f => `${dir}/${f}`))];

for (const file of files) {
  test(`${file} parses as a module`, () => {
    const r = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  });
}
