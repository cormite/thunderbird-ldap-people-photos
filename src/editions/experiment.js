/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// The GitHub edition for Thunderbird 161 and 162: the ldapDirectory Experiment uses
// Thunderbird's own LDAP client, password prompt and password manager, and the
// ldapCard Experiment shows own rows on the contact card.
import { checkedAnswer } from "../core/answer.js";
import { UnreachableError } from "../core/unreachable.js";

export const EDITION = "experiment";
export const usesHelper = false;
export const cardRowsAvailable = true;

export async function searchDirectory(server, filter, attributes, limit) {
  const answer = await messenger.ldapDirectory.search(server, filter, attributes, limit);
  if (answer?.unreachable) throw new UnreachableError(answer.unreachable);
  return checkedAnswer(answer);
}
export const helperStatus = async () => { throw new Error("This edition needs no helper program."); };
export const removeOldDirectory = directoryId => messenger.ldapDirectory.remove(directoryId);
// Thunderbird's contacts API sets pictures but cannot remove one; the ldapCard Experiment can.
export const clearContactPhoto = id => messenger.ldapCard.clearPhoto(id);
