<h1 align="center">
  <img src="https://raw.githubusercontent.com/context2/contextgw/main/docs/img/logo-light.svg?v=3#gh-light-mode-only" width="40" height="40" align="absmiddle" alt="">
  <img src="https://raw.githubusercontent.com/context2/contextgw/main/docs/img/logo-dark.svg?v=3#gh-dark-mode-only" width="40" height="40" align="absmiddle" alt="">
  Context Gateway Control
</h1>

<p align="center">The control plane for managed Context Gateway deployments: tenants, plans, models, plugins and billing, from one console.</p>

## Run

```bash
docker run -d --name contextgw-cp -p 8200:8200 \
  -e CP_DSN='postgresql://contextgw_cp:***@pg.example.com:5432/contextgw_cp' \
  -e CP_OIDC_ISSUER=https://thunderid.example.com \
  -e CP_OIDC_CLIENT_ID=control -e CP_OIDC_CLIENT_SECRET=*** \
  -e CP_SESSION_SECRET=$(openssl rand -hex 32) \
  -e CP_BASE_URL=https://control.example.com \
  ghcr.io/context2/saas/contextgw-cp:latest
```

Open `http://localhost:8200` and sign in with your identity provider. An operator in the group `cp-admin` can change things; one in
`cp-viewer` can only look.

Locally, without sign-in or a database:

```bash
(cd console && pnpm install && pnpm build)   # the console, into src/cp/static
pip install -e ".[dev]"
CP_AUTH=off python -m cp.app                  # http://127.0.0.1:8200, state in data/cp.json
pytest && ruff check .
```

In a cluster it is one service of the [SaaS chart](https://github.com/context2/contextgw-deployment-pipeline).

## What it does

- **Gateways.** Register a gateway, connect it (turns managed mode on), watch its health and version.
- **Tenants and organizations.** Create customers and the organizations under them; change plan, limits and status; mint a first admin token; delete.
- **Plans and models.** Edit a plan's price, limits and features, and roll an embedder or reranker out to an organization, a tenant, a plan, a gateway or everything. Customers never see the models.
- **Plugins.** Each gateway's own module list, installed, updated and removed from here only.
- **Accounts.** The people in ThunderID, tied to the tenant or organization whose handle is their unit.
- **Usage and billing.** A poller keeps each gateway's daily counts, and a tenant's page shows its invoice; with Stripe set, invoices are made once per tenant and month.
- **Sign-up.** An optional page that makes a Basic tenant and its first token.
- **Audit.** Every change names the operator who made it.

## Configuration

| Variable | Meaning |
|---|---|
| `CP_OIDC_ISSUER`, `CP_OIDC_CLIENT_ID`, `CP_OIDC_CLIENT_SECRET` | The OpenID Connect provider operators sign in with (code flow with PKCE) |
| `CP_SESSION_SECRET` | 32 or more characters; signs the session cookie |
| `CP_BASE_URL` | The console's public address; the callback is `/auth/callback` |
| `CP_ADMIN_GROUP`, `CP_VIEWER_GROUP` | The group or role claims that make an operator an admin or a viewer (`cp-admin`, `cp-viewer`) |
| `CP_AUTH=off` | Turns sign-in off, for local development only |
| `CP_DSN` | PostgreSQL address; unset keeps one JSON file at `CP_DATA` (default `data/cp.json`) |
| `CP_SECRET_KEY` | A Fernet key that encrypts the gateways' secrets at rest |
| `CP_ISSUER` | The `iss` of the tokens signed for gateways; a gateway's `control.issuer` must match it (default `control.cxt2.xyz`) |
| `CP_POLL_SECONDS` | Seconds between usage and health pulls (default 60) |
| `CP_SIGNUP_GATEWAY` | A registered gateway id; setting it opens `/signup` |
| `CP_STRIPE_KEY` | A Stripe secret key; turns invoice creation on |
| `CP_IDP_URL`, `CP_IDP_CLIENT_ID`, `CP_IDP_CLIENT_SECRET` | ThunderID, for the accounts: a client with the `system` scope |
| `CP_HOST`, `CP_PORT` | Where it listens (default `127.0.0.1:8200`) |

The state is one document, so run a single replica.

## Docs

[contextgw.cxt2.xyz/docs/administrator/control-plane](https://contextgw.cxt2.xyz/docs/administrator/control-plane)

## License

Proprietary: all rights reserved by CXT2.
