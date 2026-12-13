/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Keeps a local address book equal to the people the directory returns.
// Every synced contact carries MARK: a fingerprint of its vCard and picture,
// so an unchanged person costs no write, and only marked contacts are ever
// removed (contacts the user adds by hand stay).
import { personToVCard, displayName } from "./vcard.js";
import { copyPerson, OUTCOMES } from "./copy.js";
import { hasStableId, PHOTO_ISSUE } from "./entry.js";
import { requestedAttributes } from "./attributes.js";
import { serverOf } from "./settings.js";
import { nameResolver } from "./resolve.js";

export const MARK = "X-LDAP-PEOPLE";
const MARK_LINE = new RegExp(`\\r?\\n${MARK}(?:;[^:\\r\\n]*)?:([^\\r\\n]*)`, "i");
const HOUR = 3600e3;

export const isDue = (lastAt, now, hours) => !lastAt || now - lastAt >= hours * HOUR;

export const shouldSync = (settings, lastSuccessAt, now) => Boolean(settings?.autoSync) && isDue(lastSuccessAt, now, settings.syncHours);

// What the directory is asked for a full copy: everyone in scope, with the ticked attributes.

async function fingerprint(vCard, photo) {
  const text = new TextEncoder().encode(vCard);
  const bytes = new Uint8Array(text.length + (photo?.bytes.length ?? 0));
  bytes.set(text);
  if (photo) bytes.set(photo.bytes, text.length);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest.slice(0, 8)].map(b => b.toString(16).padStart(2, "0")).join("");
}

// A mark that no fingerprint equals: the contact is the add-on's, and the next run
// writes it again. Left when its picture could not be stored.
const UNFINISHED = "unfinished";

// Written with every picture the add-on stores, so it knows later which pictures are
// its own to remove: never one the user set on a contact copied without a picture.
const PICTURE = "X-LDAP-PHOTO";
const PICTURE_LINE = new RegExp(`\\r?\\n${PICTURE}(?:;[^:\\r\\n]*)?:yes[ \\t]*(?=\\r?\\n)`, "i");

// dropPicture: the directory no longer has a picture for this person (not one left
// out as too large or not an image) and the one on the card is the add-on's. Until it
// is gone, the unfinished copy keeps saying so, so a failed removal is tried again.
async function markedCards(person, card, earlier) {
  const own = person.photo ? [[PICTURE, "yes"]] : [];
  const mark = await fingerprint(personToVCard(person, card, own), person.photo);
  const dropPicture = person.photoIssue === PHOTO_ISSUE.MISSING && PICTURE_LINE.test(earlier ?? "");
  const pending = dropPicture ? [[PICTURE, "yes"]] : own;
  return {
    mark,
    vCard: personToVCard(person, card, [...own, [MARK, mark]]),
    unfinished: personToVCard(person, card, [...pending, [MARK, UNFINISHED]]),
    dropPicture,
  };
}

const markOf = vCard => MARK_LINE.exec(vCard ?? "")?.[1] ?? null;

// Leavers are removed only when the answer proves they left: it was not cut short,
// it is not empty, every person in it had an id, and every one of them was written.
// A person whose id could not be read (a bind without access to objectGUID, for
// example) may well be in the book.
const provesLeavers = (complete, counts, seen) => complete && counts.skipped === 0 && counts.failed === 0 && seen.size > 0;

const noCounts = () => ({ ...Object.fromEntries(OUTCOMES.map(o => [o, 0])), unchanged: 0, removed: 0, held: 0, skipped: 0, failed: 0, failures: [], picturesLeft: 0 });

