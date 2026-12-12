# Workspace administration

## Start an empty private workspace

`TALENT_WORKSPACE` selects a local directory under `data/`. The default is `local`. Use the same setting for account commands and the server. For a new installation, choose a fresh name such as `agency`. If the North Pier demo is running on the default port, stop it with Ctrl+C before starting your own server.

Install Node.js 24.24.0 or a later 24.x release. From the project directory, install dependencies and build the production app.

```sh
npm ci
npm run build
```

In a Bash or zsh terminal, run the following. The password prompt accepts input without echoing it.

```sh
export TALENT_WORKSPACE=agency
printf 'New manager password: '
read -rs TALENT_PASSWORD
printf '\n'
export TALENT_PASSWORD
npm run workspace -- user manager "Recruitment manager" --admin
unset TALENT_PASSWORD
npm start
```

In PowerShell 7.1 or newer, use the following commands after building the app.

```powershell
$env:TALENT_WORKSPACE = "agency"
$env:TALENT_PASSWORD = Read-Host -MaskInput "New manager password"
npm run workspace -- user manager "Recruitment manager" --admin
Remove-Item Env:TALENT_PASSWORD
npm start
```

Enter a password of at least 12 characters at the silent prompt. Sign in as the new manager, create a client, then add an opening directly or create a batch first. Use the same account command without `--admin` to create a consultant. The local administrator can grant or revoke access using the internal ID from the record URL.

```sh
npm run workspace -- grant consultant opening OPENING_ID manage
npm run workspace -- grant reviewer client CLIENT_ID read
npm run workspace -- grant coordinator client CLIENT_ID label
npm run workspace -- grant coordinator batch BATCH_ID manage
npm run workspace -- revoke consultant opening OPENING_ID
```

Restricted openings need an explicit opening grant, including for administrators. Client read and manage grants cover ordinary openings. A label grant provides the record name and references for navigation. A batch manager with client navigation access can create openings in that batch and receives management access to each opening they create. Batch management, task ownership and assignment alone do not grant access to confidential openings. Before removing the last management grant for a consultant with pending placements or unfinished follow-ups, hand over or resolve that work. Login sessions expire after 12 hours.

The SQLite file is `data/<workspace>/portfolio.sqlite`. Keep the workspace directory private. For an offline backup, stop all writers and copy the entire workspace directory. Follow the restore procedure below before opening a copy. The same database holds CVs, source documents, original interview recordings and transcript revisions. Treat its backups as confidential. Local transcription models can be downloaded again.

## Sign-in limits

The server checks sign-in attempts before the password calculation. Five unsuccessful attempts for the same account ID in a rolling minute pause that ID until the oldest failure expires. A successful sign-in clears previous failures for that ID. The same rules and responses apply to unknown accounts. A workspace also starts with 20 attempts and regains one every half second, up to 20. This shared allowance covers successful sign-ins too. Wait for the allowance to recover after HTTP 429.

The limits use the selected workspace, independent of client IP headers. One server process tracks up to 128 recently active workspaces. Idle entries expire after a minute. Restarting the process clears these counters. Multiple server processes each have their own allowance. For a multi-server deployment, enforce shared limits at the trusted entry point.

## Large hiring plans

A single intake request accepts up to 250 opening lines. Submit larger client requests in parts, retaining the original request and line identifiers when retrying.

Each new seat has an individual identifier and a history. Creating these records takes synchronous work while SQLite holds a write transaction. A single operation can add up to 5,000 seats and one intake request can add up to 10,000 across all its lines. Preview applies the same limits. Existing seats and links to previous intake lines do not count towards these limits.

For a target of 12,000 on one opening, create 5,000 seats, then increase the target to 10,000 and finally to 12,000. Existing large openings retain their full history and can be reduced or increased in steps. In a batch, successful lines stay committed. Use the original request and line references when resubmitting the remaining lines to avoid duplicate openings.

## Organization profiles on a local installation

A profile selects a whole SQLite workspace. Each organization has its own accounts, sessions, clients, talent and activity. The talent directory shows people from openings the signed-in user can access.

To label an existing installation, point the first profile at its existing workspace directory. Existing people and their applications keep their IDs. Provision any additional workspaces and accounts with the workspace command above. In the default installation, save the registry as `data/local/organizations.json` (or under the directory selected by `TALENT_WORKSPACE`):

```json
[
  {"id": "north", "name": "North Agency", "workspace": "local"},
  {"id": "south", "name": "South Agency", "workspace": "south"}
]
```

When the registry lists multiple profiles, the home page shows their names and waits for you to choose an organization before opening a workspace. With one profile, it opens that organization directly. With no registry, it opens the default workspace. You can bookmark an organization's URL or switch profiles using the organization selector. Sign in separately the first time you open each one. Profile names are visible before sign-in. Keep the registry, databases and interview demo content in ignored local storage.

## Import a client file or job description

From the project directory, set `TALENT_WORKSPACE` to the storage directory for the intended organization. Copy the record ID from the client's or opening's URL, then run the operator command with a title and file path. Reimporting the same bytes for the same owner is safe.

```sh
npm run workspace -- document opening OPENING_ID "Store manager brief" ./role-brief.pdf
```

Users with read or manage access to the record can download its original file in the document library. A client label is sufficient for navigation only. Recruiters upload candidate PDFs from profiles they curate.

## Back up an active database

The SQLite CLI can make a consistent one-time snapshot while the application is running. Select the correct workspace and use a fresh filename in a private destination. This example uses an operator-created directory.

```sh
sqlite3 data/agency/portfolio.sqlite ".backup '/private/backup/agency-snapshot.sqlite'"
sqlite3 /private/backup/agency-snapshot.sqlite "PRAGMA integrity_check;"
```

Expect `ok`. Copy the organization registry separately if you use profiles. Use local access controls and a retention policy appropriate to the records.

## Prepare a restored workspace

1. Stop the destination server and all writers. Keep the original backup intact. For a rehearsal, copy the snapshot into a fresh private directory such as `data/agency-restored/portfolio.sqlite`. For an offline directory backup, copy the full directory together. Keep registry entries pointing at the intended copies.
2. From the installation directory, run the following command for each restored database before allowing access.

   ```sh
   npm run workspace -- prepare-restore agency-restored
   ```

   The explicit workspace name selects the destination even if `TALENT_WORKSPACE` points elsewhere. The command requires an existing independent file, checks SQLite integrity and the workspace tables, then deletes saved sign-ins. Accounts, grants and record histories stay in place. Keep the copy offline if the check fails.
3. Start the server with the restored workspace selected. Sign in again and verify an interview or CV, a placement and its follow-ups using an authorized account.

For an **in-place restore**, first put the previous destination directory aside with all its SQLite sidecar files. Restore the snapshot into a clean directory under the original workspace name. Run `npm run workspace -- prepare-restore agency` if that name is `agency`. Always run this step, even when restoring to the same file. Overwriting a file can preserve its identity and bring back sessions saved before a sign-out.

Sessions are bound to the workspace path and the database file identity. Users must sign in again when moving or copying a workspace and after upgrading from a version with unbound sessions. A missing historical follow-up reference remains in the event history and has no effect on current tasks. New follow-up edits require a task belonging to that opening.

Before reopening a restored organization, reconcile account disablements and grant revocations since the backup. Reapply recording withdrawals and any other applicable changes in consent or retention. Verify affected records are unavailable to the relevant users before restoring access.
