/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Options as typed, or as an administrator deployed them -> validated Settings,
// checked once where they enter.
//   Settings = { url, baseDn, bindDn, scopeFilter, bookName, photoAttributes: [name],
//                fields: [mapping row, see fields.js], labelledInNotes,
//                autoSync, syncHours, prune }
// Settings saved by 0.1.0 to 0.4.0 have no fields; migrateFields turns them into rows.

import { parseAttributeList } from "./attributes.js";
import { parseFilter } from "./filter.js";
import { parseFields, presetFields, PRESETS, DEFAULT_PRESET } from "./fields.js";
import { labelOf } from "./labels.js";
import { attributeKey, sameAttribute } from "./names.js";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

const parseUrl = raw => (URL.canParse(raw) ? new URL(raw) : null);

// Only scheme, host and port: credentials, path, query or fragment are refused.
function isBareServer(u) {
  return Boolean(u) && ["ldaps:", "ldap:"].includes(u.protocol) && Boolean(u.hostname)
    && !u.username && !u.password && !u.search && !u.hash && ["", "/"].includes(u.pathname);
}

function serverUrl(raw) {
  const u = parseUrl(raw);
  if (!isBareServer(u)) {
    throw new Error("The server address must look like ldaps://host:636, with nothing after the port.");
  }
  if (u.protocol === "ldap:" && !LOCAL_HOSTS.has(u.hostname)) {
    throw new Error("Use ldaps:// so the bind password is encrypted; plain ldap:// is allowed only to localhost.");
  }
  return `${u.protocol}//${u.host}`;
}

function scopeFilter(raw) {
  if (!raw) return "";
  try {
    return parseFilter(raw);
  } catch (error) {
    throw new Error(`The scope filter is not an LDAP filter: ${error.message}`, { cause: error });
  }
}

// Administrators' policies may hold "true"/"false" or 1/0 (the Windows registry has no
// booleans); anything else is refused rather than read as yes.
const YES_NO = new Map([[true, true], ["true", true], [1, true], ["1", true], [false, false], ["false", false], [0, false], ["0", false]]);

function yesNo(raw, fallback, label) {
  if (raw === undefined || raw === null) return fallback;
  if (!YES_NO.has(raw)) throw new Error(`"${label}" must be true or false.`);
  return YES_NO.get(raw);
}

function required(value, what) {
  if (!value) throw new Error(`Enter the ${what}.`);
  return value;
}

function syncHours(raw) {
  const hours = Number(raw ?? DEFAULTS.syncHours);
  if (!Number.isInteger(hours) || hours < 1 || hours > 168) {
    throw new Error("Copy automatically every 1 to 168 hours: enter a whole number between 1 and 168.");
  }
  return hours;
}

const LEGACY_SLOTS = { nickname: "nickname", role: "role" };

// 0.1.0-0.4.0 kept ticked attributes and (0.4.0) a card of Nickname, Role, Custom 1-4.
// Ticked attributes the default rows know keep their place; card choices keep theirs
// (Custom N becomes a row labelled with the attribute's name); the rest is dropped.
export function migrateFields(input) {
  if (input.fields) return { fields: parseFields(input.fields), dropped: [] };
  const ticked = input.attributes ?? PRESETS[DEFAULT_PRESET].fields.map(r => r.attribute);
  const isTicked = name => ticked.some(t => sameAttribute(t, name));
  const known = presetFields(DEFAULT_PRESET).filter(r => isTicked(r.attribute));
  const card = Object.entries(input.card ?? {}).filter(([k, v]) => k !== "notesRest" && v).map(([k, attribute]) =>
    LEGACY_SLOTS[k] ? { attribute, field: LEGACY_SLOTS[k], label: "" }
      : { attribute, field: "labelled", label: labelOf(attributeKey(attribute), { names: { [attributeKey(attribute)]: attribute } }) });
  const fields = parseFields([...known, ...card]);
  const kept = new Set(fields.map(r => attributeKey(r.attribute)));
  return { fields, dropped: ticked.filter(t => !kept.has(attributeKey(t))) };
}

