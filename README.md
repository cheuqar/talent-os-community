<img src="public/brand/talent-os.png" alt="" width="68" height="68">

# Talent OS Community

Talent OS Community is a self-hosted recruitment workspace for agencies. Start the day with the offers and follow-ups that need a call. Open the vacancy behind an action, find the candidate’s CV and replay what they said in their interview. The same record follows a placement through the confirmed start and subsequent check-ins.

Each organization keeps its records in a separate SQLite database. The interface opens in English and also supports Hong Kong Traditional Chinese.

![North Pier’s daily desk with upcoming starts, overdue follow-ups and links to their openings](docs/media/workspace.png)

## Try North Pier Retail

Install **Node.js 24.24.0 or a later 24.x release** with npm, then run these commands in a terminal.

```sh
git clone https://github.com/cheuqar/talent-os-community.git
cd talent-os-community
npm ci
npm run demo
```

Open [the local workspace](http://127.0.0.1:4387) and sign in as **`lead`** with **`NorthPier-demo`**. The example runs on your machine. You can complete the walkthrough without a microphone, speech models or an AI provider account.

1. Open **Clients & openings** and select **North Pier Retail** in the client portfolio. Three vacancies belong to the **Autumn Expansion** hiring batch. **Finance Manager** belongs directly to the client.
2. Open **Interviews** and select **Opening shift handover**, Morgan Lau’s interview for **Store manager**. Play a timestamp to hear the exchange and check the speaker against the reviewed transcript.
3. Open **Interview debrief and follow-up**, then **Preview evidence**. Follow the timestamp on a candidate excerpt back to the recording. Opening the preview keeps the evidence on your machine. [Walk through Morgan’s interview](docs/interview-assistant.md#try-the-north-pier-recording)

The first launch creates `data/community-demo`. The next launch reopens your work. To try a consultant’s view, sign in as `sales`. To try read-only access, use `audit`. Both use the example password above. Use a separate workspace and your own credentials for operational records. [Workspace administration](docs/workspaces.md)

## Work through an assignment

| A recruiter’s task | Where to do it |
| --- | --- |
| Plan the day | **Daily desk** brings together offer deadlines, starts and follow-ups by Hong Kong date. Switch between your assignments and the team records you can access. |
| Organize a growing client account | **Client portfolio** groups openings by client and optional hiring batch. Track seats and owners per opening and grant access separately to a confidential search. |
| Prepare for a candidate call | **Talent directory** brings together a person’s authorized applications, profile and CV. Use **Recruiter assistant** to prepare questions from the brief and the evidence you select. |
| Debrief an interview | **Interviews** supports recording, upload, playback, speaker labels and transcript revisions. After review, a cited passage opens at its original timestamp. [Interview guide](docs/interviews.md) |
| Close a placement | **Openings and follow-ups** track offer revisions, accepted seats, actual starts, no-shows, replacements and subsequent check-ins. **Reports** reconstruct balances as of a chosen date. [Agency workflows](docs/agency-workflows.md) |

## Choose how to run it

| Capability | What you need |
| --- | --- |
| Local recruitment workspace | Node.js and npm. For your own installation, create a manager in a fresh workspace, build the production app and run it on loopback. [Installation and backups](docs/workspaces.md) |
| Automatic transcription and speaker grouping | Install the optional Qwen3-ASR-0.6B worker and speech models on the machine **running Talent OS**. A reviewer can name speakers within each recording. Playback and manual review work with the base installation. [Speech setup](docs/interviews.md#optional-local-speech-models) |
| AI-generated follow-up questions | **Qwen4-35B-A3B is the primary supported self-hosted text model.** The assistant also supports OpenAI and OpenCode Go through the pi.dev SDK. Select a configured provider and model per request, review the evidence and approve what is sent. [Provider setup](docs/assistant.md) · [Recruiter benchmarks](docs/benchmarks/recruiter-workflows.md) |
| Customer AWS deployment **(preview)** | Build a private CloudFormation launch link for a CPU application server with encrypted storage. A regional Bedrock model or an existing private Qwen endpoint is optional. The image supports recording, playback and manual transcripts. It omits the automatic speech worker. Live customer deployment and a standard Qwen4 Bedrock comparison are pending. [AWS preview guide](docs/aws-deploy.md) |

## Help and contributions

Use [GitHub Issues](https://github.com/cheuqar/talent-os-community/issues) for questions, reproducible bugs and workflow suggestions. Use North Pier records when sharing screenshots or examples. For sensitive reports, follow the [security policy](SECURITY.md).

Read the [contributor guide](CONTRIBUTING.md) for local development and tests. The project is MIT licensed. Downloaded speech models and bundled third-party components have their own terms. [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Version 0.1.0 notes](docs/releases/v0.1.0.md)
