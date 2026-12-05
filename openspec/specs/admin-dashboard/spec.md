# admin-dashboard Specification

## Purpose

The web dashboard served by the sync server at `/admin`: how it is built and served, how an administrator signs in, and what each page shows.

## Requirements

### Requirement: Served by the sync server
The server SHALL serve the dashboard at `/admin` on the same port as sync, from files built into the release, without loading scripts, styles or fonts from any other host.

#### Scenario: Server without internet access
- **WHEN** `/admin` is opened on a server that cannot reach the internet
- **THEN** the dashboard loads completely, including its fonts

#### Scenario: Deep link
- **WHEN** the address `/admin/#/users` is opened directly
- **THEN** the Users page is shown after sign-in

### Requirement: Dashboard build
`yarn build:dashboard` SHALL produce `packages/dashboard/dist/index.html` and its bundled assets from `packages/dashboard/src`, using React, MUI and TanStack Query.

#### Scenario: Fresh checkout
- **WHEN** `yarn install` and `yarn build:dashboard` are run on a fresh checkout
- **THEN** `packages/dashboard/dist/index.html` exists and references only files inside `packages/dashboard/dist`

#### Scenario: The server finds the build
- **WHEN** the dashboard has been built and the server is started without a `dashboardDir` option
- **THEN** `/admin/` serves that `index.html`

### Requirement: Sign-in
The dashboard SHALL show a sign-in form until an administrator has signed in, SHALL keep the session only for the browser tab, and SHALL return to the sign-in form when the server answers 401.

#### Scenario: Non-administrator signs in
- **WHEN** a user without the administrator flag signs in to the dashboard
- **THEN** the dashboard shows that the account is not an administrator and does not show any data

#### Scenario: Session expired
- **WHEN** a request is answered with 401 while the dashboard is open
- **THEN** the sign-in form is shown again

#### Scenario: Tab closed
- **WHEN** the dashboard tab is closed and `/admin` is opened in a new tab
- **THEN** the sign-in form is shown

### Requirement: Overview page
The Overview page SHALL show: clients connected out of known devices; changes in the selected range; vaults syncing out of all vaults with total stored size; conflicts in the range; a table of connected clients with machine, platform, user, vault, changes and time connected; changes by user as bars split by machine; and the list of vaults with file count, size and live client count. The range SHALL be selectable as today, 7 days or 30 days, where "today" starts at midnight in the browser's time zone.

#### Scenario: Live update
- **WHEN** a device connects while the Overview page is open
- **THEN** it appears in the connected clients table within ten seconds without a reload

#### Scenario: Range changed
- **WHEN** the administrator switches the range from today to 7 days
- **THEN** the change and conflict figures and the bars show the seven-day totals

#### Scenario: Nothing connected
- **WHEN** no device is connected
- **THEN** the page shows zero clients and an empty-state line instead of an empty table

### Requirement: Users page
The Users page SHALL list all users and let an administrator create a user, reset a password, set or clear the administrator flag and disable or enable a user. A user's detail SHALL show their changes and conflicts per machine and per vault for the selected range, their devices with last-seen time and a control to revoke each device, and their vault memberships.

#### Scenario: Create user
- **WHEN** an administrator submits the create-user form with a valid name and password
- **THEN** the new user appears in the list without a reload

#### Scenario: Server refuses
- **WHEN** the server answers a form submission with an error
- **THEN** the form stays open and shows the reason

#### Scenario: Revoke a device
- **WHEN** an administrator revokes a device from a user's detail and confirms
- **THEN** the device disappears from the list

### Requirement: Vaults page
The Vaults page SHALL list all vaults with file count, size, last change and live client count, and let an administrator add a member with a role, change a member's role and remove a member.

#### Scenario: Add member
- **WHEN** an administrator adds `ines` to `team-wiki` as editor
- **THEN** `ines` appears among the vault's members with the role editor

### Requirement: Clients page
The Clients page SHALL list connected clients and offline devices, with the same columns as the Overview table plus last-seen time for offline devices.

#### Scenario: Offline device
- **WHEN** a known device is not connected
- **THEN** it is listed as offline with the time it was last seen

### Requirement: Visual design
The dashboard SHALL follow the Paper design "Dashboard / Overview": its palette, the Inter Tight, Inter and IBM Plex Mono typefaces, and data shown directly on the page surface with hairline dividers.

#### Scenario: Overview compared with the design
- **WHEN** the Overview page is shown at 1440 by 900 pixels with data
- **THEN** its layout, colours and type match the Paper artboard, apart from the items the design document lists as left out
