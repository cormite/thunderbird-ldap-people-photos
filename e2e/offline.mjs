/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Earlier searches while the directory cannot be reached, in a real Thunderbird.
// Usage: node e2e/offline.mjs <marionettePort> save <ldapUrl> <baseDn> [bindDn]
//        node e2e/offline.mjs <marionettePort> search <query> [screenshot.png]
//        node e2e/offline.mjs <marionettePort> clear
// Search with the directory running, stop it (and restart Thunderbird), search again.
// "search" prints the status line, the cache notice, the people, the widths of their
// pictures, whether copying is off, and how long the answer took.
import { writeFileSync } from "node:fs";
import { connect } from "./marionette.mjs";

const [port, step, ...rest] = process.argv.slice(2);
const ID = "ldap-people-photos@thunderbird-ldap-photo";

const PRELUDE = `
  const [ID, a, resolve] = [arguments[0], arguments[1], arguments[arguments.length - 1]];
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function until(fn, what, ms = 50000) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { const v = fn(); if (v) return v; }
    throw new Error("timeout waiting for " + what);
  }
  const tabmail = Services.wm.getMostRecentWindow("mail:3pane").document.getElementById("tabmail");
  const pageReady = (doc, path) => doc?.readyState == "complete" && doc.querySelector("form") && (!path.includes("options") || doc.querySelector("form").dataset.ready == "true");
  async function page(path) {
    const tab = tabmail.openTab("contentTab", { url: WebExtensionPolicy.getByID(ID).getURL(path) + "?e2e=" + Date.now() });
    await until(() => pageReady(tab.browser.contentDocument, path), path);
    await sleep(500);
    return tab.browser.contentDocument;
  }
`;
const STEPS = {
  save: `
    const opt = await page("src/ui/options.html");
    Object.entries({ url: a[0], baseDn: a[1], bindDn: a[2] ?? "", scopeFilter: "(objectClass=inetOrgPerson)", bookName: "Offline e2e" })
      .forEach(([k, v]) => opt.getElementById(k).value = v);
    opt.getElementById("autoSync").checked = false;
    opt.querySelector("button[type=submit]").click();
    return until(() => /^Saved/.test(opt.getElementById("status").textContent) && opt.getElementById("status").textContent, "save");`,
  clear: `
    const opt = await page("src/ui/options.html");
    opt.getElementById("clearSearches").click();
    return until(() => /deleted/.test(opt.getElementById("status").textContent) && opt.getElementById("status").textContent, "clear");`,
  search: `
    const doc = await page("src/ui/people.html");
    const status = doc.getElementById("status");
    const start = Date.now();
    doc.getElementById("query").value = a[0];
    doc.querySelector("#search button[type=submit]").click();
    await until(() => /\\d+ found/.test(status.textContent) || status.className == "error", "search");
    const seconds = (Date.now() - start) / 1000;
    await sleep(500);
    const items = [...doc.querySelectorAll("#results li")];
    items[0]?.click();
    const cached = doc.getElementById("cached");
    return { status: status.textContent, error: status.className == "error", seconds,
      notice: cached.hidden ? null : cached.textContent,
      names: items.map(li => li.textContent), photos: items.map(li => li.querySelector("img")?.naturalWidth ?? 0),
      rows: [...doc.querySelectorAll("#detail tr")].map(tr => [...tr.cells].map(c => c.textContent)),
      copyOff: [doc.getElementById("copyAll").disabled, doc.querySelector("#detail button")?.disabled ?? null] };`,
};

const tb = await connect(Number(port));
try {
  const result = await tb.run(`${PRELUDE} (async () => { ${STEPS[step]} })().then(resolve, e => resolve({ failed: String(e) }));`, [ID, rest]);
  console.log(step, JSON.stringify(result, null, 1));
  if (step === "search" && rest[1]) writeFileSync(rest[1], Buffer.from(await tb.screenshot(), "base64"));
} finally {
  tb.close();
}
