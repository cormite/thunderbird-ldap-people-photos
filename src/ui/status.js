/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// The status line shared by the options and people pages.
import { errorText } from "../core/details.js";
import { answers, PING } from "../core/alive.js";

const status = () => document.getElementById("status");

export function show(message) {
  status().textContent = message;
  status().className = "";
}

export function fail(e) {
  console.error(e);
  status().textContent = errorText(e);
  status().className = "error";
}

// A page left open across an update of the add-on stops reaching it. Before each action,
// and whenever the page comes back into view, check; if it is out of date, reload it.
export async function upToDate() {
  if (await answers(() => messenger.runtime.sendMessage(PING), messenger.runtime.getManifest().version)) return true;
  show("The add-on was updated. Reloading this page…");
  location.reload();
  return false;
}

// An action from a button or form: run only on an up-to-date page, show any failure.
export const guard = fn => (...args) => upToDate().then(ok => ok && fn(...args)).catch(fail);

document.addEventListener("visibilitychange", () => (document.visibilityState === "visible" ? upToDate() : undefined));
