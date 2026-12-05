# VaultSync architecture

This document explains how VaultSync works internally: the parts, the data each one keeps, the wire protocol, and the decisions the sync engine makes. The diagrams are Mermaid and render on GitHub and in Obsidian.

## The idea in one paragraph

Every file version is identified by the SHA-256 hash of its content. For each path, the server remembers one current version, the **head**. A device remembers, per path, the last version it agreed on with the server, its **base**. A device may replace a head only by naming the head it started from. Every decision in the system is a comparison of three hashes for one path: **base** (last agreed), **local** (what is on disk now) and **head** (what the server has). Because decisions depend only on content hashes, repeating any step is harmless, and that is what makes retries, reconnects and crashes safe.

## Components

```mermaid
flowchart LR
    subgraph DeviceA["Device (Obsidian)"]
        OA["Obsidian vault API"]
        PA["Plugin<br/>packages/plugin/src/main.ts"]
        EA["SyncEngine<br/>packages/core/src/engine.ts"]
        SA[("sync-state.json")]
        OA <--> PA
        PA <--> EA
        EA <--> SA
    end

    subgraph Server["Server (Node, NestJS)"]
        WS["SyncGateway<br/>WebSocket /ws, changes"]
        HTTP["BlobsController<br/>HTTP /v/:vault/blob/:hash, file contents"]
        ST["StoreService<br/>packages/server/src/storage/store.service.ts"]
        DB[("vaultsync.db<br/>SQLite")]
        BL[("blobs/<br/>one file per hash")]
        WS <--> ST
        ST <--> DB
        HTTP <--> BL
        WS -. "checks blob exists" .-> BL
    end

    subgraph DeviceB["Device (headless folder)"]
        EB["SyncEngine"]
        CB["CLI + file watcher<br/>packages/headless-client/src/main.ts"]
        FB["NodeFS<br/>packages/core/src/nodefs.ts"]
        CB <--> EB
        EB <--> FB
    end

    EA <-- "JSON messages" --> WS
    EA <-- "upload / download" --> HTTP
    EB <-- "JSON messages" --> WS
    EB <-- "upload / download" --> HTTP
```

| Part | File | Responsibility |
| --- | --- | --- |
| Protocol | `packages/core/src/protocol.ts` | Message types, path and name validation. Shared by server and clients. |
| Sync engine | `packages/core/src/engine.ts` | All client-side sync logic. Knows nothing about Obsidian or Node. |
| Merge | `packages/core/src/merge.ts` | Line-based three-way merge for `.md`, `.markdown` and `.txt`. |
| Obsidian plugin | `packages/plugin/src/main.ts` | Adapts the vault API to the engine, forwards file events, settings, status bar. |
| Headless client | `packages/headless-client/src/main.ts`, `packages/core/src/nodefs.ts` | The same engine over a plain folder. Also used by the tests. |
| Server bootstrap | `packages/server/src/main.ts`, `server.ts`, `app.module.ts` | Creates the NestJS application and lists its modules. |
| Sync gateway | `packages/server/src/sync/sync.gateway.ts` | The WebSocket: `hello`, `push`, change fan-out, heartbeat. |
| Rooms | `packages/server/src/sync/rooms.service.ts` | Which devices are connected and which vault each has joined. |
| Blobs controller | `packages/server/src/blobs/blobs.controller.ts` | Blob upload and download over HTTP. |
| Store | `packages/server/src/storage/store.service.ts` | Heads and history in SQLite. |
| Blob files | `packages/server/src/storage/blob.service.ts` | Reading, writing and sweeping the blob files. |
| Accounts | `packages/server/src/accounts/` | Users (`UsersService`, `PasswordService`), signed-in devices and tokens (`DevicesService`), vault members and roles (`MembershipService`), the first-start administrator (`BootstrapService`). |
| Auth | `packages/server/src/auth/` | Sign-in and sign-out (`AuthController`), the sign-in throttle, and the HTTP guards (`BearerGuard`, `AdminGuard`). |
| Vaults API | `packages/server/src/vaults/vaults.controller.ts` | The vaults a user can sync, and creating one. |
| Admin API | `packages/server/src/admin/admin.controller.ts`, `packages/server/src/stats/stats.service.ts` | Clients, statistics, users, devices and members, for administrators. |
| Dashboard | `packages/dashboard/src/` | The web page at `/admin`. A static bundle that talks to the admin API. |
| API client | `packages/core/src/api.ts` | Sign-in and vault list over HTTP, shared by the plugin, the headless client and the tests. |
| Compaction | `packages/server/src/compaction/compaction.service.ts` | Hourly thinning of old versions. |
| Config | `packages/server/src/config/server-config.ts` | Settings and their defaults. |

