# Privacy policy

This policy covers the Thunderbird add-on **LDAP People with Photos** (id
`ldap-people-photos@thunderbird-ldap-photo`), both editions, and its helper program
`ldap-people-photos-helper`. It is the text used for the add-on's listing on
addons.thunderbird.net.

## In short

The add-on copies people from an LDAP directory that you or your administrator configure
into a local Thunderbird address book. It sends no data to the author or to any third
party. It has no telemetry, no analytics, no advertising and no remote code.

## What the add-on reads and where it goes

**Directory data.** The add-on reads, from the LDAP directory server you configure, only
the attributes listed in its mapping table, the picture attributes you choose, and the
identifiers it needs to recognise a person (`objectGUID`, `entryUUID`,
`distinguishedName`, `entryDN`). It writes the result into a local address book in your
Thunderbird profile. Nothing leaves your computer except the search sent to your own
directory server, over an encrypted `ldaps://` connection. Plain `ldap://` is accepted
only to your own computer, for testing.

**Settings.** The server address, base DN, bind DN, filter, mapping, address book name,
schedule, and the time and result of the last copy are stored in the add-on's local
storage in your Thunderbird profile. They are not sent anywhere.

**Earlier searches.** So that a search can still be answered when the directory cannot be
reached, the add-on keeps the results of your searches on the people page in the same
local storage: the name you typed, the time, and the attributes and pictures the
directory returned. They are not encrypted beyond what protects your Thunderbird profile
itself. They are shown only for the same search with the same settings, and they are not
sent anywhere. Each is deleted after 30 days (at the first check while Thunderbird runs),
earlier when they take more than 50 MB together or when the server, the base
DN, the bind DN, the filter or the attributes change (at the next hourly check when an
administrator changes them), and at once with the *Delete the kept
searches* button on the settings page.

**Passwords.** The add-on never sees, stores or sends your directory password. In the
Experiment edition, Thunderbird's own password prompt and password manager handle it. In
the standard edition, the helper program reads it from your operating system's keychain,
where you stored it yourself with the helper's `set-password` command.

**Attribute discovery.** The optional *List the directory's attributes* button reads up
to 25 entries and keeps only attribute names, their kinds and how often they occur, in
the open settings page. No values are kept.

## Native messaging (standard edition)

The standard edition exchanges data with the helper program installed on the same
computer, through Thunderbird's native messaging. Exactly this is exchanged:

- **from the add-on to the helper:** the directory server address and base DN, the bind
  DN, the LDAP search filter, the attribute names to read, and a size limit;
- **from the helper to the add-on:** the attribute values the directory returned for that
  search, or an error message.

Nothing from your address books, mail, calendar or other Thunderbird data is sent to the
helper. The helper talks only to the directory server named in the request, keeps no
copy of the results, and writes no log of them. The full exchange is documented in
[docs/helper-protocol.md](docs/helper-protocol.md).

## Removing the data

Uninstalling the add-on removes its settings and the kept searches. The local address book it filled stays
until you delete it in Thunderbird's address book. A password stored for the helper stays
in the system keychain until you run `ldap-people-photos-helper forget-password` or delete
the *LDAP People with Photos* entry in the keychain.

## Contact

Questions about this policy: open an issue at
https://github.com/cormite/thunderbird-ldap-people-photos/issues. Security reports:
see [SECURITY.md](SECURITY.md).
