# Workspace administration

## Start an empty private workspace

`TALENT_WORKSPACE` selects a local directory under `data/`. The default is `local`. Use the same setting for the account commands and the server. Use a different workspace name for an independent installation.

```sh
export TALENT_WORKSPACE=agency
read -rs TALENT_PASSWORD
export TALENT_PASSWORD
npm run workspace -- user manager "Recruitment manager" --admin
unset TALENT_PASSWORD
npm start
```

For PowerShell, set `$env:TALENT_WORKSPACE = "agency"` and read the password using `$env:TALENT_PASSWORD = Read-Host -MaskInput "Password"` in PowerShell 7, then run the user command and remove the variable with `Remove-Item Env:TALENT_PASSWORD`.

Enter a password of at least 12 characters at the silent prompt. Sign in as the new manager, create a client, then add an opening directly or create a batch first. Use the same account command without `--admin` to create a consultant. The local administrator can grant or revoke access using the internal ID from the record URL.

```sh
npm run workspace -- grant consultant opening OPENING_ID manage
npm run workspace -- grant reviewer client CLIENT_ID read
npm run workspace -- grant coordinator client CLIENT_ID label
npm run workspace -- grant coordinator batch BATCH_ID manage
npm run workspace -- revoke consultant opening OPENING_ID
```

Restricted openings need an explicit opening grant, including for administrators. Client read and manage grants cover ordinary openings. A label grant provides the record name and references for navigation. A batch manager with client navigation access can create openings in that batch and receives management access to each opening they create. Batch management, task ownership and assignment alone do not grant access to confidential openings. Before removing the last management grant for a consultant with pending placements or unfinished follow-ups, hand over or resolve that work. Login sessions expire after 12 hours.

The SQLite file is `data/<workspace>/portfolio.sqlite`. Keep the workspace directory private. For an offline backup, stop all writers and copy the entire workspace directory. Restore the copy under a fresh workspace name, then start the server with that name. The same database holds CVs, source documents, original interview recordings and transcript revisions. Treat its backups as confidential. Local transcription models can be downloaded again.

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

Expect `ok`. Copy the organization registry separately if you use profiles. To rehearse a restore, copy the snapshot to a fresh workspace directory as `portfolio.sqlite` and open that workspace. Use the owner credentials to verify a CV or an interview, a placement and its follow-ups. Stop all writers before restoring a database in place. Use local access controls and a retention policy appropriate to the records.