Each part is a package under `packages/` and refers to the others by package name (`@vaultsync/core/protocol`). The server is compiled before it runs (`yarn build:server`), because NestJS uses decorators. The core is compiled too, to `packages/core/dist`, and every other package uses that output. The plugin is bundled, and the headless client runs, straight from their own TypeScript source. The WebSocket messages keep their own shape (`{t: ...}`) rather than Nest's usual `{event, data}`: `packages/server/src/sync/message-parser.ts` translates, so each gateway handler is named after a message type.

The engine talks to its surroundings through two small interfaces, which is why one engine serves both Obsidian and plain folders:

- `VaultFS`: `list`, `stat`, `read`, `write`, `remove` on vault-relative paths.
- `StateStore`: `load` and `save` of the device's sync state.

## What each side stores

### Server

`vaultsync.db` (SQLite, WAL mode, full fsync):

| Table | Contents |
| --- | --- |
| `vaults` | Per vault: its name, a random `epoch` id created with the vault, and the latest sequence number `seq`. |
| `heads` | Per vault and path: the current `hash` (null means deleted), the `seq` of the change that set it, size, mtime, device. |
| `history` | Accepted changes, in order, each with the user and device that pushed it. Never read by sync; kept so old versions can be recovered. Thinned by compaction (see below). |
| `users` | Name, salted scrypt password hash, administrator flag, disabled flag. Users are disabled, never deleted, so old changes keep their author. |
| `devices` | One row per signed-in device (and per dashboard session): user, device name, platform, the SHA-256 of its token, when it was last connected, and when it was revoked or expires. |
| `vault_members` | Per vault and user: the role (`owner`, `editor` or `reader`). |
| `change_counts` | Changes and conflicts per hour, vault, user and device. Written in the same transaction as the push it counts, and never touched by compaction, so the totals stay true after history is thinned. |

The schema version is kept in SQLite's `user_version`. Upgrades only add tables and nullable columns, so an older release can still open a database that a newer one has written to. Rows in `heads` and `history` from before user accounts have no user.

`blobs/<vault>/<first two hex chars>/<hash>`: one file per distinct content. A blob is written to a temporary file and renamed into place, after the server has verified that the content matches its hash. A blob is kept for as long as a head or a `history` row refers to it.

### Device

One JSON state file (`sync-state.json` in the plugin folder, or `.vaultsync/state.json` for the headless client):

| Field | Meaning |
| --- | --- |
| `epoch` | The id of the server vault this state belongs to. |
| `seq` | Every server change up to this number has been applied locally. |
| `files[path].hash` | The base: the last content this device and the server agreed on for that path. |
| `files[path].mtime`, `size` | The local file's stat at that moment, used to skip re-hashing unchanged files during a scan. |

The state file is a cache, not a source of truth. If it is lost or stale, the device still converges correctly; it only does more comparing and may produce a conflict copy where a clean merge would otherwise have been possible.

## Wire protocol

A device authenticates with its own token, obtained by signing in (see "Accounts, tokens and roles" below): sent in the first WebSocket message, and as a `Bearer` header on HTTP requests.

| Direction | Message | Purpose |
| --- | --- | --- |
| client → server | `hello {token, vault, device, epoch, since}` | Join a vault and ask for changes after `since`. The server takes the device's name from the token and ignores `device`. |
| server → client | `welcome {epoch, seq, changes[], role}` | The heads changed since `since` (all heads if the epoch does not match), and the user's role in the vault. |
| client → server | `push {id, path, parent, hash, size, mtime, data?}` | "Replace `parent` with `hash` at `path`." A null hash is a delete. Files up to 64 KB carry their content in `data` (base64). |
| server → client | `ack {id, seq}` | The push was accepted (or was already in place). |
| server → client | `reject {id, reason, head}` | `conflict` (the head is not `parent`), `missing-blob`, `bad-request` or `read-only` (the user is a reader). |
| server → client | `error {message}` | `invalid token`, or `no access to vault` (the same answer for a vault that does not exist and one the user is not a member of). The connection is closed. |
| server → all in vault | `change {change}` | An accepted change, sent in `seq` order to every connected device including the sender. If the push carried `data`, the other devices receive it too. |
| both | `ping` / `pong` | Application-level keepalive. |

