/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Minimal Marionette client (protocol 3): "<length>:<json>" frames over TCP.
import net from "node:net";

export async function connect(port) {
  const socket = net.connect(port, "127.0.0.1");
  let buffer = Buffer.alloc(0);
  const waiting = [];
  let nextId = 1;
  const pending = new Map();
  socket.on("data", chunk => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const colon = buffer.indexOf(":");
      if (colon < 0) return;
      const len = Number(buffer.subarray(0, colon).toString());
      if (buffer.length < colon + 1 + len) return;
      const msg = JSON.parse(buffer.subarray(colon + 1, colon + 1 + len).toString());
      buffer = buffer.subarray(colon + 1 + len);
      if (Array.isArray(msg)) {
        const [, id, error, result] = msg;
        const p = pending.get(id);
        pending.delete(id);
        error ? p.reject(new Error(`${error.error}: ${error.message}`)) : p.resolve(result);
      } else waiting.shift()?.(msg);
    }
  });
  await new Promise(resolve => waiting.push(resolve));
  const send = (name, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    const body = Buffer.from(JSON.stringify([0, id, name, params]));
    socket.write(`${body.length}:`);
    socket.write(body);
  });
  // Prompts (e.g. Thunderbird's password dialog) are left to the test script.
  await send("WebDriver:NewSession", { capabilities: { unhandledPromptBehavior: "ignore" } });
  await send("WebDriver:SetTimeouts", { script: 60000 });
  await send("Marionette:SetContext", { value: "chrome" });
  return {
    send,
    run: (script, args = []) => send("WebDriver:ExecuteAsyncScript", { script, args }).then(r => r.value),
    screenshot: () => send("WebDriver:TakeScreenshot", {}).then(r => r.value),
    close: () => socket.end(),
  };
}
