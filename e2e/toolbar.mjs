/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Clicks the add-on's toolbar button on the Mail tab and reports which page opened.
// Usage: node e2e/toolbar.mjs <marionettePort> <clearState:true|false>
import { connect } from "./marionette.mjs";

const [port, clear] = process.argv.slice(2);
const ID = "ldap-people-photos@thunderbird-ldap-photo";
const tb = await connect(Number(port));
try {
  console.log(JSON.stringify(await tb.run(`
    const [ID, clear, resolve] = [arguments[0], arguments[1], arguments[arguments.length - 1]];
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    (async () => {
      const win = Services.wm.getMostRecentWindow("mail:3pane");
      const tabmail = win.document.getElementById("tabmail");
      if (clear) {
        const { ExtensionStorageIDB } = ChromeUtils.importESModule("resource://gre/modules/ExtensionStorageIDB.sys.mjs");
        const policy = WebExtensionPolicy.getByID(ID);
        const db = await ExtensionStorageIDB.open(ExtensionStorageIDB.getStoragePrincipal(policy.extension));
        await db.clear();
      }
      while (tabmail.tabInfo.length > 1) tabmail.closeTab(tabmail.tabInfo[tabmail.tabInfo.length - 1]);
      tabmail.switchToTab(0);
      await sleep(500);
      const button = win.document.querySelector('button[extension="' + ID + '"]');
      if (!button) return { error: "no toolbar button" };
      const visible = button.checkVisibility();
      button.click();
      await sleep(1500);
      return { visible, tabs: tabmail.tabInfo.map(t => t.browser?.currentURI?.spec.split("/").pop() ?? t.mode.name) };
    })().then(resolve, e => resolve({ error: String(e) }));`, [ID, clear === "true"]), null, 1));
} finally {
  tb.close();
}