Blob endpoints: `HEAD`, `GET` and `PUT` on `/v/<vault>/blob/<hash>`. They are used for files over 64 KB, for catching up after being offline, and for fetching merge bases.

## Flow: connecting and catching up

The same flow runs on first start, on every reconnect, and after a crash. There is no separate "initial sync" or "rebuild" mode.

```mermaid
sequenceDiagram
    participant D as Device
    participant S as Server

    D->>S: hello (token, vault, epoch, since = state.seq)
    S->>S: resolve token to user and device, check membership
    alt epoch matches and since is not ahead of the server
        S-->>D: welcome (heads with seq > since)
    else unknown or different epoch
        S-->>D: welcome (all heads)
        D->>D: forget all bases (state.files = {})
    end
    loop each head in the welcome, in seq order
        D->>D: applyRemote(head)
        D->>D: state.seq = head.seq
    end
    D->>D: scan the vault, push every path whose content differs from its base
    D->>D: status = idle, save state
    Note over D,S: From here on, changes flow live in both directions
```

Forgetting the bases on an epoch mismatch matters: with no base, every local file looks like a new file rather than "a file the server deleted", so pointing a device at a wiped or different server can never delete local files.

## Flow: a local edit reaching another device

```mermaid
sequenceDiagram
    participant O as Obsidian (device A)
    participant A as Engine A
    participant S as Server
    participant B as Engine B

    O->>A: keystroke in note.md (editor-change event)
    A->>A: wait up to 150 ms, then hash the editor's text
    A->>S: push (path, parent = base, hash, data)
    S->>S: verify data against hash, store it as a blob
    S->>S: head == parent, so store new head with seq n
    S-->>A: change (seq n)
    S-->>B: change (seq n, data)
    S-->>A: ack
    A->>A: base = hash
    A->>A: change seq n is already the base, only advance state.seq
    B->>B: applyRemote: local == base, so take the server version
    B->>B: verify data against hash, update note.md, base = hash, state.seq = n
```

This is one message in each direction, so the delay between devices is the 150 ms wait plus network time. Three things make that possible:

- **Keystrokes, not saves.** Obsidian writes a note to disk about two seconds after a keystroke. The plugin does not wait for that: it listens to `editor-change` and treats the editor's unsaved text as the file's current content.
- **Throttle, not debounce.** The 150 ms timer starts with the first change and is not restarted by later ones, so continuous typing produces a push every 150 ms instead of nothing until the typing stops.
- **Content inside the message.** Files up to 64 KB travel in the `push` and `change` messages. Larger files use the blob endpoints: the sender does `HEAD` and `PUT` before the push, and receivers `GET` after the change.

Two details keep this loop-free. When B updates the note, Obsidian fires change events on B; B's engine hashes the file, finds it equal to the base, and does nothing. And the sender receives its own change like everyone else, which is what advances its `seq` in order.

## Decision: applying a server head (`applyRemote`)

This is the core of the engine. It runs for every head in a `welcome`, for every live `change`, and after a rejected push.

```mermaid
flowchart TD
    Start(["Server head for a path"]) --> Known{"head == base?"}
    Known -- yes --> Done1(["Nothing to do"])
    Known -- no --> ReadLocal["Read and hash the local file"]
    ReadLocal --> Same{"local == head?"}
    Same -- yes --> Adopt(["Both sides already agree:<br/>set base = head"])
    Same -- no --> Untouched{"local == base?"}
    Untouched -- yes --> Take(["Unchanged here: write or delete<br/>to match the server"])
    Untouched -- no --> RemoteDel{"head is a delete?"}
    RemoteDel -- yes --> KeepLocal(["Edit beats delete:<br/>keep local file, push it as new"])
    RemoteDel -- no --> LocalDel{"local file is gone?"}
    LocalDel -- yes --> Restore(["Edit beats delete:<br/>restore the server version"])
    LocalDel -- no --> Text{"text file and<br/>all three versions decode?"}
    Text -- yes --> Merge{"three-way merge<br/>without overlap?"}
    Merge -- yes --> Merged(["Write merged text,<br/>base = head, push the merge"])
    Merge -- no --> Conflict
    Text -- no --> Conflict(["Write local version to a conflict copy,<br/>write server version in place,<br/>push the conflict copy"])
```

