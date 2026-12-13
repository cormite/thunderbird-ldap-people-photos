/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Does this page belong to the installed version of the add-on? After an update, a page
// of the previous version left open keeps working in part: messages reach the new
// background, but its directory calls never return. The background answers a ping with
// its version; a page whose own version differs has to reload.
export const PING = { ping: true };

// The settings page asks the background page to copy everyone now.
export const SYNC = { sync: true };
export const isSyncRequest = message => message?.sync === true;

// The background's reply to the ping; undefined for every other message.
export const pong = (message, version) => (message?.ping === true ? { version } : undefined);

// send() delivers PING to the background; own is this page's version.
// True when the background answers within ms with the same version.
export async function answers(send, own, ms = 3000) {
  let timer;
  const late = new Promise(resolve => { timer = setTimeout(() => resolve(false), ms); });
  try {
    return await Promise.race([send().then(reply => reply?.version === own, () => false), late]);
  } finally {
    clearTimeout(timer);
  }
}
