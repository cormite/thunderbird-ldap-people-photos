/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// The standard edition with the helper program, in a real Thunderbird.
// Usage: node e2e/helper.mjs <marionettePort> <ldapUrl> <baseDn> <bindDn> <query> <step> [screenshotDir]
// step "page":   settings page shows the helper as installed, Notes forced on, the
//                set-password command; a copied card carries its own rows in Notes.
// step "bind":   a search with <bindDn>; prints what the people page reports
//                (run it before and after storing the password with set-password).
import { writeFileSync } from "node:fs";
import { connect } from "./marionette.mjs";

const [port, url, baseDn, bindDn, query, stepName, shots] = process.argv.slice(2);
const ID = "ldap-people-photos@thunderbird-ldap-photo";
const BOOK = "Helper e2e";

const PRELUDE = `
  const [ID, a, resolve] = [arguments[0], arguments[1], arguments[arguments.length - 1]];
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function until(fn, what, ms = 30000) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) { const v = fn(); if (v) return v; }
    throw new Error("timeout waiting for " + what);
  }
  const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
  const tabmail = Services.wm.getMostRecentWindow("mail:3pane").document.getElementById("tabmail");
  const policy = WebExtensionPolicy.getByID(ID);
  const pageReady = (doc, path) => doc?.readyState == "complete" && doc.querySelector("form") && (!path.includes("options") || doc.querySelector("form").dataset.ready == "true");
  async function page(path) {
    const tab = tabmail.openTab("contentTab", { url: policy.getURL(path) + "?e2e=" + Date.now() });
    await until(() => pageReady(tab.browser.contentDocument, path), path);
    await sleep(500);
    return tab.browser.contentDocument;
  }
`;
const call = (tb, body, args = {}) => tb.run(`${PRELUDE} (async () => { ${body} })().then(resolve, e => resolve({ error: String(e) }));`, [ID, args]);

const PAGE = `
  const opt = await page("src/ui/options.html");
  Object.entries({ url: a.url, baseDn: a.baseDn, bindDn: "", scopeFilter: "(objectClass=inetOrgPerson)", bookName: a.book })
    .forEach(([k, v]) => opt.getElementById(k).value = v);
  opt.querySelector("button[type=submit]").click();
  const status = await until(() => /Saved/.test(opt.getElementById("status").textContent) && opt.getElementById("status").textContent, "save");
  const helper = await until(() => !/Checking/.test(opt.getElementById("helperStatus").textContent) && opt.getElementById("helperStatus").textContent, "helper status");
  opt.getElementById("bindDn").value = a.bindDn;
  opt.getElementById("bindDn").dispatchEvent(new Event("input"));
  const notes = opt.getElementById("labelledInNotes");
  const result = { status, helper, helperBox: !opt.getElementById("helperBox").hidden, installHidden: opt.getElementById("helperInstall").hidden,
    command: opt.getElementById("passwordCommand").textContent, notesForced: notes.checked && notes.disabled, notesHint: !opt.getElementById("notesHint").hidden };
  opt.getElementById("bindDn").value = "";
  const people = await page("src/ui/people.html");
  people.getElementById("query").value = a.query;
  people.querySelector("#search button[type=submit]").click();
  await until(() => /found/i.test(people.getElementById("status").textContent) || people.getElementById("status").className == "error", "search");
  people.getElementById("copyAll").click();
  await until(() => /Copied/.test(people.getElementById("status").textContent), "copy");
  const book = MailServices.ab.directories.find(d => d.dirName == a.book);
  const card = book.childCards.find(c => c.displayName.startsWith("Anna"));
  result.notes = /^NOTE:(.*)$/m.exec(card.getProperty("_vCard", ""))?.[1] ?? ""; // "Notes" is not mapped for vCard-backed cards
  result.photo = !!card.photoURL;
  return result;
`;

const BIND = `
  const opt = await page("src/ui/options.html");
  opt.getElementById("bindDn").value = a.bindDn;
  opt.querySelector("button[type=submit]").click();
  await until(() => /Saved/.test(opt.getElementById("status").textContent), "save");
  const people = await page("src/ui/people.html");
  people.getElementById("query").value = a.query;
  people.querySelector("#search button[type=submit]").click();
  await until(() => /found/i.test(people.getElementById("status").textContent) || people.getElementById("status").className == "error", "search");
  return { status: people.getElementById("status").textContent, error: people.getElementById("status").className == "error" };
`;

const tb = await connect(Number(port));
try {
  const args = { url, baseDn, bindDn, query, book: BOOK };
  console.log(stepName, JSON.stringify(await call(tb, stepName === "bind" ? BIND : PAGE, args), null, 1));
  if (shots) writeFileSync(`${shots}/helper-${stepName}.png`, Buffer.from(await tb.screenshot(), "base64"));
} finally {
  tb.close();
}
