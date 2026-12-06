<div align="center">

# LDAP People with Photos

**Your company directory in Thunderbird's address book: photos, phones, job titles, managers, kept up to date.**

[![CI](https://github.com/cormite/thunderbird-ldap-people-photos/actions/workflows/ci.yml/badge.svg)](https://github.com/cormite/thunderbird-ldap-people-photos/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/cormite/thunderbird-ldap-people-photos?sort=semver)](https://github.com/cormite/thunderbird-ldap-people-photos/releases/latest)
[![Thunderbird 161](https://img.shields.io/badge/Thunderbird-161-0A84FF?logo=thunderbird&logoColor=white)](#requirements)
[![License: MPL 2.0](https://img.shields.io/badge/License-MPL_2.0-brightgreen.svg)](LICENSE)

[Features](#features) ·
[Install](#installation) ·
[Quick start](#quick-start) ·
[Administrators](docs/administrators.md) ·
[Architecture](docs/architecture.md) ·
[Development](docs/development.md) ·
[Changelog](CHANGELOG.md)

</div>

---

Thunderbird can search an LDAP directory such as Active Directory or OpenLDAP, but its
built-in LDAP address book shows only a handful of fields, never a photo, and copying a
person keeps little more than the name and e-mail. **LDAP People with Photos** copies the
people you choose into a normal local address book, with their picture and every field
you map, and keeps that book in step with the directory on a schedule. The cards then
work everywhere Thunderbird uses contacts: autocomplete, the address book, the compose
window. They also work offline.

What a card shows is decided by one table, the **mapping**. Each row says "put this
directory attribute in this place on the card". Thunderbird's own fields (name, e-mails,
phones, job title, department, address and so on) are filled directly. Anything
Thunderbird has no field for, such as Manager, Employee ID or Cost centre, becomes a row
with its own plain label: **Manager: Bruno Bianchi**, not "Custom 2". A directory
administrator can deploy and lock the mapping for everyone.

<p align="center">
  <img src="docs/images/contact-card.png" alt="A copied contact in Thunderbird's address book, with photo, phones and labelled rows such as Manager" width="900">
</p>

## Features

- **Photos on every card.** Reads `jpegPhoto`, `thumbnailPhoto` or any attribute you
  name, with a fallback attribute. Only real JPEG or PNG bytes are accepted.
- **One mapping table, no guessing.** Every row maps one attribute to one place on the
  card. Starting points are included for **Active Directory** and **standard LDAP
  (inetOrgPerson)**. Only mapped attributes are ever requested from the server.
- **Plain labels for everything else.** Attributes Thunderbird has no field for appear in
  the card's *Other Information* under the label you choose, and can also be written
  into Notes for phones and other programs.
- **People, not DNs.** Values that point to another entry (`manager`, `secretary`,
  `directReports`) show that person's display name. Windows and LDAP timestamps become
  dates.
- **Preview before copying.** See one person's card exactly as it will be written.
- **Automatic copy on a schedule.** Everyone in scope is copied every *n* hours (24 by
  default). Unchanged people are skipped through a fingerprint, so a run costs almost no
  writes. People who leave the directory can be removed, but only contacts this add-on
  created are ever touched.
- **Large directories.** Thunderbird's LDAP client cannot page results. When a server cuts
  an answer short (Active Directory stops at 1,000 by default), the search is split by
  name prefix until every answer is complete. Nobody is removed after an incomplete answer.
- **Search and copy by hand** from a toolbar button, with an e-mail-only lookup when the
  query contains `@`.
- **Managed deployment.** Administrators push settings through Thunderbird enterprise
  policies (`policies.json`, a macOS configuration profile) or a managed storage manifest.
  Users then see a locked settings page and enter, at most, their own bind DN.
- **Secure by design.** The bind password never reaches the add-on. `ldaps://` is
  required, and every typed value is escaped per RFC 4515. Details are in
  [Security and privacy](#security-and-privacy).

## Screenshots

| Mapping table | Preview before copying |
| --- | --- |
| ![The mapping table on the settings page](docs/images/settings-mapping.png) | ![The preview of one person's card on the settings page](docs/images/settings-preview.png) |

| Search and copy by hand |
| --- |
| ![The people search page opened from the toolbar](docs/images/people-search.png) |

All screenshots use a fictional test directory.

## Requirements

| | |
| --- | --- |
| Thunderbird | **161** on macOS, Windows or Linux. Tested on 161 (see [why a fixed version](#why-a-fixed-thunderbird-version)). |
| Directory | Tested with Microsoft Active Directory and OpenLDAP. Other LDAP v3 servers (389 Directory Server, FreeIPA and others) should work with the standard LDAP starting point. |
| Connection | `ldaps://` (LDAP over TLS, usually port 636) with a certificate Thunderbird trusts. Plain `ldap://` is accepted only to `localhost`, for testing. |
| Account | A bind DN that can read the people you want to copy. Anonymous bind works where the directory allows it. |

## Installation

1. Download `ldap-people-photos-<version>.xpi` from the
   [latest release](https://github.com/cormite/thunderbird-ldap-people-photos/releases/latest).
2. In Thunderbird, open **Tools → Add-ons and Themes**, click the gear icon, choose
   **Install Add-on From File…** and select the `.xpi`.
3. Confirm Thunderbird's prompt. The add-on asks for full access because it uses
   Experiment APIs to reach Thunderbird's LDAP client and contact card (see
   [Architecture](docs/architecture.md)).

To build the `.xpi` yourself:

```bash
git clone https://github.com/cormite/thunderbird-ldap-people-photos.git
cd thunderbird-ldap-people-photos
npm run build        # writes dist/ldap-people-photos-<version>.xpi
```

The build needs Node.js 24 or newer and the `zip` command; there are no npm dependencies.

> [!NOTE]
> The add-on is distributed outside addons.thunderbird.net because it relies on
> Experiment APIs. Thunderbird 161 installs unsigned Experiment add-ons with its default
> settings. If a future release sets `extensions.experiments.suppressed` to `true`, add
> `ldap-people-photos@thunderbird-ldap-photo` to `extensions.experiments.allowed`.

## Quick start

1. Open the add-on's settings: in **Add-ons and Themes**, click the wrench icon next to
   **LDAP People with Photos**. Before anything is set up, the toolbar button opens the
   settings too.
2. **Server**: enter the server (`ldaps://dc01.example.org:636`), the base DN
   (`DC=example,DC=org`) and your bind DN, or leave the bind DN empty for anonymous.
   Optionally narrow *Who to copy* with an LDAP filter, and name the local address book.
3. **Contact card**: pick **Active Directory** or **Standard LDAP** and click *Replace
   the rows with this starting point*. Add, change or remove rows as you like. *List the
   directory's attributes* reads up to 25 people and suggests attribute names as you type;
   it keeps names, kinds and counts only, never values.
4. **Contact picture**: choose the attribute that holds the photo and, optionally, a
   second one to try when the first is empty.
5. **Preview**: type a name or e-mail address and check the card.
6. Click **Save and copy everyone now**. Thunderbird asks for your password the first
   time and offers to remember it in its own password manager.

The copy then repeats on its own at the interval you set. The status line reports each
run, for example *Copied 594 people to "Directory": 594 unchanged.*

## Configuration

### The mapping

| Place on the card | Active Directory | Standard LDAP |
| --- | --- | --- |
| Display name, First name, Last name | `displayName`, `givenName`, `sn` | same |
| E-mail (work) | `mail` | `mail` |
| Phone (work, mobile, home), Fax, Pager | `telephoneNumber`, `ipPhone`, `mobile`, `homePhone`, `facsimileTelephoneNumber`, `pager` | same, without `ipPhone` |
| Job title | `title` | `title` |
| Organisation, Department | `company`, `department` | `o`, `ou` |
| Office (room or building) | `physicalDeliveryOfficeName` | `roomNumber` |
| Street, City, State or province, Postal code, Country | `streetAddress`, `l`, `st`, `postalCode`, `co` | `street`, `l`, `st`, `postalCode` |
| Web page | `wWWHomePage` | |
| Notes | `description` | `description` |
| Own row labelled **Manager** | `manager` | `manager` |

Nickname, Role and E-mail (other) are available as well. E-mails, phones, web page, notes
and own rows accept several attributes; for the other fields the first row with a value
wins. Own-row labels can be up to 60 characters, so *Employee ID* from `employeeID` or
*Cost centre* from `extensionAttribute3` is one row each.

Own rows are stored in the contact as `X-LDAP-FIELD;X-LABEL="Manager":Bruno Bianchi`. They
appear in Thunderbird's card while the add-on is enabled, and other programs ignore them.
Tick *Also write the own rows into Notes* to make them visible on phones, in CardDAV
clients and in exports too.

### Automatic copy

| Setting | Default | Meaning |
| --- | --- | --- |
| Copy everyone automatically | on | Runs in the background, also when the settings page is closed. |
| Every how many hours | 24 | 1 to 168. A check runs hourly; the copy runs once it is due. |
| Remove people who are no longer in the directory | on | Removes only contacts this add-on created, and never after an incomplete answer. |

### Deploying to everyone

Administrators can deploy and lock all of the above for every user. The settings page
prints the current configuration as a ready-to-paste policy. See the
**[administrator guide](docs/administrators.md)** for `policies.json`, macOS profiles,
managed storage manifests and forced installation, with complete examples in
[`examples/`](examples/).

## How it works

```mermaid
flowchart LR
    subgraph TB["Thunderbird 161"]
        direction LR
        subgraph EXT["Add-on (WebExtension, Manifest V3)"]
            direction TB
            UI["Settings page<br/>People search page"]
            BG["Background<br/>scheduler and sync runner"]
            CORE["Core logic (pure JS)<br/>filters, mapping, vCard,<br/>fingerprints, splitting"]
            UI --> CORE
            BG --> CORE
        end
        subgraph EXP["Experiment APIs (privileged)"]
            direction TB
            DIR["ldapDirectory<br/>search, remove"]
            CARD["ldapCard<br/>labelled rows on the card"]
        end
        LDAPC["Thunderbird LDAP client<br/>and password manager"]
        AB[("Local address book")]
        CARDVIEW["Address book<br/>contact card"]
    end
    SRV[("LDAP / Active Directory<br/>ldaps://")]
    ADMIN["Enterprise policy or<br/>managed storage"]

    UI -- "search, preview" --> DIR
    BG -- "scheduled search" --> DIR
    DIR --> LDAPC
    LDAPC <-- "TLS bind and search" --> SRV
    BG -- "messenger.addressBooks<br/>create, update, setPhoto, delete" --> AB
    UI -- "copy one person" --> AB
    AB --> CARDVIEW
    CARD -. "adds own rows" .-> CARDVIEW
    ADMIN -. "storage.managed" .-> BG
```

The privileged Experiment code is deliberately thin: it runs one search and returns raw
values. Everything that decides what a card says lives in `src/core/`, plain JavaScript
covered by unit and mutation tests. The [architecture guide](docs/architecture.md) covers
the design, the copy cycle step by step, and the Thunderbird internals the add-on relies
on.

## Security and privacy

- **Passwords stay with Thunderbird.** The bind password is requested by Thunderbird's own
  prompt and kept in its password manager. The add-on never sees, stores or logs it.
- **Encrypted connections.** `ldaps://` is required; `ldap://` is refused except to
  `localhost`. Use the host name that the server certificate names.
- **Least data.** Searches request only the mapped attributes, the picture attributes and
  the identifiers needed to recognise a person. Attribute discovery keeps names, kinds and
  counts, never values.
- **Injection-safe filters.** Every typed value is escaped per RFC 4515 before it enters
  an LDAP filter. A manual search needs at least two characters and returns at most 50
  people.
- **Gentle on the server.** The automatic copy asks for at most 5,000 entries per search
  with a 120-second server time limit, runs at most once per interval and never twice at
  once.
- **Directory permissions still rule.** The add-on narrows what is copied; what a user may
  read is decided by the directory. Hide sensitive attributes in the directory, not only in
  the mapping.
- **No telemetry.** The add-on talks only to the directory server you configure.

Found a vulnerability? Please follow [SECURITY.md](SECURITY.md).

## Troubleshooting

| Status line says | What to do |
| --- | --- |
| *The server certificate was not accepted; use the host name the certificate names.* | Connect with the certificate's host name (not an IP address or alias), and make sure Thunderbird trusts the issuing CA. |
| *Check the server address and port, and that this computer can reach the server.* | Check the address, port 636, VPN and firewall. |
| *The directory refused the sign-in (bind).* | Check the bind DN. Thunderbird asks again for the password; remove a wrong saved one under *Saved Passwords* in **Settings → Privacy & Security**. |
| *The directory stopped early, so nobody was removed; narrow the scope filter.* | The server's size limit cut an answer short even after splitting. Narrow *Who to copy* or ask the directory administrator to raise the limit for this account. |
| A labelled row is missing on a phone | Own rows live in an `X-LDAP-FIELD` property that only this add-on draws. Tick *Also write the own rows into Notes*. |
| A page's buttons do nothing after an update | Pages left open across an update reload themselves on the next click. If one does not, close and reopen it. |

## Limitations

- **Thunderbird 161 only.** The Experiment APIs build on Thunderbird internals that can
  change between releases, so `strict_max_version` keeps the add-on from loading on an
  untested version. Support for ESR releases is on the [roadmap](#roadmap).
- **One directory per profile.**
- **Own rows are Thunderbird-only** unless you also write them into Notes.
- **The directory wins.** A change made by hand to a copied contact lasts until that
  person's entry changes in the directory; the next copy then rewrites the card.

### Why a fixed Thunderbird version?

WebExtension APIs cannot search LDAP or change how the contact card is drawn, so the
add-on ships two small Experiment APIs that call Thunderbird's internal modules. Those
modules have no stability promise. Pinning the version makes an incompatible update fail
safely: the add-on is disabled rather than half-working. Each new Thunderbird release is
checked against the [list of internals the add-on depends on](docs/architecture.md#thunderbird-internals-relied-on)
before the pin is moved.

## Roadmap

- Thunderbird ESR releases, after a compatibility pass.
- Several directories per profile.
- Signed builds and, if the Experiment APIs can be retired, a listing on
  addons.thunderbird.net.
- Translations of the settings and people pages.

Ideas and votes are welcome in [issues](https://github.com/cormite/thunderbird-ldap-people-photos/issues).

## Development

```bash
npm test            # 148 unit tests with node --test, no dependencies
npm run coverage    # coverage report in coverage/
npm run build       # dist/ldap-people-photos-<version>.xpi
```

End-to-end scripts in [`e2e/`](e2e/) drive a real Thunderbird through Marionette against
a throwaway OpenLDAP server. The [development guide](docs/development.md) explains the
setup, the test strategy and the release process.

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md) first. Bug reports are most useful with the
Thunderbird version, the directory type and the exact status line text. Never include
passwords or real people's data.

## License

Copyright © 2026 Carlos Fernández San Millán.

Released under the [Mozilla Public License 2.0](LICENSE), the license Thunderbird itself
uses. You may use, modify and distribute the add-on freely, including commercially.
Changes to its files must stay under the same license, and the copyright notices must be
kept.

## Author

Created and maintained by **Carlos Fernández San Millán**
([@cormite](https://github.com/cormite)).

If the add-on saves you time, a ⭐ on GitHub helps others find it.
