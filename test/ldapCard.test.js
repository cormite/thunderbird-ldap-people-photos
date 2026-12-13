/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// The card Experiment runs in Thunderbird's parent process; here it is loaded with
// stand-ins for the few Thunderbird objects it touches.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const file = fileURLToPath(new URL("../src/api/ldapCard/implementation.js", import.meta.url));
const source = readFileSync(file, "utf8");

function element(tag, props = {}) {
  const node = { tag, children: [], dataset: {}, hidden: false, textContent: "", ...props };
  node.appendChild = child => { node.children.push(child); return child; };
  return node;
}

function addressBookWindow() {
  const list = element("ul");
  const section = element("section", { hidden: true, querySelector: sel => (sel === "ul.entry-list" ? list : null) });
  const makeItem = () => {
    const type = element("span");
    const value = element("span");
    return element("li", { type, value, querySelector: sel => (sel === ".entry-type" ? type : value) });
  };
  const template = { content: { get firstElementChild() { return { cloneNode: () => makeItem() }; } } };
  const doc = { getElementById: id => (id === "entryItem" ? template : null) };
  const view = { ownerDocument: doc, querySelector: sel => (sel === ".details-other-info" ? section : null) };
  const listeners = [];
  const win = {
    location: { href: "about:addressbook" },
    addEventListener: (type, fn) => listeners.push(fn),
    detailsPane: {
      calls: 0, isEditing: false, currentCard: null,
      fillContactDetails() { this.calls++; },
      displayContact(card) { this.fillContactDetails(view, card); },
    },
  };
  return { win, view, list, section, doc, listeners };
}

class ExtensionError extends Error {}

// Local books as Thunderbird's address book manager lists them, and the files removed.
function addressBooks(books = []) {
  const removed = [];
  const modified = [];
  const MailServices = { ab: { directories: books.map(b => ({ ...b, modifyCard: c => modified.push(c) })) } };
  const IOUtils = { async remove(path, options) { removed.push([path, options]); } };
  // Like Thunderbird's: filename refuses a path that is not absolute.
  const PathUtils = {
    profileDir: "/profile",
    filename(p) { if (!p.startsWith("/")) throw new Error("PathUtils.filename: Could not initialize path: NS_ERROR_FILE_UNRECOGNIZED_PATH"); return p.split("/").at(-1); },
    join: (...parts) => parts.join("/"),
  };
  return { MailServices, IOUtils, PathUtils, removed, modified };
}

const contact = (UID, PhotoName) => {
  const props = new Map([["PhotoName", PhotoName]]);
  return { UID, getProperty: (k, d) => props.get(k) || d, setProperty: (k, v) => props.set(k, v), props };
};

function load(windows, books = addressBooks()) {
  const observers = [];
  const Services = {
    obs: { addObserver: (o, topic) => observers.push([o, topic]), removeObserver: o => observers.splice(observers.findIndex(([x]) => x === o), 1) },
    wm: { *getEnumerator() { yield { document: { getElementById: () => ({ tabInfo: windows.map(win => ({ browser: { contentWindow: win } })) }) } }; } },
  };
  const modules = {
    "resource://gre/modules/ExtensionUtils.sys.mjs": { ExtensionUtils: { ExtensionError } },
    "resource:///modules/MailServices.sys.mjs": { MailServices: books.MailServices },
  };
  const ChromeUtils = { importESModule: url => modules[url] };
  const context = { ExtensionCommon: { ExtensionAPI: class {} }, Services, ChromeUtils, IOUtils: books.IOUtils, PathUtils: books.PathUtils, console: { error() {} } };
  vm.runInNewContext(source, context, { filename: file });
  return { Api: context.ldapCard, observers };
}

const card = entries => ({
  supportsVCard: true,
  vCardProperties: { getAllEntries: name => (name === "x-ldap-field" ? entries : []) },
});

test("own rows appear in Other Information with their label, and the section shows", async () => {
  const ab = addressBookWindow();
  const { Api } = load([ab.win]);
  await new Api().getAPI().ldapCard.enable();
  ab.win.detailsPane.displayContact(card([{ params: { "x-label": "Manager" }, value: "Bruno B." }, { params: {}, value: ["a", "b"] }]));
  assert.equal(ab.win.detailsPane.calls, 1, "Thunderbird's own filling still runs");
  assert.deepEqual(ab.list.children.map(li => [li.type.textContent, li.value.textContent, li.dataset.ldapPeople]),
    [["Manager", "Bruno B.", "true"], ["", "a, b", "true"]]);
  assert.equal(ab.section.hidden, false);
});

test("a card without own rows, or without vCard support, is left as Thunderbird filled it", async () => {
  const ab = addressBookWindow();
  const { Api } = load([ab.win]);
  new Api().onStartup();
  ab.win.detailsPane.displayContact(card([]));
  ab.win.detailsPane.displayContact({ supportsVCard: false });
  ab.win.detailsPane.displayContact(null);
  assert.deepEqual([ab.list.children.length, ab.section.hidden], [0, true]);
});

