/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { syncNow, syncIfDue } from "./sync-runner.js";
import { hasAnySettings } from "./adapters/storage.js";
import { retireOldDirectory, keptSearches } from "./platform.js";
import { pong, isSyncRequest } from "./core/alive.js";

const ALARM = "ldap-people-sync";
// Whether a copy is due is checked hourly, the first time a minute after start.
const CHECK = { delayInMinutes: 1, periodInMinutes: 60 };

// The toolbar button opens the people search; without settings it opens the options first.
messenger.action.onClicked.addListener(async () => {
  if (!(await hasAnySettings())) return messenger.runtime.openOptionsPage();
  return messenger.tabs.create({ url: "src/ui/people.html" });
});

// Kept searches are deleted after 30 days, whether or not anyone searches again, and
// when an administrator changed the settings they were read with.
const forgetOldSearches = () => keptSearches.tidy().catch(error => console.error("Old searches could not be deleted.", error));

// Hourly check; the copy itself runs only when the interval in the settings has passed.
// syncIfDue records every run's own failure; what reaches this catch is a failure to
// read the stored state, which only the console can show.
messenger.alarms.onAlarm.addListener(alarm => {
  if (alarm.name !== ALARM) return;
  forgetOldSearches();
  syncIfDue().catch(error => console.error("The automatic copy could not start.", error));
});

// Pages ask for a copy now, and (PING) whether they belong to the installed version.
const VERSION = messenger.runtime.getManifest().version;
messenger.runtime.onMessage.addListener(message => {
  if (isSyncRequest(message)) return syncNow();
  const reply = pong(message, VERSION);
  return reply ? Promise.resolve(reply) : undefined;
});

// Alarms do not survive a restart: create it whenever the background starts.
// The first check runs a minute after Thunderbird starts. The startup and install
// listeners make Thunderbird start this page by itself, which matters when an
// administrator deployed the settings and the user never opens them.
async function ensureAlarm() {
  if (!(await messenger.alarms.get(ALARM))) messenger.alarms.create(ALARM, CHECK);
}
messenger.runtime.onStartup.addListener(ensureAlarm);
messenger.runtime.onInstalled.addListener(ensureAlarm);

ensureAlarm();
retireOldDirectory().catch(e => console.error(e));
