/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// A settings page left open across an update, in Thunderbird's default (remote) mode.
// Usage: node e2e/upgrade.mjs <marionettePort> <newer.xpi>
// Install the current build in the test profile first; build <newer.xpi> by repacking it
// with a higher manifest version. Checks: the old page reloads itself into the new
// version on its first click; then, against the test LDAP server (ldap://127.0.0.1:3389,
// dc=example,dc=org, seeded with Anna Müller and Bruno Bianchi), a preview, a change of
// name clearing it, Enter previewing an e-mail address, and the picture size.
import { connect } from "./marionette.mjs";
const tb = await connect(Number(process.argv[2]));
const ID = "ldap-people-photos@thunderbird-ldap-photo";
// Runs code inside the settings tab (remote mode: through a frame script).
const page = body => tb.run(`const [ID, code, resolve] = [arguments[0], arguments[1], arguments[arguments.length-1]];
  const tabmail = Services.wm.getMostRecentWindow("mail:3pane").document.getElementById("tabmail");
  const tab = tabmail.tabInfo.find(t => t.browser?.currentURI?.spec.includes("options.html"));
  if (!tab) return resolve({ error: "no settings tab" });
  const mm = tab.browser.messageManager;
  const done = msg => { mm.removeMessageListener("e2e:r", done); resolve(msg.data); };
  mm.addMessageListener("e2e:r", done);
  mm.loadFrameScript("data:application/javascript," + encodeURIComponent(
    "(async () => { const w = content.wrappedJSObject; const d = content.document; const sleep = ms => new Promise(r => content.setTimeout(r, ms)); " + code + " })().then(r => sendAsyncMessage('e2e:r', r), e => sendAsyncMessage('e2e:r', { error: String(e) }));"), false);
  setTimeout(() => resolve({ timeout: true }), 30000);`, [ID, body]);
const chrome = body => tb.run(`const [ID, file, resolve] = [arguments[0], arguments[1], arguments[arguments.length-1]];
  (async () => { ${body} })().then(resolve, e => resolve({ error: String(e) }));`, [ID, process.argv[3]]);

console.log("open", JSON.stringify(await chrome(`
  const tabmail = Services.wm.getMostRecentWindow("mail:3pane").document.getElementById("tabmail");
  tabmail.openTab("contentTab", { url: WebExtensionPolicy.getByID(ID).getURL("src/ui/options.html") });
  await new Promise(r => setTimeout(r, 3000)); return "ok";`)));
console.log("mark", JSON.stringify(await page(`w.__old = 1; return { version: w.messenger.runtime.getManifest().version };`)));
console.log("upgrade", JSON.stringify(await chrome(`
  const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
  const install = await AddonManager.getInstallForFile(new FileUtils.File(file));
  await install.install(); await new Promise(r => setTimeout(r, 5000));
  return (await AddonManager.getAddonByID(ID)).version;`)));
console.log("after-upgrade (no action yet)", JSON.stringify(await page(`return { old: w.__old ?? null };`)));
console.log("click", JSON.stringify(await page(`content.setTimeout(() => d.getElementById("preview").click(), 100); return "clicked";`)));
await new Promise(r => setTimeout(r, 6000));
console.log("after", JSON.stringify(await page(`return { old: w.__old ?? null, version: w.messenger.runtime.getManifest().version };`)));
console.log("preview", JSON.stringify(await page(`
  const set = (id, v) => { d.getElementById(id).value = v; };
  set("url", "ldap://127.0.0.1:3389"); set("baseDn", "dc=example,dc=org"); set("bindDn", ""); set("scopeFilter", "(objectClass=inetOrgPerson)"); set("bookName", "Stale e2e");
  d.getElementById("preset").value = "inetOrgPerson"; d.getElementById("usePreset").click();
  const box = d.getElementById("previewName"), out = d.getElementById("previewOut"), st = d.getElementById("status");
  const until = async (fn, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) if (fn()) return true; return false; };
  box.value = "Anna"; d.getElementById("preview").click();
  await until(() => out.querySelector("h3"));
  const first = out.querySelector("h3")?.textContent;
  box.value = "bruno.bianchi@example.org"; box.dispatchEvent(new content.Event("input"));
  const clearedOnInput = out.children.length === 0;
  const t0 = Date.now();
  box.dispatchEvent(new content.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  await until(() => out.querySelector("h3"));
  return { first, clearedOnInput, second: out.querySelector("h3")?.textContent, ms: Date.now() - t0, status: st.textContent,
    imgWidth: out.querySelector("img")?.getBoundingClientRect().width ?? null };`)));
process.exit(0);
