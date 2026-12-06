/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// The settings page, the preview and the contact card in a real Thunderbird.
// Usage: node e2e/card.mjs <marionettePort> <ldapUrl> <baseDn> <scopeFilter> <personName> [legacy]
//   1. start from the "Standard LDAP" rows, add Role and an own row whose label holds
//      quotes, a comma and an accent, preview the person, copy everyone;
//   2. read the person's card as the address book tab shows it;
//   3. edit the contact in Thunderbird and save: the own row must survive;
//   4. with "legacy": store 0.4.0-shaped settings and reopen the settings page, which
//      must turn them into rows and report what it dropped.
import { connect } from "./marionette.mjs";

const [port, url, baseDn, scopeFilter, personName, legacy] = process.argv.slice(2);
const ID = process.env.E2E_ID || "ldap-people-photos@thunderbird-ldap-photo";
const BOOK = process.env.E2E_BOOK || "Directory (card e2e)";
export const LABEL = 'Targa "auto", città';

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
  async function page(path) {
    const tab = tabmail.openTab("contentTab", { url: policy.getURL(path) + "?e2e=" + Date.now() });
    return until(() => { const d = tab.browser.contentDocument; return d?.readyState == "complete" && d.getElementById("form")?.dataset.ready == "true" && d; }, path);
  }
  const status = doc => doc.getElementById("status").textContent;
  async function press(doc, id, done, ms = 90000) {
    doc.getElementById("status").textContent = "";
    doc.getElementById(id).click();
    await until(() => done.test(status(doc)) || /rror|refused|Cannot|not an LDAP|Card row|Enter the/.test(status(doc)), id, ms);
    return status(doc);
  }
  async function cardView(name) {
    const book = MailServices.ab.directories.find(d => d.dirName == a.book);
    const card = book?.childCards.find(c => c.displayName == name);
    if (!card) return { error: "no card for " + name + " in " + a.book };
    tabmail.openTab("addressBookTab", {});
    const tab = tabmail.tabInfo.find(t => t.mode.name == "addressBookTab");
    const win = await until(() => tab.browser.contentWindow?.detailsPane && tab.browser.contentWindow, "address book");
    win.detailsPane.displayContact(card);
    const view = win.document.getElementById("viewContact");
    await win.document.l10n.translateFragment(view);
    await sleep(300);
    const text = sel => [...view.querySelectorAll(sel + " li")].map(li => li.innerText.replace(/\\s+/g, " ").trim());
    return { win, card, shown: {
      photo: !!card.photoURL,
      phones: text(".details-phone-numbers"),
      other: text(".details-other-info"),
      notes: view.querySelector(".details-notes").hidden ? "" : view.querySelector(".details-notes div").textContent,
    } };
  }
`;
const call = (tb, body, args) => tb.run(`${PRELUDE} (async () => { ${body} })().then(resolve, e => resolve({ error: String(e) }));`, [ID, args]);

const CONFIGURE = `
  const doc = await page("src/ui/options.html");
  Object.entries({ url: a.url, baseDn: a.baseDn, bindDn: "", scopeFilter: a.filter, bookName: a.book })
    .forEach(([k, v]) => doc.getElementById(k).value = v);
  doc.getElementById("preset").value = "inetOrgPerson";
  doc.getElementById("usePreset").click();
  const add = (field, attribute, label) => {
    doc.getElementById("addRow").click();
    const tr = doc.querySelector("#mapping tbody tr:last-child");
    const [select, labelBox, attrBox] = tr.querySelectorAll("select, input");
    select.value = field; select.dispatchEvent(new Event("change"));
    labelBox.value = label; labelBox.dispatchEvent(new Event("input"));
    attrBox.value = attribute; attrBox.dispatchEvent(new Event("input"));
  };
  add("role", "employeeType", "");
  add("labelled", "carLicense", a.label);
  doc.getElementById("previewName").value = a.name.split(" ")[0];
  const previewed = await press(doc, "preview", /card will show|first of|Nobody/);
  const preview = [...doc.querySelectorAll("#previewOut tr")].map(tr => tr.innerText.replace(/\\s+/g, " ").trim());
  const copied = await press(doc, "syncNow", /^Copied/);
  return { previewed, preview, picture: !!doc.querySelector("#previewOut img"), copied };
`;
const CARD = `
  const r = await cardView(a.name);
  return r.error ? r : r.shown;
`;
const EDIT = `
  const r = await cardView(a.name);
  if (r.error) return r;
  const { win, card } = r;
  win.detailsPane.editCurrent();
  await until(() => win.detailsPane.isEditing, "edit form");
  const nick = win.document.querySelector("vcard-nickname input");
  nick.value = "Edited"; nick.dispatchEvent(new win.Event("input", { bubbles: true }));
  await win.detailsPane.saveCurrentContact();
  await sleep(500);
  const book = MailServices.ab.directories.find(d => d.dirName == a.book);
  const saved = book.childCards.find(c => c.UID == card.UID);
  return { nickname: saved.vCardProperties.getFirstValue("nickname"),
    labelled: saved.vCardProperties.getAllEntries("x-ldap-field").map(e => [e.params["x-label"], e.value]) };
`;
const LEGACY = `
  const doc0 = await page("src/ui/options.html");
  const messenger = doc0.defaultView.wrappedJSObject.messenger;
  const old = { url: a.url, baseDn: a.baseDn, bindDn: "", scopeFilter: a.filter, bookName: a.book,
    attributes: ["displayName", "mail", "title", "memberOf", "lastLogon"], photoAttribute: "jpegPhoto",
    card: { nickname: "", role: "employeeType", custom1: "carLicense", custom2: "manager", custom3: "", custom4: "", notesRest: true },
    autoSync: true, syncHours: 24, prune: true };
  await messenger.storage.local.set(Cu.cloneInto({ settings: old }, doc0.defaultView));
  const doc = await page("src/ui/options.html");
  const rows = [...doc.querySelectorAll("#mapping tbody tr")].map(tr => {
    const [select, label, attr] = tr.querySelectorAll("select, input");
    return [select.value, label.hidden ? "" : label.value, attr.value];
  });
  return { status: status(doc), rows };
`;

const tb = await connect(Number(port));
try {
  const base = { url, baseDn, filter: scopeFilter, book: BOOK, name: personName, label: LABEL };
  console.log("CONFIGURE", JSON.stringify(await call(tb, CONFIGURE, base), null, 1));
  console.log("CARD", JSON.stringify(await call(tb, CARD, base), null, 1));
  console.log("EDIT", JSON.stringify(await call(tb, EDIT, base), null, 1));
  if (legacy) console.log("LEGACY", JSON.stringify(await call(tb, LEGACY, base), null, 1));
} finally {
  process.exit(0);
}
