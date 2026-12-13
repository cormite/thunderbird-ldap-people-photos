/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { parseSettings, migrateFields, serverOf } from "../core/settings.js";
import { DISCOVERY_ATTRIBUTES, discoverAttributes, requestedAttributes } from "../core/attributes.js";
import { attributeSuggestions, suggestionText, photoCandidates, photoIssueText } from "../core/choices.js";
import { FIELDS, PRESETS, DEFAULT_PRESET, presetFields } from "../core/fields.js";
import { policyFor } from "../core/managed.js";
import { previewPerson } from "../core/preview.js";
import { loadState, saveState } from "../adapters/storage.js";
import { show, fail, upToDate } from "./status.js";
import { searchDirectory, usesHelper, cardRowsAvailable, helperStatus } from "../edition.js";
import { passwordCommand } from "../core/native.js";
import { attributeKey } from "../core/names.js";

const BASIC = ["url", "baseDn", "bindDn", "scopeFilter", "bookName"];
const SAMPLE_SIZE = 25;
const $ = id => document.getElementById(id);
const form = $("form");
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const { settings: local } = await messenger.storage.local.get("settings");
const state = await loadState().catch(e => { fail(e); return { settings: null }; });
const managed = state.settings?.managed === true;
let discovered = [];
let rows = state.settings?.fields ?? presetFields(DEFAULT_PRESET);
let photos = state.settings?.photoAttributes ?? [...PRESETS[DEFAULT_PRESET].photoAttributes];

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
  for (const [id, value, none] of [["photo1", photos[0], "No picture"], ["photo2", photos[1], "Nothing else"]]) {
    $(id).replaceChildren(el("option", { value: "", textContent: none }), ...names.map(n => el("option", { value: n, textContent: n })));
    $(id).value = value ?? "";
  }
}

// ---- settings ----

function readSettings() {
  if (managed) return { ...state.settings, bindDn: state.settings.ownBind ? $("bindDn").value.trim() : state.settings.bindDn };
  photos = [$("photo1").value, $("photo2").value].filter(Boolean);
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
  // Managed settings live with the administrator; only the user's own bind DN is saved.
  // settingsSavedAt lets a failed automatic copy run again at the next check, with these settings.
  await saveState({ settings: managed ? { ...(local ?? {}), bindDn: s.bindDn } : s, settingsSavedAt: Date.now() });
  renderPolicy(s);
  return { s, server: serverOf(s) };
}

function renderPolicy(s) {
  $("policy").value = JSON.stringify(policyFor(s), null, 2);
}

function renderLastSync(lastSync) {
  $("lastSync").textContent = lastSync
    ? `Last automatic copy ${new Date(lastSync.at).toLocaleString()}: ${lastSync.ok ? "" : "failed. "}${lastSync.text}`
    : "No automatic copy has run yet.";
}

// ---- actions ----

async function discover() {
  const { s, server } = await save();
  show("Reading a sample of people…");
  const { entries } = await searchDirectory(server, s.scopeFilter || "(objectClass=person)", DISCOVERY_ATTRIBUTES, SAMPLE_SIZE);
  discovered = discoverAttributes(entries);
  renderRows();
  renderPhotos();
  show(`Found ${discovered.length} attributes in ${entries.length} people. Type in an attribute box to see them.`);
}

async function syncEveryone() {
  await save();
  show("Copying everyone… (a large directory can take a few minutes)");
  const { ok, text } = await messenger.runtime.sendMessage({ sync: true });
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
    const { s, server } = await save();
    const search = (filter, limit) => searchDirectory(server, filter, requestedAttributes(s), limit);
    const result = await previewPerson(search, s, query);
    if (run === previewRun) showPreview(result, s);
  } finally {
    $("preview").disabled = false;
  }
}

function showPreview(result, s) {
  if (!result) return show("Nobody matches that name.");
  const { person, name, rows: shown, others } = result;
  const picture = person.photo
    ? el("img", { src: URL.createObjectURL(new Blob([person.photo.bytes], { type: person.photo.mime })), alt: `Picture of ${name}`,
        onload() { URL.revokeObjectURL(this.src); } })
    : el("p", { textContent: photoIssueText(person, s.photoAttributes) });
  const table = el("table", {}, ...shown.map(([k, v]) => el("tr", {}, el("th", { textContent: k }), el("td", { textContent: v }))));
  $("previewOut").replaceChildren(el("h3", { textContent: name }), picture, table);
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

const guard = fn => () => upToDate().then(ok => ok && fn()).catch(fail);
const s = state.settings;
for (const f of BASIC) if (s) $(f).value = s[f];
const defaults = parseSettings({ url: "ldaps://x", baseDn: "x", bookName: "x" });
$("autoSync").checked = s?.autoSync ?? defaults.autoSync;
$("syncHours").value = s?.syncHours ?? defaults.syncHours;
$("prune").checked = s?.prune ?? defaults.prune;
$("labelledInNotes").checked = s?.labelledInNotes ?? false;
$("preset").replaceChildren(...Object.entries(PRESETS).map(([k, p]) => el("option", { value: k, textContent: p.label })));
renderRows();
renderPhotos();
if (s) renderPolicy(s);
renderLastSync((await messenger.storage.local.get("lastSync")).lastSync);
messenger.storage.onChanged.addListener(changes => { if (changes.lastSync) renderLastSync(changes.lastSync.newValue); });

if (managed) {
  $("managedBanner").hidden = false;
  for (const id of ["adminFields", "adminFields2"]) $(id).disabled = true;
  $("bindDn").disabled = !s.ownBind;
  $("forAdmins").hidden = true;
} else if (local && !local.fields) {
  const { dropped } = migrateFields(local);
  show(`Updated from an earlier version: the card rows below come from your earlier choices.${dropped.length
    ? ` These attributes were not carried over because they have no place on the card yet: ${dropped.join(", ")}. Add a row for any you need.` : ""} Save to keep this.`);
}
if (!managed && !s) usePreset();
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
form.addEventListener("submit", event => {
  event.preventDefault();
  guard(async () => {
    const { s: saved } = await save();
    show(`Saved: ${saved.fields.length} card rows, picture from ${saved.photoAttributes.join(", then ") || "nothing"}.`);
  })();
});
