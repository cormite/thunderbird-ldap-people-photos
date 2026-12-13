/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Several WebExtension calls say "there is none" by rejecting instead of answering
// null. absentAsNull turns exactly that rejection, recognised by its message, into
// null and passes every other failure on unchanged, so a real error is never
// mistaken for an empty answer.
export async function absentAsNull(request, absentMessage) {
  try {
    return await request;
  } catch (error) {
    if (absentMessage.test(String(error?.message))) return null;
    throw error;
  }
}
