<div align="center">

# LDAP People with Photos

**Your company directory in Thunderbird's address book: photos, phones, job titles, managers, kept up to date.**

[![CI](https://github.com/cormite/thunderbird-ldap-people-photos/actions/workflows/ci.yml/badge.svg)](https://github.com/cormite/thunderbird-ldap-people-photos/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/cormite/thunderbird-ldap-people-photos?sort=semver)](https://github.com/cormite/thunderbird-ldap-people-photos/releases/latest)
[![Thunderbird 153+](https://img.shields.io/badge/Thunderbird-153%2B-0A84FF?logo=thunderbird&logoColor=white)](#requirements)
[![License: MPL 2.0](https://img.shields.io/badge/License-MPL_2.0-brightgreen.svg)](LICENSE)

[Features](#features) ·
[Install](#installation) ·
[Editions](#which-edition) ·
[Quick start](#quick-start) ·
[Helper program](docs/helper.md) ·
[Administrators](docs/administrators.md) ·
[Architecture](docs/architecture.md) ·
[Development](docs/development.md) ·
[Changelog](CHANGELOG.md) · [Upgrading to 1.2.0](docs/upgrading.md)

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
  <img src="docs/images/contact-card.png" alt="A copied contact in Thunderbird's address book, with photo, phones, and Manager and Employee ID under plain labels in Notes" width="900">
</p>

## Features

- **Photos on every card.** Reads `jpegPhoto`, `thumbnailPhoto` or any attribute you
  name, with a fallback attribute. Only real JPEG or PNG bytes are accepted.
- **One mapping table, no guessing.** Every row maps one attribute to one place on the
  card. Starting points are included for **Active Directory** and **standard LDAP
  (inetOrgPerson)**. Only mapped attributes are ever requested from the server.
- **Plain labels for everything else.** Attributes Thunderbird has no field for get the
  label you choose. The Experiment edition shows them in the card's *Other Information*;
  the standard edition writes them into Notes, where phones and other programs see them
  too.
- **People, not DNs.** Values that point to another entry (`manager`, `secretary`,
  `directReports`) show that person's display name. Windows and LDAP timestamps become
  dates.
- **Preview before copying.** See one person's card exactly as it will be written.
- **Automatic copy on a schedule.** Everyone in scope is copied every *n* hours (24 by
  default). Unchanged people are skipped through a fingerprint, so a run costs almost no
  writes. People who leave the directory can be removed, but only contacts this add-on
  created are ever touched.
- **Large directories.** Searches do not page results. When a server cuts
  an answer short (Active Directory stops at 1,000 by default), the search is split by
  name prefix until every answer is complete. Nobody is removed after an incomplete answer.
- **Search and copy by hand** from a toolbar button, with an e-mail-only lookup when the
  query contains `@`.
- **Earlier searches work offline.** When the directory cannot be reached, a search you
  made before shows its last results again, under a notice that says they come from the
  cache, when they were downloaded and why the connection failed.
- **Managed deployment.** Administrators push settings through Thunderbird enterprise
  policies (`policies.json`, a macOS configuration profile) or a managed storage manifest.
  Users then see a locked settings page and enter, at most, their own bind DN.
- **Secure by design.** The bind password never reaches the add-on: Thunderbird's
  password manager or the system keychain holds it. `ldaps://` is required, and every
  typed value is escaped per RFC 4515. Details are in
  [Security and privacy](#security-and-privacy).

## Which edition?

The add-on comes in two editions built from the same code. They differ only in how they
reach the directory and how they show labelled rows.

| | Standard edition | Experiment edition |
| --- | --- | --- |
| File | `ldap-people-photos-<version>.xpi` | `ldap-people-photos-experiment-<version>.xpi` |
| Where to get it | The releases page; addons.thunderbird.net once the listing is approved | releases page only |
| Thunderbird | 153 ESR and every later release | 161 and 162 |
| Reads the directory through | the [helper program](docs/helper.md), installed once per computer | Thunderbird's own LDAP client |
| Bind password kept in | the system keychain (macOS Keychain, Windows Credential Manager, Secret Service) | Thunderbird's password manager |
| Own rows such as *Manager* | in the card's Notes | on the card itself, under *Other Information* |
| Updates | automatic from addons.thunderbird.net once listed; by hand until then | automatic from this repository's releases (from 1.0.1) |

**Choose the standard edition** unless you are on Thunderbird 161 or 162 and cannot install the
helper program. Since December 2026 addons.thunderbird.net accepts no new add-ons that
use Experiment APIs, the privileged extension mechanism the Experiment edition depends on,
so only the standard edition can be listed there and follow Thunderbird's releases. Both
editions share the add-on id, settings and address book, so switching from one to the
other keeps everything.

## Screenshots

| Settings, helper status and mapping | Preview before copying |
| --- | --- |
| ![The settings page: the helper program answers, who to copy, and the mapping table](docs/images/settings-helper.png) | ![The preview of one person's card, and the button that deletes the kept searches](docs/images/settings-preview.png) |

| Search and copy by hand |
| --- |
| ![The people search page opened from the toolbar](docs/images/people-search.png) |

The screenshots show the standard edition, the one listed on
addons.thunderbird.net, and a fictional test directory. To try the add-on without a company
directory, `scripts/demo-directory.sh` starts the same one on your computer.

## Requirements

| | |
| --- | --- |
| Thunderbird | Standard edition: **153 ESR or later** on macOS, Windows or Linux; run-tested on 161 and 162 and checked against the 153 ESR API definitions. Experiment edition: **161 and 162** (see [why a fixed version](#why-a-fixed-version-for-the-experiment-edition)). |
| Helper program | Standard edition only: [`ldap-people-photos-helper`](docs/helper.md) for macOS (Apple silicon, Intel), Windows (x64, Arm) or Linux (x64, Arm). |
| Directory | Tested with Microsoft Active Directory and OpenLDAP. Other LDAP v3 servers (389 Directory Server, FreeIPA and others) should work with the standard LDAP starting point. |
| Connection | `ldaps://` (LDAP over TLS, usually port 636) with a certificate Thunderbird trusts. Plain `ldap://` is accepted only to `localhost`, for testing. |
| Account | A bind DN that can read the people you want to copy. Anonymous bind works where the directory allows it. |

## Installation

### Standard edition

1. Install the add-on: once the listing on addons.thunderbird.net is approved, open
   **Tools → Add-ons and Themes** in Thunderbird, search for *LDAP People with Photos*
   and click **Add to Thunderbird**. Until then, or if you prefer, download
   `ldap-people-photos-<version>.xpi` from the
   [latest release](https://github.com/cormite/thunderbird-ldap-people-photos/releases/latest),
   click the gear icon in Add-ons and Themes, choose **Install Add-on From File…** and
   select it.
2. Install the helper program for your system and register it with one command, as the
   [helper guide](docs/helper.md#install) shows. Restart Thunderbird.
3. If you bind with a DN, store its password once with the `set-password` command the
   settings page shows.

Thunderbird asks you to allow two things: access to your address books, and exchanging
messages with programs other than Thunderbird. The second is the helper.

### Experiment edition (Thunderbird 161 and 162)

1. Download `ldap-people-photos-experiment-<version>.xpi` from the
   [latest release](https://github.com/cormite/thunderbird-ldap-people-photos/releases/latest).
2. In **Add-ons and Themes**, click the gear icon, choose **Install Add-on From File…**
   and select it.
3. Confirm Thunderbird's prompt. This edition asks for full access because it uses
   Experiment APIs to reach Thunderbird's LDAP client and contact card (see
   [Architecture](docs/architecture.md)).

From 1.0.1 this edition looks for updates only in this repository (`updates.json`),
never on addons.thunderbird.net, so the listed standard edition cannot replace it.
Versions up to 1.0.0 have no such address: install 1.0.1 by hand once.

> [!NOTE]
> Thunderbird 161 and 162 install unsigned Experiment add-ons with its default settings. If a
> later release sets `extensions.experiments.suppressed` to `true`, add
> `ldap-people-photos@thunderbird-ldap-photo` to `extensions.experiments.allowed`.

### Building from source

```bash
git clone https://github.com/cormite/thunderbird-ldap-people-photos.git
cd thunderbird-ldap-people-photos
npm run build                         # dist/ldap-people-photos-<version>.xpi and -experiment-<version>.xpi
scripts/build-helper.sh <version>     # dist/ldap-people-photos-helper-<version>-<os>-<arch>.*
```

The add-on build needs Node.js 24 or newer and the `zip` command; there are no npm
dependencies. The helper needs Go 1.26 or newer.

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
6. Click **Save and copy everyone now**. In the Experiment edition Thunderbird asks for
   your password the first time and offers to remember it in its password manager; in
   the standard edition the helper uses the password you stored with `set-password`.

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

Own rows are stored in the contact as `X-LDAP-FIELD;X-LABEL="Manager":Bruno Bianchi`. The
Experiment edition draws them on Thunderbird's card while it is enabled; other programs
ignore them. Tick *Also write the own rows into Notes* to make them visible on phones, in
CardDAV clients and in exports too. The standard edition cannot draw on the card, so it
always writes them into Notes as one `Manager: Bruno Bianchi` line each.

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
    ADMIN["Administrator<br/>enterprise policy"]
    subgraph TBIRD["Thunderbird"]
        direction TB
        ADDON["LDAP People with Photos<br/>settings, search,<br/>scheduled copy"]
        AB[("Local address book<br/>people with photos")]
        TBLDAP["Thunderbird's LDAP client<br/>Experiment edition"]
        ADDON -->|"create, update, remove"| AB
    end
    HELPER["Helper program<br/>standard edition,<br/>password in system keychain"]
    SRV[("Directory server<br/>Active Directory, OpenLDAP")]
    ADMIN -.->|"locked settings"| ADDON
    ADDON -->|"native messaging"| HELPER
    HELPER -->|"LDAP over TLS"| SRV
    ADDON -.-> TBLDAP
    TBLDAP -.->|"LDAP over TLS"| SRV
```

Both ways of reaching the directory are deliberately thin: one search, raw values back,
in the same shape. Everything that decides what a card says lives in `src/core/`, plain
JavaScript covered by unit and mutation tests, and is identical in both editions. The [architecture guide](docs/architecture.md) covers
the design, the copy cycle step by step, and the Thunderbird internals the add-on relies
on.

## Security and privacy

- **The add-on never sees the password.** In the Experiment edition Thunderbird's own
  prompt asks for it and its password manager keeps it. In the standard edition the
  helper reads it from the system keychain, where `set-password` stored it after checking
  it against the server. It is never written to a file, a log or a message.
- **A narrow helper.** The helper runs only while a search runs, opens no port, talks
  only to the directory in the request, and can be started only by this add-on. The
  add-on sends it the server, the filter and attribute names, never address book or mail
  data ([protocol](docs/helper-protocol.md)).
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
- **Kept searches stay local.** The results of searches on the people page are kept in the
  Thunderbird profile for at most 30 days, tied to the server and bind DN they were read
  with. The settings page has a button to delete them.
- **Directory permissions still rule.** The add-on narrows what is copied; what a user may
  read is decided by the directory. Hide sensitive attributes in the directory, not only in
  the mapping.
- **No telemetry.** The add-on talks only to the directory server you configure. The full
  [privacy policy](PRIVACY.md) lists everything it stores and exchanges.

Found a vulnerability? Please follow [SECURITY.md](SECURITY.md).

## Troubleshooting

| Status line says | What to do |
| --- | --- |
| *The server certificate was not accepted…* | Connect with the certificate's host name (not an IP address or alias). Make sure the issuing CA is trusted: by Thunderbird for the Experiment edition, by the operating system's trust store for the helper. |
| *Check the server address and port, and that this computer can reach the server.* | Check the address, port 636, VPN and firewall. |
| *These results come from the cache…* | The directory could not be reached; the last line says why. The people shown are from the earlier search, and cannot be copied. Search again once the connection is back. |
| *No earlier result of this search is kept on this computer.* | Only a search made before, with the same words and settings in the last 30 days, can be shown without the directory. |
| *The directory refused the sign-in (bind).* | Check the bind DN. Experiment edition: Thunderbird asks again for the password; remove a wrong saved one under *Saved Passwords* in **Settings → Privacy & Security**. Standard edition: run `set-password` again. |
| *The helper program is not installed or does not start.* | Follow the [helper guide](docs/helper.md#troubleshooting). |
| *No password is stored for this bind DN on …* | Run the `set-password` command the message shows. |
| *The directory stopped early, so nobody was removed; narrow the scope filter.* | The server's size limit cut an answer short even after splitting. Narrow *Who to copy* or ask the directory administrator to raise the limit for this account. |
| A labelled row is missing on a phone | Experiment edition: own rows live in an `X-LDAP-FIELD` property that only this add-on draws. Tick *Also write the own rows into Notes*. |
| A page's buttons do nothing after an update | Pages left open across an update reload themselves on the next click. If one does not, close and reopen it. |

## Limitations

- **The standard edition needs the helper program** on every computer, because add-ons
  on addons.thunderbird.net may not open LDAP connections themselves.
- **The standard edition shows own rows in Notes**, not as separate rows on the card:
  WebExtension APIs cannot change how the card is drawn.
- **The Experiment edition runs on Thunderbird 161 and 162 only** (see below).
- **One directory per profile.**
- **The directory wins.** A change made by hand to a copied contact lasts until that
  person's entry changes in the directory; the next copy then rewrites the card.

### Why a fixed version for the Experiment edition?

WebExtension APIs cannot search LDAP or change how the contact card is drawn, so the
Experiment edition ships two small Experiment APIs that call Thunderbird's internal
modules. Those
modules have no stability promise. Pinning the version makes an incompatible update fail
safely: the add-on is disabled rather than half-working. Each new Thunderbird release is
checked against the [list of internals the add-on depends on](docs/architecture.md#thunderbird-internals-relied-on)
before the pin is moved.

## Roadmap

- **Microsoft 365 people source.** Read people, photos and managers from Microsoft Entra ID
  through Microsoft Graph, with no helper program, for organisations whose directory lives
  in the cloud ([design note](docs/design-microsoft-365.md)).
- **Kerberos sign-in for the helper**, so domain-joined computers need no stored password.
- **Signed helper builds** and packages (Homebrew, winget), so no quarantine step is needed.
- **Photos in Thunderbird's own LDAP address books**, proposed upstream in
  [bug 533552](https://bugzilla.mozilla.org/show_bug.cgi?id=533552)
  ([proposal](docs/upstream-photos-proposal.md)).
- Several directories per profile.
- Translations of the settings and people pages.

Ideas and votes are welcome in [issues](https://github.com/cormite/thunderbird-ldap-people-photos/issues).

## Development

```bash
npm test                    # unit tests with node --test, no dependencies
npm run coverage            # coverage report in coverage/
npm run build               # both editions into dist/
(cd helper && go test ./...)   # helper program tests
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
