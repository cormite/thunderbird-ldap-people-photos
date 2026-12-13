/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { buildPeopleFilter } from "../core/filter.js";
import { requestedAttributes } from "../core/attributes.js";
import { photoIssueText } from "../core/choices.js";
import { referenceResolver } from "../core/references.js";
import { decodeEntry } from "../core/entry.js";
import { displayName, cardRows } from "../core/vcard.js";
import { searchSummary } from "../core/details.js";
import { show, fail, upToDate } from "./status.js";
import { copyPeople } from "../core/copy.js";
import { contactsAdapter } from "../adapters/addressbook.js";
import { loadState } from "../adapters/storage.js";
import { serverOf } from "../core/settings.js";
import { searchDirectory, cardRowsAvailable } from "../edition.js";

const RESULT_LIMIT = 50;
const $ = id => document.getElementById(id);
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

let people = [];
let urls = [];
let latestSearch = 0;
let current = null; // { settings, resolve } of the latest search

function photoUrl(person) {
  if (!person.photo) return null;
  const url = URL.createObjectURL(new Blob([person.photo.bytes], { type: person.photo.mime }));
  urls.push(url);
  return url;
}

function avatar(person) {
  return person.url ? el("img", { src: person.url, alt: "" }) : el("span", { className: "nophoto" });
}

function renderDetail(person) {
  const name = displayName(person, current.settings.fields, current.resolve);
  const table = el("table", {}, ...cardRows(person, current.settings.fields, current.resolve).map(([k, v]) => el("tr", {}, el("th", { textContent: k }), el("td", { textContent: v }))));
  const copyButton = el("button", { textContent: "Copy to address book", onclick: () => guard(copy)([person]) });
  const photo = person.url ? el("img", { src: person.url, alt: `Photo of ${name}` }) : el("p", { textContent: photoIssueText(person, current.settings.photoAttributes) });
  $("detail").replaceChildren(el("h2", { textContent: name }), photo, el("div", { className: "row" }, copyButton), table);
}

function select(index) {
  [...$("results").children].forEach((li, i) => li.setAttribute("aria-selected", String(i === index)));
  renderDetail(people[index]);
}

function renderResults() {
  $("results").replaceChildren(...people.map((p, i) =>
    el("li", { role: "option", onclick: () => select(i) }, avatar(p), el("span", { textContent: displayName(p, current.settings.fields, current.resolve) }))));
  $("copyAll").disabled = people.length === 0;
  $("detail").replaceChildren();
}

async function requireSettings() {
  const state = await loadState();
  if (!state.settings) throw new Error("Save the add-on settings first.");
  return state;
}

async function search(query) {
  const { settings } = await requireSettings();
  const server = serverOf(settings);
  const filter = buildPeopleFilter(query, settings.scopeFilter);
  show("Searching…");
  const mine = ++latestSearch;
  const ldap = (f, limit) => searchDirectory(server, f, requestedAttributes(settings), limit);
  const { entries, truncated } = await ldap(filter, RESULT_LIMIT);
  const found = entries.map(e => decodeEntry(e, settings.photoAttributes));
  const resolve = await referenceResolver(ldap, found, settings.fields);
  if (mine !== latestSearch) return; // a newer search was started meanwhile; drop this answer
  urls.forEach(URL.revokeObjectURL);
  urls = [];
  current = { settings, resolve };
  const nameOf = p => displayName(p, settings.fields, resolve);
  people = found.map(p => ({ ...p, url: photoUrl(p) }));
  people.sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  renderResults();
  show(searchSummary(people, truncated, RESULT_LIMIT));
}

async function copy(list) {
  const { settings, resolve } = current;
  const { created, updated, moved } = await copyPeople(contactsAdapter(messenger.addressBooks), settings.bookName, list,
    { fields: settings.fields, labelledInNotes: settings.labelledInNotes || !cardRowsAvailable, resolve });
  const fromElsewhere = moved ? `, ${moved} moved from another book` : "";
  show(`Copied to "${settings.bookName}": ${created} new, ${updated} updated${fromElsewhere}.`);
}

const guard = fn => (...args) => upToDate().then(ok => ok && fn(...args)).catch(fail);

$("search").addEventListener("submit", event => {
  event.preventDefault();
  guard(search)($("query").value);
});
$("copyAll").addEventListener("click", () => guard(copy)(people));
