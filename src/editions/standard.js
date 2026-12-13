/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// The addons.thunderbird.net edition: no Experiments. The directory is read by the
// helper program through native messaging; own card rows go into Notes.
import { nativeSearch, nativeHello } from "../core/native.js";
import { checkedAnswer } from "../core/answer.js";

const connect = name => messenger.runtime.connectNative(name);

export const EDITION = "standard";
export const usesHelper = true;
export const cardRowsAvailable = false;

export const searchDirectory = async (server, filter, attributes, limit) =>
  checkedAnswer(await nativeSearch(connect, server, filter, attributes, limit));
export const helperStatus = () => nativeHello(connect);
// Only the Experiment edition ever registered the old "LDAP: host" book.
export const removeOldDirectory = async () => false;
// Without an Experiment there is no way to remove a contact's picture.
export const clearContactPhoto = null;
