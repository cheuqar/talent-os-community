# Contributing

Talent OS serves recruitment agencies that run a workspace on their own machine. We welcome small changes that make an actual recruiting task easier to complete.

## Set up

Use Node.js 24, run `npm ci`, then `npm run demo`. Use the North Pier workspace for development and issue reproductions. Product documentation is in English. Recruiter-facing controls, validation and accessible labels support English (default) and Hong Kong Traditional Chinese. Add both versions of any new message. Candidate evidence retains its original language.

## Make a change

- Describe the user's task and a reproducible case in the issue or pull request. For a display change, show the relevant desktop or phone state using fictional records.
- Keep each organization isolated. Enforce grants on the server for reads, downloads and writes. Preserve existing application and placement histories when changing the schema.
- Include a focused regression check for the behavior being changed. Run `npm test` and `npm run build`. For browser-visible changes, install Chromium with `npx playwright install chromium` and run `npm run test:browser`.
- Use disposable SQLite workspaces for validation. Keep operational databases, credentials, recordings, real candidate details, customer documents and screenshots containing them out of Git and public issue reports.
- Describe what you tested. If a change needs a model download, a provider account or a physical microphone, identify which path you actually exercised.

## Project layout

| Directory | Purpose |
| --- | --- |
| `app/` | Next.js pages, recruiter workflows and authenticated HTTP routes |
| `lib/` | SQLite storage, scope checks, event projection and optional AI integrations |
| `scripts/` | Workspace administration, local demo, speech setup and browser runner |
| `fixtures/north-pier/` | Redistributable fictional example documents |
| `tests/` | Domain checks and isolated Playwright workflows |
| `docs/` | Operator and user guides |

Contributions are distributed under the project's [MIT license](LICENSE).
