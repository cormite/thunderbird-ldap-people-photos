# Upgrading to 1.2.0

This page is for people who already run an earlier version. The full list of changes is in
the [changelog](../CHANGELOG.md#120---2026-12-28).

## Standard edition (addons.thunderbird.net)

Thunderbird updates the add-on by itself. The helper program is not updated with it:

1. Download `ldap-people-photos-helper` 1.2.0 for your system from the
   [release page](https://github.com/cormite/thunderbird-ldap-people-photos/releases/tag/v1.2.0)
   and check it against `SHA256SUMS`.
2. Put it where the old one was (on macOS remove the quarantine flag first:
   `xattr -d com.apple.quarantine ldap-people-photos-helper`).
3. Run `ldap-people-photos-helper install` again, or `install --system` for every user
   on the machine. Since 1.1.0 `install --system` refuses a program in a folder that ordinary
   users can write to: on macOS and Linux every folder up to `/` must belong to root and
   not be writable by others (for example `/opt/ldap-people-photos`); on Windows the
   program must sit under Program Files.
4. Restart Thunderbird. The settings page shows the helper's version.

The password stored with `set-password` stays in the system keychain; there is nothing
to enter again. Version 1.2.0 of the add-on also works with older helpers, without the
helper's own fixes. **Do not leave it at that if the automatic copy removes people who
left:** when the directory stops answering in the middle of a search, helpers up to 1.1.0
can pass an incomplete answer for a complete one, and people who are still there can be
removed. The next complete copy brings them back.

## Experiment edition (self-hosted)

It updates itself from this repository's `updates.json` and allows Thunderbird 161 and
162. Version 1.0.1 was disabled on Thunderbird 162 by its version cap; from there, install
`ldap-people-photos-experiment-1.2.0.xpi` by hand once from the release page.

## What is new since 1.1.0

- **Earlier searches without a connection.** The people page keeps the results of each
  search in your Thunderbird profile. When the directory cannot be reached, the same
  search shows them again under a notice with their date and the reason. Only searches
  made after the update are kept.
- **What is stored, and for how long.** At most 30 days and 50 MB. *Delete the kept
  searches* on the settings page removes them at once; the
  [privacy policy](../PRIVACY.md) has the details.
- **Clearer connection errors.** A server that does not respond, a dropped connection and
  a refused encrypted connection each say so.

## Coming from 1.0.0 or 1.0.1

- **One rewrite of each contact with a picture.** The first copy reports these people as
  updated. The add-on now writes `X-LDAP-PHOTO:yes` on cards whose picture it stored, so
  that it only ever removes its own pictures.
- **Pictures removed in the directory.** The Experiment edition removes them from the
  contact. The standard edition cannot, because Thunderbird's contacts API offers no
  way to remove a picture; its summary says how many stay, and you remove them by hand
  in the address book. Pictures stored by 1.0.x carry no note, so they are only
  recognised after the add-on has stored them again.
- **Pictures over 640 KB** are left out with a note on the person, in both editions.
  Directory portraits are far smaller (Active Directory allows 100 KB).
- **A held-back copy.** If an automatic copy would remove more than half of the people
  it copied before, and more than ten, it removes nobody and says why. This usually
  means the scope filter or the bind changed. Check the settings; if the people really
  left, delete their contacts by hand. The add-on removes leavers again by itself once
  fewer than half are missing.
- **Clearer errors.** A refused Active Directory sign-in names the reason in the
  standard edition (wrong password, locked, disabled or expired account). One person
  who cannot be written no longer stops the copy; the summary lists the failures.
- **Stricter settings.** Yes/no values in an administrator's policy must be real
  booleans, and the scope filter must be a valid LDAP filter (RFC 4515). The forms 1.0.1
  saved still load: spaces between filter parts are dropped and old escapes such as
  `\(` become hex escapes (`\28`).

## Administrators

Policies (`policies.json`, managed storage, macOS profiles) need no change. A boolean
written as `"yes"` or `"no"` is now refused with the setting's name instead of being
read as off: use `true` or `false`.
