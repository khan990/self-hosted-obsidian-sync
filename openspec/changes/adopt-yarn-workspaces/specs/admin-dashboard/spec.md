## MODIFIED Requirements

### Requirement: Dashboard build
`yarn build:dashboard` SHALL produce `packages/dashboard/dist/index.html` and its bundled assets from `packages/dashboard/src`, using React, MUI and TanStack Query.

#### Scenario: Fresh checkout
- **WHEN** `yarn install` and `yarn build:dashboard` are run on a fresh checkout
- **THEN** `packages/dashboard/dist/index.html` exists and references only files inside `packages/dashboard/dist`

#### Scenario: The server finds the build
- **WHEN** the dashboard has been built and the server is started without a `dashboardDir` option
- **THEN** `/admin/` serves that `index.html`
