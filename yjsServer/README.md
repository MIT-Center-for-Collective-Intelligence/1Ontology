# Collaborative editing server

Lets several people edit a node's text fields (title, description and other
text properties) at the same time, with each other's cursors, and keeps a
history entry per person. The browser side is
`src/components/YJSEditor/YjsEditorWrapper.tsx`.

## How it works

Each field is a **room** (`<nodeId>-<property>`) holding a Yjs document.

- **Who is connecting.** The browser sends its Firebase ID token and the Yjs
  client id it will edit with. The server verifies the token, finds the user by
  uid, and binds that client id to the user before the first sync. An update
  carrying another user's client id is refused. A restricted ontology
  (`lib/access.ts`, kept equal to `src/lib/review/access.ts` by a test in the
  app) refuses everyone else. A locked node is read-only unless the user can
  manage locks, and O*Net nodes are read-only.
- **Loading.** The room is loaded before anyone syncs: first the Yjs state saved
  in `yjsStates/<room>`, then the text in Firestore (it wins if it changed
  meanwhile). Nobody sees an empty field. A browser that reconnects after a
  restart merges instead of doubling the text.
- **Saving.** Two seconds after the last change the text is written to the node,
  and the Yjs state to `yjsStates`. When the last person leaves, the room is
  saved and dropped. On SIGTERM (Cloud Run stopping an instance) every browser is
  disconnected first, then everything is saved.
- **Changes made elsewhere.** While a room is open it follows its node in
  Firestore. A change made by the API, a script or an accepted improvement is
  merged into the room. Snapshots older than what the server already saw or wrote
  are ignored.
- **History.** Every insert and deletion is credited to the owner of its Yjs
  client id: the mapping is bound by the server and kept with the Yjs state, so
  clients cannot change it. An editing session runs from a person's first change
  until they leave the field in every tab, stop typing for a minute, disconnect,
  or the room closes. Each session writes one immutable `nodeLogs` entry under a
  server-assigned id: the actor, property, start and end, the node's Firestore
  revisions, character counts, the field before and with only that person's
  changes, `collaborators` when others edited at the same time, and a reference
  to the node. The entry is written after the text is saved and writing it again
  is idempotent. It adds the node's contributors and one reputation point (not
  for the accounts in `noCreditUsers`), once per session. It also asks the app to
  reindex titles and descriptions for search when `APP_URL` is set.
- **Inheritance.** An inherited field mirrors the field it inherits from. When
  someone types in it, its text is saved and the inheritance is broken as
  `updateInheritance` in the app does: the specializations that inherited
  through it now inherit from it.

It is TypeScript: `tsc` compiles `server.ts`, `lib/` and `test/` to `dist/`, and
Node runs the compiled JavaScript, so no TypeScript is needed in the image.
Shared types are in `lib/types.ts`.

Code: `lib/app.ts` (sockets, user check), `lib/rooms.ts` (open rooms,
Firestore listeners, eviction, history writes), `lib/room.ts` (one field),
`lib/history.ts`, `lib/inheritance.ts`, `lib/firestoreStore.ts` (every Firestore
read and write).

## Run it locally

Node 20 or newer (`firebase-admin` 13 needs it).

```sh
cd yjsServer
npm install
npm run dev        # builds, then the dev Firebase project, from yjsServer/.env
npm run typecheck  # tsc --noEmit
```

It listens on port 3003, which is what the app uses in development
(`NEXT_PUBLIC_DEV_WS_SERVER=localhost:3003`). `.env` is for laptops only and is
never copied into the image.

## Tests

```sh
npm test
```

They build the server and its tests, start it against an in-memory Firestore and
connect real Yjs clients. They cover editing together, refused connections,
read-only nodes, restarts, changes made elsewhere, per-person history and
inheritance.

## Deploy

```sh
./deploy.sh dev    # websocket-server-dev, dev Firebase project
./deploy.sh prod   # websocket-server, production Firebase project
APP_URL=https://<the app> ./deploy.sh prod   # also reindex search after edits
```

The script stops if `yjsServer/` has uncommitted changes, so what runs is always
a commit. It builds the image in Cloud Build and deploys it in stages: a revision
with no traffic first, checked at its health endpoint, then all traffic, with a
rollback if that check fails.

The service runs one instance because it holds every room in memory (`FIREBASE_PROJECT_ID`
comes from the environment). Session affinity is best effort only: browsers
reconnect and merge, so nothing relies on it.
