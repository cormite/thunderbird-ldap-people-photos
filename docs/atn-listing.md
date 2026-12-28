# Listing on addons.thunderbird.net

The text and settings for the add-on's page on addons.thunderbird.net (ATN), kept here so
every release uses the same wording. Only the **standard edition**
(`ldap-people-photos-<version>.xpi`) is uploaded; ATN accepts no new add-ons that use
Experiment APIs.

## Basic information

| Field | Value |
| --- | --- |
| Name | LDAP People with Photos |
| Add-on URL | `ldap-people-with-photos` (ATN's default from the name, kept) |
| Summary (250 characters at most) | Copies people from your LDAP or Active Directory directory into a Thunderbird address book, with photos, phones, job titles and managers, and keeps it up to date on a schedule. Needs a small helper program. |
| Categories | Contacts |
| Tags | ldap, active directory, address book, contacts, photos, directory, enterprise |
| Homepage | https://github.com/cormite/thunderbird-ldap-people-photos |
| Support site | https://github.com/cormite/thunderbird-ldap-people-photos/issues |
| License | Mozilla Public License 2.0 |
| Requires payment | No |

## Description

Thunderbird can search an LDAP directory, but its LDAP address book shows few fields,
never a photo, and works only while you are online. LDAP People with Photos copies the
people you choose into a normal local address book, with their picture and every field you
map, and keeps that book in step with the directory.

**What it does**

- Photos from `thumbnailPhoto`, `jpegPhoto` or any attribute you choose (JPEG and PNG).
- One mapping table: each row puts one directory attribute in one place on the card.
  Starting points for Active Directory and standard LDAP are included.
- Fields Thunderbird has no place for, such as Manager or Employee ID, are written into
  the card's Notes under a plain label (*Manager: Bruno Bianchi*).
- Managers and other references show the person's name, not a DN.
- Automatic copy every few hours; unchanged people are skipped, and people who leave the
  directory can be removed (only contacts this add-on created).
- Search and copy by hand from a toolbar button. When the directory cannot be reached, a
  search made before shows its last results again and says that they come from the cache.
- Administrators can deploy and lock the settings for everyone through enterprise
  policies.

**What you need**

- Thunderbird 153 ESR or later.
- The free **helper program** for your system, installed once:
  https://github.com/cormite/thunderbird-ldap-people-photos/blob/main/docs/helper.md.
  Add-ons on this site may not open LDAP connections themselves, so the helper does that
  part. It receives only the server, the search and the attribute names, and returns the
  people it finds. Nothing from your mail or address books is sent to it.
- An LDAP directory reachable over `ldaps://`.

**Privacy.** The add-on sends no data to the author or any third party and has no
telemetry. It talks only to your own directory server, through the helper on your
computer. Your directory password stays in your operating system's keychain and is never
seen by the add-on. Results of your searches are kept in your Thunderbird profile for up
to 30 days, for when the directory cannot be reached; you can delete them at any time.
The full privacy policy is below.

Source code, documentation and issues: https://github.com/cormite/thunderbird-ldap-people-photos

## Where each field goes

The first upload's *Describe Add-on* page asks only for name, summary, categories,
support email and website, licence, privacy policy and notes to reviewer. Description,
tags, developer comments, whiteboard, icon and screenshots are set afterwards on the
add-on's *Edit Information* page, and version notes on *Manage Status & Versions*.
Support email is left empty; the issues page is the support channel. Text fields accept
a little HTML (`b`, `i`, `code`, `ul`, `li`, `a`); line breaks are kept, so write lists on
one line.

## Developer comments (*Technical Details*)

> **Install the helper first.** Without it the add-on cannot reach the directory; its
> settings page says so and shows how to install it. Guide for macOS, Windows and Linux:
> [docs/helper.md](helper.md). Every helper download on the GitHub releases page comes
> with SHA-256 checksums.
>
> **Password.** If your directory needs a sign-in, store the password once with
> `ldap-people-photos-helper set-password`. The settings page shows the exact command for
> the server and bind DN you typed.
>
> **Thunderbird 161, 162 and the Experiment edition.** The repository also publishes an
> Experiment edition that uses Thunderbird's own LDAP client and needs no helper. It runs
> on Thunderbird 161 and 162 only, is installed from file, and updates from GitHub, not from this
> site.
>
> Questions, bugs and ideas: GitHub issues.

## Icon and screenshots

The icon is `images/icon-64.png`, a 64-pixel rendering of `icons/icon.svg`.
Screenshots are 1280×800 (ATN's maximum), taken of the **standard edition** in a throwaway
Thunderbird against `scripts/demo-directory.sh`, so every person is fictional. The README
shows the same files, so there is one set to retake when the pages change; a test checks
that the two lists match.

| File | Caption |
| --- | --- |
| `images/contact-card.png` | A copied contact: photo, phones, address and job title from the directory; Manager and Employee ID go into Notes under a plain label. All people shown are fictional. |
| `images/people-search.png` | Search the directory from the toolbar button and copy one person or all results, with photos. |
| `images/settings-preview.png` | Preview one person's card before copying, and delete the results kept from earlier searches. |
| `images/settings-helper.png` | Settings: the helper program's status, who to copy, and the mapping table with its starting points. |

## Privacy policy

Paste the full text of [PRIVACY.md](../PRIVACY.md), without its title line. ATN requires
the text itself, not a link.

## The validator's "Invalid permissions" warning (expected, not fixable here)

Every upload gets one warning: `/permissions: Invalid permissions "addressBooks" at 0`.
It does not block the upload or the review. Tested on 2026-12-13 with ATN's own
*Add-on Validator* (Tools menu), using copies of the 1.1.0 package:

| Copy | Result |
| --- | --- |
| As released (Manifest V3, `addressBooks` in `permissions`) | 1 warning, `addressBooks` |
| `addressBooks` moved to `optional_permissions` | 1 warning, the same for `optional_permissions` |
| Manifest V2 | 1 warning, the same |
| As released plus `messagesRead` | 2 warnings: `messagesRead` is flagged too |

The validator checks permissions against Firefox's list and knows none of Thunderbird's
own permissions, so no manifest change removes the warning while the add-on can still
write contacts: `addressBooks` is what the `addressBooks` and `contacts` APIs require.
Optional permissions would also need a click to grant, which the scheduled copy cannot
wait for. The Thunderbird linter (`@thunderbirdops/webext-linter`), which knows
Thunderbird's permissions, is the check that matters; the reviewer note explains the
warning.

## Version notes (per upload)

Use the release's section of [CHANGELOG.md](../CHANGELOG.md), written for users (what
changed for them, not the repository's internals), ending with a link to the full
changelog. Compatibility comes from the manifest: Thunderbird 153.0 to `*`.

### 1.2.0 (paste into *Version notes*; ATN keeps line breaks and accepts these tags)

```html
<b>Earlier searches stay available when the directory cannot be reached.</b>
<ul>
<li>The people page keeps the results of each search on this computer. When the same search cannot reach the server, it shows them again under a notice that says they come from the cache, when they were downloaded and why the connection failed.</li>
<li>Kept searches are deleted after 30 days, when the server or the search settings change, and with the new "Delete the kept searches" button on the settings page. They are never sent anywhere.</li>
<li>A refused sign-in, a certificate problem or any other error is still shown as an error. People from the cache cannot be copied, and the automatic copy never uses them.</li>
<li>Connection problems are described in plain words.</li>
</ul>
<b>Please also update the helper program to 1.2.0.</b> When the directory stops answering in the middle of a search, older helpers can report an incomplete answer as complete, and an automatic copy that removes leavers could then remove people who are still there.
<a href="https://github.com/cormite/thunderbird-ldap-people-photos/blob/main/docs/upgrading.md">Upgrade guide</a> · <a href="https://github.com/cormite/thunderbird-ldap-people-photos/blob/main/CHANGELOG.md">Full changelog</a>
```

Also paste the new [PRIVACY.md](../PRIVACY.md) into the listing's privacy policy, and the
new description: both now mention the kept searches.

### 1.2.0 note for reviewers (paste into *Notes to Reviewer* on upload)

> 1.2.0 changes no permissions and adds no remote code: as in 1.1.0 it asks for
> `addressBooks`, `storage`, `alarms` and `nativeMessaging`.
> New: results of searches on the people page are kept in `storage.local` for up to 30 days
> and shown again, marked as cached, when the directory cannot be reached. The privacy
> policy describes it.
> The source is unminified; the diff from 1.1.0 is
> https://github.com/cormite/thunderbird-ldap-people-photos/compare/v1.1.0...v1.2.0.
> The helper protocol stays at version 1; an error may now carry a `code`. The test steps
> under *Notes for reviewers* below still apply. To see the new notice, search for a
> person, stop the demo directory and search for the same person again.

### 1.1.0 (paste into *Version notes*; ATN keeps line breaks and accepts these tags)

```html
<b>Safer automatic copies and clearer errors.</b>
<ul>
<li>An automatic copy never empties the address book: leavers are removed only when the directory's answer proves they left, and a copy that would remove more than half of the people is held back with the reason.</li>
<li>One person who cannot be written no longer stops the copy; the summary names the failures.</li>
<li>A contact whose picture could not be stored is written again at the next copy.</li>
<li>A picture removed in the directory is counted in the summary, so you can remove it by hand (Thunderbird does not let add-ons remove contact pictures).</li>
<li>A refused Active Directory sign-in names the reason (wrong password, locked, disabled or expired account), and a failed copy is not retried every hour, so accounts are not locked by repeated attempts.</li>
<li>The "Copy to address book" button for one person works again.</li>
<li>Settings are checked more strictly; settings saved by 1.0.x still load, and any that no longer pass are shown with the reason.</li>
</ul>
<b>After the update:</b> the first copy rewrites each contact that has a picture once. Please also update the helper program to 1.1.0 from the release page (the add-on still works with helper 1.0.1).
<a href="https://github.com/cormite/thunderbird-ldap-people-photos/blob/main/docs/upgrading.md">Upgrade guide</a> · <a href="https://github.com/cormite/thunderbird-ldap-people-photos/blob/main/CHANGELOG.md">Full changelog</a>
```

### 1.1.0 note for reviewers (paste into *Notes to Reviewer* on upload)

> 1.1.0 changes no permissions and adds no remote code: as in 1.0.1 it asks for
> `addressBooks`, `storage`, `alarms` and `nativeMessaging`.
> The source is unminified; the diff from 1.0.1 is
> https://github.com/cormite/thunderbird-ldap-people-photos/compare/v1.0.1...v1.1.0.
> The helper protocol is unchanged (protocol 1). The test steps under *Notes for
> reviewers* below still apply.

## Notes for reviewers (Whiteboard, *Technical Details*)

> The add-on uses only built-in WebExtension APIs. It reads an LDAP directory through a
> native messaging host, `ldap-people-photos-helper` (Go, MPL-2.0), whose source is in
> the `helper/` folder of the repository below; prebuilt binaries are attached to each
> GitHub release with SHA-256 checksums. The add-on's code is plain, unminified
> JavaScript with no build step other than zipping; `scripts/build.mjs` derives this
> package from the repository by removing the Experiment edition's files.
>
> Data exchanged with the helper is limited to server address, bind DN, LDAP filter,
> attribute names and a size limit (add-on → helper) and the matching attribute values
> (helper → add-on). The protocol is specified in `docs/helper-protocol.md`.
>
> The validator's one warning, "Invalid permissions addressBooks", comes from the Firefox
> permission list; `addressBooks` is a Thunderbird WebExtension permission and is needed
> to write the contacts.
>
> How to test without a company directory, on macOS or Linux:
>
> 1. Download the helper for your system from
>    https://github.com/cormite/thunderbird-ldap-people-photos/releases/latest, unpack
>    it, run `ldap-people-photos-helper install` (on macOS first
>    `xattr -d com.apple.quarantine ldap-people-photos-helper`), and restart Thunderbird.
> 2. Clone the repository and run `scripts/demo-directory.sh`. It starts a throwaway
>    OpenLDAP server on `ldap://127.0.0.1:3389` with seven fictional people and photos
>    (macOS has `slapd` built in; on Debian or Ubuntu `apt install slapd`).
> 3. In the add-on's settings enter server `ldap://127.0.0.1:3389`, base DN
>    `dc=example,dc=org`, leave the bind DN empty, choose *Standard LDAP* and click
>    *Replace the rows with this starting point*, then *Save and copy everyone now*. The
>    address book *Directory* fills with the seven people and their photos.
> 4. Optional, to test a signed-in bind: bind DN
>    `cn=Demo Reader,ou=people,dc=example,dc=org`, then run
>    `ldap-people-photos-helper set-password 'ldap://127.0.0.1:3389' 'cn=Demo Reader,ou=people,dc=example,dc=org'`
>    with the password `demo-reader`.
>
> Plain `ldap://` is accepted only to the local computer; real directories need
> `ldaps://`.

## Source code submission

Not needed: the package contains no transpiled, minified or generated code. If a reviewer
asks, point to the tagged commit on GitHub.
