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

function balanced(filter) {
  let depth = 0;
  for (const c of filter) {
    depth += c === "(" ? 1 : c === ")" ? -1 : 0;
    if (depth < 0) return false;
  }
  return depth === 0;
}

function required(value, what) {
  if (!value) throw new Error(`Enter the ${what}.`);
  return value;
}

function syncHours(raw) {
  const hours = Number(raw ?? 24);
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

export function parseSettings(input) {
  const t = k => String(input[k] ?? "").trim();
  const scopeFilter = t("scopeFilter");
  if (!balanced(scopeFilter)) throw new Error("The scope filter has unbalanced parentheses.");
  const fields = migrateFields(input).fields;
  if (!fields.length) throw new Error("Map at least one directory attribute to the contact card.");
  return {
    url: serverUrl(t("url")),
    baseDn: required(t("baseDn"), "base DN"),
    bindDn: t("bindDn"),
    scopeFilter,
    bookName: required(t("bookName"), "name of the local address book"),
    photoAttributes: photoAttributes(input),
    fields,
    labelledInNotes: input.labelledInNotes === true,
    autoSync: input.autoSync !== false,
    syncHours: syncHours(input.syncHours),
    prune: input.prune !== false,
  };
}

export function directoryUrl(settings) {
  return `${settings.url}/${encodeURI(settings.baseDn)}??sub?(objectclass=*)`;
}

// Where a search goes: the LDAP URL and the bind DN. Thunderbird keeps the password
// under this URL in its password manager.
export const serverOf = settings => ({ url: directoryUrl(settings), bindDn: settings.bindDn });
