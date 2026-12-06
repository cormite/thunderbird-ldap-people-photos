# Contributing

Thank you for helping improve **LDAP People with Photos**. Bug reports, compatibility
results from other directories, documentation fixes and code are all welcome.

## Before you start

- Search the [existing issues](https://github.com/cormite/thunderbird-ldap-people-photos/issues)
  before opening a new one.
- For anything larger than a small fix, open an issue to agree on the approach before
  writing code.
- Security problems go through [SECURITY.md](SECURITY.md), never a public issue.

## Reporting a bug

Please include:

- the Thunderbird version and operating system;
- the add-on version (*Add-ons and Themes* shows it) and the edition: standard, with the
  helper program's version, or Experiment;
- the directory type (Active Directory, OpenLDAP, other) and whether you bind anonymously;
- the exact status line text, and what you expected instead;
- for card problems, the mapping rows involved.

**Never post passwords, bind DNs of real accounts, or data about real people.** Replace
names, e-mail addresses and DNs with fictional ones such as `cn=Anna Müller,ou=people,dc=example,dc=org`.

## Development workflow

1. Fork the repository and create a branch from `main`.
2. Install nothing: the project has no npm dependencies. Node.js 24 or newer is enough;
   for the helper program, Go as named in `helper/go.mod`.
3. Make your change, with tests:
   - logic belongs in `src/core/` and gets a unit test in `test/`;
   - the Experiment APIs in `src/api/` stay thin and make no decisions;
   - what differs between the editions lives only in `src/editions/`;
   - for a bug fix, start with a test that fails.
4. Run the checks:

   ```bash
   npm test
   npm run build
   (cd helper && go test ./...)
   ```

   `npm test` also checks that every file naming the current version, a package or a
   screenshot agrees with `manifest.json`, so a release cannot leave stale numbers.

5. If your change touches Thunderbird integration (the Experiment APIs, the helper, the
   pages, the copy), run the relevant end-to-end script from [docs/development.md](docs/development.md)
   and say in the pull request which ones you ran.
6. Add a line under an `Unreleased` heading in [CHANGELOG.md](CHANGELOG.md).
7. Open a pull request and fill in the template.

## Style

- Modern JavaScript modules, two-space indentation, double quotes, semicolons.
- Small functions with names that say what they return.
- A comment at the top of each module states its contract. Explain *why* in comments, not
  *what*.
- User-facing messages are plain sentences that tell the user what to do next.
- Keep the permission list and the requested LDAP attributes minimal.

## License of contributions

By contributing, you agree that your contribution is licensed under the
[Mozilla Public License 2.0](LICENSE), like the rest of the project.

## Code of Conduct

This project follows the [Code of Conduct](CODE_OF_CONDUCT.md). By taking part, you agree
to uphold it.
