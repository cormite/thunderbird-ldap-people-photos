# The helper program

The standard edition of **LDAP People with Photos**, the one listed on
addons.thunderbird.net, cannot open an LDAP connection by itself: add-ons there may only
use Thunderbird's public WebExtension APIs, and none of them speaks LDAP. A small helper
program on the same computer does that part. Thunderbird starts it when the add-on needs
the directory and stops it when the search is over.

The Experiment edition (Thunderbird 161 and 162 only) needs no helper. See
[Which edition?](../README.md#which-edition) in the README.

## What it does, and what it never does

The add-on sends the helper the server address, the bind DN, the search filter and the
attribute names to read. The helper connects to the directory, signs in, runs that one
search and sends back the attribute values it found. That is all.

- It never receives anything from your address books, mail or calendar.
- It never receives your password from the add-on. It reads the password from the
  operating system's keychain, where you put it with `set-password`.
- It opens no network port and talks to no server other than the directory you set up.
- It accepts `ldaps://` connections only, plus plain `ldap://` to this computer for
  testing.
- Only this add-on can start it: the registration names the add-on's id.

The exchange is specified in [helper-protocol.md](helper-protocol.md).

## Install

Download the archive for your system from the
[releases page](https://github.com/cormite/thunderbird-ldap-people-photos/releases/latest):

| System | File |
| --- | --- |
| macOS, Apple silicon | `ldap-people-photos-helper-<version>-darwin-arm64.tar.gz` |
| macOS, Intel | `ldap-people-photos-helper-<version>-darwin-amd64.tar.gz` |
| Windows, x64 | `ldap-people-photos-helper-<version>-windows-amd64.zip` |
| Windows, Arm | `ldap-people-photos-helper-<version>-windows-arm64.zip` |
| Linux, x64 | `ldap-people-photos-helper-<version>-linux-amd64.tar.gz` |
| Linux, Arm | `ldap-people-photos-helper-<version>-linux-arm64.tar.gz` |

Check it against `SHA256SUMS.txt` from the same release, unpack it, move the program to a
permanent place, and register it with Thunderbird.

### macOS

```bash
tar -xzf ldap-people-photos-helper-*-darwin-arm64.tar.gz
mkdir -p ~/Applications/ldap-people-photos
mv ldap-people-photos-helper-*/ldap-people-photos-helper ~/Applications/ldap-people-photos/
xattr -d com.apple.quarantine ~/Applications/ldap-people-photos/ldap-people-photos-helper
~/Applications/ldap-people-photos/ldap-people-photos-helper install
mkdir -p ~/.local/bin
ln -sf ~/Applications/ldap-people-photos/ldap-people-photos-helper ~/.local/bin/
```

The last two lines let you type `ldap-people-photos-helper` in Terminal, as the
settings page shows it, if `~/.local/bin` is on your `PATH`; otherwise run the program by
its full path.

The program is not signed with an Apple Developer ID yet. Run the `xattr` line before
`install`: while the download quarantine is on, macOS stops the program as soon as it
starts, from the terminal as well as from Thunderbird, so `install` would do nothing and
the add-on would report that the helper does not start.

### Windows (PowerShell)

```powershell
Expand-Archive ldap-people-photos-helper-*-windows-amd64.zip -DestinationPath $env:LOCALAPPDATA\Programs
& "$env:LOCALAPPDATA\Programs\ldap-people-photos-helper-<version>-windows-amd64\ldap-people-photos-helper.exe" install
```

`install` writes `ldap_people_photos.json` next to the program and points the registry
key `HKEY_CURRENT_USER\Software\Mozilla\NativeMessagingHosts\ldap_people_photos` at it.
Windows SmartScreen may ask before the first run of an unsigned download.

### Linux

```bash
tar -xzf ldap-people-photos-helper-*-linux-amd64.tar.gz
mkdir -p ~/.local/bin
mv ldap-people-photos-helper-*/ldap-people-photos-helper ~/.local/bin/
~/.local/bin/ldap-people-photos-helper install
```

The registration goes to `~/.mozilla/native-messaging-hosts/`, the location Mozilla
documents for Linux; it has not yet been tested with Thunderbird on Linux. Thunderbird
installed as a Snap or Flatpak runs in a sandbox that may not start programs outside it;
use the distribution's package or the tarball from thunderbird.net.

Restart Thunderbird after `install`. The add-on's settings page then says *The helper
program x.y.z is installed and answers.*

## Store the bind password

Leave this out if you bind anonymously (empty bind DN). Otherwise run, once, the command
the settings page shows under **Helper program**, for example:

```bash
ldap-people-photos-helper set-password 'ldaps://dc01.example.org:636' 'CN=Your Name,OU=Users,DC=example,DC=org'
```

It asks for the password without showing it, signs in to the server to check it, and
stores it only when the server accepts it. The password goes into the macOS Keychain, the
Windows Credential Manager, or the Secret Service on Linux (GNOME Keyring, KWallet), under
the name *LDAP People with Photos*. Run the command again after a password change.

To remove it:

```bash
ldap-people-photos-helper forget-password 'ldaps://dc01.example.org:636' 'CN=Your Name,OU=Users,DC=example,DC=org'
```

## Install for every user (administrators)

`install --system` registers the helper for all users of the computer:

These locations come from Mozilla's documentation for native messaging hosts and have
not yet been tested with Thunderbird; the per-user registration on macOS
(`~/Library/Mozilla/NativeMessagingHosts`) is the one tested end to end.

| System | Where the registration goes |
| --- | --- |
| macOS | `/Library/Application Support/Mozilla/NativeMessagingHosts/ldap_people_photos.json` |
| Windows | `HKEY_LOCAL_MACHINE\Software\Mozilla\NativeMessagingHosts\ldap_people_photos` |
| Linux | `/usr/lib/mozilla/native-messaging-hosts/ldap_people_photos.json` |

Run it with administrator rights, from the place the program will stay (for example
`/usr/local/bin`, `C:\Program Files\LDAP People with Photos`). Software distribution
tools can instead copy the program and write the same JSON file themselves:

```json
{
  "name": "ldap_people_photos",
  "description": "LDAP People with Photos helper: reads an LDAP directory for the Thunderbird add-on",
  "path": "/usr/local/bin/ldap-people-photos-helper",
  "type": "stdio",
  "allowed_extensions": ["ldap-people-photos@thunderbird-ldap-photo"]
}
```

Each user still stores their own password with `set-password`, unless the deployment
binds anonymously.

## Uninstall

```bash
ldap-people-photos-helper uninstall            # add --system for an all-users install
ldap-people-photos-helper forget-password '<server>' '<bind DN>'
```

Then delete the program.

## Troubleshooting

| The add-on says | What to do |
| --- | --- |
| *The helper program was not found.* or *…is not installed or does not start.* | Run `install` again and restart Thunderbird. On macOS remove the quarantine (see above). Run the program by hand with `version` to check that it starts. |
| *No password is stored for this bind DN on …* | Run the `set-password` command it shows. The server address must match the add-on's setting exactly, including the port. |
| *The directory refused the sign-in (bind)* | The stored password is wrong or expired. Run `set-password` again. |
| *…refused the sign-in (bind): the account is locked…* | Active Directory said why (its codes 525, 52e, 530 to 533, 701, 773, 775; the helper translates them). Do not retry a locked account: wait for it to unlock or ask the directory administrator. For an expired password or one that must change, change it first, then run `set-password`. |
| *The system keychain could not be read* | On Linux, make sure a Secret Service (GNOME Keyring or KWallet) is running and unlocked. |
| *…the server certificate was not accepted…* | Use the host name the certificate names, not an IP address or alias. The helper trusts the operating system's certificate store, not Thunderbird's: an internal certificate authority must be trusted there (Keychain Access on macOS, the Windows certificate store, the distribution's CA bundle on Linux). |
| *The add-on speaks protocol …, this helper speaks …* | Update the older of the two to the same release. |
