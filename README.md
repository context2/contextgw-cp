# contextgw-cp

The central SaaS control plane for Context Gateway, served at `control.cxt2.xyz`. It manages every gateway, tenant,
organization, plan, model and plugin from one console, and holds the billing. Each gateway only enforces and counts:
it takes its orders through the signed `/cx/v1/control` API of the gateway (contextgw#182, #184).

## What it does

- **Gateways.** Register a gateway, connect it (turns managed mode on), watch its health and version.
- **Tenants and organizations.** Create customers and the organizations under them; change plan, limits and status; mint a
  first admin token; delete. Every push sends the whole organization.
- **Plans.** Edit a plan's price, limits, features and models; the change is pushed to every organization on it.
- **Models.** Roll an embedder or reranker out to one organization, a tenant, a plan, a gateway or everything.
- **Plugins.** Each gateway's own module list; install, update and remove through its modules API. For a gateway that
  predates that API the wanted change is kept as `pending`.
- **Usage and billing.** A background poller pulls daily counts from every gateway into history. The billing page shows
  each tenant's month; with Stripe configured an invoice is created once per tenant and month.
- **Sign-up.** Optional self-serve page at `/signup`: a Basic tenant and its first admin token.
- **Accounts.** Lists the accounts in ThunderID on the Users page and on each tenant. An account belongs to the tenant or organization whose handle is its organization unit. It shows status and last sign-in; blocking an account is not offered yet because ThunderID documents no administrator block call.
- **Audit.** Every change names the operator who made it.

## Run

The console is React and Mantine, built on the same theme, styles and components as the gateway's console. Build it once, then run the service:

```bash
(cd console && pnpm install && pnpm build)   # writes src/cp/static
pip install -e ".[dev]"
CP_AUTH=off python -m cp.app                  # local development: no sign-in, http://127.0.0.1:8200
pytest && ruff check .
```

For console work, `pnpm dev` in `console/` serves it on :3100 and proxies `/api` to the service.

## Configuration

| Variable | Meaning |
|---|---|
| `CP_OIDC_ISSUER`, `CP_OIDC_CLIENT_ID`, `CP_OIDC_CLIENT_SECRET` | The OpenID Connect provider operators sign in with (code flow with PKCE) |
| `CP_SESSION_SECRET` | 32 or more characters; signs the session cookie |
| `CP_BASE_URL` | The console's public address, e.g. `https://control.cxt2.xyz`; the callback is `/auth/callback` |
| `CP_ADMIN_GROUP`, `CP_VIEWER_GROUP` | Group (or role) claims that make an operator an admin or a read-only viewer (`cp-admin`, `cp-viewer`) |
| `CP_AUTH=off` | Turns sign-in off, for local development only |
| `CP_DSN` | PostgreSQL address; unset keeps one JSON file at `CP_DATA` (default `data/cp.json`) |
| `CP_SECRET_KEY` | A Fernet key (`python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`); gateway secrets are encrypted at rest with it |
| `CP_ISSUER` | The `iss` of the tokens signed for gateways; the gateway's `control.issuer` must match (default `control.cxt2.xyz`) |
| `CP_POLL_SECONDS` | Seconds between usage and health pulls (default 60) |
| `CP_SIGNUP_GATEWAY` | A registered gateway id; setting it opens `/signup` and the public sign-up call |
| `CP_STRIPE_KEY` | A Stripe secret key; turns invoice creation on |
| `CP_IDP_URL`, `CP_IDP_CLIENT_ID`, `CP_IDP_CLIENT_SECRET` | ThunderID, where the accounts live. The client signs in with client credentials and the `system` scope; set them to list accounts on the Users page and on each tenant |
| `CP_HOST`, `CP_PORT` | Where it listens (default `127.0.0.1:8200`) |

The gateway's control secret is entered per gateway when it is registered, and must equal that gateway's
`control.secret` (`CONTROL_PLANE_SECRET`).

## Notes

- The state is one document, so run a single replica.
- Behind a proxy, terminate TLS there and set `CP_BASE_URL` to the public https address.
- Sign-up is limited to 5 per hour per address; put the proxy's real client address in front of the service.
