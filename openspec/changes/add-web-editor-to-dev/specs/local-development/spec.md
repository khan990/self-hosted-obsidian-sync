## ADDED Requirements

### Requirement: The web editor in development
`yarn dev` and `yarn dev:all` SHALL also start the web editor's development server, which shows a change to the editor's source in the browser without a rebuild or a restart. The editor it serves SHALL talk to the server started by the same command, on the port that server listens on. It SHALL listen on port 3100 unless `VAULTSYNC_DEV_WEB_PORT` names another. `yarn dev:web` SHALL start the editor's development server alone.

#### Scenario: Fresh checkout
- **WHEN** `yarn dev` is run on a fresh checkout with a `.env` that sets the administrator password
- **THEN** the editor opens at `http://localhost:3100/app/` and signing in there works, without any other command having been run

#### Scenario: Edit in the editor
- **WHEN** a source file of the web editor is changed while `yarn dev` is running
- **THEN** the open page shows the change, and the server is not restarted

#### Scenario: Server on another port
- **WHEN** `yarn dev` is run with `PORT=9000`
- **THEN** the editor it serves signs in to and syncs with the server on port 9000

#### Scenario: Port in use
- **WHEN** port 3100 is already taken when a development command starts the editor
- **THEN** the command says so, naming the port, and ends with a non-zero status

#### Scenario: Another port for the editor
- **WHEN** `yarn dev` is run with `VAULTSYNC_DEV_WEB_PORT=3200`
- **THEN** the editor opens at `http://localhost:3200/app/`

### Requirement: The editor's development server answers at its root
The web editor's development server SHALL redirect its root address to `/app/`. The built editor is not affected.

#### Scenario: Opening the root address
- **WHEN** a browser opens `http://localhost:3100/` while the editor's development server is running
- **THEN** it is taken to `http://localhost:3100/app/`

### Requirement: The command says where to look
Once its parts are up, `yarn dev` SHALL print the addresses of the dashboard and of the web editor.

#### Scenario: After starting
- **WHEN** the server and the editor's development server have started
- **THEN** the output names `http://localhost:<port>/admin/` and `http://localhost:3100/app/`
