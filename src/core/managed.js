/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Settings deployed by an administrator. Thunderbird hands them to the add-on through
// storage.managed, filled from the enterprise policy "3rdparty" (policies.json, macOS
// profile) or a managed storage manifest. Deployed settings are locked in the
// settings page. When the administrator leaves out bindDn, each user enters their own.
// The administrator may name a preset instead of listing rows: { "preset": "activeDirectory" }.
import { parseSettings } from "./settings.js";
import { PRESETS, presetFields } from "./fields.js";

export const EXTENSION_ID = "ldap-people-photos@thunderbird-ldap-photo";

function withPreset(data) {
  if (!data.preset) return data;
  if (!PRESETS[data.preset]) throw new Error(`The administrator's preset "${data.preset}" is unknown; use ${Object.keys(PRESETS).join(" or ")}.`);
  return { photoAttributes: [...PRESETS[data.preset].photoAttributes], fields: presetFields(data.preset), ...data };
}

// data: what storage.managed.get() returned, or null. local: the user's saved settings.
export function effectiveSettings(data, local) {
  if (!data || !Object.keys(data).length) return local ? { ...parseSettings(local), managed: false } : null;
  const ownBind = !data.bindDn;
  const settings = parseSettings({ ...withPreset(data), bindDn: data.bindDn ?? local?.bindDn ?? "" });
  return { ...settings, managed: true, ownBind };
}

const SHARED = ["url", "baseDn", "scopeFilter", "bookName", "photoAttributes", "fields", "labelledInNotes",
  "autoSync", "syncHours", "prune"];

// policies.json content an administrator can deploy to give everyone these settings.
// The bind DN is left out: it is personal, and each user then enters their own.
export function policyFor(settings) {
  const config = Object.fromEntries(SHARED.map(k => [k, settings[k]]));
  return { policies: { "3rdparty": { Extensions: { [EXTENSION_ID]: config } } } };
}
