/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Automatic copy ("sync") end to end in a real Thunderbird.
// Usage: node e2e/sync.mjs <marionettePort> <ldapUrl> <baseDn> <scopeFilter> <narrowFilter>
//   1. copy everyone, 2. copy again (all unchanged), 3. narrow the scope (the others are removed),
//   4. wait for the hourly alarm's first check (one minute after start) to copy on its own.
import { connect } from "./marionette.mjs";

const [port, url, baseDn, scopeFilter, narrowFilter] = process.argv.slice(2);
const ID = "ldap-people-photos@thunderbird-ldap-photo";
const BOOK = process.env.E2E_BOOK || "LDAP People (sync e2e)";

const PRELUDE = `
  const [ID, a, resolve] = [arguments[0], arguments[1], arguments[arguments.length - 1]];
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function until(fn, what, ms = 20000) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) { const v = fn(); if (v) return v; }
    throw new Error("timeout waiting for " + what);
  }
  const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
  const tabmail = Services.wm.getMostRecentWindow("mail:3pane").document.getElementById("tabmail");
  const policy = WebExtensionPolicy.getByID(ID);
  // Unique URL: tabmail reuses a tab with the same URL.
  async function page(path) {
    const tab = tabmail.openTab("contentTab", { url: policy.getURL(path) + "?e2e=" + Date.now() });
    return until(() => { const d = tab.browser.contentDocument; return d?.readyState == "complete" && d.querySelector("form")?.dataset.ready != "false" && d.querySelector("form") && d; }, path);
  }
  const statusOf = doc => doc.getElementById("status");
`;
const call = (tb, body, args) => tb.run(`${PRELUDE} (async () => { ${body} })().then(resolve, e => resolve({ error: String(e) }));`, [ID, args]);


const SYNC = `
  const doc = await page("src/ui/options.html");
  await until(() => doc.getElementById("form").dataset.ready == "true", "options ready");
  Object.entries({ url: a.url, baseDn: a.baseDn, bindDn: "", scopeFilter: a.filter, bookName: a.book })
    .forEach(([k, v]) => doc.getElementById(k).value = v);
  doc.getElementById("autoSync").checked = true;
  doc.getElementById("prune").checked = true;
  statusOf(doc).textContent = "";
  doc.getElementById(a.button).click();
  await until(() => /^(Copied|Saved)|rror|refused|Cannot|Activate/.test(statusOf(doc).textContent), "sync", 60000);
  return { status: statusOf(doc).textContent, last: doc.getElementById("lastSync").textContent };
`;
const CARDS = `
  const book = MailServices.ab.directories.find(d => d.dirName == a.book);
  return book ? book.childCards.map(c => ({ name: c.displayName, photo: !!c.photoURL,
    mark: c.vCardProperties.getFirstValue("x-ldap-people") })) : "no book";
`;

const tb = await connect(Number(port));
try {
  const show = async (label, r) => console.log(label, JSON.stringify(r), JSON.stringify(await call(tb, CARDS, { book: BOOK })));
  const step = filter => call(tb, SYNC, { url, baseDn, filter, book: BOOK, button: "syncNow" });
  if (process.env.E2E_ALARM) {
    await show("SAVE ONLY", await call(tb, SYNC, { url, baseDn, filter: scopeFilter, book: BOOK, button: "save" }));
  } else {
    await show("FIRST", await step(scopeFilter));
    await show("AGAIN", await step(scopeFilter));
    await show("NARROW", await step(narrowFilter));
  }
} finally {
  process.exit(0);
}
