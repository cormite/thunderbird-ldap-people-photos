/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// The answers of earlier people searches, kept for the time the directory cannot be
// reached. A record holds every raw answer one search needed (the people, and the names
// their cards refer to), so the search can be run again on it exactly as before.
//
// Records belong to a scope: the server, the bind DN, the attributes and the scope
// filter they were read with. Nothing is ever shown under other settings, and keeping
// an answer under new settings removes those of the old ones.
//
// store (adapters/storage.js) offers:
//   exclusive(work)            runs work alone, across the add-on's pages
//   index() -> [{ id, scope, query, at, size }]
//   record(id) -> answers | undefined
//   write({ index, add: { id, answers } | null, remove: [id] })
import { requestedAttributes } from "./attributes.js";
import { serverOf } from "./settings.js";
import { checkedAnswer } from "./answer.js";

const DAY = 24 * 3600e3;
export const KEEP_MS = 30 * DAY;
// Counted in characters of JSON; the answers are base64 text, one byte each.
export const KEEP_SIZE = 50 * 1024 * 1024;

export const cacheScope = settings =>
  JSON.stringify([serverOf(settings), requestedAttributes(settings), settings.scopeFilter]);

// The directory compares names without regard to case, so "Anna" and "anna" are one search.
const recordId = (scope, query) => JSON.stringify([scope, query.trim().toLowerCase()]);

const isFresh = now => record => record.at <= now && now - record.at < KEEP_MS;

// The newest records that fit the size limit together.
function fitting(records) {
  let total = 0;
  return records.toSorted((a, b) => b.at - a.at).filter(r => (total += r.size) <= KEEP_SIZE);
}

const isAnswers = answers => Array.isArray(answers) && answers.every(pair => Array.isArray(pair) && typeof pair[0] === "string");

export function searchCache(store, now = Date.now) {
  // Replaces the index with keep(index), plus the record to add, and removes the rest.
  const replace = (keep, add = null) => store.exclusive(async () => {
    const before = await store.index();
    const index = keep(before);
    const kept = new Set(index.map(r => r.id));
    const remove = before.map(r => r.id).filter(id => !kept.has(id));
    if (add || remove.length) await store.write({ index, add, remove });
  });

  return {
    // answers: [[filter, answer]] of one search.
    async keep(settings, query, answers) {
      const scope = cacheScope(settings);
      const id = recordId(scope, query);
      const at = now();
      const size = JSON.stringify(answers).length;
      if (size > KEEP_SIZE) return;
      await replace(index => fitting([{ id, scope, query, at, size },
        ...index.filter(r => r.id !== id && r.scope === scope).filter(isFresh(at))]), { id, answers });
    },
    // -> { at, query, answers } or null, query as it was typed then. A record that cannot be read counts as none.
    async find(settings, query) {
      const id = recordId(cacheScope(settings), query);
      const entry = (await store.index()).filter(isFresh(now())).find(r => r.id === id);
      const answers = entry && await store.record(id);
      if (!isAnswers(answers)) return null;
      try {
        answers.forEach(([, answer]) => checkedAnswer(answer));
      } catch (error) {
        console.warn("A kept search could not be read and is not used.", error);
        return null;
      }
      return { at: entry.at, query: entry.query, answers };
    },
    // Removes what is too old and, with settings, what was read with other ones.
    tidy: settings => replace(index => index.filter(isFresh(now())).filter(r => !settings || r.scope === cacheScope(settings))),
    clear: () => replace(() => []),
  };
}
