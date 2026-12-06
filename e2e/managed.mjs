/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Settings deployed by an administrator, end to end. Before starting Thunderbird, put a
// managed storage manifest for the add-on id in the user's ManagedStorage folder
// (macOS: ~/Library/Mozilla/ManagedStorage/<id>.json, { name, description, type: "storage", data }).
// Usage: E2E_ID=<id> node e2e/managed.mjs <marionettePort> <book> <personName>
//   1. without the settings page ever being opened, the hourly check's first run
//      (one minute after start) must fill the book;
//   2. the settings page must say the administrator set it up and lock the fields.
import { connect } from "./marionette.mjs";

const [port, book, personName] = process.argv.slice(2);
const ID = process.env.E2E_ID;

const WAIT_BOOK = `
  const [a, resolve] = [arguments[0], arguments[arguments.length - 1]];
  const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
  const b = MailServices.ab.directories.find(d => d.dirName == a.book);
  const card = b?.childCards.find(c => c.displayName == a.name);
  resolve(b ? { count: b.childCards.length, photo: !!card?.photoURL,
    labelled: card?.vCardProperties.getAllEntries("x-ldap-field").map(e => e.params["x-label"] + ": " + e.value) } : null);
`;
const OPTIONS = `
  const [a, resolve] = [arguments[0], arguments[arguments.length - 1]];
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const tabmail = Services.wm.getMostRecentWindow("mail:3pane").document.getElementById("tabmail");
  const tab = tabmail.openTab("contentTab", { url: WebExtensionPolicy.getByID(a.id).getURL("src/ui/options.html") });
  (async () => {
    for (let i = 0; i < 100; i++, await sleep(200)) {
      const d = tab.browser.contentDocument;
      if (d?.getElementById("form")?.dataset.ready == "true") {
        return { banner: !d.getElementById("managedBanner").hidden, serverLocked: d.getElementById("adminFields").disabled,
          rowsLocked: d.getElementById("adminFields2").disabled, bindEditable: !d.getElementById("bindDn").disabled,
          url: d.getElementById("url").value, adminHelpHidden: d.getElementById("forAdmins").hidden,
          rows: d.querySelectorAll("#mapping tbody tr").length, lastSync: d.getElementById("lastSync").textContent };
      }
    }
    return { error: "options page not ready" };
  })().then(resolve, e => resolve({ error: String(e) }));
`;

const tb = await connect(Number(port));
try {
  let state = null;
  for (let i = 0; i < 30 && !state?.count; i++) {
    await new Promise(r => setTimeout(r, 5000));
    state = await tb.run(WAIT_BOOK, [{ book, name: personName }]);
  }
  console.log("BOOK (settings page never opened)", JSON.stringify(state));
  console.log("OPTIONS", JSON.stringify(await tb.run(OPTIONS, [{ id: ID }]), null, 1));
} finally {
  process.exit(0);
}
