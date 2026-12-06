# Design note: a Microsoft 365 people source

Status: **proposed, not built.** Organisations whose directory lives in Microsoft Entra ID
(formerly Azure AD) often have no LDAP server a laptop can reach. Microsoft Graph serves the
same people, with photos and managers, over HTTPS, which a WebExtension can call itself, so
this source would need no helper program.

## How it would fit

A third implementation of the edition interface's `searchDirectory`, chosen by a new
`source` setting (`ldap` or `microsoft365`). The rest of the add-on, mapping, cards,
fingerprints and the schedule, stays as it is. Graph returns JSON rather than LDAP
attributes, so the provider would translate Graph fields into the attribute names the
Active Directory starting point already uses (`displayName`, `mail`, `jobTitle` →
`title`, `department`, `manager`, `thumbnailPhoto` from `/users/{id}/photo/$value`).

## What is already known

- Thunderbird's `identity` API is available to add-ons (`identity` permission).
  `getRedirectURL()` returns `https://<sha1 of the add-on id>.extensions.allizom.org/`;
  for this add-on that is
  `https://e0a5107310364ebb1c6b5b0f4f6a8c2133589dfa.extensions.allizom.org/`.
  `launchWebAuthFlow` also accepts the loopback form
  `http://127.0.0.1/mozoauth2/e0a5107310364ebb1c6b5b0f4f6a8c2133589dfa` (checked in
  Thunderbird 161's `ext-identity.js`).
- Refresh tokens issued to a redirect URI registered as a single-page application expire
  after 24 hours and cannot be extended; other public clients get 90 days
  ([Microsoft Learn: refresh tokens](https://learn.microsoft.com/en-us/entra/identity-platform/refresh-tokens)).
  An unattended daily copy therefore needs the *Mobile and desktop applications*
  platform with the loopback redirect, not the SPA platform.
- The webext-linter flags Graph calls for a privacy-policy check, which
  [PRIVACY.md](../PRIVACY.md) would need to cover before release.

## What needs a test tenant

1. Whether Entra redeems an authorization code sent from the add-on's background page for
   a *Mobile and desktop* registration, or rejects it as a cross-origin request from a
   browser context. This decides between the loopback flow and the 24-hour SPA flow.
2. The smallest delegated permission that returns other users' photos and managers.
   `User.Read.All` very likely does, and it needs admin consent; `User.ReadBasic.All`
   probably does not cover managers. Each needs a real call to confirm.
3. Who owns the app registration. Either one multi-tenant registration published by the
   project, which each organisation's administrator consents to once, or a registration
   each organisation creates and whose client id the administrator deploys through policy.
   A shared registration is easier for users but needs Microsoft publisher verification;
   per-organisation registrations need no central one.
4. Reviewer access: addons.thunderbird.net reviewers must be able to test it, so the
   listing would need a test account in a tenant with fictional users.

Only fictional test users should be used; never a real organisation's tenant or people.
