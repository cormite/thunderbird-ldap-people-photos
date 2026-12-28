/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// The people page's search: live whenever the directory answers, and from the kept
// answers of the same earlier search when the connection fails.
import { findPeople } from "./people.js";
import { UnreachableError } from "./unreachable.js";

const NOTHING_KEPT = " No earlier result of this search is kept on this computer.";

// Keeping an answer is a convenience: a full disk must not turn a good search into a
// failed one.
const attempt = (work, what) => work.catch(error => {
  console.error(what, error);
  return null;
});

function recorded(search) {
  const answers = [];
  const recording = async (filter, limit) => {
    const answer = await search(filter, limit);
    answers.push([filter, answer]);
    return answer;
  };
  return { recording, answers };
}

function replay(answers) {
  const byFilter = new Map(answers);
  return async filter => {
    if (!byFilter.has(filter)) throw new Error("The kept search is incomplete.");
    return byFilter.get(filter);
  };
}

// -> what findPeople returns, plus cached: null, or { at, reason } when the people come
// from the search of that time because the directory could not be reached.
export async function findPeopleOrKept(search, cache, settings, query) {
  const { recording, answers } = recorded(search);
  try {
    const result = await findPeople(recording, settings, query);
    await attempt(cache.keep(settings, query, answers), "This search could not be kept for later.");
    return { ...result, cached: null };
  } catch (error) {
    if (!(error instanceof UnreachableError)) throw error;
    const kept = await attempt(cache.find(settings, query), "The kept searches could not be read.");
    if (!kept) throw new UnreachableError(error.message + NOTHING_KEPT, { cause: error });
    return { ...await findPeople(replay(kept.answers), settings, kept.query), cached: { at: kept.at, reason: error.message } };
  }
}
