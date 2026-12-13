# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed
- The people page's "Copy to address book" button for one person did nothing: the
  button's own name hid the copy function it was meant to call.
- An automatic copy no longer empties the address book when the directory answers with
  nobody, or when the ids of some people cannot be read (a bind without access to
  objectGUID or entryUUID, for example). Leavers are removed only when the answer proves
  they left, and the summary says when and why nobody was removed.
- A failure to read an existing contact is now reported with its cause. Before, every
  failure was taken for "no such contact", so the copy went on to create it and stopped
  with a misleading "Duplicate contact id".
- Moving a contact from another book puts it back if the new copy cannot be written.
- An administrator's policy that exists but cannot be read is reported as an error. Before,
  the add-on fell back to the user's own settings, which dropped the policy's lock, and
  automatic copies stopped without saying why.
- A failed automatic copy is tried again after the configured interval, not at every
  hourly alarm, so a wrong or expired password is not tried against the directory
  every hour.
- Saving the settings after a failed automatic copy lets the next hourly check try
  again with them.
- The toolbar button and the settings page keep working when an administrator's policy
  cannot be read; the settings page shows why.
- `scripts/build.mjs` built nothing when started through a symlinked path; it takes an
  optional output directory, and the build test uses its own.

### Changed
- The address book and storage are reached through adapters in `src/adapters/`; the core
  no longer depends on Thunderbird's API shapes or error messages.
- LDAP attribute-name and DN comparison rules each live in one module (`core/names.js`,
  `core/dn.js`). A DN referenced with other spacing is now looked up once.
- Screenshots now show the standard edition against the fictional demo directory; the
  README and the addons.thunderbird.net listing use the same set.
- The security policy supports 1.0.x and covers the helper program; the bug report form
  asks for the edition and the helper's version.

### Added
- `test/code-rules.test.js` keeps catch-alls, scattered case rules, one-line aliases,
  self-referencing constants and direct Thunderbird calls out of the core;
  `docs/development.md` explains each rule.
- `test/sync-runner.test.js`, the first tests of the automatic copy runner, and
  `test/absent.test.js` for the adapters' "there is none" handling.
- CI fails when the tests leave the working tree changed.
- `test/alignment.test.js` checks that every file naming the current version, a package
  or a screenshot agrees with the manifest.

## [1.0.1] - 2026-12-06

### Fixed

- The Experiment edition now looks for updates only in this repository's `updates.json`.
  Without its own update address Thunderbird asks addons.thunderbird.net by add-on id,
  so once the standard edition is listed it would have replaced an Experiment install
  and its card rows. The standard edition is built without this address, as
  addons.thunderbird.net requires. Install 1.0.1 of the Experiment edition by hand once;
  later versions arrive automatically.

## [1.0.0] - 2026-12-06

Two editions from one code base, so the add-on can be listed on addons.thunderbird.net,
which since December 2026 accepts no new add-ons that use Experiment APIs.

### Added
- **Standard edition** (`ldap-people-photos-<version>.xpi`) for Thunderbird 153 ESR and
  later. It uses only public WebExtension APIs and reads the directory through a helper
  program over native messaging. Own rows go into the card's Notes.
- **Helper program** `ldap-people-photos-helper` for macOS, Windows and Linux (x64 and
  Arm). It binds with a password kept in the system keychain, checked against the server
  by `set-password` before it is stored, and registers itself with `install`. See
  [docs/helper.md](docs/helper.md) and the [protocol](docs/helper-protocol.md).
- The settings page shows whether the helper answers, how to install it, and the exact
  `set-password` command for the server and bind DN typed.
- A privacy policy, [PRIVACY.md](PRIVACY.md), covering both editions and the helper.
- An add-on icon.
- CI runs the helper's tests and cross-builds it; releases attach the helper archives.

### Changed
- The Experiment edition is now `ldap-people-photos-experiment-<version>.xpi`. It behaves
  as 0.6.0 did and still runs on Thunderbird 161 only.
- The standard package contains no Experiment code and passes Thunderbird's
  `webext-linter` with no findings.

## [0.6.0] - 2026-12-06

First public release.

### Changed
- Searches no longer register a Thunderbird LDAP address book. The add-on passes the
  server address and bind DN straight to Thunderbird's LDAP sign-in code, so only the
  local address book appears in Thunderbird's list.
