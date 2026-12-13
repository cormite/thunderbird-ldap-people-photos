/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/* This file runs in Thunderbird's privileged parent process (Experiment API).
 * It stays thin: run one search, hand raw base64 values back.
 * All interpretation of the values happens in src/core (tested with node).
 *
 * Built on Thunderbird's own LDAP modules (checked against Thunderbird 161):
 * LDAPListenerBase supplies the bind, including the password prompt and the saved
 * login, so this add-on never sees or stores a password. */
/* global ExtensionCommon, ChromeUtils, Services, Ci, Cc */
"use strict";

var { ExtensionUtils } = ChromeUtils.importESModule("resource://gre/modules/ExtensionUtils.sys.mjs");
var { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
var { LDAPListenerBase } = ChromeUtils.importESModule("resource:///modules/LDAPListenerBase.sys.mjs");
var { ExtensionError } = ExtensionUtils;

const TIMEOUT_SECONDS = 120;

// nsILDAPBERValue.get() reaches us through XPConnect as a plain array of octets.
// btoa does not exist in this scope; ChromeUtils gives base64url, turned into standard base64.
function toBase64(octets) {
  return ChromeUtils.base64URLEncode(Uint8Array.from(octets), { pad: true }).replace(/-/g, "+").replace(/_/g, "/");
}

// Address books earlier versions registered for the searches. Removed once, and only
// the one whose id the add-on stored and whose name it gave ("LDAP: host"), so an LDAP
// address book the user made is never touched.
const OWN_NAME = /^LDAP: /;
function remove(directoryId) {
  const dir = MailServices.ab.directories.find(d => d.UID === directoryId
    && d.dirType === Ci.nsIAbManager.LDAP_DIRECTORY_TYPE && OWN_NAME.test(d.dirName));
  if (!dir) return false;
  MailServices.ab.deleteAddressBook(dir.URI);
  return true;
}

// What LDAPListenerBase reads from a directory: the URL, the bind DN and the sign-in
// method. Thunderbird keeps the password under the URL, as for its own LDAP books, so
// searching needs no address book in the list.
function connectionSettings({ url, bindDn }) {
  return {
    lDAPURL: Services.io.newURI(url).QueryInterface(Ci.nsILDAPURL),
    authDn: bindDn,
    saslMechanism: "",
  };
}

// What a refused sign-in most likely means, by LDAP result code. 53 (unwilling to
// perform) is what a server answers to a bind DN without a password, which is what
// Thunderbird sends when its password prompt is cancelled.
const BIND_HINTS = {
  53: " No password was given: search again and enter the password when Thunderbird asks.",
};

// One search on one fresh connection, like Thunderbird's LDAPDirectoryQuery.
class RawSearch extends LDAPListenerBase {
  constructor(directory, filter, attributes, limit) {
    super();
    this._directory = directory;
    this._query = { filter, attributes: attributes.join(","), limit };
    this._entries = [];
    this.done = new Promise((resolve, reject) => {
      this._resolve = resolve;
      this._reject = reject;
    });
    this._connection = Cc["@mozilla.org/network/ldap-connection;1"].createInstance(Ci.nsILDAPConnection);
    this._operation = Cc["@mozilla.org/network/ldap-operation;1"].createInstance(Ci.nsILDAPOperation);
    this._connection.init(directory.lDAPURL, directory.authDn, this);
  }

  _handlers = {
    [Ci.nsILDAPMessage.RES_BIND]: msg => {
      this._bindCode = msg.errorCode;
      return this._onLDAPBind(msg);
    },
    [Ci.nsILDAPMessage.RES_SEARCH_ENTRY]: msg => this._collect(msg),
    [Ci.nsILDAPMessage.RES_SEARCH_RESULT]: msg => this._finish(msg.errorCode),
  };

  onLDAPMessage(msg) {
    try {
      this._handlers[msg.type]?.(msg);
    } catch (e) {
      // Without this the caller's promise would never settle.
      this._operation.abandonExt();
      this._reject(new ExtensionError(`Reading the directory answer failed: ${e.message}`));
    }
  }

  onLDAPError(status, secInfo, location) {
    // NSS (TLS/certificate) failures are nsresults of the security module: 0x805Axxxx.
    const tls = status >>> 16 === 0x805a;
    const hint = tls
      ? "The server certificate was not accepted; use the host name the certificate names."
      : "Check the server address and port, and that this computer can reach the server.";
    this._reject(new ExtensionError(`Cannot reach ${location} (status 0x${(status >>> 0).toString(16)}). ${hint}`));
  }

  _actionOnBindSuccess() {
    const { filter, attributes, limit } = this._query;
    const url = this._directory.lDAPURL;
    this._operation.searchExt(url.dn, url.scope, filter, attributes, TIMEOUT_SECONDS, limit);
  }

  // A wrong password (result 49) never gets here: Thunderbird asks for it again. It
  // passes the listener only the result code, not the server's diagnostic text, so
  // Active Directory's reasons ("data 775", a locked account) cannot be told apart
  // in this edition (LDAPOperation.sys.mjs, _onBindResponse).
  _actionOnBindFailure() {
    const hint = BIND_HINTS[this._bindCode] ?? "";
    this._reject(new ExtensionError(`The directory refused the sign-in (bind), LDAP result code ${this._bindCode}.${hint}`));
  }

  _collect(msg) {
    const attributes = {};
    for (const name of msg.getAttributes()) {
      attributes[name] = msg.getBinaryValues(name).map(v => toBase64(v.get()));
    }
    // Thunderbird 161 does not expose the entry DN; core reads it from the
    // distinguishedName / entryDN attributes the caller requests.
    this._entries.push({ attributes });
  }

  _finish(code) {
    if (code === Ci.nsILDAPErrors.SUCCESS || code === Ci.nsILDAPErrors.SIZELIMIT_EXCEEDED) {
      this._resolve({ entries: this._entries, truncated: code === Ci.nsILDAPErrors.SIZELIMIT_EXCEEDED });
    } else {
      this._reject(new ExtensionError(`The directory answered with LDAP result code ${code}.`));
    }
  }
}

this.ldapDirectory = class extends ExtensionCommon.ExtensionAPI {
  getAPI(context) {
    // An event page is suspended after 30 s without API calls; a full-directory
    // search can take longer, so it holds the background alive until it settles.
    const holdBackground = promise => {
      context.extension.emit("background-script-idle-waituntil", { promise, reason: "ldapDirectory.search" });
      return promise;
    };
    return {
      ldapDirectory: {
        async remove(directoryId) {
          return remove(directoryId);
        },
        async search(server, filter, attributes, limit) {
          let search;
          try {
            search = new RawSearch(connectionSettings(server), filter, attributes, limit);
          } catch (e) {
            // Otherwise the add-on would see only "An unexpected error occurred".
            throw new ExtensionError(`Cannot start the search on ${server.url}: ${e.message}`);
          }
          return holdBackground(search.done);
        },
      },
    };
  }
};