test("enabling twice wraps once; shutting down restores Thunderbird's function", async () => {
  const ab = addressBookWindow();
  const original = ab.win.detailsPane.fillContactDetails;
  const { Api, observers } = load([ab.win]);
  const api = new Api();
  await api.getAPI().ldapCard.enable();
  await api.getAPI().ldapCard.enable();
  assert.equal(observers.length, 1);
  assert.notEqual(ab.win.detailsPane.fillContactDetails, original);
  api.onShutdown(true);
  assert.notEqual(ab.win.detailsPane.fillContactDetails, original, "on app shutdown nothing is undone");
  api.onShutdown(false);
  assert.equal(ab.win.detailsPane.fillContactDetails, original);
  assert.equal(observers.length, 0);
});

test("an address book opened later is wrapped once it has loaded; other pages are ignored", async () => {
  const { Api, observers } = load([]);
  await new Api().getAPI().ldapCard.enable();
  const [[observer, topic]] = observers;
  assert.equal(topic, "document-element-inserted");
  const later = addressBookWindow();
  const original = later.win.detailsPane.fillContactDetails;
  observer.observe({ documentURI: "about:blank", defaultView: later.win });
  observer.observe({ documentURI: "about:addressbook", defaultView: later.win });
  assert.equal(later.listeners.length, 1);
  later.listeners[0]();
  assert.notEqual(later.win.detailsPane.fillContactDetails, original);
});

test("the contact on screen when the add-on starts is shown again with its rows", async () => {
  const ab = addressBookWindow();
  ab.win.detailsPane.currentCard = card([{ params: { "x-label": "Manager" }, value: "B" }]);
  const { Api } = load([ab.win]);
  await new Api().getAPI().ldapCard.enable();
  assert.equal(ab.list.children.length, 1);
});

test("a failure while adding rows never breaks the card", async () => {
  const ab = addressBookWindow();
  const { Api } = load([ab.win]);
  await new Api().getAPI().ldapCard.enable();
  const broken = { supportsVCard: true, vCardProperties: { getAllEntries() { throw new Error("boom"); } } };
  assert.doesNotThrow(() => ab.win.detailsPane.displayContact(broken));
  assert.equal(ab.win.detailsPane.calls, 1);
});

test("only address book tabs are wrapped; mail tabs and empty tabs are skipped", async () => {
  const ab = addressBookWindow();
  const mail = { location: { href: "about:3pane" }, detailsPane: { fillContactDetails() {} } };
  const before = mail.detailsPane.fillContactDetails;
  const { Api } = load([mail, undefined, ab.win]);
  await new Api().getAPI().ldapCard.enable();
  assert.equal(mail.detailsPane.fillContactDetails, before);
  ab.win.detailsPane.displayContact(card([{ params: { "x-label": "X" }, value: "1" }]));
  assert.equal(ab.list.children.length, 1);
});

test("clearPhoto removes a contact's picture: the property, then only the file it names", async () => {
  const anna = contact("u-anna", "u-anna.jpg");
  const books = addressBooks([
    { isRemote: true, readOnly: true, childCards: [contact("u-anna", "x.jpg")] },
    { isRemote: false, readOnly: false, childCards: [anna, contact("u-odd", "../../evil")] },
  ]);
  const api = new (load([], books).Api)().getAPI().ldapCard;
  await api.clearPhoto("u-anna");
  assert.equal(anna.props.get("PhotoName"), "");
  assert.deepEqual(books.modified, [anna]);
  // The options object comes from the sandbox, so it is compared as JSON.
  assert.equal(JSON.stringify(books.removed), JSON.stringify([["/profile/Photos/u-anna.jpg", { ignoreAbsent: true }]]));
  await api.clearPhoto("u-odd");
  assert.equal(books.removed.length, 1, "a name with a path is never deleted");
  await assert.rejects(api.clearPhoto("u-nobody"), /contact with id=u-nobody could not be found/);
});

test("clearPhoto reports a failed change as an ExtensionError, not Thunderbird's unexpected error", async () => {
  const books = addressBooks([{ isRemote: false, readOnly: false, childCards: [contact("u-anna", "u-anna.jpg")] }]);
  books.MailServices.ab.directories[0].modifyCard = () => { throw new Error("NS_ERROR_FILE_ACCESS_DENIED"); };
  const api = new (load([], books).Api)().getAPI().ldapCard;
  await assert.rejects(api.clearPhoto("u-anna"),
    e => e instanceof ExtensionError && e.message === "The picture of contact id=u-anna could not be removed: NS_ERROR_FILE_ACCESS_DENIED");
});

test("the card Experiment reads the same vCard property the core writes", async () => {
  const { LABELLED } = await import("../src/core/vcard.js");
  assert.match(source, new RegExp(`const PROPERTY = "${LABELLED.toLowerCase()}";`));
});
