/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Bind scenarios in a real Thunderbird: saved correct password, saved wrong password,
// no saved password with the prompt cancelled. Test server credentials only.
// Usage: node e2e/bind.mjs <marionettePort> <ldapUrl> <baseDn> <bindDn> <goodPassword> <query>
// Each step is its own short call: a modal password prompt would swallow a long-running script's reply.
import { connect } from "./marionette.mjs";

const [port, url, baseDn, bindDn, good, query] = process.argv.slice(2);
const ID = "ldap-people-photos@thunderbird-ldap-photo";
const sleep = ms => new Promise(r => setTimeout(r, ms));

const PRELUDE = `
  const [ID, a, resolve] = [arguments[0], arguments[1], arguments[arguments.length - 1]];
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
  const tabmail = Services.wm.getMostRecentWindow("mail:3pane").document.getElementById("tabmail");
  const policy = WebExtensionPolicy.getByID(ID);
  // Options fills its fields asynchronously and marks the form ready; typing earlier would be overwritten.
  const pageReady = (doc, path) => doc?.readyState == "complete" && doc.querySelector("form") && (!path.includes("options") || doc.querySelector("form").dataset.ready == "true");
  async function page(path) {
    const tab = tabmail.openTab("contentTab", { url: policy.getURL(path) + "?e2e=" + Date.now() } /* unique: tabmail reuses a tab with the same URL */);
    for (let i = 0; i < 100 && !(tab.browser.contentDocument?.readyState == "complete" && pageReady(tab.browser.contentDocument, path)); i++) await sleep(100);
    await sleep(400);
    return tab.browser.contentDocument;
  }
  const peopleDoc = () => tabmail.tabInfo.map(t => t.browser?.contentDocument).filter(d => d?.getElementById?.("results")).pop();
  // The URL the add-on searches (core/settings.js directoryUrl); the saved login is keyed on it.
  const ldapUrl = a => Services.io.newURI(a.url + "/" + encodeURI(a.baseDn) + "??sub?(objectclass=*)").QueryInterface(Ci.nsILDAPURL);
  const ldapBooks = () => MailServices.ab.directories.filter(d => d.dirType == Ci.nsIAbManager.LDAP_DIRECTORY_TYPE).length;
  function realmOf(u) { return [u.prePath, u.prePath + (u.pathQueryRef == "/" ? "" : u.pathQueryRef)]; }
`;
const call = (tb, body, args = {}) => tb.run(`${PRELUDE} (async () => { ${body} })().then(resolve, e => resolve({ error: String(e) }));`, [ID, args]);

const SAVE = `
  const opt = await page("src/ui/options.html");
  Object.entries({ url: a.url, baseDn: a.baseDn, bindDn: a.bindDn, scopeFilter: "(objectClass=inetOrgPerson)", bookName: "Bind test" })
    .forEach(([k, v]) => opt.getElementById(k).value = v);
  opt.querySelector("button[type=submit]").click();
  await sleep(1500);
  return { status: opt.getElementById("status").textContent, ldapBooks: ldapBooks() };
`;
const SET_LOGIN = `
  const [origin, realm] = realmOf(ldapUrl(a));
  for (const l of await Services.logins.searchLoginsAsync({ origin, httpRealm: realm })) await Services.logins.removeLoginAsync(l);
  if (a.password) {
    const info = Cc["@mozilla.org/login-manager/loginInfo;1"].createInstance(Ci.nsILoginInfo);
    info.init(origin, null, realm, "", a.password, "", "");
    await Services.logins.addLoginAsync(info);
  }
  return true;
`;
const START_SEARCH = `
  const doc = await page("src/ui/people.html");
  doc.getElementById("query").value = a.query;
  setTimeout(() => doc.querySelector("#search button[type=submit]").click(), 0);
  return true;
`;
const POLL = `
  const prompts = [...Services.wm.getEnumerator(null)].filter(w => w.location.href.includes("commonDialog"));
  prompts.forEach(w => w.document.querySelector("dialog").cancelDialog());
  const doc = peopleDoc();
  return { cancelled: prompts.length, status: doc.getElementById("status").textContent, error: doc.getElementById("status").className == "error" };
`;

const tb = await connect(Number(port));
try {
  console.log("save", JSON.stringify(await call(tb, SAVE, { url, baseDn, bindDn })));
  for (const [label, password] of [["saved-correct", good], ["saved-wrong", `wrong-${good}`], ["none-cancelled", null]]) {
    await call(tb, SET_LOGIN, { password, url, baseDn });
    await call(tb, START_SEARCH, { query });
    let prompted = 0, last;
    for (let i = 0; i < 50; i++) {
      await sleep(300);
      try {
        last = await call(tb, POLL);
        prompted += last.cancelled ?? 0;
      } catch (e) {
        // Marionette itself dismisses Thunderbird's password prompt (= the user pressing Cancel).
        if (!/unexpected alert open.*dismiss/.test(e.message)) throw e;
        prompted++;
        continue;
      }
      if (last.status && last.status !== "Searching…") break;
    }
    console.log(label, JSON.stringify({ prompted, status: last.status, error: last.error }));
  }
} finally {
  tb.close();
}
