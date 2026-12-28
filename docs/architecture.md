# Architecture

This guide explains how **LDAP People with Photos** is built, why it is built that way,
and which Thunderbird internals it depends on. It is written for contributors and for
administrators who want to know exactly what runs on their users' machines.

## Two editions, one core

Since December 2026 addons.thunderbird.net accepts no new add-ons that use Experiment APIs.
So the add-on is built twice. Same source, two packages.

The **standard edition** uses public WebExtension APIs only. It reaches the directory
through a small helper program over native messaging, writes own rows into Notes, runs on
Thunderbird 153 ESR and later, and can be listed on addons.thunderbird.net. The
**Experiment edition** keeps the `ldapDirectory` and `ldapCard` Experiment APIs: it uses
Thunderbird's own LDAP client and password manager and draws own rows on the card. It
runs on Thunderbird 161 and 162.

Everything above the directory search is shared. In the add-on's code exactly one line
differs. `src/edition.js` re-exports `src/editions/experiment.js` in the repository;
`scripts/build.mjs` points it at `src/editions/standard.js` for the standard package and
leaves out the other file, the `src/api/` folder and the manifest's `experiment_apis`. The
standard package carries no trace of the Experiments, and `test/editions.test.js` checks
that on the built file.

## Design principles

1. **Thin edges.** The two ways of reaching the directory, the Experiment APIs and the
   helper program, do as little as possible and make no decisions. The Experiment code
   runs one LDAP search that returns raw values, removes one legacy address book, and
   draws labelled rows on the contact card. The helper binds, runs one search and returns
   raw values in the same shape.
2. **Pure, tested core behind ports.** Everything that decides what a card says is plain
   JavaScript in `src/core/`, with no Thunderbird dependency. The core reaches the
   directory through a `search(filter, limit)` function and the address book through a
   contacts port; `src/adapters/` implements them on Thunderbird's APIs and is the only
   place that knows their shapes and error messages. It runs under `node --test`; the
   copy, sync and adapter modules were mutation-tested in December 2026: 69 of 76
   covered mutants killed; of the 7 left, 4 swap `??` for `||` on values that are never
   falsy and 3 sit in the runner's edition flag, which no unit test reaches.
3. **Validate once, at the edge.** Settings typed by a user or deployed by an
   administrator pass through one parser (`core/settings.js`) and are trusted afterwards.
   An adapter turns only the documented "there is none" answer into `null`
   (`adapters/absent.js`); every other failure reaches the user with its cause.
4. **Least data.** Only mapped attributes, picture attributes and identifiers are
   requested. Discovery keeps attribute names, kinds and counts, never values.
5. **Never destroy what is not ours.** Only contacts that carry the add-on's mark are ever
   updated or removed, and nothing is removed after an incomplete directory answer.

## Components

```mermaid
flowchart LR
    subgraph ENTRY["Pages and background"]
        direction TB
        OPT["Settings page<br/>mapping, preview, discovery,<br/>admin policy export"]
        PPL["People page<br/>search and copy by hand"]
        BG["background.js<br/>hourly alarm, toolbar,<br/>version ping, cleanup"]
        RUN["sync-runner.js<br/>one copy at a time"]
        BG --> RUN
    end
    CORE["Core logic, src/core<br/>settings, fields, filter, entry,<br/>partition, references, vcard,<br/>sync, copy, native"]
    ADP["Adapters, src/adapters<br/>contacts port, storage"]
    PLAT["src/platform.js<br/>composition root"]
    STORE[("storage.local<br/>storage.managed<br/>addressBooks")]
    ED{{"src/edition.js<br/>chosen at build time"}}
    subgraph STD["Standard edition"]
        direction TB
        NATIVE["runtime.connectNative"] --> HELPER["helper/ in Go<br/>bind, search, keychain"]
    end
    subgraph EXP["Experiment edition, src/api"]
        direction TB
        DIRAPI["ldapDirectory<br/>search, remove"]
        CARDAPI["ldapCard<br/>rows on the card"]
    end
    ENTRY --> CORE
    ENTRY --> PLAT
    PLAT --> ADP
    ADP --> STORE
    PLAT --> ED
    ED --> NATIVE
    ED --> DIRAPI
```

