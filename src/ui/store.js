/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Saved state in storage.local: { settings }. Never a password. directoryId is left by
// versions before 0.6, which registered an LDAP address book; see retireOldDirectory.
// Settings an administrator deployed (storage.managed) take precedence; see core/managed.js.
import { effectiveSettings } from "../core/managed.js";
import { removeOldDirectory } from "../edition.js";

// storage.managed.get() rejects when nothing is deployed.
export async function managedData() {
  try {
    return await messenger.storage.managed.get();
  } catch {
    return null;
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
