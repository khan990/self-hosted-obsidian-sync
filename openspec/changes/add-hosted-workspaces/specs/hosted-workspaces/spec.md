## ADDED Requirements

### Requirement: Off by default
The Compose setup SHALL start only the VaultSync server when the `hosted` profile is not enabled, and SHALL NOT pull or start the proxy image or any Obsidian image in that case.

#### Scenario: Default installation
- **WHEN** `docker compose up -d` is run with no profile set
- **THEN** exactly one container runs, the VaultSync server, and sync and the admin dashboard work on its published port

#### Scenario: Turning the feature off again
- **WHEN** the `hosted` profile is removed from the environment, `docker compose --profile hosted down --remove-orphans` is run and then `docker compose up -d`
- **THEN** the proxy and all workspaces are removed, the VaultSync server is running again, and no volume is deleted

### Requirement: Hosted profile
With the `hosted` profile enabled, the Compose setup SHALL run a reverse proxy that serves the sync origin and the workspace origin over HTTPS with automatically obtained certificates, and one Obsidian workspace container for each user in the generated workspace list.

#### Scenario: Profile enabled with two users
- **WHEN** the profile is enabled, the workspace list holds `mira` and `tomas`, and `docker compose up -d` is run
- **THEN** the VaultSync server, the proxy, `workspace-mira` and `workspace-tomas` are running

#### Scenario: Sync through the proxy
- **WHEN** a device connects to `https://<sync host>` with the profile enabled
- **THEN** it syncs as it does against the server's own port, including the WebSocket

### Requirement: One workspace per user with its own storage
Each workspace SHALL be a separate container named `workspace-<username>` with a named volume of its own mounted as the container's home directory, so that vault files and Obsidian settings survive restarts and image upgrades.

#### Scenario: Workspace restart
- **WHEN** a workspace container is recreated
- **THEN** the user's vault and Obsidian settings are as they left them

#### Scenario: Removing a user from the list
- **WHEN** a user is dropped from the workspace list and the setup is applied
- **THEN** that user's container is removed and their volume still exists

### Requirement: Workspaces are isolated from each other
A workspace SHALL be attached only to a network of its own that it shares with the proxy and the VaultSync server, SHALL publish no port on the host, and SHALL NOT be reachable from any other workspace.

#### Scenario: One workspace tries to open another
- **WHEN** a process inside `workspace-mira` connects to `workspace-tomas` on port 3000
- **THEN** the name does not resolve or the connection fails

#### Scenario: Direct access from outside
- **WHEN** a client outside the host connects to any port other than the proxy's 80 and 443 and the sync server's published port
- **THEN** no workspace answers

### Requirement: Workspaces are contained
A workspace container SHALL run without privileged mode, without added capabilities, with `no-new-privileges`, without host devices, without the Docker socket and without host bind mounts, and SHALL have a memory limit and a process-count limit.

#### Scenario: Memory limit
- **WHEN** a workspace exceeds its configured memory limit
- **THEN** that container is stopped by the runtime and no other container is affected

#### Scenario: No root through sudo
- **WHEN** the user runs `sudo` in the workspace's terminal
- **THEN** it is refused

#### Scenario: No route to the host's Docker
- **WHEN** a process inside a workspace looks for `/var/run/docker.sock`
- **THEN** it does not exist

### Requirement: Workspace list generator
The project SHALL provide a command that takes the complete list of workspace user names and writes the per-user Compose file: one service, one volume and one network per user, with each network also attached to the proxy and the VaultSync server. The command SHALL refuse a name that is not a valid VaultSync user name, SHALL produce the same file for the same list, and SHALL never delete a volume.

#### Scenario: Generating for two users
- **WHEN** `yarn hosted:users mira tomas` is run
- **THEN** `compose.workspaces.yaml` defines `workspace-mira` and `workspace-tomas` with their volumes and networks, and running the command again changes nothing

#### Scenario: Invalid name
- **WHEN** the command is given the name `Mira Smith`
- **THEN** it writes nothing and exits with an error naming the invalid entry

#### Scenario: Empty list
- **WHEN** the command is run with no names
- **THEN** it writes a file with no workspaces, so that the hosted profile runs only the proxy

### Requirement: Pinned images
The Compose setup SHALL take the Obsidian image reference and the proxy image reference from configuration with a specific version as the documented default, not a floating `latest` tag.

#### Scenario: Reproducible start
- **WHEN** the setup is started twice a month apart without changing the configuration
- **THEN** the same image versions run both times

### Requirement: Documented cost and limits
The README SHALL explain how to enable and disable the profile, the measured memory use of one idle workspace, that a workspace user can run any program inside their own container, and that workspaces are for users the administrator trusts.

#### Scenario: Reading before enabling
- **WHEN** a self-hoster reads the "Obsidian in the browser (optional)" section
- **THEN** they find the commands to enable and disable it, the memory figure per workspace, and the security notes
