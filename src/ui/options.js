/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { parseSettings, DEFAULTS, scopeOf, settingsToSave, migrationNotice } from "../core/settings.js";
import { DISCOVERY_ATTRIBUTES, discoverAttributes } from "../core/attributes.js";
import { lastSyncText } from "../core/details.js";
import { SYNC } from "../core/alive.js";
import { attributeSuggestions, suggestionText, photoCandidates, photoIssueText } from "../core/choices.js";
import { FIELDS, PRESETS, DEFAULT_PRESET, presetFields } from "../core/fields.js";
import { policyFor } from "../core/managed.js";
import { previewPerson } from "../core/preview.js";
import { loadState, saveSettings, savedSettings, lastSync, onLastSyncChange } from "../adapters/storage.js";
import { show, fail, guard } from "./status.js";
import { $, el, cardTable, objectUrl } from "./dom.js";
import { searchFor, keptSearches, usesHelper, cardRowsAvailable, helperStatus } from "../platform.js";
import { passwordCommand } from "../core/native.js";
import { attributeKey } from "../core/names.js";

const BASIC = ["url", "baseDn", "bindDn", "scopeFilter", "bookName"];
const SAMPLE_SIZE = 25;
// The two picture attributes the page offers, tried in this order.
const PHOTO_SLOTS = [{ id: "photo1", none: "No picture" }, { id: "photo2", none: "Nothing else" }];
const form = $("form");

const local = await savedSettings();
// Saved settings that no longer pass the checks (a newer version is stricter) are shown
// as saved, with the reason, so they can be corrected instead of being replaced.
const state = await loadState().catch(e => { fail(e); return { settings: null, unreadable: true }; });
const managed = state.settings?.managed === true;
const initial = state.settings ?? (state.unreadable ? local : null);
let discovered = [];
let rows = initial?.fields ?? presetFields(DEFAULT_PRESET);
let photos = initial?.photoAttributes ?? [...PRESETS[DEFAULT_PRESET].photoAttributes];

// ---- mapping table ----

function fieldSelect(row) {
  const select = el("select", { "aria-label": "Shown on the card as" },
    ...FIELDS.map(f => el("option", { value: f.key, textContent: f.label })));
  select.value = row.field;
  return select;
}

function renderRows() {
  $("mapping").tBodies[0].replaceChildren(...rows.map((row, i) => {
    const field = fieldSelect(row);
    const label = el("input", { type: "text", value: row.label, placeholder: "e.g. Manager", "aria-label": "Label for an own row" });
    label.hidden = row.field !== "labelled";
    const attribute = el("input", { type: "text", value: row.attribute, placeholder: "attribute name", "aria-label": "Directory attribute" });
    attribute.setAttribute("list", "attributeNames");
    const remove = el("button", { type: "button", textContent: "Remove" });
    field.addEventListener("change", () => { rows[i].field = field.value; label.hidden = field.value !== "labelled"; });
    label.addEventListener("input", () => { rows[i].label = label.value; });
    attribute.addEventListener("input", () => { rows[i].attribute = attribute.value.trim(); });
    remove.addEventListener("click", () => { rows.splice(i, 1); renderRows(); });
    return el("tr", {}, el("td", {}, field), el("td", {}, label), el("td", {}, attribute), el("td", {}, remove));
  }));
  const byName = new Map(discovered.map(d => [attributeKey(d.name), d]));
  $("attributeNames").replaceChildren(...attributeSuggestions(discovered, rows.map(r => r.attribute)).map(name =>
    el("option", { value: name, label: suggestionText(byName.get(attributeKey(name)) ?? { name }, SAMPLE_SIZE) })));
}

function renderPhotos() {
  const names = photoCandidates(discovered, photos);
  PHOTO_SLOTS.forEach(({ id, none }, i) => {
    $(id).replaceChildren(el("option", { value: "", textContent: none }), ...names.map(n => el("option", { value: n, textContent: n })));
    $(id).value = photos[i] ?? "";
  });
}

// ---- settings ----

function readSettings() {
  if (managed) return { ...state.settings, bindDn: state.settings.ownBind ? $("bindDn").value.trim() : state.settings.bindDn };
  photos = PHOTO_SLOTS.map(({ id }) => $(id).value).filter(Boolean);
  return parseSettings({
    ...Object.fromEntries(BASIC.map(f => [f, $(f).value])),
    fields: rows,
    photoAttributes: photos,
    labelledInNotes: $("labelledInNotes").checked,
    autoSync: $("autoSync").checked,
    syncHours: $("syncHours").value,
    prune: $("prune").checked,
  });
}

async function save() {
  const s = readSettings();
  // settingsSavedAt lets a failed automatic copy run again at the next check, with these settings.
  await saveSettings(settingsToSave({ managed, local, typed: s }), Date.now());
  // Searches made with other settings are never shown again. The settings are saved
  // either way, so a failure here is only logged.
  await keptSearches.tidy(s).catch(e => console.error("The kept searches could not be tidied.", e));
  renderPolicy(s);
  return s;
}

function renderPolicy(s) {
  $("policy").value = JSON.stringify(policyFor(s), null, 2);
}

function renderLastSync(lastSync) {
  $("lastSync").textContent = lastSyncText(lastSync, at => new Date(at).toLocaleString());
}

// ---- actions ----

