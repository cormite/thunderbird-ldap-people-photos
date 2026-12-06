/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { syncNow, syncIfDue } from "./sync-runner.js";
import { retireOldDirectory, managedData } from "./ui/store.js";
import { pong } from "./core/alive.js";

const ALARM = "ldap-people-sync";

// The toolbar button opens the people search; without settings it opens the options first.
messenger.action.onClicked.addListener(async () => {
  const { settings } = await messenger.storage.local.get("settings");
  if (!settings && !(await managedData())) return messenger.runtime.openOptionsPage();
  return messenger.tabs.create({ url: "src/ui/people.html" });
});

// Hourly check; the copy itself runs only when the interval in the settings has passed.
messenger.alarms.onAlarm.addListener(alarm => (alarm.name === ALARM ? syncIfDue() : undefined));

messenger.runtime.onMessage.addListener(message => (message?.sync ? syncNow() : undefined));
// Pages ask this before acting, to find out whether they belong to the installed version.
const VERSION = messenger.runtime.getManifest().version;
messenger.runtime.onMessage.addListener(message => {
  const reply = pong(message, VERSION);
  return reply ? Promise.resolve(reply) : undefined;
});

// Alarms do not survive a restart: create it whenever the background starts.
// The first check runs a minute after Thunderbird starts. The startup and install
// listeners make Thunderbird start this page by itself, which matters when an
// administrator deployed the settings and the user never opens them.
async function ensureAlarm() {
  if (!(await messenger.alarms.get(ALARM))) messenger.alarms.create(ALARM, { delayInMinutes: 1, periodInMinutes: 60 });
}
messenger.runtime.onStartup.addListener(ensureAlarm);
messenger.runtime.onInstalled.addListener(ensureAlarm);

ensureAlarm();
retireOldDirectory().catch(e => console.error(e));
