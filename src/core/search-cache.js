/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// The answers of earlier people searches, kept for the time the directory cannot be
// reached. A record holds every raw answer one search needed (the people, and the names
// their cards refer to), so the search can be run again on it exactly as before.
//
// Records belong to a scope: the server, the bind DN, the attributes and the scope
// filter they were read with. Nothing is ever shown under other settings, and what was
// read with old ones is removed. A search still running when the settings change, or when
// the user deletes the kept searches, is not kept.
//
// currentSettings() -> the settings in force now, or null
//
// store (adapters/storage.js) offers:
//   exclusive(work)            runs work alone, across the add-on's pages
//   index() -> [{ id, scope, query, at, size }]
//   record(id) -> answers | undefined
//   clears() -> how many times everything was deleted
//   write({ index, add: { id, answers } | null, remove: [id], clears? })
import { requestedAttributes } from "./attributes.js";
import { serverOf } from "./settings.js";
import { checkedAnswer } from "./answer.js";

const DAY = 24 * 3600e3;
export const KEEP_MS = 30 * DAY;
// Counted in characters of JSON; the answers are base64 text, one byte each.
export const KEEP_SIZE = 50 * 1024 * 1024;

export const cacheScope = settings => settings &&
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

export function searchCache(store, currentSettings, now = Date.now) {
  // Replaces the index with keep(index), plus the record to add, and removes the rest.
  async function replace(keep, add = null, clears = undefined) {
    const before = await store.index();
    const index = keep(before);
    const kept = new Set(index.map(r => r.id));
    const remove = before.map(r => r.id).filter(id => !kept.has(id));
    if (add || remove.length || clears !== undefined) await store.write({ index, add, remove, clears });
  }

  return {
    // Called before a search: what keep() needs to tell whether everything was deleted since.
    start: () => store.clears(),
    // answers: [[filter, answer]] of one search; started: what start() gave before it.
    async keep(settings, query, answers, started) {
      const scope = cacheScope(settings);
      const id = recordId(scope, query);
      const size = JSON.stringify(answers).length;
      if (size > KEEP_SIZE) return;
      await store.exclusive(async () => {
        if (await store.clears() !== started || cacheScope(await currentSettings()) !== scope) return;
        const at = now();
        await replace(index => fitting([{ id, scope, query, at, size },
          ...index.filter(r => r.id !== id && r.scope === scope).filter(isFresh(at))]), { id, answers });
      });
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
    // Removes what is too old, then what was read with other settings than today's. The
    // first does not wait for the second: settings that cannot be read keep nothing alive.
    tidy: () => store.exclusive(async () => {
      await replace(index => index.filter(isFresh(now())));
      const scope = cacheScope(await currentSettings());
      await replace(index => index.filter(r => r.scope === scope));
    }),
    clear: () => store.exclusive(async () => replace(() => [], null, await store.clears() + 1)),
  };
}
