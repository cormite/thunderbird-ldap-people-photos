# Security policy

## Supported versions

| Version | Supported |
| --- | --- |
| 1.0.x | Yes |
| < 1.0 | No, please update |

## Reporting a vulnerability

Please **do not open a public issue** for security problems.

Report privately through GitHub:
[**Report a vulnerability**](https://github.com/cormite/thunderbird-ldap-people-photos/security/advisories/new)
(the *Security* tab of this repository, then *Report a vulnerability*).

Include what you found, the steps to reproduce it with fictional data, the impact you
expect, and the Thunderbird and add-on versions. You can expect an acknowledgement within
seven days. Once a fix is ready, it is released and the advisory is published with
credit to you, unless you prefer to stay anonymous.

## Scope

In scope:

- handling of LDAP filters, settings and deployed (managed) settings;
- the Experiment APIs in `src/api/`, which run with Thunderbird's privileges;
- the helper program in `helper/` and its native messaging protocol
  ([docs/helper-protocol.md](docs/helper-protocol.md)), including how it stores and reads
  the bind password in the system keychain;
- anything that could expose directory data or credentials, or change contacts the add-on
  did not create.

Out of scope: vulnerabilities in Thunderbird itself (report those to
[Mozilla](https://www.mozilla.org/security/)) and the configuration of your directory
server.

## Security design

The add-on never sees the bind password. In the Experiment edition, Thunderbird's prompt
and password manager handle it; in the standard edition, the helper program reads it from
the system keychain, where the user stored it with `set-password`. Connections must use `ldaps://`. Every typed value is escaped per
RFC 4515. Only mapped attributes are requested. See
[Security model](docs/architecture.md#security-model) for the full list.
