/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Keeps a local address book equal to the people the directory returns.
// Every synced contact carries MARK: a fingerprint of its vCard and picture,
// so an unchanged person costs no write, and only marked contacts are ever
// removed (contacts the user adds by hand stay).
import { personToVCard } from "./vcard.js";
import { copyPerson, ensureLocalBook } from "./copy.js";
import { requestedAttributes } from "./attributes.js";
import { serverOf } from "./settings.js";
import { nameResolver } from "./resolve.js";

export const MARK = "X-LDAP-PEOPLE";
const MARK_LINE = new RegExp(`\\r?\\n${MARK}(?:;[^:\\r\\n]*)?:([^\\r\\n]*)`, "i");
const HOUR = 3600e3;

export const isDue = (lastAt, now, hours) => !lastAt || now - lastAt >= hours * HOUR;

export const shouldSync = (settings, lastSuccessAt, now) => Boolean(settings?.autoSync) && isDue(lastSuccessAt, now, settings.syncHours);

// What the directory is asked for a full copy: everyone in scope, with the ticked attributes.
export function syncQuery({ settings }) {
  if (!settings) throw new Error("Save the add-on settings first.");
  return { server: serverOf(settings), filter: settings.scopeFilter || "(objectClass=person)", attributes: requestedAttributes(settings) };
}

async function fingerprint(vCard, photo) {
  const text = new TextEncoder().encode(vCard);
  const bytes = new Uint8Array(text.length + (photo?.bytes.length ?? 0));
  bytes.set(text);
  if (photo) bytes.set(photo.bytes, text.length);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest.slice(0, 8)].map(b => b.toString(16).padStart(2, "0")).join("");
}

async function markedVCard(person, card) {
  const vCard = personToVCard(person, card);
  const mark = await fingerprint(vCard, person.photo);
  return { mark, vCard: vCard.replace(/END:VCARD\r\n$/, `${MARK}:${mark}\r\nEND:VCARD\r\n`) };
}

const markOf = vCard => MARK_LINE.exec(vCard ?? "")?.[1] ?? null;

// complete: the directory answer was not cut short; only then are leavers removed.
export async function syncPeople(ab, bookName, people, { prune = true, complete = true, fields = [], labelledInNotes = false, resolve } = {}) {
  const bookId = await ensureLocalBook(ab, bookName);
  const existing = new Map((await ab.contacts.list(bookId)).map(c => [c.id, markOf(c.vCard)]));
  const counts = { created: 0, updated: 0, moved: 0, unchanged: 0, removed: 0, skipped: 0 };
  const seen = new Set();
  const card = { fields, labelledInNotes, resolve: resolve ?? nameResolver(people, fields) };
  for (const person of people) {
    if (person.uid === null) { counts.skipped += 1; continue; }
    seen.add(person.uid);
    const { mark, vCard } = await markedVCard(person, card);
    if (existing.get(person.uid) === mark) { counts.unchanged += 1; continue; }
    counts[(await copyPerson(ab, bookId, person, vCard)).outcome] += 1;
  }
  if (prune && complete) {
    for (const [id, mark] of existing) {
      if (mark !== null && !seen.has(id)) { await ab.contacts.delete(id); counts.removed += 1; }
    }
  }
  return counts;
}

const PARTS = [["created", "new"], ["updated", "updated"], ["moved", "moved from another book"],
  ["unchanged", "unchanged"], ["removed", "removed"], ["skipped", "without an id skipped"]];

export function syncSummary(counts, bookName, truncated) {
  const copied = counts.created + counts.updated + counts.moved + counts.unchanged;
  const parts = PARTS.filter(([k]) => counts[k]).map(([k, label]) => `${counts[k]} ${label}`);
  const cut = truncated ? " The directory stopped early, so nobody was removed; narrow the scope filter." : "";
  return `Copied ${copied} ${copied === 1 ? "person" : "people"} to "${bookName}": ${parts.join(", ") || "nothing to do"}.${cut}`;
}
