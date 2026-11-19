# Talent OS Community Edition

A self-hosted workspace for agency consultants, covering client mandates, recruitment, placement and follow-up. Current status: product design and architecture proposal.

## Project documents

- [Product and UX design](docs/specs/04-community-talent-lifecycle-design.md)
- [Agency portfolio, hiring batches and headcount](docs/specs/07-agency-portfolio-and-batch-design.md)
- [Architecture proposal](docs/specs/05-agency-community-architecture.md)
- [Engineering handoff and acceptance scenarios](docs/specs/06-agency-community-engineering-handoff.md)

## Development and review

Use this repository for Community design, development and review. Maintain project documentation in English and communicate with the owner in Traditional Chinese. Product UI localization is a separate choice.

Community development uses its own working directory, SQLite database, media and backup directories, configuration, credentials, and a free port other than 4321. Use fictional fixtures. Never point startup, migrations, tests, or restore operations at the existing Talent installation. References to legacy behavior in the design describe compatibility expectations for an isolated fixture.

Engineering implements the agreed workflow and reviews its changes. The architect reviews the implementation, followed by the product chat's final end-user review. The first repository revision contains design documents only.
