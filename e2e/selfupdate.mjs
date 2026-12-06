/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// The Experiment edition updates from its own update_url, never from
// addons.thunderbird.net. Usage, in two steps:
//
//   node e2e/selfupdate.mjs prepare <experiment.xpi> <dir> <httpPort>
//     writes <dir>/installed.xpi (update_url → http://127.0.0.1:<httpPort>/updates.json)
//     and <dir>/newer.xpi (version + 1 patch). Install installed.xpi in a throwaway
//     profile whose user.js also sets
//       extensions.checkUpdateSecurity = false   (the test server is plain http)
//       extensions.update.url = "http://127.0.0.1:<httpPort>/atn?id=%ITEM_ID%"
//       extensions.update.background.url = the same
//     so a request that would have gone to addons.thunderbird.net is seen here.
//
//   node e2e/selfupdate.mjs check <marionettePort> <dir> <httpPort>
//     serves updates.json and newer.xpi, asks Thunderbird for updates, installs what it
//     finds, and prints the requests the server saw and the version now installed.
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [step, a, dir, port] = process.argv.slice(2);

function repack(input, output, change) {
  const work = mkdtempSync(join(tmpdir(), "selfupdate-"));
  execFileSync("unzip", ["-q", resolve(input), "-d", work]);
  const manifest = JSON.parse(readFileSync(join(work, "manifest.json"), "utf8"));
  change(manifest);
  writeFileSync(join(work, "manifest.json"), JSON.stringify(manifest, null, 2));
  rmSync(output, { force: true });
  execFileSync("zip", ["-qr", "-X", resolve(output), "."], { cwd: work });
  rmSync(work, { recursive: true });
  return manifest;
}

if (step === "prepare") {
  const base = `http://127.0.0.1:${port}`;
  const m = repack(a, join(dir, "installed.xpi"), m => { m.browser_specific_settings.gecko.update_url = `${base}/updates.json`; });
  const newer = m.version.replace(/\d+$/, n => String(Number(n) + 1));
  repack(join(dir, "installed.xpi"), join(dir, "newer.xpi"), m => { m.version = newer; });
  writeFileSync(join(dir, "updates.json"), JSON.stringify({ addons: { [m.browser_specific_settings.gecko.id]: { updates: [
    { version: newer, update_link: `${base}/newer.xpi`, applications: { gecko: { strict_min_version: m.browser_specific_settings.gecko.strict_min_version } } },
  ] } } }, null, 2));
  console.log(JSON.stringify({ installed: m.version, offered: newer, id: m.browser_specific_settings.gecko.id }));
  process.exit(0);
}

const seen = [];
const server = createServer((req, res) => {
  seen.push(req.url);
  const file = { "/updates.json": "updates.json", "/newer.xpi": "newer.xpi" }[req.url.split("?")[0]];
  if (!file) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": file.endsWith(".xpi") ? "application/x-xpinstall" : "application/json" });
  res.end(readFileSync(join(dir, file)));
}).listen(Number(port), "127.0.0.1");

const { connect } = await import("./marionette.mjs");
const tb = await connect(Number(a));
const ID = "ldap-people-photos@thunderbird-ldap-photo";
const result = await tb.run(`const [ID, resolve] = [arguments[0], arguments[arguments.length-1]];
  (async () => {
    const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
    const addon = await AddonManager.getAddonByID(ID);
    const before = addon.version, updateURL = addon.updateURL;
    const install = await new Promise(done => addon.findUpdates({
      onUpdateAvailable: (a, i) => done(i), onNoUpdateAvailable: () => done(null),
    }, AddonManager.UPDATE_WHEN_USER_REQUESTED));
    if (install) { await install.install(); await new Promise(r => setTimeout(r, 4000)); }
    return { before, updateURL, found: install?.version ?? null, after: (await AddonManager.getAddonByID(ID)).version };
  })().then(resolve, e => resolve({ error: String(e) }));`, [ID]);
console.log(JSON.stringify({ ...result, requests: seen }));
server.close();
process.exit(0);
