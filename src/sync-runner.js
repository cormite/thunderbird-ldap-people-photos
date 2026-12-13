/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Copies everyone in the directory scope into the local book. Runs in the
// background page only, one run at a time; the options page asks for a run
// with runtime.sendMessage({ sync: true }).
import { decodeEntry } from "./core/entry.js";
import { errorText } from "./core/details.js";
import { syncPeople, syncSummary, shouldSync, syncQuery } from "./core/sync.js";
import { loadState } from "./adapters/storage.js";
import { contactsAdapter } from "./adapters/addressbook.js";
import { searchAll } from "./core/partition.js";
import { referenceResolver } from "./core/references.js";
import { searchDirectory, cardRowsAvailable } from "./edition.js";

const SYNC_LIMIT = 5000;
let running = null;

async function run() {
  const { settings } = await loadState();
  const { server, filter, attributes } = syncQuery({ settings });
  const search = (f, limit = SYNC_LIMIT) => searchDirectory(server, f, attributes, limit);
  const { entries, truncated } = await searchAll(search, filter);
  const people = entries.map(e => decodeEntry(e, settings.photoAttributes));
  const counts = await syncPeople(contactsAdapter(messenger.addressBooks), settings.bookName, people,
    { prune: settings.prune, complete: !truncated, fields: settings.fields, labelledInNotes: settings.labelledInNotes || !cardRowsAvailable,
      resolve: await referenceResolver(search, people, settings.fields) });
  return syncSummary(counts, settings.bookName, { truncated });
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
