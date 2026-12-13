/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// End-to-end check inside a real Thunderbird with this add-on installed, against a
// test LDAP server. Usage: node e2e/run.mjs <marionettePort> <ldapUrl> <baseDn> <scopeFilter> <query> <screenshotDir>
// Needs extensions.webextensions.remote=false in the test profile so chrome code can reach the pages.
import { writeFileSync } from "node:fs";
import { connect } from "./marionette.mjs";

const [port, url, baseDn, scopeFilter, query, shots] = process.argv.slice(2);
const ID = "ldap-people-photos@thunderbird-ldap-photo";
const BOOK = "LDAP People (e2e)";

const HELPERS = `
  const [ID, args, resolve] = [arguments[0], arguments[1], arguments[arguments.length - 1]];
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function until(fn, what, ms = 20000) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) { const v = fn(); if (v) return v; }
    throw new Error("timeout waiting for " + what);
  }
  // Options fills its fields asynchronously and marks the form ready; typing earlier would be overwritten.
  const pageReady = (doc, path) => doc?.readyState == "complete" && doc.querySelector("form") && (!path.includes("options") || doc.querySelector("form").dataset.ready == "true");
  async function openPage(path) {
    const policy = WebExtensionPolicy.getByID(ID);
    if (!policy) throw new Error("add-on not installed/enabled");
    const tabmail = Services.wm.getMostRecentWindow("mail:3pane").document.getElementById("tabmail");
    const tab = tabmail.openTab("contentTab", { url: policy.getURL(path) + "?e2e=" + Date.now() } /* unique: tabmail reuses a tab with the same URL */);
    const doc = await until(() => tab.browser.contentDocument?.readyState == "complete" && pageReady(tab.browser.contentDocument, path) && tab.browser.contentDocument, path);
    await sleep(500);
    return doc;
  }
  const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
`;

const step = (body) => `${HELPERS} (async () => { ${body} })().then(resolve, e => resolve({ error: String(e) }));`;

const save = step(`
  const doc = await openPage("src/ui/options.html");
  for (const [k, v] of Object.entries(args)) doc.getElementById(k).value = v;
  doc.querySelector("button[type=submit]").click();
  const status = await until(() => doc.getElementById("status").textContent, "save status");
  // Searching needs no LDAP address book: there must be none.
  const ldapBooks = MailServices.ab.directories.filter(d => d.dirType == Ci.nsIAbManager.LDAP_DIRECTORY_TYPE).map(d => d.dirName);
  resolve({ status, ldapBooks });
`);

const searchAndCopy = step(`
  const doc = await openPage("src/ui/people.html");
  doc.getElementById("query").value = args.query;
  doc.querySelector("#search button[type=submit]").click();
  await until(() => /found|error/i.test(doc.getElementById("status").textContent) || doc.getElementById("status").className == "error", "search");
  const status = doc.getElementById("status").textContent;
  if (doc.getElementById("status").className == "error") return resolve({ searchError: status });
  const items = [...doc.querySelectorAll("#results li")];
  await sleep(500);
  const photos = items.map(li => { const img = li.querySelector("img"); return img ? img.naturalWidth : 0; });
  items[0]?.click();
  const rows = [...doc.querySelectorAll("#detail tr")].map(tr => [tr.cells[0].textContent, tr.cells[1].textContent]);
  const copies = [];
  for (let i = 0; i < 2; i++) {
    doc.getElementById("status").textContent = "";
    doc.getElementById("copyAll").click();
    copies.push(await until(() => doc.getElementById("status").textContent, "copy"));
  }
  // The detail pane's own button copies the selected person (it once called itself and did nothing).
  doc.getElementById("status").textContent = "";
  [...doc.querySelectorAll("#detail button")].find(b => b.textContent == "Copy to address book").click();
  copies.push(await until(() => doc.getElementById("status").textContent, "copy one"));
  const book = MailServices.ab.directories.find(d => d.dirName == args.book);
  const cards = book ? book.childCards.map(c => ({ name: c.displayName, uid: c.UID, photo: !!c.photoURL, email: c.primaryEmail })) : null;
  resolve({ status, names: items.map(li => li.textContent), photos, rows, copies, cards });
`);

const tb = await connect(Number(port));
try {
  const a = await tb.run(save, [ID, { url, baseDn, bindDn: "", scopeFilter, bookName: BOOK }]);
  console.log("SAVE", JSON.stringify(a, null, 1));
  const s = await tb.run(searchAndCopy, [ID, { query, book: BOOK }]);
  console.log("SEARCH+COPY", JSON.stringify(s, null, 1));
  writeFileSync(`${shots}/people.png`, Buffer.from(await tb.screenshot(), "base64"));
} finally {
  tb.close();
}
