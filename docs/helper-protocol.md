# Helper protocol

How the standard edition of the add-on and the helper program talk. Version **1**.

## Transport

Thunderbird's [native messaging](https://developer.thunderbird.net/add-ons/mailextensions)
starts the helper registered as `ldap_people_photos` when the add-on calls
`runtime.connectNative("ldap_people_photos")`, and connects to its standard input and
output. Each message is a 32-bit unsigned length in native byte order (little endian on
every platform Thunderbird ships for), followed by that many bytes of UTF-8 JSON.
Thunderbird passes the manifest path and the add-on id as arguments; the helper ignores
them.

Thunderbird accepts at most 1 MiB per message from the helper
(`webextensions.native-messaging.max-input-message-bytes`). The helper therefore sends
search results in batches of at most 512 KiB of entries, streamed as the server answers.
An entry that would not fit on its own loses its largest attributes, one at a time, until
it does; each one left out is logged on the helper's standard error.

The add-on opens one port per request and closes it after the final answer. The helper
exits when Thunderbird closes its input. A frame that is not JSON is answered with an
`error` and the helper goes on reading; a frame whose length cannot be read ends it.

## Requests (add-on → helper)

### hello

```json
{ "protocol": 1, "type": "hello" }
```

Answer: `{ "type": "hello", "version": "1.2.0", "protocol": 1 }`.

### search

```json
{
  "protocol": 1,
  "type": "search",
  "url": "ldaps://dc01.example.org:636/DC=example,DC=org??sub?(objectclass=*)",
  "bindDn": "CN=Reader,OU=Users,DC=example,DC=org",
  "filter": "(&(objectClass=person)(cn=ann*))",
  "attributes": ["displayName", "mail", "thumbnailPhoto", "objectGUID", "distinguishedName"],
  "limit": 50
}
```

| Field | Meaning |
| --- | --- |
| `url` | RFC 4516 LDAP URL. Host, port, base DN and scope (`sub`, `one`, `base`) are used; the filter in the URL is ignored. `ldaps://` only, or `ldap://` to `localhost`, `127.0.0.0/8` or `::1`. |
| `bindDn` | Empty for an anonymous bind. Otherwise the helper reads the password stored for this bind DN and server in the system keychain. |
| `filter` | RFC 4515 filter, at most 4,096 characters. The add-on escapes every typed value. |
| `attributes` | 1 to 100 attribute names. Only these are requested from the server. |
| `limit` | Size limit, 1 to 5,000. The server time limit is 120 seconds. Connecting may take 15 seconds and the sign-in 30; the helper waits 10 seconds longer than the server's limit for its answer. |

Answers, in order:

1. zero or more `{ "type": "entries", "entries": [ { "<attribute>": ["<base64>", …] }, … ] }`;
2. then exactly one of
   - `{ "type": "done", "truncated": false }`, or `true` when the server's size limit cut
     the answer short (LDAP result 4); the entries sent so far are valid;
   - `{ "type": "error", "message": "…" }`, a sentence the add-on shows as it is. When the
     connection failed, so that the directory gave no complete answer, it also carries
     `"code": "unreachable"`; the add-on may then show the results of an earlier search.
     Helpers up to 1.1.0 send no code, and the add-on knows their sentences instead.

Every attribute value is base64 of the raw bytes, the same shape the Experiment edition's
`ldapDirectory.search` returns, so the add-on's core code is shared. The entry's DN is not
sent separately; request `distinguishedName` (Active Directory) or `entryDN` (OpenLDAP).

## What never crosses the protocol

Passwords, address book contents, mail, and anything the add-on did not need for the one
search. The helper keeps no state between requests other than the passwords the user
stored in the system keychain with `set-password`.

## Compatibility

The `protocol` number changes only when an existing field changes meaning. The helper
answers a request with a different number with an error that names both versions. New
optional fields may be added within version 1; both sides ignore fields they do not know.
