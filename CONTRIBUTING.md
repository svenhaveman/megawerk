# Contributing to MegaWerk

MegaWerk belongs to the people who use and improve it. Fixes, features, documentation and translations are all welcome.

## Ground rules

- **Everything works on one's own server.** A feature must work from this repository alone, without a service only one company offers. Things only a public demo or a shared install needs sit behind `MEGAWERK_EDITION`.
- **Everything is open.** All of it is AGPL-3.0. There's no paid version and no feature that needs a key.
- **Licenses must be AGPL-compatible.** Before adding a dependency, check its license: MIT, BSD, Apache-2.0, LGPL, GPL-3.0 and AGPL-3.0 are fine. Proprietary or "source-available" packages are not, and neither are paid add-ons such as TipTap Pro. Sheets uses HyperFormula under GPL-3.0 (`licenseKey: 'gpl-v3'`), which AGPL-3.0 explicitly allows us to combine with.
- **Files go through the upload flow.** With object storage, bytes go straight between browser and bucket with pre-signed URLs; use `ReserveUpload`, which also covers the local disk.

## Development

See the [README](README.md#local-development) for setup. Before you open a pull request:

```bash
php artisan test
vendor/bin/pint --test
npm run lint && npm run types && npm test && npm run format:check
```

CI runs the same checks, plus `terraform validate`.

## Pull requests

- Keep one change per pull request, and include tests for behaviour changes.
- Describe what changed and why. Add screenshots for UI changes.
- Sign off your commits (`git commit -s`) to certify the [Developer Certificate of Origin](https://developercertificate.org/).
- You keep the copyright on what you contribute, and license it under the AGPL-3.0 like everything else. There's no contributor agreement to sign.

A maintainer reviews every pull request. If you've heard nothing after a week, a friendly reminder in the pull request is fine.

## Becoming a maintainer

The project is looking for people to take it further. If you've had a few pull requests merged, or know one of its parts well (mail, calendars, the editors, meetings, running servers), open an issue titled "Maintainer" and say what you'd like to look after. Maintainers review and merge pull requests, sort issues and make releases. Bigger decisions are made in issues, in the open, by the maintainers together.

## Releases

A maintainer tags a version (`v1.2.0`) on `main`. GitHub Actions then builds the images for x86-64 and ARM64, publishes them, and makes a release with the list of changes. The installer picks up the newest one.

## Reporting bugs and security issues

Open an issue for bugs and feature requests. **Security issues** must not go in public issues; see [SECURITY.md](SECURITY.md).
