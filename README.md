<img src="public/brand/talent-os.png" alt="" width="68" height="68">

# Talent OS Community

A local-first recruitment workspace for agencies. Move from a client brief to a hiring batch, an individual opening, a recorded interview, a signed offer and a confirmed start. The interface opens in English and also supports Hong Kong Traditional Chinese. Each organization uses its own SQLite database.

![The daily desk in the North Pier example, showing scheduled follow-ups and links to the associated roles](docs/media/workspace.png)

## Try it locally

Install **Node.js 24.24.0 or a later 24.x security release** and npm. From the project directory run:

```sh
npm ci
npm run demo
```

Open the [local workspace](http://127.0.0.1:4387). Sign in as **`lead`** with **`NorthPier-demo`**. The first launch prepares North Pier Retail in `data/community-demo`. Later launches reopen it. Set `PORT` to choose a different local port. The core workflow and the local evidence preview work without provider accounts. The language menu is available before and after sign-in and remembers your choice for your next visit. Provider calls are disabled in this example by default.

| Account | What to try |
| --- | --- |
| `lead` | Manage clients, open Morgan Lau’s CV, follow a placement and record an interview. |
| `sales` | Work on the Sales associate opening and its candidates. |
| `audit` | Review the four example openings and their histories with read access. |

These three accounts share the example password. Use separate credentials and a separate workspace for operational records. [Workspace administration](docs/workspaces.md)

## Inside the workspace

| When you need to… | Open |
| --- | --- |
| Decide whom to call first | **Daily desk** sorts offer deadlines, starts, role actions and follow-ups by Hong Kong date. Switch between your work and the visible team's work. |
| Manage several searches for one client | **Client portfolio** groups related openings into hiring batches. Individual openings, confidential assignments, variable targets and archived work keep their own history. |
| Find a person across multiple applications | **Talent directory** searches names, experience, clients and openings. Open a profile for its authorized application history and the curator's PDF CV. |
| Capture an interview | **Interviews** records from the microphone or opens an audio file. On-device transcription shows who spoke when. Name a speaker once, replay their turns, split a mixed passage or rerun a saved recording with a known speaker count. [Interview guide](docs/interviews.md) · [Speaker tests](docs/benchmarks/interview-speakers.md) |
| Prepare a conversation with evidence | Prepare a client intake, interview, debrief or placement check-in from the record you are working on. Each guide links back to its evidence. **Qwen4-35B-A3B is the primary supported self-hosted model.** Choose Qwen, OpenAI or OpenCode Go per request using the pi.dev SDK. [Assistant guide](docs/assistant.md) · [Recruiter workflow benchmarks](docs/benchmarks/recruiter-workflows.md) · [AWS configuration](docs/benchmarks/qwen4-35b-a3b.md) |
| Account for a placement | **Openings and follow-ups** keep offer versions, accepted seats, delays, no-shows, actual starts and replacements distinct. **Reports** reconstruct balances as of a chosen date. [Agency workflows](docs/agency-workflows.md) |

In the example, North Pier Retail has four openings and 13 fixed seats. Autumn Expansion groups three of the openings. The fourth, Finance Manager, reports directly to the client. Each organization profile opens its own accounts, grants, files and records.

## Run an installation

Create an account in a fresh workspace using the [administration guide](docs/workspaces.md). Serve the production build on the loopback interface:

```sh
npm run build
npm start
```

The server reads `TALENT_WORKSPACE` to select its workspace. `npm run dev` starts the usual development server. Keep real records, provider credentials and database backups in private storage. The repository includes source code and the fictional North Pier example.

To preview a customer-owned AWS installation, build a private CloudFormation launch link for your account. The stack runs the application on a CPU instance with encrypted SQLite storage. A regional Bedrock model and a separately hosted private Qwen endpoint are optional. Live AWS deployment and the standard Qwen4 Bedrock comparison are pending. [AWS deployment guide](docs/aws-deploy.md) · [Model comparison](docs/aws-delivery-plan.md)

## Contribute

```sh
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

The tests create isolated SQLite workspaces. They exercise seat accounting, access grants, concurrent writes, candidate files, the assistant and browser workflows. Optional speech model setup is documented in the [interview guide](docs/interviews.md).

See the [contributor guide](CONTRIBUTING.md), [security policy](SECURITY.md) and [MIT license](LICENSE).
