# Architecture

This guide explains how **LDAP People with Photos** is built, why it is built that way,
and which Thunderbird internals it depends on. It is written for contributors and for
administrators who want to know exactly what runs on their users' machines.

## Design principles

1. **Thin privileged layer.** Code that runs with Thunderbird's full privileges (the two
   Experiment APIs) does as little as possible: one LDAP search that returns raw values,
   one address book removal, and the drawing of labelled rows on the contact card. It makes
   no decisions.
2. **Pure, tested core.** Everything that decides what a card says is plain JavaScript in
   `src/core/`, with no browser or Thunderbird dependency. It runs under `node --test`
   (148 tests) and was mutation-tested.
3. **Validate once, at the edge.** Settings typed by a user or deployed by an
   administrator pass through one parser (`core/settings.js`) and are trusted afterwards.
4. **Least data.** Only mapped attributes, picture attributes and identifiers are
   requested. Discovery keeps attribute names, kinds and counts, never values.
5. **Never destroy what is not ours.** Only contacts that carry the add-on's mark are ever
   updated or removed, and nothing is removed after an incomplete directory answer.

## Components

```mermaid
flowchart TB
    subgraph UI["src/ui : pages"]
        OPT["options.html / options.js<br/>settings, mapping table, preview,<br/>discovery, admin policy export"]
        PPL["people.html / people.js<br/>search and copy by hand"]
        STATUS["status.js<br/>status line, version check"]
        STORE["store.js<br/>storage.local and storage.managed"]
    end

    subgraph BGL["Background (event page)"]
        BG["background.js<br/>hourly alarm, toolbar button,<br/>version ping, cleanup"]
        RUN["sync-runner.js<br/>one run at a time"]
    end

    subgraph CORE["src/core : pure logic (node --test)"]
        SET["settings.js · managed.js<br/>parse, validate, migrate"]
        FLD["fields.js<br/>mapping rows, presets"]
        FIL["filter.js<br/>RFC 4515 escaping"]
        ENT["entry.js · values.js<br/>raw entry to Person, photo check"]
        PART["partition.js<br/>split cut-off searches"]
        REF["references.js · resolve.js<br/>DN to display name"]
        VC["vcard.js · format.js<br/>Person to vCard 4.0"]
        SYN["sync.js · copy.js<br/>fingerprints, create, update, remove"]
    end

    subgraph EXP["src/api : Experiment APIs (privileged)"]
        DIRAPI["ldapDirectory<br/>search(server, filter, attributes, limit)<br/>remove(directoryId)"]
        CARDAPI["ldapCard<br/>wraps detailsPane.fillContactDetails"]
    end

    OPT --> SET & FLD & STORE & STATUS
    PPL --> FIL & ENT & STATUS
    BG --> RUN
    RUN --> PART & ENT & REF & SYN
    SYN --> VC
    OPT & PPL & RUN --> DIRAPI
```

| Path | Responsibility |
| --- | --- |
| `manifest.json` | Manifest V3 add-on: `addressBooks`, `storage` and `alarms` permissions, two Experiment APIs, a background event page, the options page and a toolbar button. |
| `src/background.js` | Creates the hourly alarm on start and install, answers the pages' version ping, routes the toolbar button, and removes the LDAP address book that versions before 0.6 registered. |
| `src/sync-runner.js` | Runs a full copy: search everything in scope (split when needed), decode entries, resolve references, write the address book, record the status. A second request during a run joins the running one. |
| `src/core/` | All decisions. Each module starts with a comment stating its contract. |
| `src/api/ldapDirectory/` | Runs one LDAP search through Thunderbird's LDAP client and returns attributes as base64, so binary photos survive the boundary. Also removes one legacy address book by id, only if it is an LDAP book named `LDAP: …`. |
| `src/api/ldapCard/` | Appends `X-LDAP-FIELD` rows to *Other Information* on the contact card and the print view. The wrapper is removed when the add-on is disabled, updated or uninstalled. |
| `src/ui/` | The settings page, the people page and their shared status line. |
| `test/` | Unit tests for every core module, the Experiment card renderer, the store, and a syntax check that loads every page and background module. |
| `e2e/` | Marionette scripts that drive a real Thunderbird against a local OpenLDAP. See [development.md](development.md). |

## The copy cycle

```mermaid
sequenceDiagram
    autonumber
    participant A as Alarm (hourly)
    participant R as sync-runner
    participant C as core
    participant X as ldapDirectory (Experiment)
    participant T as Thunderbird LDAP client
    participant D as Directory server
    participant B as Local address book

    A->>R: syncIfDue()
    R->>C: shouldSync(settings, lastSuccessAt)
    C-->>R: due
    R->>C: syncQuery(settings) → server, filter, attributes
    loop until no answer is cut short (max 3 prefix levels)
        R->>X: search(server, filter, attributes, 5000)
        X->>T: bind with saved login, search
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
            R->>B: contacts.create / update, setPhoto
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

## Thunderbird internals relied on

These facts were checked against Thunderbird 161's `omni.ja`. They are what must be
re-checked before `strict_max_version` moves:

- `LDAPListenerBase` and the LDAP search modules accept a plain object with `lDAPURL`,
  `authDn` and `saslMechanism`.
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
| Password exposure | The add-on never handles the password. Thunderbird prompts and stores it in its own password manager. |
| Eavesdropping | `ldaps://` is required; `ldap://` is accepted only to `localhost`. |
| LDAP filter injection | Every typed value is escaped per RFC 4515 in `core/filter.js`; scope filters are checked for balanced parentheses. |
| Malicious picture data | Pictures are accepted only when their bytes are JPEG or PNG. |
| Over-collection | Only mapped, picture and identifier attributes are requested. Discovery never keeps values. |
| Directory overload | At most 5,000 entries per search, a 120-second server time limit, one run at a time, at most once per interval. |
| Destroying user data | Only marked contacts are updated or removed, never after an incomplete answer. Legacy cleanup removes one book by its recorded id and name pattern. |
| Privileged code surface | The Experiment APIs are about 240 lines and make no decisions; all parsing runs in the unprivileged, tested core. |