// Writes people into the named local book, each marked as the add-on's copy, and with
// prune removes the marked contacts that are no longer in the directory. One person
// who cannot be written is reported in counts.failures; the others are still written.
export async function syncPeople(contacts, bookName, people, { prune = true, complete = true, fields = [], labelledInNotes, resolve } = {}) {
  const bookId = await contacts.ensureBook(bookName);
  const earlier = await contacts.list(bookId);
  const markById = new Map(earlier.map(c => [c.id, markOf(c.vCard)]));
  const vCardById = new Map(earlier.map(c => [c.id, c.vCard]));
  const counts = noCounts();
  const seen = new Set();
  const card = { fields, labelledInNotes, resolve: resolve ?? nameResolver(people, fields) };
  for (const person of people) {
    if (!hasStableId(person)) { counts.skipped += 1; continue; }
    seen.add(person.uid);
    const cards = await markedCards(person, card, vCardById.get(person.uid));
    if (markById.get(person.uid) === cards.mark) { counts.unchanged += 1; continue; }
    try {
      const { outcome, pictureLeft } = await copyPerson(contacts, bookId, person, cards);
      counts[outcome] += 1;
      if (pictureLeft) counts.picturesLeft += 1;
    } catch (error) {
      counts.failed += 1;
      counts.failures.push(`${displayName(person, fields, card.resolve)} (${error.message})`);
    }
  }
  if (prune && provesLeavers(complete, counts, seen)) await removeLeavers(contacts, markById, seen, counts);
  return counts;
}

// More leavers than this share of the copied people, in one run, looks like a changed
// scope filter or a directory answering for a part only, not like people leaving.
const MOST = 0.5;
const FEW = 10;

// Removes the contacts an earlier sync wrote (they carry a mark) that are no longer in
// the directory. Contacts without a mark were added by hand and stay.
async function removeLeavers(contacts, markById, seen, counts) {
  const copied = [...markById].filter(([, mark]) => mark !== null);
  const leavers = copied.filter(([id]) => !seen.has(id)).map(([id]) => id);
  if (leavers.length > FEW && leavers.length > copied.length * MOST) {
    counts.held = leavers.length;
    counts.copiedBefore = copied.length;
    return;
  }
  for (const id of leavers) await contacts.remove(id);
  counts.removed = leavers.length;
}

const PARTS = [["created", "new"], ["updated", "updated"], ["moved", "moved from another book"],
  ["unchanged", "unchanged"], ["removed", "removed"], ["skipped", "without an id skipped"]];

const SHOWN_FAILURES = 5;

function picturesNote({ picturesLeft }) {
  if (!picturesLeft) return "";
  const one = picturesLeft === 1;
  return ` ${picturesLeft} ${one ? "picture" : "pictures"} removed in the directory ${one ? "is" : "are"} still on ${one ? "its card" : "their cards"}: `
    + `Thunderbird lets this edition of the add-on set pictures but not remove them; remove ${one ? "it" : "them"} on the card if ${one ? "it" : "they"} should go.`;
}

function failureNote({ failed, failures }) {
  if (!failed) return "";
  const more = failed > SHOWN_FAILURES ? `, and ${failed - SHOWN_FAILURES} more` : "";
  return ` ${failed} could not be written: ${failures.slice(0, SHOWN_FAILURES).join("; ")}${more}.`;
}

// Why nobody was removed, when removal was asked for and held back.
function heldBackNote(counts, truncated, copied) {
  if (truncated) return " The directory stopped early, so nobody was removed; narrow the scope filter.";
  if (counts.skipped) return " Nobody was removed, because people without a readable id may still be in the book.";
  if (counts.failed) return " Nobody was removed, because not everyone could be written.";
  if (counts.held) return ` Nobody was removed: ${counts.held} of ${counts.copiedBefore} copied people are not in the directory's answer, `
    + "which looks like a changed scope filter rather than people leaving. If they did leave, delete their contacts by hand; "
    + "the add-on removes leavers by itself again once fewer than half are missing.";
  if (copied === 0) return " Nobody was removed, because the directory answered with nobody; check the scope filter.";
  return "";
}

export function syncSummary(counts, bookName, { truncated = false, prune = true } = {}) {
  const copied = counts.created + counts.updated + counts.moved + counts.unchanged;
  const parts = PARTS.filter(([k]) => counts[k]).map(([k, label]) => `${counts[k]} ${label}`);
  const held = prune ? heldBackNote(counts, truncated, copied) : "";
  return `Copied ${copied} ${copied === 1 ? "person" : "people"} to "${bookName}": ${parts.join(", ") || "nothing to do"}.${failureNote(counts)}${picturesNote(counts)}${held}`;
}
