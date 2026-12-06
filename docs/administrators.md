# Administrator guide

This guide shows how to install **LDAP People with Photos** for many users and give all
of them the same, locked configuration. Users then open Thunderbird and find the directory
copied into their address book. At most, they enter their own bind DN and password.

## How deployed settings work

The add-on reads deployed settings through the WebExtension `storage.managed` area.
Thunderbird fills that area from either source:

| Source | Where it lives | Good for |
| --- | --- | --- |
| Enterprise policy `3rdparty` | `policies.json` in Thunderbird's `distribution` folder, a macOS configuration profile, or Windows Group Policy | Fleets already managed with Thunderbird policies |
| Managed storage manifest | A JSON file per add-on id in the OS's `ManagedStorage` location | Single machines, testing, or fleets without policy tooling |

When deployed settings are present:

- every field on the user's settings page is locked, and the page says that the
  administrator set it up;
- if the deployment leaves out `bindDn`, each user enters their own bind DN and nothing
  else;
- the first copy starts by itself about a minute after Thunderbird starts, without anyone
  opening the settings page.

Deployed settings are read when Thunderbird starts. Changes need a restart.

> [!TIP]
> Configure the add-on once on a test machine, check the result with *Preview*, then open
> **For administrators: deploy these settings to everyone** at the bottom of the settings
> page. It prints the current configuration as a ready-to-paste `policies.json`, with the
> personal bind DN left out.

## Step 1: install the add-on everywhere

