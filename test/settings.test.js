/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSettings, directoryUrl, serverOf } from "../src/core/settings.js";
import { PRESETS, presetFields } from "../src/core/fields.js";
import { migrateFields } from "../src/core/settings.js";

const good = {
  url: " ldaps://dc01.example.org:636 ",
  baseDn: "DC=example,DC=org",
  bindDn: "CN=Reader One,OU=Service,DC=example,DC=org",
  scopeFilter: "(&(objectCategory=person)(objectClass=user))",
  bookName: "Example Directory",
};

test("accepts valid settings and trims them", () => {
  const s = parseSettings(good);
  assert.equal(s.url, "ldaps://dc01.example.org:636");
  assert.equal(s.bookName, "Example Directory");
});

test("rejects plain ldap:// to a remote host (the bind password would travel in clear)", () => {
  assert.throws(() => parseSettings({ ...good, url: "ldap://dc01.example.org" }), /ldaps/);
});

test("allows plain ldap:// only to this machine, for testing", () => {
  assert.equal(parseSettings({ ...good, url: "ldap://localhost:3389" }).url, "ldap://localhost:3389");
  assert.equal(parseSettings({ ...good, url: "ldap://127.0.0.1:3389" }).url, "ldap://127.0.0.1:3389");
});

test("rejects URLs carrying a path, query or credentials", () => {
  for (const url of ["ldaps://h/DC=x", "ldaps://u:p@h", "ldaps://h?x", "https://h"]) {
    assert.throws(() => parseSettings({ ...good, url }), /server address/, url);
  }
});

test("requires a base DN and a book name; bind DN may be empty (anonymous)", () => {
  assert.throws(() => parseSettings({ ...good, baseDn: " " }), /base DN/);
  assert.throws(() => parseSettings({ ...good, bookName: "" }), /address book/);
  assert.equal(parseSettings({ ...good, bindDn: "" }).bindDn, "");
});

test("rejects a scope filter with unbalanced parentheses", () => {
  assert.throws(() => parseSettings({ ...good, scopeFilter: "(&(a=b)" }), /filter/);
  assert.throws(() => parseSettings({ ...good, scopeFilter: "a=b)(" }), /filter/);
});

test("builds the Thunderbird directory URL with the base DN percent-encoded", () => {
  assert.equal(
    directoryUrl(parseSettings({ ...good, baseDn: "OU=HT users,DC=example,DC=org" })),
    "ldaps://dc01.example.org:636/OU=HT%20users,DC=example,DC=org??sub?(objectclass=*)"
  );
});

test("automatic copy is on by default: daily, removing people who left", () => {
  const s = parseSettings(good);
  assert.deepEqual([s.autoSync, s.syncHours, s.prune], [true, 24, true]);
});

test("automatic copy settings are kept and checked", () => {
  const s = parseSettings({ ...good, autoSync: false, syncHours: "6", prune: false });
  assert.deepEqual([s.autoSync, s.syncHours, s.prune], [false, 6, false]);
  for (const bad of ["0", "169", "2.5", "x"]) {
    assert.throws(() => parseSettings({ ...good, syncHours: bad }), /between 1 and 168/);
  }
});

test("1 and 168 hours are the limits, and an empty interval is refused", () => {
  assert.equal(parseSettings({ ...good, syncHours: "1" }).syncHours, 1);
  assert.equal(parseSettings({ ...good, syncHours: 168 }).syncHours, 168);
  assert.throws(() => parseSettings({ ...good, syncHours: "" }), /between 1 and 168/);
});

test("new settings without rows start from the Active Directory rows and both picture attributes", () => {
  const s = parseSettings(good);
  assert.deepEqual(s.fields, presetFields("activeDirectory"));
  assert.deepEqual(s.photoAttributes, ["thumbnailPhoto", "jpegPhoto"]);
  assert.equal(s.labelledInNotes, false);
});

test("rows and picture attributes are kept and checked", () => {
  const s = parseSettings({ ...good, fields: [{ attribute: "mail", field: "emailWork" }], photoAttributes: ["jpegPhoto", "", "JPEGPHOTO"] });
  assert.deepEqual(s.fields, [{ attribute: "mail", field: "emailWork", label: "" }]);
  assert.deepEqual(s.photoAttributes, ["jpegPhoto"]);
  assert.throws(() => parseSettings({ ...good, fields: [] }), /at least one/);
  assert.throws(() => parseSettings({ ...good, photoAttributes: ["x)"] }), /attribute name/);
});

test("0.3.0 settings: ticked attributes with a place on the card keep it, the rest is reported", () => {
  const { fields, dropped } = migrateFields({ attributes: ["mail", "title", "memberOf", "gidNumber"], photoAttribute: "jpegPhoto" });
  assert.deepEqual(fields, [{ attribute: "mail", field: "emailWork", label: "" }, { attribute: "title", field: "jobTitle", label: "" }]);
  assert.deepEqual(dropped, ["memberOf", "gidNumber"]);
  assert.deepEqual(parseSettings({ ...good, attributes: ["mail"], photoAttribute: "jpegPhoto" }).photoAttributes, ["jpegPhoto"]);
  assert.deepEqual(parseSettings({ ...good, attributes: ["mail"], photoAttribute: "" }).photoAttributes, []);
});

test("0.4.0 settings: the card choices keep their place, Custom fields become labelled rows", () => {
  const card = { nickname: "uid", role: "extensionAttribute1", custom1: "sAMAccountName", custom2: "manager", custom3: "carLicense", custom4: "", notesRest: true };
  const { fields, dropped } = migrateFields({ attributes: ["mail", "manager", "lastLogon"], card });
  assert.deepEqual(fields, [
    { attribute: "mail", field: "emailWork", label: "" },
    { attribute: "manager", field: "labelled", label: "Manager" },
    { attribute: "uid", field: "nickname", label: "" },
    { attribute: "extensionAttribute1", field: "role", label: "" },
    { attribute: "sAMAccountName", field: "labelled", label: "Account" },
    { attribute: "carLicense", field: "labelled", label: "carLicense" },
  ]);
  assert.deepEqual(dropped, ["lastLogon"]);
});