async function discover() {
  const s = await save();
  show("Reading a sample of people…");
  const { entries } = await searchFor(s, DISCOVERY_ATTRIBUTES)(scopeOf(s), SAMPLE_SIZE);
  discovered = discoverAttributes(entries);
  renderRows();
  renderPhotos();
  show(`Found ${discovered.length} attributes in ${entries.length} people. Type in an attribute box to see them.`);
}

async function syncEveryone() {
  await save();
  show("Copying everyone… (a large directory can take a few minutes)");
  const { ok, text } = await messenger.runtime.sendMessage(SYNC);
  if (!ok) throw new Error(text);
  show(text);
}

// Each preview gets a number; an answer that arrives after a newer request, or after
// the name was changed, is dropped, so the card shown always belongs to the name typed.
let previewRun = 0;
const clearPreview = () => { previewRun++; $("previewOut").replaceChildren(); };

async function preview() {
  clearPreview();
  const run = previewRun;
  const query = $("previewName").value;
  $("preview").disabled = true;
  try {
    show(`Looking up "${query.trim()}"…`);
    const s = await save();
    const result = await previewPerson(searchFor(s), s, query);
    if (run === previewRun) showPreview(result, s);
  } finally {
    $("preview").disabled = false;
  }
}

function showPreview(result, s) {
  if (!result) return show("Nobody matches that name.");
  const { person, name, rows: shown, others } = result;
  const picture = person.photo
    ? el("img", { src: objectUrl(person.photo), alt: `Picture of ${name}`, onload() { URL.revokeObjectURL(this.src); } })
    : el("p", { textContent: photoIssueText(person, s.photoAttributes) });
  $("previewOut").replaceChildren(el("h3", { textContent: name }), picture, cardTable(shown));
  show(others ? `Showing the first of ${others + 1} matches.` : "This is what the card will show.");
}

function usePreset() {
  const name = $("preset").value;
  rows = presetFields(name);
  photos = [...PRESETS[name].photoAttributes];
  renderRows();
  renderPhotos();
}

// ---- helper program (addons.thunderbird.net edition) ----

function renderPasswordCommand() {
  const command = passwordCommand($("url").value.trim(), $("bindDn").value.trim());
  $("helperPassword").hidden = !command;
  $("passwordCommand").textContent = command;
}

async function renderHelper() {
  renderPasswordCommand();
  try {
    const { version } = await helperStatus();
    $("helperStatus").textContent = `The helper program ${version} is installed and answers.`;
    $("helperInstall").hidden = true;
  } catch (e) {
    $("helperStatus").textContent = e.message;
    $("helperInstall").hidden = false;
  }
}

// ---- start ----

for (const f of BASIC) if (initial) $(f).value = initial[f] ?? "";
$("autoSync").checked = initial?.autoSync ?? DEFAULTS.autoSync;
$("syncHours").value = initial?.syncHours ?? DEFAULTS.syncHours;
$("prune").checked = initial?.prune ?? DEFAULTS.prune;
$("labelledInNotes").checked = initial?.labelledInNotes ?? DEFAULTS.labelledInNotes;
$("preset").replaceChildren(...Object.entries(PRESETS).map(([k, p]) => el("option", { value: k, textContent: p.label })));
renderRows();
renderPhotos();
if (state.settings) renderPolicy(state.settings);
renderLastSync(await lastSync());
onLastSyncChange(renderLastSync);

if (managed) {
  $("managedBanner").hidden = false;
  for (const id of ["adminFields", "adminFields2"]) $(id).disabled = true;
  $("bindDn").disabled = !initial.ownBind;
  $("forAdmins").hidden = true;
} else if (migrationNotice(local)) {
  show(migrationNotice(local));
}
if (!managed && !initial) usePreset();
if (!cardRowsAvailable) {
  $("labelledInNotes").checked = true;
  $("labelledInNotes").disabled = true;
  $("notesHint").hidden = false;
  $("cardHint").textContent = $("cardHint").textContent.replace(/so the add-on adds the row to the card's Other Information\./, "so the add-on writes it into the card's Notes.");
}
if (usesHelper) {
  $("bindHint").textContent = "Empty means anonymous. The helper program reads the password from your system's keychain; this add-on never sees it.";
  $("helperBox").hidden = false;
  renderHelper();
  for (const id of ["url", "bindDn"]) $(id).addEventListener("input", renderPasswordCommand);
}
form.dataset.ready = "true"; // fields are filled; typing now is safe (used by e2e)

$("usePreset").addEventListener("click", usePreset);
$("addRow").addEventListener("click", () => { rows.push({ attribute: "", field: "labelled", label: "" }); renderRows(); });
$("discover").addEventListener("click", guard(discover));
$("preview").addEventListener("click", guard(preview));
$("previewName").addEventListener("input", clearPreview);
// Enter in the name box previews instead of saving the form.
$("previewName").addEventListener("keydown", event => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  $("preview").click();
});
$("syncNow").addEventListener("click", guard(syncEveryone));
$("clearSearches").addEventListener("click", guard(async () => {
  await keptSearches.clear();
  show("The kept searches are deleted.");
}));
form.addEventListener("submit", event => {
  event.preventDefault();
  guard(async () => {
    const saved = await save();
    show(`Saved: ${saved.fields.length} card rows, picture from ${saved.photoAttributes.join(", then ") || "nothing"}.`);
  })();
});