| Path | Responsibility |
| --- | --- |
| `manifest.json` | Manifest V3 add-on: `addressBooks`, `storage` and `alarms` permissions, two Experiment APIs, a background event page, the options page and a toolbar button. This is the Experiment edition's manifest; the build derives the standard one (no `experiment_apis`, plus `nativeMessaging`, minimum version 153, no maximum). |
| `src/platform.js` | The composition root: the only module that reaches the edition and builds the contacts port and the directory search for the pages, the runner and the background. |
| `src/edition.js`, `src/editions/` | The edition switch: `searchDirectory`, `helperStatus`, `removeOldDirectory`, `clearContactPhoto` (none in the standard edition), and the flags `usesHelper` and `cardRowsAvailable`. |
| `src/core/native.js` | The add-on side of the [helper protocol](helper-protocol.md): one port per request, batched entries joined in order, every failure turned into a sentence that says what to do. |
| `helper/` | The helper program in Go: native messaging framing, LDAP bind and search ([go-ldap](https://github.com/go-ldap/ldap)), the system keychain ([go-keyring](https://github.com/zalando/go-keyring)), and `install`/`set-password` commands. See [helper.md](helper.md). |
| `src/background.js` | Creates the hourly alarm on start and install, answers the pages' version ping, routes the toolbar button, and removes the LDAP address book that versions before 0.6 registered. |
| `src/sync-runner.js` | Runs a full copy: search everything in scope (split when needed), decode entries, resolve references, write the address book, record the status. A second request during a run joins the running one. |
| `src/core/` | All decisions. Each module starts with a comment stating its contract. Attribute-name case rules live only in `core/names.js`, DN rules only in `core/dn.js`. |
| `src/core/offline.js`, `src/core/search-cache.js` | The people page's search: live when the directory answers, otherwise the kept answers of the same earlier search. See [Earlier searches](#earlier-searches-while-the-directory-cannot-be-reached). |
| `src/adapters/` | The contacts port on `messenger.addressBooks` (book flags, photo files, the not-found answer, picture removal where the edition can) and the storage adapter, the only module that names storage keys (settings, the automatic copy's times and result, the kept searches, the administrator's policy). |
| `src/api/ldapDirectory/` | Runs one LDAP search through Thunderbird's LDAP client and returns attributes as base64, so binary photos survive the boundary. Also removes one legacy address book by id, only if it is an LDAP book named `LDAP: …`. |
| `src/api/ldapCard/` | Appends `X-LDAP-FIELD` rows to *Other Information* on the contact card and the print view. The wrapper is removed when the add-on is disabled, updated or uninstalled. `clearPhoto(id)` removes a contact's picture (the `PhotoName` property and its file in the profile's `Photos` folder), which the contacts API cannot. |
| `src/ui/` | The settings page, the people page and their shared status line. |
| `test/` | Unit tests for every core module, the adapters, the sync runner and the Experiment card renderer, a syntax check that loads every page and background module, and `code-rules.test.js`, which keeps the patterns listed in development.md out of the code. |
| `e2e/` | Marionette scripts that drive a real Thunderbird against a local OpenLDAP. See [development.md](development.md). |

## The copy cycle

```mermaid
sequenceDiagram
    autonumber
    participant A as Alarm (hourly)
    participant R as sync-runner
    participant C as core
    participant X as edition.js
    participant T as LDAP client (helper or Thunderbird)
    participant D as Directory server
    participant B as Local address book

    A->>R: syncIfDue()
    R->>C: shouldSync(settings, lastSuccessAt)
    C-->>R: due
    R->>C: syncQuery(settings) → server, filter, attributes
    loop until no answer is cut short (max 3 prefix levels)
        R->>X: search(server, filter, attributes, 5000)
        X->>T: bind (keychain password, or saved login), search
        T->>D: LDAP over TLS
        D-->>T: entries (maybe size-limited)
        T-->>X: entries
        X-->>R: base64 attributes, truncated flag
        R->>C: partition: split by cn prefix if truncated
    end
    R->>C: decodeEntry: text, dates, JPEG/PNG check
    R->>X: look up referenced DNs not in the result (batches of 50)
    R->>C: personToVCard + fingerprint for each person
    loop each person
        alt fingerprint unchanged
            C-->>R: skip (no write)
        else new or changed
            R->>B: contacts.create / update, setPhoto or clearPhoto
        end
    end
    opt answer complete and "remove leavers" on
        R->>B: delete marked contacts no longer in the directory
    end
    R->>R: store "Copied N people …" as the status
```

### Fingerprints

Every contact the add-on writes carries an `X-LDAP-PEOPLE` property holding a fingerprint
of its vCard and picture. On the next run a person whose fingerprint has not changed costs
no write. The same mark tells the add-on which contacts it owns: contacts a user creates
by hand in the same book have no mark and are never updated or removed.

A contact whose write failed half-way (written, but its picture not stored) gets the mark
`unfinished`, which matches no fingerprint, so the next run writes it again. A second
property, `X-LDAP-PHOTO:yes`, records that the add-on stored the contact's picture: when
the picture disappears from the directory, only such a picture is removed. Thunderbird's
`contacts.update` keeps the stored picture (it copies the old card's properties, and
`PhotoName` is not among those it drops), so removal goes through the card Experiment's
`clearPhoto`; the standard edition has no such call and reports the pictures it left.

An automatic copy that would remove more than half of the people it copied before, and
more than ten, removes nobody and says why: a changed scope filter is more likely than
half the organisation leaving at once.

### Size limits without paging

Thunderbird's LDAP client does not implement the paged results control (RFC 2696), and
Active Directory answers at most 1,000 entries per search by default. When an answer comes
back cut short, `core/partition.js` repeats the search for names starting with `a`, `b`,
… `9`, plus one search for every name starting with anything else. Each part is split
again while it is still cut short, down to three characters. If any part is still
incomplete after that, the run reports it and removes nobody.

### Labelled rows on the card

Thunderbird's contact card draws a fixed set of vCard properties. An unmapped attribute
would otherwise have to go into Notes or into the four *Custom N* fields, whose labels
cannot be changed. The add-on writes each own row as:

```text
X-LDAP-FIELD;X-LABEL="Manager":Bruno Bianchi
```

Parameter values are encoded per RFC 6868, so labels may contain quotes, commas and
accents. The `ldapCard` Experiment wraps `detailsPane.fillContactDetails` and appends one
entry per property to *Other Information*. Other programs ignore unknown `X-` properties,
which is why the option to also write the rows into Notes exists. Phones need it.

### Pages that outlive an update

When the add-on is updated, settings or people pages left open keep running the previous
version's code. Their messages reach the new background, but their Experiment calls never
return. Before every action a page sends `{ ping: true }`; the background answers with its
manifest version, and a page from another version reloads itself.

## Signing in without an LDAP address book

Versions before 0.6 registered a Thunderbird LDAP address book on every save, only to
borrow its sign-in handling, and a reinstall could leave a duplicate `LDAP: host` book
behind. Thunderbird's LDAP sign-in code (`LDAPListenerBase`) reads only three values from
that book: the LDAP URL, the bind DN and the SASL mechanism. Since 0.6 the add-on passes
exactly those three values and registers nothing. Saved logins are keyed by the LDAP URL,
which has not changed, so passwords saved by earlier versions keep working. On first start
0.6 removes the book an earlier version recorded, and only that one.

## Settings and managed deployment

```mermaid
flowchart LR
    POL["policies.json / macOS profile<br/>3rdparty → Extensions → id"] --> MS["storage.managed"]
    MAN["Managed storage manifest<br/>(Mozilla/ManagedStorage/id.json)"] --> MS
    USER["Settings page<br/>(when nothing is deployed)"] --> LS["storage.local"]
    MS --> P["core/managed.js + core/settings.js<br/>validate once"]
    LS --> P
    P --> S["Settings object used by every run"]
```

Deployed settings take precedence and lock the settings page. If the deployment leaves out
`bindDn`, each user enters their own and nothing else. Managed data is read when
Thunderbird starts. See the [administrator guide](administrators.md).

## Earlier searches while the directory cannot be reached

`findPeopleOrKept` (`core/offline.js`) records the raw answers one search needs: the
people, and the names their cards refer to. They are kept as one record, written only
after the whole search succeeded. When a later search fails with an `UnreachableError`,
the same code runs on the record of that search and the page shows a notice.

- **Only a failed connection counts.** The Experiment resolves with `{ unreachable }`,
  because an error keeps only its message on the way to the add-on; the helper sends
  `"code": "unreachable"`. Every other failure is shown as it is.
- **A record belongs to its settings:** server, base DN, bind DN, attributes and scope
  filter. It is never shown under others.
- **Only the people page uses it.** The automatic copy removes people, so it must see the
  directory itself; `test/code-rules.test.js` keeps the cache out of it.
- **Limits:** 30 days and 50 MB (`core/search-cache.js`). The hourly alarm deletes what is
  too old, and what was read with settings an administrator has since changed. A search
  still running when the settings change or the kept searches are deleted is not kept. A
  Web Lock keeps two open pages from overwriting each other's index.

## Thunderbird internals relied on

These facts were checked against Thunderbird 161's `omni.ja` and again against 162's
(December 2026, with the end-to-end run on 162). They are what must be
re-checked before `strict_max_version` moves:

- `LDAPListenerBase` and the LDAP search modules accept a plain object with `lDAPURL`,
  `authDn` and `saslMechanism`.
- Its LDAP client has no time limit of its own for connecting, signing in or waiting for
  an answer, so the Experiment sets them. It starts the sign-in limit when the base class
  calls `simpleBind`, which is after the password prompt. It hangs up through
  `connection.wrappedJSObject.client`: `unbind()`, then `_socket.close()`, because
  `unbind()` waits for an answer that LDAP servers never send. A referral being followed
  has its own client, which is only told to stop; `_closing` on the first client shows
  that the directory itself has finished. `_socket.readyState` tells a closed connection.
- `LDAPListenerBase.onLDAPInit` and `_onLDAPBind` are asynchronous and reject when the
  primary password is not given; nothing in Thunderbird handles that, so the Experiment does.
- Search results expose no entry DN, so `distinguishedName` and `entryDN` are requested
  as attributes.
- `getBinaryValues().get()` arrives as a plain array, and `btoa` is not defined in the
  Experiment scope (`ChromeUtils.base64URLEncode` is used instead).
- Contacts live under `messenger.addressBooks.contacts`; the vCard `UID` becomes the
  contact id and must be unique across all address books, so a contact found in another
  book is moved by delete and create.
- The address book tab draws a contact through `detailsPane.fillContactDetails`, which
  renders only nickname, e-mail, telephone, address, note, URL, IMPP, birthday,
  anniversary, title, role, organisation, time zone and the four custom fields.
- Thunderbird's saved LDAP logins are keyed by the LDAP URL's pre-path and full spec.

## Security model

| Threat | Mitigation |
| --- | --- |
| Password exposure | The add-on never handles the password. Experiment edition: Thunderbird prompts and stores it in its own password manager. Standard edition: the helper reads it from the system keychain; `set-password` stores it only after the server accepted it, reads it from the terminal without echo, and it never appears in a file, log or message. |
| A local program speaking for the add-on | The helper's registration names this add-on's id only, so no other add-on can start it. It opens no port and exits when Thunderbird closes its input. Requests are size-checked and validated (protocol version, limit, attribute count, filter length) before anything is sent to the server. |
| Data leaving through native messaging | The add-on sends the helper only server, bind DN, filter, attribute names and limit. Nothing from address books, mail or settings beyond those fields crosses the boundary ([protocol](helper-protocol.md)). |
| Eavesdropping | `ldaps://` is required; `ldap://` is accepted only to `localhost`. The helper applies the same rule again and verifies the certificate against the host name typed, with TLS 1.2 or later. |
| LDAP filter injection | Every typed value is escaped per RFC 4515 in `core/filter.js`; scope filters are checked for balanced parentheses. |
| Malicious picture data | Pictures are accepted only when their bytes are JPEG or PNG. |
| Over-collection | Only mapped, picture and identifier attributes are requested. Discovery never keeps values. |
| Directory overload | At most 5,000 entries per search, a 120-second server time limit, one run at a time, at most once per interval. |
| Destroying user data | Only marked contacts are updated or removed, never after an incomplete answer. Legacy cleanup removes one book by its recorded id and name pattern. |
| Privileged code surface | The Experiment APIs are about 390 lines and make no decisions; all parsing runs in the unprivileged, tested core. The standard edition has no privileged code at all. |