test("settings without ticked attributes (0.1.0) get every default row", () => {
  assert.deepEqual(migrateFields({}).fields, presetFields("activeDirectory"));
  assert.ok(PRESETS.activeDirectory.fields.length > 10);
});

test("own rows go into Notes only when switched on", () => {
  assert.equal(parseSettings({ ...good, labelledInNotes: true }).labelledInNotes, true);
  assert.equal(parseSettings({ ...good }).labelledInNotes, false);
  assert.throws(() => parseSettings({ ...good, labelledInNotes: "yes" }), /true or false/);
});

test("the server a search goes to: LDAP URL and bind DN, nothing else", () => {
  const settings = parseSettings({ ...good, bindDn: "CN=Me,DC=example,DC=org" });
  assert.deepEqual(serverOf(settings), { url: directoryUrl(settings), bindDn: "CN=Me,DC=example,DC=org" });
});

test("yes-or-no settings take only true or false, so a policy's \"false\" is not read as yes", () => {
  assert.equal(parseSettings({ ...good, autoSync: "false" }).autoSync, false);
  assert.equal(parseSettings({ ...good, prune: 0 }).prune, false);
  assert.equal(parseSettings({ ...good, labelledInNotes: "true" }).labelledInNotes, true);
  assert.throws(() => parseSettings({ ...good, prune: "no" }), /Remove .*true or false/);
});

test("a scope filter is stored in parentheses and checked as a filter, not only for balance", () => {
  assert.equal(parseSettings({ ...good, scopeFilter: "objectClass=person" }).scopeFilter, "(objectClass=person)");
  assert.equal(parseSettings({ ...good, scopeFilter: " (&(a=b)(!(c=d))) " }).scopeFilter, "(&(a=b)(!(c=d)))");
  assert.equal(parseSettings({ ...good, scopeFilter: "(cn=O\\28Brien\\29*)" }).scopeFilter, "(cn=O\\28Brien\\29*)");
  for (const bad of ["(a=b)(c=d)", "(&)", "(=b)", "(a=b\\zz)", "(a=b(c))", "(!(a=b)(c=d))"]) {
    assert.throws(() => parseSettings({ ...good, scopeFilter: bad }), /scope filter/, bad);
  }
});

test("a base DN with ? or # still makes one LDAP URL", () => {
  const url = directoryUrl(parseSettings({ ...good, baseDn: "OU=R&D? #1,DC=example,DC=org" }));
  assert.equal(url.split("?").length, 4, url);
  assert.doesNotMatch(url, /#/);
  assert.equal(decodeURIComponent(new URL(url).pathname.slice(1)), "OU=R&D? #1,DC=example,DC=org");
});

test("one place knows the defaults, the scope used without a filter, and what is saved", async () => {
  const { DEFAULTS, DEFAULT_SCOPE, scopeOf, requireSettings, settingsToSave } = await import("../src/core/settings.js");
  const s = parseSettings(good);
  assert.deepEqual(DEFAULTS, { autoSync: true, syncHours: 24, prune: true, labelledInNotes: false });
  assert.equal(scopeOf({ ...s, scopeFilter: "" }), DEFAULT_SCOPE);
  assert.equal(scopeOf(s), s.scopeFilter);
  assert.throws(() => requireSettings(null), /Save the add-on settings first/);
  assert.equal(requireSettings(s), s);
  assert.deepEqual(settingsToSave({ managed: true, local: { bookName: "Mine" }, typed: { ...s, bindDn: "CN=Me,DC=x" } }), { bookName: "Mine", bindDn: "CN=Me,DC=x" });
  assert.equal(settingsToSave({ managed: false, local: null, typed: s }), s);
});

test("settings from an earlier version get a notice naming what was dropped", async () => {
  const { migrationNotice } = await import("../src/core/settings.js");
  assert.equal(migrationNotice({ fields: [] }), null);
  assert.equal(migrationNotice(null), null);
  assert.match(migrationNotice({ attributes: ["mail", "favouriteColour"] }), /not carried over .*favouriteColour/);
});

test("settings saved by 1.0.1 still load: spaces between filter parts, old-style escapes, any bind name", () => {
  const saved = { url: "ldaps://dc.example.org:636", baseDn: "DC=example,DC=org", bindDn: "Reader Account", bookName: "Directory",
    scopeFilter: "(&(objectCategory=person) (objectClass=user)(cn=O\\(Brien*))", photoAttributes: ["jpegPhoto"],
    fields: [{ attribute: "mail", field: "emailWork", label: "" }], labelledInNotes: false, autoSync: true, syncHours: 24, prune: true };
  const s = parseSettings(saved);
  // The old escape becomes the hex escape both editions' LDAP libraries accept.
  assert.equal(s.scopeFilter, "(&(objectCategory=person)(objectClass=user)(cn=O\\28Brien*))");
  assert.equal(s.bindDn, "Reader Account");
});

test("the settings page offers the same interval bounds the settings accept", async () => {
  const { readFileSync } = await import("node:fs");
  const { SYNC_HOURS } = await import("../src/core/settings.js");
  const input = readFileSync("src/ui/options.html", "utf8").match(/<input[^>]*id="syncHours"[^>]*>/)[0];
  assert.match(input, new RegExp(`min="${SYNC_HOURS.min}"`));
  assert.match(input, new RegExp(`max="${SYNC_HOURS.max}"`));
});
