/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { effectiveSettings, policyFor, EXTENSION_ID } from "../src/core/managed.js";
import { presetFields } from "../src/core/fields.js";

const admin = { url: "ldaps://dc.example.org:636", baseDn: "DC=example,DC=org", bookName: "Directory" };

test("nothing deployed: the user's own settings, or none", () => {
  assert.equal(effectiveSettings(null, null), null);
  assert.equal(effectiveSettings({}, null), null);
  const own = effectiveSettings(null, { ...admin, bindDn: "CN=Me" });
  assert.equal(own.managed, false);
  assert.equal(own.bindDn, "CN=Me");
});

test("deployed settings win; without a bind DN the user's own is used", () => {
  const s = effectiveSettings({ ...admin, preset: "inetOrgPerson" }, { url: "ldaps://other", baseDn: "x", bookName: "y", bindDn: "CN=Me" });
  assert.deepEqual([s.managed, s.ownBind, s.url, s.bindDn], [true, true, "ldaps://dc.example.org:636", "CN=Me"]);
  assert.deepEqual(s.fields, presetFields("inetOrgPerson"));
  assert.deepEqual(s.photoAttributes, ["jpegPhoto"]);
  assert.equal(effectiveSettings(admin, null).bindDn, "");
});

test("an administrator's bind DN, rows and picture attributes are used as given", () => {
  const fields = [{ attribute: "mail", field: "emailWork", label: "" }];
  const s = effectiveSettings({ ...admin, bindDn: "CN=Reader", fields, photoAttributes: ["thumbnailPhoto"], preset: "activeDirectory" }, { bindDn: "CN=Me" });
  assert.deepEqual([s.ownBind, s.bindDn, s.fields, s.photoAttributes], [false, "CN=Reader", fields, ["thumbnailPhoto"]]);
});

test("a wrong deployment is reported, not ignored", () => {
  assert.throws(() => effectiveSettings({ ...admin, preset: "novell" }, null), /preset "novell" is unknown/);
  assert.throws(() => effectiveSettings({ baseDn: "x", bookName: "y" }, null), /server address/);
});

test("the policy for administrators carries the settings but not the personal bind DN", () => {
  const s = effectiveSettings(null, { ...admin, bindDn: "CN=Me" });
  const policy = policyFor(s);
  const config = policy.policies["3rdparty"].Extensions[EXTENSION_ID];
  assert.equal(config.url, admin.url);
  assert.deepEqual(config.fields, s.fields);
  assert.ok(!("bindDn" in config) && !("managed" in config));
  assert.deepEqual(effectiveSettings(config, { bindDn: "CN=Other" }).fields, s.fields);
});
