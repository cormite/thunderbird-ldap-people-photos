# Development guide

## Prerequisites

- Node.js 24 or newer (the project has **no npm dependencies**; tests use the built-in
  `node --test` runner).
- The `zip` command, for packaging.
- Go 1.26 or newer, for the helper program.
- Thunderbird 161 or 162 for the Experiment edition, Thunderbird 153 ESR or later for the
  standard edition, for manual and end-to-end testing.
- Optional, for end-to-end tests: an OpenLDAP `slapd`. macOS ships one at
  `/usr/libexec/slapd`; on Linux install your distribution's `slapd` package.

```bash
git clone https://github.com/cormite/thunderbird-ldap-people-photos.git
cd thunderbird-ldap-people-photos
npm test
npm run build
```

## Project layout

| Path | What it is |
| --- | --- |
| `manifest.json` | Add-on manifest (Manifest V3). |
| `src/background.js`, `src/sync-runner.js` | Background event page and the full-copy runner. |
| `src/core/` | Pure logic. No `messenger`, no Thunderbird globals: everything is passed in, so it runs under Node. |
| `src/adapters/` | The contacts port and the storage adapter on Thunderbird's APIs. |
| `src/api/` | The two Experiment APIs (`ldapDirectory`, `ldapCard`): schema plus privileged implementation. Experiment edition only. |
| `src/platform.js` | The composition root; the only module that imports the edition. |
| `src/edition.js`, `src/editions/` | The edition switch; the build points `edition.js` at one of the two files. |
| `helper/` | The helper program (Go module), with its tests in `helper_test.go`. |
| `src/ui/` | Settings page and people page. |
| `test/` | Unit tests, one file per core module, plus a syntax check over pages and background. |
| `e2e/` | Marionette scripts that drive a real Thunderbird. |
| `scripts/build.mjs` | Packs both editions: `dist/ldap-people-photos-<version>.xpi` (standard) and `dist/ldap-people-photos-experiment-<version>.xpi`. An optional argument names another output directory. |
| `scripts/build-helper.sh` | Builds the helper for six platforms into `dist/ldap-people-photos-helper-<version>-<os>-<arch>.*`. |
| `examples/` | Deployment examples, validated against the settings parser. |

See [architecture.md](architecture.md) for how the pieces fit together.

## Test strategy

| Level | Command | What it proves |
| --- | --- | --- |
| Unit | `npm test` | Every core decision: filters and escaping, entry decoding and photo checks, mapping and vCard output, fingerprints, splitting, reference resolution, settings parsing and migration, managed settings, the card renderer, the adapters and the sync runner. |
| Code rules | part of `npm test` | `test/code-rules.test.js`: no catch-all, case rules only in their owners, no one-line aliases, no constant used in its own one-line initialiser, and no `messenger`, `File` or Thunderbird error text in the core. It reads lines, not a syntax tree, so it catches the common forms, not every form. |
| Syntax | part of `npm test` | Every page and background module parses as an ES module, which catches errors such as duplicate imports that unit tests of the core would miss. |
| Coverage | `npm run coverage` | Line and branch coverage, written to `coverage/lcov.info`. |
| Mutation | (manual, see below) | Tests fail when the core logic is deliberately broken. |
| Helper | `cd helper && go test ./...` | Framing and Thunderbird's 1 MiB message limit, URL rules, request validation, error sentences, the keychain store, `install`/`uninstall`, and `set-password`. With `LDAP_TEST_URL`, `LDAP_TEST_BIND_DN` and `LDAP_TEST_BIND_PASSWORD` set to a test directory, also anonymous and bound searches, truncation and photos. A mock keychain is used, never the real one. |
| Linter | `npx @thunderbirdops/webext-linter dist/ldap-people-photos-<version>.xpi` | Thunderbird's own review checks for addons.thunderbird.net. The standard package must report no issues. |
| End to end | `node e2e/*.mjs` | The real add-on in a real Thunderbird against a real LDAP server. |

Rules for new code:

- Put decisions in `src/core/` and test them there. Keep `src/api/` thin: fetch, convert,
  return.
- Write the test first when fixing a bug, and watch it fail.
- Every user-facing message must tell the user what to do next.

The rules below came from a review in December 2026 that found each pattern in this
code. `test/code-rules.test.js` fails when one comes back.

- **A function owns its preconditions.** If an input makes the call meaningless (a person
  without an id, say), the function checks it and answers; callers do not guard it.
