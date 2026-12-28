/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Saved state in storage.local, and the only module that names its keys: settings and
// settingsSavedAt; lastSync and lastSuccessAt from the automatic copy; directoryId, left
// by versions before 0.6, which registered an LDAP address book (see platform.js);
// searchIndex, searchClears and one "search:" key per kept search (see core/search-cache.js).
// Never a password.
// Settings an administrator deployed (storage.managed) take precedence; see core/managed.js.
import { effectiveSettings } from "../core/managed.js";
import { absentAsNull } from "./absent.js";

// storage.managed.get() rejects with "Managed storage manifest not found" when no
// policy is deployed (ext-storage.js). A policy that exists but cannot be read is an
// error: falling back to the user's own settings would drop the administrator's lock.
const NOTHING_DEPLOYED = /Managed storage manifest not found/;

export const managedData = () => absentAsNull(messenger.storage.managed.get(), NOTHING_DEPLOYED);

// Whether the people page has anything to search with. A policy that cannot be read
// counts as none here: the settings page opens instead and shows why.
export async function hasAnySettings() {
  if (await savedSettings()) return true;
  try {
    return Boolean(await managedData());
  } catch (error) {
    console.error(error);
    return false;
  }
}

export async function loadState() {
  return { settings: effectiveSettings(await managedData(), await savedSettings()) };
}

// The settings as saved, before any administrator's policy is applied.
export const savedSettings = async () => (await messenger.storage.local.get("settings")).settings;

export function saveSettings(settings, at) {
  return messenger.storage.local.set({ settings, settingsSavedAt: at });
}

// When the automatic copy last ran, last succeeded, and the settings were last saved.
export const syncTimes = () => messenger.storage.local.get(["lastSync", "lastSuccessAt", "settingsSavedAt"]);

export function storeSyncResult(result, at) {
  return messenger.storage.local.set({ lastSync: { at, ...result }, ...(result.ok ? { lastSuccessAt: at } : {}) });
}

export const lastSync = async () => (await messenger.storage.local.get("lastSync")).lastSync;

export function onLastSyncChange(show) {
  messenger.storage.onChanged.addListener(changes => {
    if (changes.lastSync) show(changes.lastSync.newValue);
  });
}

const searchKey = id => `search:${id}`;

// The store of core/search-cache.js. Records go before the index forgets them, so an
// interruption can leave an index line without its record (a search that is not found)
// but never a record that nothing would delete. The lock keeps two pages from replacing
// each other's index.
export const searchStore = {
  exclusive: work => navigator.locks.request("kept-searches", work),
  index: async () => (await messenger.storage.local.get("searchIndex")).searchIndex ?? [],
  record: async id => (await messenger.storage.local.get(searchKey(id)))[searchKey(id)],
  clears: async () => (await messenger.storage.local.get("searchClears")).searchClears ?? 0,
  async write({ index, add, remove, clears }) {
    if (remove.length) await messenger.storage.local.remove(remove.map(searchKey));
    await messenger.storage.local.set({ searchIndex: index, ...(add ? { [searchKey(add.id)]: add.answers } : {}),
      ...(clears === undefined ? {} : { searchClears: clears }) });
  },
};

export const oldDirectoryId = async () => (await messenger.storage.local.get("directoryId")).directoryId;
export const forgetOldDirectory = () => messenger.storage.local.remove("directoryId");
