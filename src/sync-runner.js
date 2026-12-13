/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Copies everyone in the directory scope into the local book. Runs in the
// background page only, one run at a time; the options page asks for a run
// with runtime.sendMessage({ sync: true }).
import { errorText } from "./core/details.js";
import { shouldSync } from "./core/sync.js";
import { copyEveryone, directorySearch } from "./core/people.js";
import { requireSettings } from "./core/settings.js";
import { loadState } from "./adapters/storage.js";
import { contactsAdapter } from "./adapters/addressbook.js";
import { searchDirectory, cardRowsAvailable } from "./edition.js";

let running = null;

async function run() {
  const settings = requireSettings((await loadState()).settings);
  return copyEveryone(directorySearch(searchDirectory, settings), contactsAdapter(messenger.addressBooks), settings, cardRowsAvailable);
}

async function outcome(promise) {
  try {
    return { ok: true, text: await promise };
  } catch (error) {
    return { ok: false, text: errorText(error) };
  }
}

// The run's result is what the caller gets; a failure to store it is logged and does
// not turn a finished copy into a failed one.
async function record(promise, at) {
  const result = await outcome(promise);
  const stored = { lastSync: { at, ...result }, ...(result.ok ? { lastSuccessAt: at } : {}) };
  await messenger.storage.local.set(stored).catch(error => console.error("The copy's result could not be stored.", error));
  return result;
}

export function syncNow(now = Date.now()) {
  running ??= record(run(), now).finally(() => { running = null; });
  return running;
}

// Settings that cannot be read are recorded as a failed run once a day, so the settings
// page says why nothing is copied.
const UNREADABLE_SETTINGS_CHECK = { autoSync: true, syncHours: 24 };

// The interval counts from the last attempt, not the last success: a run that fails
// (a wrong or expired password, say) is not retried every hour, where repeated failed
// binds could lock the directory account. Saving the settings after a failure makes
// the next hourly check try again with them.
export function lastAttemptToCount({ lastSync, lastSuccessAt, settingsSavedAt }) {
  const lastAttempt = lastSync?.at ?? lastSuccessAt;
  const fixedSince = lastSync?.ok === false && settingsSavedAt > lastSync.at;
  return fixedSince ? undefined : lastAttempt;
}

export async function syncIfDue(now = Date.now()) {
  const stored = await messenger.storage.local.get(["lastSync", "lastSuccessAt", "settingsSavedAt"]);
  let settings;
  try {
    ({ settings } = await loadState());
  } catch (error) {
    return shouldSync(UNREADABLE_SETTINGS_CHECK, stored.lastSync?.at, now) ? record(Promise.reject(error), now) : null;
  }
  return shouldSync(settings, lastAttemptToCount(stored), now) ? syncNow(now) : null;
}
