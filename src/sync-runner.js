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
import { loadState } from "./ui/store.js";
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
  const counts = await syncPeople(messenger.addressBooks, settings.bookName, people,
    { prune: settings.prune, complete: !truncated, fields: settings.fields, labelledInNotes: settings.labelledInNotes || !cardRowsAvailable,
      resolve: await referenceResolver(search, people, settings.fields) });
  return syncSummary(counts, settings.bookName, truncated);
}

async function record(promise) {
  const at = Date.now();
  try {
    const text = await promise;
    await messenger.storage.local.set({ lastSync: { at, ok: true, text }, lastSuccessAt: at });
    return { ok: true, text };
  } catch (e) {
    const text = errorText(e);
    await messenger.storage.local.set({ lastSync: { at, ok: false, text } });
    return { ok: false, text };
  }
}

export function syncNow() {
  running ??= record(run()).finally(() => { running = null; });
  return running;
}

export async function syncIfDue(now = Date.now()) {
  const { settings } = await loadState().catch(() => ({ settings: null }));
  const { lastSuccessAt } = await messenger.storage.local.get("lastSuccessAt");
  return shouldSync(settings, lastSuccessAt, now) ? syncNow() : null;
}