Pick the edition first (see [Which edition?](../README.md#which-edition)). For the
standard edition, deploy the [helper program](helper.md#install-for-every-user-administrators)
to every computer as well; the add-on cannot read the directory without it.

Host the `.xpi` from the
[releases page](https://github.com/cormite/thunderbird-ldap-people-photos/releases) on a web
server or file share your users can reach, then force-install it with the
`ExtensionSettings` policy:

```json
{
  "policies": {
    "ExtensionSettings": {
      "ldap-people-photos@thunderbird-ldap-photo": {
        "installation_mode": "force_installed",
        "install_url": "https://intranet.example.org/thunderbird/ldap-people-photos-1.0.0.xpi"
      }
    }
  }
}
```

A complete file combining installation and configuration is in
[`examples/policies.json`](../examples/policies.json).

## Step 2: deploy the configuration

### With `policies.json`

Put the settings under `3rdparty → Extensions → <add-on id>`:

```json
{
  "policies": {
    "3rdparty": {
      "Extensions": {
        "ldap-people-photos@thunderbird-ldap-photo": {
          "url": "ldaps://dc01.example.org:636",
          "baseDn": "DC=example,DC=org",
          "scopeFilter": "(&(objectCategory=person)(objectClass=user)(!(userAccountControl:1.2.840.113556.1.4.803:=2)))",
          "bookName": "Directory",
          "preset": "activeDirectory",
          "autoSync": true,
          "syncHours": 24,
          "prune": true
        }
      }
    }
  }
}
```

`policies.json` goes in a `distribution` folder next to the Thunderbird executable, for
example `/Applications/Thunderbird.app/Contents/Resources/distribution/` on macOS or
`C:\Program Files\Mozilla Thunderbird\distribution\` on Windows. On macOS the same keys
can be delivered in a configuration profile for the `org.mozilla.thunderbird` domain.

### With a managed storage manifest

On macOS, save the file as
`~/Library/Mozilla/ManagedStorage/ldap-people-photos@thunderbird-ldap-photo.json` for one
user, or under `/Library/Application Support/Mozilla/ManagedStorage/` for all users:

```json
{
  "name": "ldap-people-photos@thunderbird-ldap-photo",
  "description": "LDAP People with Photos: company directory",
  "type": "storage",
  "data": {
    "url": "ldaps://dc01.example.org:636",
    "baseDn": "DC=example,DC=org",
    "bookName": "Directory",
    "preset": "activeDirectory"
  }
}
```

On Windows and Linux, managed storage manifests use the locations Mozilla documents for
native manifests (a registry key on Windows, a `managed-storage` folder on Linux). The
`policies.json` route is usually simpler there.

## Settings reference

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `url` | string | required | `ldaps://host:port`, nothing after the port. `ldap://` only to `localhost`. |
| `baseDn` | string | required | Where searches start, e.g. `DC=example,DC=org`. |
| `bindDn` | string | user's own | Leave out to let each user enter their own. An empty string means anonymous bind. |
| `scopeFilter` | string | `(objectClass=person)` | LDAP filter selecting who is copied. |
| `bookName` | string | required | Name of the local address book. Created if missing. |
| `preset` | string | none | `activeDirectory` or `inetOrgPerson`: takes that starting point's rows and picture attributes. |
| `fields` | array | from `preset` | Mapping rows (below). Overrides the preset's rows. |
| `photoAttributes` | array of strings | `["thumbnailPhoto", "jpegPhoto"]` | Attributes tried in order for the picture. |
| `labelledInNotes` | boolean | `false` | Also write own rows into Notes, for phones and other programs. Always on in the standard edition. |
| `autoSync` | boolean | `true` | Copy everyone automatically. |
| `syncHours` | integer | `24` | Interval between copies, 1 to 168 hours. |
| `prune` | boolean | `true` | Remove contacts this add-on created for people no longer returned. |

### Mapping rows

Each row in `fields` is an object:

```json
{ "attribute": "manager", "field": "labelled", "label": "Manager" }
```

| Field key | Card place | Several rows allowed |
| --- | --- | --- |
| `displayName`, `firstName`, `lastName`, `nickname` | Names | no |
| `emailWork`, `emailOther` | E-mail | yes |
| `phoneWork`, `phoneMobile`, `phoneHome`, `phoneFax`, `phonePager` | Phones | yes |
| `jobTitle`, `role`, `organisation`, `department` | Work | no |
| `office`, `street`, `city`, `region`, `postcode`, `country` | Work address | no |
| `webPage` | Web page | yes |
| `notes` | Notes | yes |
| `labelled` | Own row in *Other Information*; needs `label` (up to 60 characters) | yes |

A full Active Directory mapping with own rows is in
[`examples/managed-storage.json`](../examples/managed-storage.json).

## Recommended Active Directory scope filter

```text
(&(objectCategory=person)(objectClass=user)(!(userAccountControl:1.2.840.113556.1.4.803:=2)))
```

This selects user accounts and leaves out disabled ones. Add conditions to narrow further,
for example `(company=Example Labs)` or `(memberOf=CN=All Staff,OU=Groups,DC=example,DC=org)`.

## Directory-side checklist

- **Certificate.** Users connect with the host name the LDAPS certificate names. In the
  Experiment edition Thunderbird must trust its issuer; deploy the CA with Thunderbird's
  `Certificates` policy if needed. In the standard edition the helper checks the
  certificate against the operating system's trust store, so deploy the CA there.
- **Permissions.** What a user can read is decided by the directory. The mapping only
  narrows what is copied, so hide sensitive attributes in the directory itself.
- **Passwords (standard edition).** Each user stores their bind password once with the
  helper's `set-password` command, or the deployment binds anonymously.
- **Size limit.** Active Directory returns at most 1,000 entries per search by default
  (`MaxPageSize`). The add-on splits searches by name prefix to work around it. In very
  large directories, a narrower scope filter keeps the number of searches low.
- **Photos.** Active Directory usually keeps the picture in `thumbnailPhoto` (up to 100 KB,
  typically 96×96 pixels); other directories use `jpegPhoto`. Only JPEG and PNG are used.

## Verifying a deployment

1. Start Thunderbird on a test machine with the policy or manifest in place.
2. Open the add-on's settings: the page should say that your administrator set it up, and
   the fields should be locked.
3. Wait about a minute and check that the address book appears and fills.
4. The status line at the bottom of the settings page shows the last run, e.g. *Copied 594
   people to "Directory": 12 new, 582 unchanged.*

The managed storage manifest route is covered by the project's end-to-end tests. The
`policies.json` and configuration profile routes use the same Thunderbird mechanism but
are not part of the automated tests yet.
