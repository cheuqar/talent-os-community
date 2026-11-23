# Talent OS Community Edition

A local recruitment workspace for agencies. Manage a client’s individual openings and multi-role hiring batches, reserve seats when an offer is accepted, and record the actual start when the candidate joins. The interface uses Hong Kong Traditional Chinese. The core workflow runs without provider credentials.

## Run the fictional demo

Use Node.js 24 and npm. The app binds to the loopback interface on port **4387**.

```sh
nvm use
npm ci
npm run workspace -- demo
npm run build
npm start
```

Open [the local workspace](http://127.0.0.1:4387). For development, `npm run dev` starts the same workspace on the same port. Run one server at a time per port.

| Demo account | Password         | Access                                                           |
| ------------ | ---------------- | ---------------------------------------------------------------- |
| `lead`       | `NorthPier-demo` | Manage North Pier Retail, its four openings and their placements |
| `sales`      | `NorthPier-demo` | Manage Sales associate and navigate its client and batch         |
| `audit`      | `NorthPier-demo` | Read the four fictional openings                                 |

The demo command seeds an empty workspace. An existing workspace retains its data across restarts. Demo credentials are for local fictional records.

## Work with a client

1. Open North Pier Retail in the client portfolio. Autumn Expansion groups three openings. Finance Manager is an individual opening. Search by client name, job title or client reference at the top of the portfolio.
2. Add an opening under the client, or open a batch to add several role lines. Preview the selected lines, correct invalid rows and submit. A matching client reference lets you choose an existing opening or confirm a separate search. From a batch, choose an existing opening by name to preview and confirm a move.
3. Open a role to add a candidate or select a previously visible person. Approve an offer with its terms, expiry and planned start. Record acceptance to reserve capacity. Confirm the actual start in the placements tab. A pause blocks new reservations and keeps existing placements available for follow-up.
4. Use the seats tab to change the target, hold or release vacancies, revise the brief, hand over work, or close recruitment. Unknown and rolling targets track actual allocations. A departure holds a fixed vacancy until a consultant releases or retires it. The follow-up list includes assigned work on archived openings. Select a candidate’s follow-up to see the contact, responsible consultant and due date. Complete it or reschedule it to return to the same queue.
5. Use the report to select the client, batch and Hong Kong date interval. The end date is exclusive. Closing balances use membership at period end. Actual starts use membership at the time of the start. An optional knowledge cutoff reproduces the facts recorded by that time.

In the initial demo the lead sees **13 fixed seats across four openings**. Autumn Expansion has **12 seats** comprising four filled, three reserved, five available and zero held. The sales consultant sees eight seats comprising three filled, two reserved and three available.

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

Enter a password of at least 12 characters at the silent prompt. Sign in as the new manager, create a client, then add an opening directly or create a batch first. Use the same account command without `--admin` to create a consultant. The local administrator can grant or revoke access using the internal ID from the record URL.

```sh
npm run workspace -- grant consultant opening OPENING_ID manage
npm run workspace -- grant reviewer client CLIENT_ID read
npm run workspace -- grant coordinator client CLIENT_ID label
npm run workspace -- grant coordinator batch BATCH_ID manage
npm run workspace -- revoke consultant opening OPENING_ID
```

Restricted openings need an explicit opening grant, including for administrators. Client read and manage grants cover ordinary openings. A label grant provides the record name and references for navigation. A batch manager with client navigation access can create openings in that batch and receives management access to each opening they create. Batch management, task ownership and assignment alone do not grant access to confidential openings. Before removing the last management grant for a consultant with pending placements or unfinished follow-ups, hand over or resolve that work. Login sessions expire after 12 hours.

The SQLite file is `data/<workspace>/portfolio.sqlite`. Keep the workspace directory private. For an offline backup, stop all writers and copy the entire workspace directory. Restore the copy under a fresh workspace name, then start the server with that name. This release covers local portfolio and placement operations. Client delivery packs, interview recording and hosted multi-organization deployment are outside its feature set.

## Organization profiles on a local installation

A profile selects a whole SQLite workspace. Each organization has its own accounts, sessions, clients, talent and activity. The talent directory shows people from openings the signed-in user can access.

To label an existing installation, point the first profile at its existing workspace directory. Existing people and their applications keep their IDs. Provision any additional workspaces and accounts with the workspace command above. In the default installation, save the registry as `data/local/organizations.json` (or under the directory selected by `TALENT_WORKSPACE`):

```json
[
  {"id": "north", "name": "North Agency", "workspace": "local"},
  {"id": "south", "name": "South Agency", "workspace": "south"}
]
```

The home page opens the first profile. The organization selector opens the chosen profile at its own URL. Sign in separately the first time you open each one. Profile names are visible on the local sign-in page. Keep the registry, databases and interview demo content in ignored local storage. With no registry, the original single-workspace setup remains available.

## Run the checks

```sh
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

The domain tests use fictional databases and independent connections. Browser checks start a production build on an ephemeral loopback port with an isolated workspace. They cover manager navigation, named report filters, opening intake and placement, mobile navigation, scoped access and a 200-client portfolio.
