/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// The GitHub edition for Thunderbird 161 and 162: the ldapDirectory Experiment uses
// Thunderbird's own LDAP client, password prompt and password manager, and the
// ldapCard Experiment shows own rows on the contact card.
import { checkedAnswer } from "../core/answer.js";

export const EDITION = "experiment";
export const usesHelper = false;
export const cardRowsAvailable = true;

export const searchDirectory = async (server, filter, attributes, limit) =>
  checkedAnswer(await messenger.ldapDirectory.search(server, filter, attributes, limit));
export const helperStatus = async () => { throw new Error("This edition needs no helper program."); };
export const removeOldDirectory = directoryId => messenger.ldapDirectory.remove(directoryId);
// Thunderbird's contacts API sets pictures but cannot remove one; the ldapCard Experiment can.
export const clearContactPhoto = id => messenger.ldapCard.clearPhoto(id);