- **No catch-all.** A `catch` names the error and decides what it means. Only an answer the
  API documents as "there is none" may become `null`, through `adapters/absent.js`, matched
  on its message; everything else is passed on with its cause. A real failure that looks
  like "not found" leads to wrong writes.
- **One owner per domain rule.** LDAP attribute names compare without case: use
  `attributeKey`, `sameAttribute` and `uniqueAttributes` from `core/names.js`. DNs compare
  without case and without spaces after commas: use `isDn`, `dnKey` and `uniqueDns` from
  `core/dn.js`, typed searches in `core/search-cache.js`. No `.toLowerCase()` elsewhere, and no one-line alias such as
  `const lower = s => s.toLowerCase()`, which names the mechanism instead of the rule.
- **Platform shapes stay in the adapters.** The core never touches `messenger.*`, `File`,
  or Thunderbird's error texts.
- **Destructive steps need proof.** A sync removes a contact only when the directory
  answer proves the person left (not cut short, not empty, every id readable), and a move
  puts the old contact back if the new one cannot be written.
- **Failures are not retried faster than the schedule.** A failed automatic copy waits a
  full interval, so a wrong password is not tried every hour against the directory.
- **Tests run side by side.** A test that writes files writes them to its own temporary
  directory, never to `dist/` or the source tree; CI fails when `npm test` leaves the
  working tree changed.

## End-to-end tests

The scripts in `e2e/` connect to Thunderbird's Marionette remote protocol (see
`e2e/marionette.mjs`, a minimal client) and run privileged scripts in the chrome context.
They never touch your real profile: always use a throwaway profile.

### 1. Start a test directory

The quickest way is `scripts/demo-directory.sh`: a throwaway directory on
`ldap://127.0.0.1:3389` with seven fictional people, their photos and a *Demo Reader*
account (password `demo-reader`). To build your own instead:

Create a `slapd.conf` with the `core`, `cosine` and `inetorgperson` schemas, an `ldif`
database for `dc=example,dc=org` and read access for everyone, load a few test people
with `jpegPhoto` values, and start it in the foreground:

```bash
/usr/libexec/slapd -f slapd.conf -h ldap://127.0.0.1:3389 -d 256
```

On Apple's bundled `slapd`, store `userPassword` as an `{SSHA}` hash from
`/usr/libexec/slapd -Tpasswd -s <test-password>` (macOS has no `slappasswd`) and load data offline with `slapd -Ta` (`slapadd` mode). Use fictional people only.

### 2. Start a throwaway Thunderbird

```bash
mkdir -p /tmp/tb-e2e/extensions
cp dist/ldap-people-photos-experiment-1.1.0.xpi /tmp/tb-e2e/extensions/ldap-people-photos@thunderbird-ldap-photo.xpi
cat > /tmp/tb-e2e/user.js <<'EOF'
user_pref("marionette.port", 2829);
user_pref("extensions.autoDisableScopes", 0);
user_pref("extensions.webextensions.remote", false);
EOF
MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1 thunderbird -no-remote -profile /tmp/tb-e2e --marionette
```

Before trusting a result, make sure no older test Thunderbird still holds port 2829 (its
log would say *Could not bind to port 2829*).

### 3. Run the scripts

```bash
node e2e/card.mjs 2829 ldap://127.0.0.1:3389 dc=example,dc=org '(objectClass=inetOrgPerson)' 'Anna Müller' legacy
```

```bash
node e2e/sync.mjs 2829 ldap://127.0.0.1:3389 dc=example,dc=org '(objectClass=inetOrgPerson)' '(&(objectClass=inetOrgPerson)(cn=Anna*))'
```

```bash
node e2e/run.mjs 2829 ldap://127.0.0.1:3389 dc=example,dc=org '(objectClass=inetOrgPerson)' an /tmp
```

```bash
node e2e/bind.mjs 2829 ldap://127.0.0.1:3389 dc=example,dc=org cn=Reader,ou=people,dc=example,dc=org <test-password> an
```

