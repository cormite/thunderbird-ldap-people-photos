/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// The people page: search the directory, look at a card, copy people into the book.
import { searchSummary, cachedText } from "../core/details.js";
import { photoIssueText } from "../core/choices.js";
import { displayName, cardRows } from "../core/vcard.js";
import { syncPeople, syncSummary } from "../core/sync.js";
import { copyOptions, RESULT_LIMIT } from "../core/people.js";
import { findPeopleOrKept } from "../core/offline.js";
import { requireSettings } from "../core/settings.js";
import { loadState } from "../adapters/storage.js";
import { contacts, searchFor, keptSearches, cardRowsAvailable } from "../platform.js";
import { show, guard } from "./status.js";
import { $, el, cardTable, objectUrl } from "./dom.js";

let shown = null; // { settings, resolve, cached, people: [{ ...person, url }] } of the latest search
let latestSearch = 0;

// Copying writes to the address book, where the automatic copy may have put newer data.
const NO_COPY = "People from the cache are not copied. Search again when the directory can be reached.";

const nameOf = person => displayName(person, shown.settings.fields, shown.resolve);

const copyState = () => (shown.cached ? { disabled: true, title: NO_COPY } : { disabled: false, title: "" });

// The notice stays as long as the cached people do, whatever the status line says next.
function renderCached() {
  $("cached").textContent = shown.cached ? cachedText(shown.cached, at => new Date(at).toLocaleString()) : "";
  $("cached").hidden = !shown.cached;
}

function avatar(person) {
  return person.url ? el("img", { src: person.url, alt: "" }) : el("span", { className: "nophoto" });
}

function renderDetail(person) {
  const name = nameOf(person);
  const photo = person.url
    ? el("img", { src: person.url, alt: `Photo of ${name}` })
    : el("p", { textContent: photoIssueText(person, shown.settings.photoAttributes) });
  const copyButton = el("button", { textContent: "Copy to address book", onclick: guard(() => copy([person])), ...copyState() });
  $("detail").replaceChildren(el("h2", { textContent: name }), photo, el("div", { className: "row" }, copyButton),
    cardTable(cardRows(person, shown.settings.fields, shown.resolve)));
}

function select(index) {
  [...$("results").children].forEach((li, i) => li.setAttribute("aria-selected", String(i === index)));
  renderDetail(shown.people[index]);
}

function renderResults() {
  $("results").replaceChildren(...shown.people.map((p, i) =>
    el("li", { role: "option", onclick: () => select(i) }, avatar(p), el("span", { textContent: nameOf(p) }))));
  renderCached();
  Object.assign($("copyAll"), copyState());
  if (shown.people.length === 0) $("copyAll").disabled = true;
  $("detail").replaceChildren();
}

// The answer of the latest search, or null when a newer one was started meanwhile: a late
// answer, or a late failure, must not replace what the newer search shows.
async function latest(answer) {
  const mine = ++latestSearch;
  try {
    const result = await answer;
    return mine === latestSearch ? result : null;
  } catch (error) {
    if (mine === latestSearch) throw error;
    console.warn("An earlier search failed after a newer one was started.", error);
    return null;
  }
}

async function search(query) {
  const settings = requireSettings((await loadState()).settings);
  show("Searching…");
  const answer = await latest(findPeopleOrKept(searchFor(settings), keptSearches, settings, query));
  if (!answer) return;
  const { people, resolve, truncated, cached } = answer;
  shown?.people.forEach(p => p.url && URL.revokeObjectURL(p.url));
  shown = { settings, resolve, cached, people: people.map(p => ({ ...p, url: p.photo ? objectUrl(p.photo) : null })) };
  renderResults();
  show(searchSummary(shown.people, truncated, RESULT_LIMIT));
}

async function copy(list) {
  const { settings, resolve } = shown;
  const counts = await syncPeople(contacts(), settings.bookName, list,
    { ...copyOptions(settings, cardRowsAvailable), prune: false, resolve });
  show(syncSummary(counts, settings.bookName, { prune: false }));
}

$("search").addEventListener("submit", event => {
  event.preventDefault();
  guard(search)($("query").value);
});
$("copyAll").addEventListener("click", guard(() => copy(shown.people)));
