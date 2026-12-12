# Security

Talent OS stores recruitment records in a local SQLite workspace. CVs, recordings, transcripts, sessions, role briefs and backups may all contain confidential information. Run the example on loopback and review your organization's access, host and network controls before using operational data.

## Report a vulnerability

On the repository’s **Security** tab, open **Advisories** and use **Report a vulnerability** when the option is available. If it is unavailable, open an issue titled **Private security contact requested** so a maintainer can arrange a private channel. Keep incident details out of that issue. Share the affected version or commit, behavior, expected access boundary and impact privately. Use fictional records for reproduction. Keep production database files, recordings, personal details and provider keys out of issues and pull requests. [Repository security page](https://github.com/cheuqar/talent-os-community/security)

## Trust boundaries

- Each organization has its own database and session cookie. Confidential openings require an explicit grant. A link to a file or interview is checked against the current user's access at retrieval time.
- Access to an application permits viewing its shared recruiting context. The curator controls the background notes and PDF attached to the personal talent profile.
- Local transcription runs on the operator's machine after the optional worker and model files are installed. Playback, manual transcription and review are available independently.
- External inference uses server-side provider credentials. Review the selected excerpts and sharing controls before sending them. Provider terms and retention policies apply to the data sent.
- An operator with filesystem access can read the database and backups. Keep workspace directories private and use protected storage and backups for confidential records.

## Reviewed installation

An independent AI-assisted code review on 12 December 2026 traced browser and operator input through subprocess launches, file handling, organization access, session restoration and model transports. The reviewer rechecked the fixes on application commit `9bae8ec` with Node.js 24.24.0. The release limits streamed request bodies, sign-ins, model requests and synchronous intake work. Each provider receives credentials scoped to its own endpoint. Each restored workspace needs a fresh login and an operator review of access and recording consent. [Restore procedure](docs/workspaces.md#prepare-a-restored-workspace) · [Assistant limits](docs/assistant.md#assistant-request-limits)

The local review covers a single-process installation on loopback. The AWS preview received a separate source review of the packaging, instance-role credentials and restoration paths at `154a75c`. A customer-facing AWS deployment still needs live launch and teardown tests, IAM and network review, verified access to the selected model and review of the deployed configuration. [AWS release acceptance](docs/aws-delivery-plan.md#release-acceptance)