| Script | Checks |
| --- | --- |
| `card.mjs` | Builds a mapping, previews, copies, reads the rendered card, edits the contact and checks own rows survive. With `legacy`, also converts 0.4 settings. |
| `sync.mjs` | Copy, an unchanged second run, removal on a narrowed scope, and the timer. Run it against a `slapd` with `sizelimit 2` to exercise splitting. |
| `run.mjs` | Save the settings, search the people page, copy everyone twice and the selected person once with the detail pane's button; reports the address books present and saves screenshots. Needs `extensions.webextensions.remote=false`. |
| `bind.mjs` | Sign-in with a saved correct password, a wrong one, and a cancelled prompt. |
| `offline.mjs` | Earlier searches: `save` the settings, `search` with the directory running, stop it, restart Thunderbird and `search` again; `clear` deletes what is kept. Both editions. |
| `managed.mjs` | Deployed settings: the first automatic copy and the locked settings page. |
| `upgrade.mjs` | A page left open across an update reloads itself; preview name handling. |
| `toolbar.mjs` | Clicks the toolbar button and reports which page opened, with and without saved settings. |
| `helper.mjs` | Standard edition: `page` checks the helper status line, Notes forced on, the `set-password` command and Notes on a copied card; `bind` runs a bound search and prints what the people page reports. |

The standard edition needs the helper registered before Thunderbird starts. Build it and
run `install`; it writes the per-user registration, so remove it with `uninstall` when
done. For the bound case, store a **test** password with `set-password` for a fictional
account in the test directory, run `helper.mjs … bind`, then `forget-password`.

```bash
(cd helper && go build -o /tmp/ldap-people-photos-helper .) && /tmp/ldap-people-photos-helper install
node e2e/helper.mjs 2829 ldap://127.0.0.1:3389 dc=example,dc=org cn=Reader,ou=people,dc=example,dc=org an page
```

`managed.mjs` must not touch a real installation, so repack the add-on under another id
first and put a managed storage manifest for that id in place before starting
Thunderbird:

```bash
node e2e/variant.mjs dist/ldap-people-photos-experiment-1.1.0.xpi /tmp/variant.xpi ldap-people-photos-e2e@thunderbird-ldap-photo
E2E_ID=ldap-people-photos-e2e@thunderbird-ldap-photo node e2e/managed.mjs 2829 Directory 'Anna Müller'
```

Run `upgrade.mjs` in a profile **without** `extensions.webextensions.remote=false`, and
`toolbar.mjs` in a profile of its own: with that preference, a page opened by
`tabs.create` gets no `messenger` object, an artefact of the test mode.

## Moving to a new Thunderbird version

1. Unpack the new `omni.ja` and re-check every item in
   [Thunderbird internals relied on](architecture.md#thunderbird-internals-relied-on).
2. Run the unit tests and every end-to-end script against the new version.
3. Only then raise `strict_max_version` in `manifest.json`. This applies to the Experiment
   edition only; the standard edition has no maximum version and relies on public APIs.

### Updates of the Experiment edition

`e2e/selfupdate.mjs` checks that the Experiment edition updates from its own
`update_url` and never asks addons.thunderbird.net. `prepare` repacks the built
`ldap-people-photos-experiment-<version>.xpi` with an update address on a local HTTP
server and builds a newer copy; install the first in a throwaway profile whose `user.js`
sets `extensions.checkUpdateSecurity` to `false` and points `extensions.update.url` and
`extensions.update.background.url` at the same server. `check` then asks Thunderbird for
updates and prints the version before and after and every request the server saw. The
expected result is an upgrade, requests for `/updates.json` and the newer package only,
and none for `/atn`. The script's header has the exact commands.

## Releasing

1. Update the version in `manifest.json` and `package.json`, add a section to
   `CHANGELOG.md`, and append the new version to `updates.json`, the update manifest the
   Experiment edition reads (a unit test checks that it offers the manifest's version).
   Run `npm test`: `test/alignment.test.js` fails until every file that names the current
   version or a package agrees with the manifest (the security policy's supported line,
   the bug report form, the administrator and developer examples, the helper protocol,
   this tag command). When a page changes, retake the screenshots listed in
   [atn-listing.md](atn-listing.md#icon-and-screenshots); the README shows the same set.
2. Commit, then tag and push:

   ```bash
   git tag v1.1.0
   git push origin main --tags
   ```

3. The **Release** workflow runs both test suites, checks that the tag matches the
   manifest version, builds both `.xpi` files and the helper for six platforms, and
   publishes a GitHub release with all of them and a `SHA256SUMS.txt`.
4. Upload the standard `.xpi` to addons.thunderbird.net as a new version of the listing.
