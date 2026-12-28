/* Copyright 2026 Carlos Fernández San Millán.
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Builds raw entries in the exact shape the Experiment API hands to the core:
// { attributes: { name: [base64, ...] } }. Thunderbird 161 does not expose the
// entry DN, so the DN travels as the distinguishedName (AD) or entryDN attribute.
export const b64 = bytes => Buffer.from(bytes).toString("base64");
export const text = s => b64(new TextEncoder().encode(s));
export const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46];
export const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
export const GUID_BYTES = Array.from({ length: 16 }, (_, i) => i + 1);

export function rawEntry(attrs, dn = "CN=Anna Müller,OU=Staff,DC=example,DC=org") {
  const attributes = dn ? { distinguishedName: [text(dn)] } : {};
  for (const [name, values] of Object.entries(attrs)) {
    attributes[name] = values.map(v => (typeof v === "string" ? text(v) : b64(v)));
  }
  return { attributes };
}

// In-memory stand-in for the store of core/search-cache.js. Records pass through JSON,
// as they do in storage.local.
export function fakeSearchStore() {
  const records = new Map();
  const store = {
    records, current: [], locks: 0, cleared: 0,
    exclusive: async work => { store.locks += 1; return work(); },
    index: async () => store.current,
    record: async id => (records.has(id) ? JSON.parse(records.get(id)) : undefined),
    clears: async () => store.cleared,
    async write({ index, add, remove, clears = store.cleared }) {
      remove.forEach(id => records.delete(id));
      if (add) records.set(add.id, JSON.stringify(add.answers));
      store.current = index;
      store.cleared = clears;
    },
  };
  return store;
}

// In-memory stand-in for messenger.addressBooks (Manifest V3 shape in Thunderbird 161).
export function fakeAddressBooks(books = []) {
  const store = new Map();
  let n = 0;
  const api = {
    books, store,
    async list() { return books; },
    async create({ name }) { const id = `book-${++n}`; books.push({ id, name, readOnly: false, remote: false }); return id; },
    calls: [],
    contacts: {
      async list(parentId) { return [...store.values()].filter(c => c.parentId === parentId); },
      async get(id) {
        if (!store.has(id)) throw new Error(`contact with id=${id} could not be found.`); // Thunderbird's exact message
        return store.get(id);
      },
      async create(parentId, vCard) {
        const uid = /\r\nUID:([^\r]+)/.exec(vCard)?.[1] ?? `gen-${++n}`;
        if (store.has(uid)) throw new Error(`Duplicate contact id: ${uid}`);
        store.set(uid, { id: uid, parentId, vCard });
        return uid;
      },
      // Thunderbird (Manifest V3) builds a new card from the vCard and copies the old
      // card's other properties onto it, PhotoName included, so the picture stays
      // (ext-addressBook.js update and addProperties).
      async update(id, vCard) { api.calls.push(["update", id]); store.get(id).vCard = vCard; },
      async delete(id) { api.calls.push(["delete", id]); store.delete(id); },
      async setPhoto(id, file) { store.get(id).photo = file; },
    },
  };
  return api;
}

