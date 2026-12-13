/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Saved state in storage.local: { settings }. Never a password. directoryId is left by
// versions before 0.6, which registered an LDAP address book; see retireOldDirectory.
// Settings an administrator deployed (storage.managed) take precedence; see core/managed.js.
import { effectiveSettings } from "../core/managed.js";
import { absentAsNull } from "./absent.js";
import { removeOldDirectory } from "../edition.js";

// storage.managed.get() rejects with "Managed storage manifest not found" when no
// policy is deployed (ext-storage.js). A policy that exists but cannot be read is an
// error: falling back to the user's own settings would drop the administrator's lock.
const NOTHING_DEPLOYED = /Managed storage manifest not found/;

export const managedData = () => absentAsNull(messenger.storage.managed.get(), NOTHING_DEPLOYED);

// Whether the people page has anything to search with. A policy that cannot be read
// counts as none here: the settings page opens instead and shows why.
export async function hasAnySettings() {
  const { settings } = await messenger.storage.local.get("settings");
  if (settings) return true;
  try {
    return Boolean(await managedData());
  } catch (error) {
    console.error(error);
    return false;
  }
}

export async function loadState() {
  const { settings } = await messenger.storage.local.get("settings");
  return { settings: effectiveSettings(await managedData(), settings) };
}

export function saveState(state) {
  return messenger.storage.local.set(state);
}

// Versions before 0.6 registered an LDAP address book ("LDAP: host") only to run their
// searches; next to the local book it looked like a duplicate. Remove that one, once.
export async function retireOldDirectory() {
  const { directoryId } = await messenger.storage.local.get("directoryId");
  if (!directoryId) return;
  await removeOldDirectory(directoryId);
  await messenger.storage.local.remove("directoryId");
}