The merge base is downloaded from the server by its hash, so the device does not need to keep old file contents itself. If compaction has already removed that version, the merge is treated as overlapping and ends in a conflict copy.

## Decision: pushing a local path (`pushLocal`)

```mermaid
flowchart TD
    Start(["A path may have changed locally"]) --> Hash["Read and hash the file<br/>(missing file = null)"]
    Hash --> Changed{"local == base?"}
    Changed -- yes --> Noop(["Nothing to push"])
    Changed -- no --> Upload["Over 64 KB: upload the blob if the server lacks it<br/>Otherwise: attach the content to the push"]
    Upload --> Push["push (parent = base, hash = local)"]
    Push --> Reply{"Server reply"}
    Reply -- ack --> SetBase(["base = local"])
    Reply -- "reject: conflict" --> Apply(["applyRemote(server head),<br/>which merges and pushes again<br/>(at most 5 rounds)"])
    Reply -- "other reject, timeout, offline" --> Fail(["Job fails: connection is dropped<br/>and the reconnect scan retries"])
```

## Decision: accepting a push (server)

The whole check runs inside one SQLite transaction, so two devices pushing the same path at the same moment are decided one after the other.

```mermaid
flowchart TD
    Start(["push (path, parent, hash)"]) --> Valid{"Fields valid, and attached<br/>content matches or blob present?"}
    Valid -- no --> Bad(["reject: bad-request or missing-blob"])
    Valid -- yes --> Same{"head == hash?"}
    Same -- yes --> Idem(["ack with the existing seq,<br/>no new change"])
    Same -- no --> Parent{"head == parent?"}
    Parent -- no --> Rej(["reject: conflict, with the current head"])
    Parent -- yes --> Accept["seq = seq + 1<br/>update head, append to history"]
    Accept --> Fan(["Send change to every device in the vault,<br/>then ack to the sender"])
```

The "head == hash" branch makes pushes idempotent: if an ack is lost and the device pushes the same content again, it simply succeeds.

## Compaction

Typing produces a new version of a note several times a second, each a full copy of its text. To keep the data directory from growing without bound, the server compacts once an hour (`CompactionService` in `packages/server/src/compaction/compaction.service.ts`):

1. History rows older than one hour are removed if a newer version of the same path replaced them within five minutes. Versions that stayed current for five minutes or more, and the latest version of every path, are always kept.
2. Blobs that no head and no remaining history row refers to are deleted, unless they were written within the last hour (they may belong to an upload whose push has not arrived yet).

The effect: every keystroke-level version is available for an hour, and after that the history holds the versions a note rested at.

## Ordering and failure handling

**One job at a time.** The engine runs all sync work through a single queue: applying a welcome, applying a live change, pushing a path, scanning the vault. Nothing in the engine runs concurrently with anything else, so there are no interleavings to reason about. Acks and rejects are the one exception: they bypass the queue to resolve the push that is waiting for them inside it.

**Any failure means reconnect.** If a job fails (a download error, a write error, a push timeout), the engine drops the connection and reconnects with exponential backoff from 1 to 30 seconds. Because `state.seq` only advances after a change has been fully applied, the next `welcome` replays exactly what was not finished.

```mermaid
stateDiagram-v2
    [*] --> stopped
    stopped --> connecting: start
    connecting --> syncing: welcome received
    syncing --> idle: catch-up and scan finished
    idle --> offline: connection lost or a job failed
    syncing --> offline: connection lost or a job failed
    connecting --> offline: cannot reach server
    offline --> connecting: backoff timer
    connecting --> error: token refused or no access to vault
    syncing --> error: mass delete not confirmed
    idle --> stopped: stop
    offline --> stopped: stop
    error --> stopped: stop
```

**Keepalive.** The device sends `ping` every 20 seconds and drops the connection if nothing at all arrived between two pings. The check counts messages rather than elapsed time, so a slowed-down timer cannot make a healthy connection look dead. The server pings at the WebSocket level every 30 seconds and terminates sockets that do not answer.

