## ADDED Requirements

### Requirement: Sign-in page on the workspace origin
When a workspace origin is configured, the server SHALL serve a sign-in page at `/_vaultsync/login` that asks for a VaultSync username and password and loads no resource from any other origin.

#### Scenario: Visitor without a session
- **WHEN** a browser without a session opens the workspace origin
- **THEN** it is redirected to `/_vaultsync/login`

#### Scenario: No external resources
- **WHEN** the sign-in page is loaded
- **THEN** its `Content-Security-Policy` allows no external script, style, font or image source

### Requirement: Workspace session
`POST /_vaultsync/session` with `{username, password}` SHALL apply the same credential check and sign-in throttling as device sign-in and, on success, SHALL set a session cookie that is `HttpOnly`, `Secure`, `SameSite=Strict` and host-only. The session SHALL stop being accepted 7 days after it was issued, when the user signs out, or when the user is disabled. A workspace session SHALL NOT be listed as a device or as a connected client.

#### Scenario: Correct credentials
- **WHEN** an enabled user posts the right username and password
- **THEN** the server answers 204 and sets the session cookie

#### Scenario: Wrong password
- **WHEN** a wrong password is posted
- **THEN** the server answers 401, sets no cookie, and the attempt counts towards the sign-in throttle for that username

#### Scenario: User disabled while signed in
- **WHEN** an administrator disables a user who has a workspace session
- **THEN** that user's next request to the workspace origin is redirected to the sign-in page

#### Scenario: Session older than 7 days
- **WHEN** a session cookie issued 8 days ago is presented
- **THEN** it is not accepted

### Requirement: Verification endpoint for the proxy
`GET /api/workspace/verify` SHALL answer 200 with the header `X-Workspace-Upstream: workspace-<username>` when the request carries a valid session cookie. Without a valid session it SHALL answer 302 to `/_vaultsync/login` when the original request was a page navigation, and 401 otherwise. It SHALL answer 401 when the original request carries an `Origin` header that differs from the configured workspace origin.

#### Scenario: Valid session
- **WHEN** the proxy forwards a request with mira's session cookie
- **THEN** the endpoint answers 200 with `X-Workspace-Upstream: workspace-mira`

#### Scenario: WebSocket handshake from another site
- **WHEN** a WebSocket handshake arrives with `Origin: https://evil.example`
- **THEN** the endpoint answers 401

#### Scenario: Background request without a session
- **WHEN** a non-navigation request arrives without a session cookie
- **THEN** the endpoint answers 401 and does not redirect

### Requirement: A user reaches only their own workspace
The proxy SHALL route every request on the workspace origin to the upstream named by the verification response, SHALL discard any `X-Workspace-Upstream` header sent by the client, and SHALL offer no address by which a signed-in user can select another user's workspace.

#### Scenario: Two users, one address
- **WHEN** mira and tomas each open the workspace origin in their own browsers
- **THEN** mira sees the desktop of `workspace-mira` and tomas that of `workspace-tomas`

#### Scenario: Forged upstream header
- **WHEN** mira's browser sends `X-Workspace-Upstream: workspace-tomas`
- **THEN** her request is still routed to `workspace-mira`

#### Scenario: No workspace for this account
- **WHEN** a signed-in user without a workspace container opens the workspace origin
- **THEN** they see a page saying no workspace is set up for their account, with a way to sign out

### Requirement: The session cookie grants nothing else
Endpoints under `/api` other than the verification endpoint SHALL ignore the session cookie and keep requiring a bearer token, and the blob endpoints and the WebSocket at `/ws` SHALL ignore it as well.

#### Scenario: Cookie on the admin API
- **WHEN** a request to `/api/admin/users` carries a valid workspace session cookie of an administrator and no bearer header
- **THEN** the server answers 401

### Requirement: Sign-out
`POST /_vaultsync/session/logout` SHALL revoke the session, clear the cookie and answer 204, and SHALL refuse a request whose `Origin` header differs from the configured workspace origin.

#### Scenario: Signing out
- **WHEN** a signed-in user posts to the sign-out endpoint from the workspace origin
- **THEN** the cookie is cleared and the old cookie value is no longer accepted

#### Scenario: Cross-site sign-out attempt
- **WHEN** the sign-out endpoint is posted to with `Origin: https://evil.example`
- **THEN** the server answers 403 and the session stays valid
