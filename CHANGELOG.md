# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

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

[0.6.0]: https://github.com/cormite/thunderbird-ldap-people-photos/releases/tag/v0.6.0
[0.5.2]: https://github.com/cormite/thunderbird-ldap-people-photos/blob/main/CHANGELOG.md#052---2026-12-06
[0.5.1]: https://github.com/cormite/thunderbird-ldap-people-photos/blob/main/CHANGELOG.md#051---2026-12-06
[0.5.0]: https://github.com/cormite/thunderbird-ldap-people-photos/blob/main/CHANGELOG.md#050---2026-12-06
[0.4.0]: https://github.com/cormite/thunderbird-ldap-people-photos/blob/main/CHANGELOG.md#040---2026-12-06
[0.3.0]: https://github.com/cormite/thunderbird-ldap-people-photos/blob/main/CHANGELOG.md#030---2026-12-05
[0.2.0]: https://github.com/cormite/thunderbird-ldap-people-photos/blob/main/CHANGELOG.md#020---2026-12-05
[0.1.0]: https://github.com/cormite/thunderbird-ldap-people-photos/blob/main/CHANGELOG.md#010---2026-12-04