**Offline edits.** While offline, file events are ignored on purpose. The scan after the next `welcome` finds every difference, so there is no queue of pending operations to persist or to lose.

**Background windows.** Chromium slows timers in hidden, covered or minimised windows to once a second, and after five minutes to once a minute. Incoming messages are not affected, but the engine's own timers are: the push delay, the keepalive and the reconnect delay. The plugin therefore gives the engine timers that also run in a worker (`BackgroundTimers`), which are exempt; each timer is set in the page as well, and whichever side answers first runs it, so a worker that fails to start (as can happen silently in a mobile WebView) costs only the background pace and never the sync itself, and on desktop also asks Electron to stop throttling the window. It reconnects immediately on `online`, `focus` and `visibilitychange` events. All of this is controlled by the "Keep syncing in the background" setting. On phones and tablets the operating system suspends background apps entirely; there, sync resumes with the normal catch-up when the app returns.

## Accounts, tokens and roles

```mermaid
sequenceDiagram
    participant D as Device
    participant S as Server
    D->>S: POST /api/auth/login (username, password, device name)
    S->>S: verify scrypt hash, issue 32 random bytes, store their SHA-256
    S-->>D: token
    D->>S: GET /api/vaults (Bearer token)
    S-->>D: the user's vaults with role, size, last change
    D->>S: WebSocket hello (token, vault)
    S-->>D: welcome (..., role)
```

- **Passwords** are stored as `scrypt$N$r$p$salt$hash`. The parameters travel with the hash, so they can be raised later. A sign-in for an unknown user costs the same time and gets the same answer as a wrong password, and ten failures for one name within fifteen minutes block that name for the rest of the window (kept in memory).
- **Tokens** are opaque random strings. Only their hash is stored, so a copy of the database yields nothing that can be presented. A device that signs in again under the same name keeps its row and gets a new token; the old one stops working. A dashboard session is a token of kind `web` that expires after twelve hours.
- **The device name is the token's.** Whatever `hello` claims in `device` is ignored, so a device cannot attribute its changes to another.
- **Roles are enforced on the server.** A reader's push is answered with `reject read-only` before any content is stored, and a reader's blob upload with 403. The role is looked up on every push, so a change of role applies to connections that are already open. The engine cooperates: told `reader` in `welcome`, it sends nothing, and leaves local edits exactly as they are; if the server later changes a file the reader edited, the normal merge or conflict-copy path keeps both.
- **Vaults are created explicitly** (`POST /api/vaults`, the caller becomes owner). `hello` never creates one.
- **Revocation is immediate.** Revoking a device, disabling a user or removing a member closes the affected connections at once.
- **The first administrator** is created on the first start from `VAULTSYNC_ADMIN_PASSWORD`, and becomes owner of every vault that has no members. That is how vaults from before user accounts stay reachable after the upgrade.

The dashboard at `/admin` is a static bundle served by the same process, with a Content-Security-Policy that allows nothing from other hosts. It signs in like a device, keeps its token for the browser tab only, and polls the admin API every five seconds for the live views.

## The web editor and the remote vault client

The web editor at `/app` is a client like the plugin, with one difference that shapes everything: it has no folder. `SyncEngine` keeps a vault on disk and reconciles it with the server; a browser tab on a borrowed computer should keep nothing. So the editor works through a second client in the shared core, `RemoteVault` (`packages/core/src/remote-vault.ts`):

| | `SyncEngine` | `RemoteVault` |
| --- | --- | --- |
| Keeps files | yes, the vault folder | no |
| Keeps state between runs | sequence number and bases | nothing |
| On connecting | `hello` with its epoch and sequence number, then a scan of the folder | `hello` with `since: 0`: every head, which is the file list |
| Pushes | whatever the scan or a file event finds changed | only what the caller asks for, naming the version the caller saw |
| Deletions | inferred from missing files (hence the mass-delete pause) | only an explicit delete of a version that was seen |
| On `reject: conflict` | merge with the folder's file, or a conflict copy | merge with the caller's content, or a conflict copy |

It uses the same messages, the same blob endpoints, the same three-way merge (`mergeText`) and the same conflict-copy names, so the server cannot tell the two apart, and no rule of the protocol changed. Because it never scans, it cannot mistake "not downloaded" for "deleted": the safety rules that guard the engine's scan have nothing to guard here.

