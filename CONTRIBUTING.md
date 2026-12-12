# Contributing

Talent OS serves recruitment agencies that run their own workspace. For a bug, describe the action and the result you expected. For a feature, explain which recruiting decision or follow-up it would improve. A maintainer can help narrow a proposal in [GitHub Issues](https://github.com/cheuqar/talent-os-community/issues). Follow the [community conduct guidelines](CODE_OF_CONDUCT.md) and use the [private reporting route](SECURITY.md) for vulnerabilities.

## Set up

Use Node.js 24.24.0 or a later 24.x release. Run `npm ci`, then `npm run demo`. Use the North Pier workspace for development and issue reproductions. Product documentation is in English. Recruiter-facing controls, validation and accessible labels support English (default) and Hong Kong Traditional Chinese. Add both versions of any new message. Candidate evidence retains its original language.

## Make a change

- Describe the user's task and a reproducible case in the issue or pull request. For a display change, show the relevant desktop or phone state using fictional records.
- Keep each organization isolated. Enforce grants on the server for reads, downloads and writes. Preserve existing application and placement histories when changing the schema.
- Include a focused regression check for the behavior being changed.
- Use disposable SQLite workspaces for validation. Keep operational databases, credentials, recordings, real candidate details, customer documents and screenshots containing them out of Git and public issue reports.
- Describe what you tested. If a change needs a model download, a provider account or a physical microphone, identify which path you actually exercised.

The browser suite starts its own server and uses disposable workspaces. Install Chromium once, then run these checks from the repository root.

```sh
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

## Project layout

| Directory | Purpose |
| --- | --- |
| `app/` | Next.js pages, recruiter workflows and authenticated HTTP routes |
| `lib/` | SQLite storage, scope checks, event projection and optional AI integrations |
| `scripts/` | Workspace administration, local demo, speech setup and browser runner |
| `fixtures/north-pier/` | North Pier example documents, interview audio and asset provenance |
| `tests/` | Domain checks and isolated Playwright workflows |
| `docs/` | User and operator guides, benchmark results and release notes |
| `deploy/aws/` | Customer AWS deployment preview |

Project contributions use the [MIT license](LICENSE). Identify the source and applicable terms of any third-party material you introduce. [Third-party notices](THIRD_PARTY_NOTICES.md)
