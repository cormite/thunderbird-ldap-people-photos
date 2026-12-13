/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// The people page: search the directory, look at a card, copy people into the book.
import { searchSummary } from "../core/details.js";
import { photoIssueText } from "../core/choices.js";
import { displayName, cardRows } from "../core/vcard.js";
import { syncPeople, syncSummary } from "../core/sync.js";
import { findPeople, copyOptions, directorySearch, RESULT_LIMIT } from "../core/people.js";
import { requireSettings } from "../core/settings.js";
import { contactsAdapter } from "../adapters/addressbook.js";
import { loadState } from "../adapters/storage.js";
import { searchDirectory, cardRowsAvailable } from "../edition.js";
import { show, guard } from "./status.js";
import { $, el, cardTable, objectUrl } from "./dom.js";

let shown = null; // { settings, resolve, people: [{ ...person, url }] } of the latest search
let latestSearch = 0;

const nameOf = person => displayName(person, shown.settings.fields, shown.resolve);

function avatar(person) {
  return person.url ? el("img", { src: person.url, alt: "" }) : el("span", { className: "nophoto" });
}

function renderDetail(person) {
  const name = nameOf(person);
  const photo = person.url
    ? el("img", { src: person.url, alt: `Photo of ${name}` })
    : el("p", { textContent: photoIssueText(person, shown.settings.photoAttributes) });
  const copyButton = el("button", { textContent: "Copy to address book", onclick: guard(() => copy([person])) });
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
  $("copyAll").disabled = shown.people.length === 0;
  $("detail").replaceChildren();
}

async function search(query) {
  const settings = requireSettings((await loadState()).settings);
  show("Searching…");
  const mine = ++latestSearch;
  const { people, resolve, truncated } = await findPeople(directorySearch(searchDirectory, settings), settings, query);
  if (mine !== latestSearch) return; // a newer search was started meanwhile; drop this answer
  shown?.people.forEach(p => p.url && URL.revokeObjectURL(p.url));
  shown = { settings, resolve, people: people.map(p => ({ ...p, url: p.photo ? objectUrl(p.photo) : null })) };
  renderResults();
  show(searchSummary(shown.people, truncated, RESULT_LIMIT));
}

async function copy(list) {
  const { settings, resolve } = shown;
  const counts = await syncPeople(contactsAdapter(messenger.addressBooks), settings.bookName, list,
    { ...copyOptions(settings, cardRowsAvailable), prune: false, resolve });
  show(syncSummary(counts, settings.bookName, { prune: false }));
}

$("search").addEventListener("submit", event => {
  event.preventDefault();
  guard(search)($("query").value);
});
$("copyAll").addEventListener("click", guard(() => copy(shown.people)));