- Saved passwords keep working, because Thunderbird files them under the same server
  address.

### Fixed
- Reinstalling or updating could leave a duplicate `LDAP: host` address book. On first
  start, 0.6.0 removes the one book that earlier versions recorded, and only if it is an
  LDAP book with that name pattern. Address books you created yourself are never touched.

## [0.5.2] - 2026-12-06

### Fixed
- A settings or people page left open across an update could show stale results, because
  its calls no longer reached the add-on. Pages now check the installed version before
  each action and reload themselves when it differs.
- The preview clears as soon as the name changes, runs on Enter, and always shows the
  person typed.

### Changed
- A search containing `@` looks only at e-mail attributes (`mail`, `userPrincipalName`).

### Added
- A syntax test that loads every page and background module.

## [0.5.1] - 2026-12-06

### Changed
- The preview shows the picture as a small round avatar and frees its memory afterwards.

## [0.5.0] - 2026-12-06

### Added
- One mapping table puts each directory attribute in a named place on the card, or in
  an own row with a plain label (for example **Manager**) shown under *Other Information*.
- Starting points for Active Directory and standard LDAP (inetOrgPerson).
- DN values show the referenced person's display name.
- Preview of one person's card before copying.
- Managed deployment through `storage.managed` (enterprise policy `3rdparty` or a managed
  storage manifest), with a locked settings page.
- Size-limited searches are split by name prefix, so large directories copy completely.
- Optional copy of own rows into Notes for other programs.

### Changed
- Settings from 0.4 are converted to mapping rows on first open, and the page lists
  anything that was dropped.

### Removed
- The attribute tick list and the "Custom 1 to 4" assignments, replaced by the mapping.

## [0.4.0] - 2026-12-06

### Added
- Every directory phone attribute maps to a typed phone on the card.
- Attributes can be assigned to Nickname, Role and Custom 1 to 4.
- Remaining attributes can go into Notes, with DNs shown as names and timestamps as dates.

## [0.3.0] - 2026-12-05

### Added
- Automatic copy of everyone in scope on a schedule (hourly check, 24-hour default).
- Unchanged people are skipped through a fingerprint.
- People who leave the directory are removed, only from contacts the add-on created and
  never after an incomplete answer.

## [0.2.0] - 2026-12-05

### Added
- Attribute discovery on a sample of entries, choice of attributes to read, and choice of
  the picture attribute.
- Copying a person who already sits in another address book moves the contact.

## [0.1.0] - 2026-12-04

### Added
- First version: LDAP search with RFC 4515 escaping, entry decoding with `jpegPhoto`,
  vCard mapping, settings validation, idempotent copy into a local address book, and the
  people search page.

[Unreleased]: https://github.com/cormite/thunderbird-ldap-people-photos/compare/v1.0.1...HEAD
[1.0.1]: https://github.com/cormite/thunderbird-ldap-people-photos/releases/tag/v1.0.1
[1.0.0]: https://github.com/cormite/thunderbird-ldap-people-photos/releases/tag/v1.0.0
[0.6.0]: https://github.com/cormite/thunderbird-ldap-people-photos/releases/tag/v0.6.0
[0.5.2]: https://github.com/cormite/thunderbird-ldap-people-photos/blob/main/CHANGELOG.md#052---2026-12-06
[0.5.1]: https://github.com/cormite/thunderbird-ldap-people-photos/blob/main/CHANGELOG.md#051---2026-12-06
[0.5.0]: https://github.com/cormite/thunderbird-ldap-people-photos/blob/main/CHANGELOG.md#050---2026-12-06
[0.4.0]: https://github.com/cormite/thunderbird-ldap-people-photos/blob/main/CHANGELOG.md#040---2026-12-06
[0.3.0]: https://github.com/cormite/thunderbird-ldap-people-photos/blob/main/CHANGELOG.md#030---2026-12-05
[0.2.0]: https://github.com/cormite/thunderbird-ldap-people-photos/blob/main/CHANGELOG.md#020---2026-12-05
[0.1.0]: https://github.com/cormite/thunderbird-ldap-people-photos/blob/main/CHANGELOG.md#010---2026-12-04