A write goes `push(parent = the version I read)`. When another device got there first, the server answers with the current head; the client fetches it and the base, merges, and pushes on top of the new head, up to five rounds, then falls back to a conflict copy that holds the caller's content. A file deleted meanwhile is created again (an edit beats a delete); a delete of a file changed meanwhile is refused. For a file whose lines cannot be combined one by one (a drawing stored as Markdown) the caller asks for no merge, and both versions are kept.

The server tells every device in a vault about a change, the sender included, and does so before the `ack`. The client recognises its own pushes on their way back and does not report them as somebody else's.

Around that client the editor (`packages/web`, Next.js, exported as static files and served by the same process) adds: a session of kind `editor` kept in the tab's `sessionStorage`; a saver that writes 150 ms after the first unsaved change and then every 150 ms while typing goes on, one write at a time (the engine's own pace); taking over a remote change by replacing only the span that differs, so the cursor stays; and two endpoints of its own, `GET /api/vaults/:vault/search` (a scan of the vault's current text files, nothing stored) and `GET /api/vaults/:vault/clients`. It is served with a Content-Security-Policy of its own origin only, which is why it is built with the Pages Router and webpack: that combination emits no inline script.

## Hosted Obsidian (optional)

Obsidian in the browser is a deployment option, not part of sync. With the `hosted` Compose profile, a reverse proxy and one Obsidian container ("workspace") per chosen user run beside the server. Nothing in the wire protocol knows about it: the plugin inside a workspace is an ordinary device.

```mermaid
flowchart LR
    B["Browser"]
    D["Devices<br/>(plugin, headless client)"]

    subgraph Host["Docker host, profile: hosted"]
        P["proxy (Caddy)<br/>ports 80, 443"]
        V["vaultsync<br/>:8787"]
        subgraph NM["network ws-mira"]
            WM["workspace-mira<br/>Obsidian + plugin, :3000"]
        end
        subgraph NT["network ws-tomas"]
            WT["workspace-tomas<br/>Obsidian + plugin, :3000"]
        end
    end

    D -- "sync host: /ws, /v, /api, /admin" --> P
    B -- "workspace host" --> P
    P -- "sync host, and /_vaultsync/* of the workspace host" --> V
    P -. "1. GET /api/workspace/verify<br/>(the visitor's cookie)" .-> V
    V -. "2. 200, X-Workspace-Upstream: workspace-mira" .-> P
    P -- "3. the request, to that container" --> WM
    P --> WT
    WM -- "sync, as device of mira" --> V
    WT -- "sync, as device of tomas" --> V
```

- **The proxy never names a user.** For every request on the workspace host it first asks the server (`forward_auth`). The server reads the session cookie and answers with the name of that user's container, which the proxy then uses as the upstream. A header of that name sent by the visitor is deleted before the question is asked. Without a session the answer is a redirect to the sign-in page for a page load and 401 for anything else, and the request goes no further.
- **The session** is a row in `devices` of kind `workspace`, valid for seven days, created by `POST /_vaultsync/session` with the same credential check and throttle as device sign-in. It travels as a cookie (`HttpOnly`, `Secure`, `SameSite=Strict`, host-only) because the streamed desktop's page, asset and WebSocket requests cannot carry a bearer header. `DevicesService.resolve`, which the API, the blob endpoints and `/ws` use, does not accept this kind; only `resolveWorkspace` does, and only the verification and sign-out endpoints call it. As a second check, a request that names another site as its `Origin` is refused.
- **One network per workspace** (`ws-<user>`), joined by that workspace, the proxy and the server. Docker neither resolves names nor routes between these networks, so a workspace cannot open another's desktop, which listens without any authentication of its own. Workspaces publish no host port.
- **The list of workspaces is static.** `scripts/workspaces.mjs` writes `compose.workspaces.yaml` from the complete list of user names. The server does not start containers and has no access to Docker.
- **Off means absent.** Without `VAULTSYNC_WORKSPACE_ORIGIN` the server does not register `WorkspaceModule`, and its paths answer 404 like any unknown path. Without the Compose profile, only the server's container exists.

## Safety rules

| Rule | Where | Why |
| --- | --- | --- |
| Paths are validated on both sides: no `..`, no leading `/`, no backslashes | `validPath`, `NodeFS.abs` | A server or peer can never write outside the vault. |
| Downloads are verified against their hash before being written | `SyncEngine.download` | Corrupted or wrong content never reaches the vault. |
| Uploads are verified against their hash before being stored | blob `PUT` handler | The blob store cannot hold content under the wrong name. |
| Sync pauses if 20 or more files, and more than half of the synced files, are missing locally | `scanLocal` | An unmounted or half-loaded vault must not delete everything everywhere. |
| An epoch mismatch clears all bases | `welcome` handler | A wiped or replaced server must not cause local deletions. |
| An edit beats a concurrent delete, in both directions | `applyRemote` | Deleting is the less recoverable choice. |
| Unmergeable versions are both kept | `applyRemote` | No content is ever discarded by a conflict. |
| A read-only vault never deletes, overwrites or reverts a local edit | `pushLocal`, `scanLocal` | Being unable to send a change is no reason to lose it. |
| An unknown or revoked token stops the engine instead of retrying | `error` handler | A client from before user accounts fails closed, with its files and state untouched. |
| Remote deletes go to Obsidian's trash | `ObsidianFS.remove` | A wrong delete stays recoverable on the device. |
| The plugin starts syncing only after the workspace layout is ready | `onload` | Before that, Obsidian's file list is incomplete. |

## Obsidian specifics

- The plugin reads and writes through `app.vault` (`readBinary`, `modifyBinary`, `createBinary`), not the raw file system, so Obsidian's file tree and caches see every synced change immediately.
- **Unsaved text.** On every `editor-change` the plugin records the editor's text for that path. Until Obsidian saves the note (a `modify` event clears the record) or ten seconds pass, `ObsidianFS.read` returns that text instead of the file on disk. To the engine, the note simply has the content the user sees.
- **Notes open in an editor.** When a synced change arrives for a note that is open in source or live-preview mode, `ObsidianFS.write` changes the editor's text instead of the file: it replaces only the part between the common beginning and common end of the old and new text, so the cursor and scroll position stay where they are, then asks the view to save. Writing the file underneath an editor that holds unsaved text would race with its autosave. Notes in reading mode, files containing carriage returns, and non-text files are written through the vault API.
- `create`, `modify` and `delete` events call `engine.notifyLocal(path)`. A file rename notifies both the old and the new path, which the engine treats as a delete plus a create; the content is not uploaded again because its blob already exists. A folder rename triggers a full scan.
- Dot-folders, including `.obsidian`, are skipped by `defaultIgnore`, and Obsidian's file list does not include them anyway.

## Tests

`packages/e2e/test/sync.test.ts` starts a real server on a free port and runs several engines over temporary folders. It covers live propagation, binary files, late joiners, offline merges, conflict copies, delete-versus-edit, a wiped server, the mass-delete pause and token refusal. It also measures the device-to-device delay with default settings and checks that updates keep arriving during continuous typing, and that compaction leaves the vault usable. The blob endpoints are exercised directly over HTTP as well: upload, hash verification, download, the size limit, token refusal and the CORS preflight. The tests import the compiled server from `dist/`, which `yarn test` builds first. `packages/e2e/test/accounts.test.ts` covers accounts the same way: the first-start administrator, sign-in and its throttle, token replacement, revocation and expiry, explicit vaults, roles on the WebSocket and on blobs, attribution, counters and their survival of compaction, the admin API, and an upgrade of a hand-built 0.1 data directory. `packages/e2e/test/remote-vault.test.ts` runs the remote vault client beside engine devices, and `packages/e2e/test/editor-api.test.ts` covers the editor's sessions, search and the clients endpoint; the editor's plain functions (the drawing file format, names, the tree, link targets) are tested in `packages/web/test`, and its screens were checked by hand in a browser. `packages/e2e/test/workspace.test.ts` covers the hosted-Obsidian endpoints with the requests a proxy and a browser would send, and `packages/e2e/test/hosted.test.ts` the generator and the Compose and Caddy files; neither starts a container, and the setup as a whole was tried by hand (see the `add-hosted-workspaces` change). `packages/e2e/test/helpers.ts` holds the shared harness.

The Obsidian adapter (`ObsidianFS`), including the editor handling described above, is not covered by automated tests.
