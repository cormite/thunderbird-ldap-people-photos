# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.2.0] - 2026-12-28

### Upgrading
- **Update the helper program too** (standard edition). Download helper 1.2.0 for your
  system from this release and run its `install` command again. It fixes an error that
  could make an automatic copy remove people who are still in the directory (see *Fixed*).
  Steps: [docs/upgrading.md](docs/upgrading.md).

### Added
- Earlier searches stay available when the directory cannot be reached. The people page
  keeps the results of each search on this computer, with the pictures. When the same
  search cannot reach the server, it shows them again under a notice that says they come
  from the cache, when they were downloaded, and why the connection failed. A refused
  sign-in, a certificate or encrypted connection that is not accepted, a directory that is
  only slow, or a missing helper is still shown as an error, never covered by earlier
  results. People from the cache cannot be copied into the address book, and the automatic
  copy never uses them.
- Kept searches are deleted after 30 days, when they would take more than 50 MB together
  (the oldest first), when the server, bind DN, filter or attributes change, and with the
  new *Delete the kept searches* button on the settings page.

### Fixed
- **Helper: an answer cut off by the time limit could pass for a complete one.** When the
  directory stopped answering in the middle of a search for 120 seconds, the helper
  sometimes reported the people received so far as everyone, and an automatic copy that
  removes leavers could then remove some of them (fewer than half, because larger removals
  are held back; the next complete copy brings them back). It now reports an error.
- Helper: a connection that drops is reported in plain words, not as "LDAP result code
  200" or "Unable to read LDAP response packet", and so is a server that refuses the
  encrypted connection. A sign-in that gets no answer ends after 30 seconds, not 120.
- Helper: the directory's own "time limit exceeded" answer is waited for and shown.
- Experiment edition: a server that does not respond no longer keeps the page or the
  automatic copy waiting without end. Connecting may take 15 seconds, the sign-in 30 and
  each step of the answer 130; time spent on the password prompt does not count.
- Experiment edition: cancelling Thunderbird's primary password ends the search with an
  error. It used to leave the page, and every later automatic copy, waiting until restart.
- A search that fails late no longer replaces the result of a newer one.
- A directory picture of many megabytes no longer makes the whole answer fail.

## [1.1.0] - 2026-12-13

### Upgrading from 1.0.x
- **Update the helper program too** (standard edition). Download helper 1.1.0 for your
  system from the release, replace the old program and run `install` again (or
  `install --system`); the stored password stays. The add-on keeps working with helper
  1.0.1, but the helper's fixes (Active Directory sign-in reasons, oversized entries,
  streaming) need 1.1.0.
- The first copy after the update rewrites every contact that has a picture once, to
  note that the add-on stored the picture. Expect one "updated" per such person.
- Saved settings carry over. A scope filter or setting that the stricter checks no
  longer accept stays on the settings page as saved, with the reason; nothing is
  replaced by a preset. See [docs/upgrading.md](docs/upgrading.md).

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
- A picture removed in the directory is now removed from the contact too (Experiment
  edition). The standard edition cannot remove a picture through Thunderbird's contacts
  API and says in the summary how many pictures stay. A picture the user set on a
  contact copied without one is never touched. This applies to pictures stored from this
  version on: a picture an earlier version stored carries no note that it is the
  add-on's, so it stays until the next copy stores the person's picture again.
- A contact whose picture could not be stored is written again at the next copy, instead
  of keeping a contact without its picture until the person changes in the directory.
- One person that cannot be written no longer stops the whole copy; the others are
  copied, the summary names the failures, and nobody is removed in that run.
- An automatic copy that would remove more than half of the people it copied before
  (and more than ten) is held back and says why: that usually means a changed scope
  filter, not people leaving.
- People without a `cn` are no longer missed when a large directory is read in parts.
- A picture larger than 640 KB is left out with a note, instead of failing the person.
  Both editions keep the same pictures: a larger one would not fit the helper's messages
  to Thunderbird.
- An answer from the directory or the helper that is not in the expected shape is
  refused where it arrives, with a message, instead of failing later.
- The helper program: a search that the helper stops answering in the middle says so,
  distinct from a helper that never answered; one oversized entry no longer fails the
  search (its largest attribute is dropped and logged); a malformed request is answered
  with an error and the helper keeps serving.
- Active Directory sign-in failures name the reason in the standard edition (wrong
  password, locked, disabled or expired account, password to change, and so on), so a
  locked account is not tried again and again. The Experiment edition names the LDAP
  result code; Thunderbird does not pass it the server's reason.
- `set-password` refuses an empty bind DN; `forget` and `uninstall` say when there was
  nothing to remove; `install --system` refuses, on macOS and Linux, a helper in a folder
  that does not belong to root or that others can write to, and on Windows a helper
  outside Program Files.
- Settings: "yes"/"no" and similar values in an administrator's policy are refused with
  the setting's name instead of being read as off; the scope filter is checked as an
  LDAP filter (RFC 4515), still accepting the forms 1.0.1 saved, whose old `\(`, `\)`,
  `\*` and `\\` escapes become hex escapes the helper's LDAP library also reads; `?` and `#` in a base DN
  no longer cut the directory address short.
- Settings that no longer pass the checks stay on the settings page as saved, with the
  reason, instead of being replaced by a preset.
- An error inside the Experiment APIs now reaches the page with its reason instead of
  "An unexpected error occurred".
- The automatic copy's result is kept even when it cannot be stored, and a failure to
  start it is logged.

### Changed
- The address book and storage are reached through adapters in `src/adapters/`; the core
  no longer depends on Thunderbird's API shapes or error messages.
- LDAP attribute-name and DN comparison rules each live in one module (`core/names.js`,
  `core/dn.js`). A DN referenced with other spacing is now looked up once.
- Screenshots now show the standard edition against the fictional demo directory; the
  README and the addons.thunderbird.net listing use the same set.
- The security policy supports 1.1.x and covers the helper program; the bug report form
  asks for the edition and the helper's version.
- The Experiment edition runs on Thunderbird 161 and 162.
- The people page copies through the same path as the automatic copy, so a second copy
  of the same people reports them as unchanged, and an anonymous sign-in is pointed out.
- **Each contact with a picture is written once more after the update**: the add-on now
  notes on the card (`X-LDAP-PHOTO`) that it stored the picture, so that it only ever
  removes its own.
- Finding and copying people, the settings rules and the storage keys each live in one
  core or adapter module; the pages only show results.

### Added
- `test/code-rules.test.js` keeps catch-alls, scattered case rules, one-line aliases,
  self-referencing constants and direct Thunderbird calls out of the core;
  `docs/development.md` explains each rule.
- `test/sync-runner.test.js`, the first tests of the automatic copy runner, and
  `test/absent.test.js` for the adapters' "there is none" handling.
- CI fails when the tests leave the working tree changed.
- `test/alignment.test.js` checks that every file naming the current version, a package
  or a screenshot agrees with the manifest.
- Tests for the directory Experiment, the picture removal, the runner's successful and
  first runs, settings saved by 1.0.1, and the Experiment edition's Thunderbird range in
  every document.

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

[Unreleased]: https://github.com/cormite/thunderbird-ldap-people-photos/compare/v1.2.0...HEAD
[1.2.0]: https://github.com/cormite/thunderbird-ldap-people-photos/releases/tag/v1.2.0
[1.1.0]: https://github.com/cormite/thunderbird-ldap-people-photos/releases/tag/v1.1.0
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
