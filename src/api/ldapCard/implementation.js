/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Thunderbird's contact card (about:addressbook, detailsPane.fillContactDetails) shows a
// fixed set of fields. This wraps fillContactDetails, which fills both the on-screen card
// and the print copy, and appends one entry per X-LDAP-FIELD property to the
// "Other Information" list, labelled with the property's X-LABEL parameter. The wrapper
// is removed when the add-on is disabled, updated or uninstalled.

/* global ExtensionCommon, Services, IOUtils, PathUtils */
"use strict";

var { ExtensionUtils } = ChromeUtils.importESModule("resource://gre/modules/ExtensionUtils.sys.mjs");
var { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");

const PROPERTY = "x-ldap-field";
const ORIGINAL = Symbol("ldapPeopleOriginal");
const ADDRESS_BOOK = "about:addressbook";

function addRows(element, card) {
  if (!card?.supportsVCard) return;
  const entries = card.vCardProperties.getAllEntries(PROPERTY);
  const section = element.querySelector(".details-other-info");
  const list = section?.querySelector("ul.entry-list");
  const template = element.ownerDocument.getElementById("entryItem");
  if (!entries.length || !list || !template) return;
  for (const entry of entries) {
    const li = template.content.firstElementChild.cloneNode(true);
    li.dataset.ldapPeople = "true";
    li.querySelector(".entry-type").textContent = entry.params?.["x-label"] ?? "";
    li.querySelector(".entry-value").textContent = [entry.value].flat().join(", ");
    list.appendChild(li);
  }
  section.hidden = false;
}

function patch(win) {
  const pane = win?.detailsPane;
  if (!pane?.fillContactDetails || pane[ORIGINAL]) return;
  const original = pane.fillContactDetails;
  pane[ORIGINAL] = original;
  pane.fillContactDetails = function (element, card) {
    original.call(this, element, card);
    try {
      addRows(element, card);
    } catch (e) {
      console.error("LDAP People with Photos: could not show directory rows", e);
    }
  };
  // A contact shown before the patch is shown again with its rows.
  const shown = pane.currentCard;
  if (shown && pane.isEditing === false) pane.displayContact?.(shown);
}

function unpatch(win) {
  const pane = win?.detailsPane;
  if (!pane?.[ORIGINAL]) return;
  pane.fillContactDetails = pane[ORIGINAL];
  delete pane[ORIGINAL];
}

const tabsOf = mail => mail.document.getElementById("tabmail")?.tabInfo ?? [];
const isAddressBook = win => Boolean(win?.location?.href?.startsWith(ADDRESS_BOOK));

function addressBookWindows() {
  return [...Services.wm.getEnumerator("mail:3pane")].flatMap(tabsOf).map(tab => tab.browser?.contentWindow).filter(isAddressBook);
}

let observer = null;

function enable() {
  if (observer) return;
  observer = {
    observe(doc) {
      if (!doc.documentURI?.startsWith(ADDRESS_BOOK)) return;
      doc.defaultView?.addEventListener("load", () => patch(doc.defaultView), { once: true });
    },
  };
  Services.obs.addObserver(observer, "document-element-inserted");
  addressBookWindows().forEach(patch);
}

function disable() {
  if (observer) Services.obs.removeObserver(observer, "document-element-inserted");
  observer = null;
  addressBookWindows().forEach(unpatch);
}

const BARE_NAME = /^(?!\.\.?$)[^/\\]+$/;

// Thunderbird's contacts API stores a picture as a file in the profile's Photos folder,
// named by the card's PhotoName property, and has no call to remove one. This removes
// it from the contact with this id in a writable local book: first the property, so
// the card shows no picture, then the file. Only a bare file name is ever deleted.
async function clearPhoto(id) {
  for (const dir of MailServices.ab.directories) {
    if (dir.isRemote || dir.readOnly) continue;
    const card = dir.childCards.find(c => c.UID === id);
    if (!card) continue;
    const name = card.getProperty("PhotoName", "");
    if (!name) return;
    try {
      // As Thunderbird's own card editor does when a picture is removed.
      card.setProperty("PhotoName", "");
      card.setProperty("PhotoType", "");
      card.setProperty("PhotoURI", "");
      dir.modifyCard(card);
      // PathUtils.filename only takes absolute paths, so the bare name is checked here.
      if (BARE_NAME.test(name)) {
        await IOUtils.remove(PathUtils.join(PathUtils.profileDir, "Photos", name), { ignoreAbsent: true });
      }
    } catch (e) {
      // Otherwise the add-on would see only "An unexpected error occurred".
      throw new ExtensionUtils.ExtensionError(`The picture of contact id=${id} could not be removed: ${e.message}`);
    }
    return;
  }
  throw new ExtensionUtils.ExtensionError(`contact with id=${id} could not be found.`);
}

this.ldapCard = class extends ExtensionCommon.ExtensionAPI {
  // Runs when the add-on starts ("startup" event in the manifest), without the background page.
  onStartup() {
    enable();
  }

  onShutdown(isAppShutdown) {
    if (!isAppShutdown) disable();
  }

  getAPI() {
    return { ldapCard: { async enable() { enable(); }, clearPhoto } };
  }
};