function photoAttributes(input) {
  if (Array.isArray(input.photoAttributes)) return parseAttributeList(input.photoAttributes.filter(Boolean));
  if (input.photoAttribute === undefined) return [...PRESETS[DEFAULT_PRESET].photoAttributes];
  return input.photoAttribute ? parseAttributeList([input.photoAttribute]) : [];
}

export const DEFAULTS = Object.freeze({ autoSync: true, syncHours: 24, prune: true, labelledInNotes: false });

// Who to search when the settings name no scope filter.
export const DEFAULT_SCOPE = "(objectClass=person)";
export const scopeOf = settings => settings.scopeFilter || DEFAULT_SCOPE;

export function requireSettings(settings) {
  if (!settings) throw new Error("Save the add-on settings first.");
  return settings;
}

// A DN (one or more attribute=value parts; "CN=admin" alone is a DN too), or the
// sign-in names Active Directory also accepts in a bind:
// user@example.org (user principal name) and EXAMPLE\user (down-level logon name).
const RDN_START = /^(?:[A-Za-z][A-Za-z0-9-]*|\d+(?:\.\d+)+)=[^=]/;
const SIGN_IN_NAME = /^[^@\s]+@[^@\s]+$|^[^\\\s]+\\[^\\\s]+$/;

function bindDn(raw) {
  if (raw && !RDN_START.test(raw) && !SIGN_IN_NAME.test(raw)) {
    throw new Error("The bind DN must be a DN such as CN=Your Name,OU=Users,DC=example,DC=org, or a sign-in name such as you@example.org.");
  }
  return raw;
}

export function parseSettings(input) {
  const t = k => String(input[k] ?? "").trim();
  const fields = migrateFields(input).fields;
  if (!fields.length) throw new Error("Map at least one directory attribute to the contact card.");
  return {
    url: serverUrl(t("url")),
    baseDn: required(t("baseDn"), "base DN"),
    bindDn: bindDn(t("bindDn")),
    scopeFilter: scopeFilter(t("scopeFilter")),
    bookName: required(t("bookName"), "name of the local address book"),
    photoAttributes: photoAttributes(input),
    fields,
    labelledInNotes: yesNo(input.labelledInNotes, DEFAULTS.labelledInNotes, "Also list own rows in the notes"),
    autoSync: yesNo(input.autoSync, DEFAULTS.autoSync, "Copy automatically"),
    syncHours: syncHours(input.syncHours),
    prune: yesNo(input.prune, DEFAULTS.prune, "Remove people who left the directory"),
  };
}

export function directoryUrl(settings) {
  // RFC 4516: ? and # end the DN part of the URL, so they are escaped as well.
  const dn = encodeURI(settings.baseDn).replace(/[?#]/g, c => encodeURIComponent(c));
  return `${settings.url}/${dn}??sub?(objectclass=*)`;
}

// Where a search goes: the LDAP URL and the bind DN. Thunderbird keeps the password
// under this URL in its password manager.
export const serverOf = settings => ({ url: directoryUrl(settings), bindDn: settings.bindDn });

// What the settings page stores. Deployed settings live with the administrator; only
// the user's own bind DN is saved next to what was there before.
export function settingsToSave({ managed, local, typed }) {
  return managed ? { ...(local ?? {}), bindDn: typed.bindDn } : typed;
}

// What the settings page says when it opens settings saved by 0.1.0 to 0.4.0.
export function migrationNotice(local) {
  if (!local || local.fields) return null;
  const { dropped } = migrateFields(local);
  const lost = dropped.length
    ? ` These attributes were not carried over because they have no place on the card yet: ${dropped.join(", ")}. Add a row for any you need.`
    : "";
  return `Updated from an earlier version: the card rows below come from your earlier choices.${lost} Save to keep this.`;
}
