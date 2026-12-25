<h1 align="center">
  <img src="docs/img/logo-light.svg?v=3#gh-light-mode-only" width="40" height="40" align="absmiddle" alt="">
  <img src="docs/img/logo-dark.svg?v=3#gh-dark-mode-only" width="40" height="40" align="absmiddle" alt="">
  Context Gateway Control
</h1>

<p align="center">The control plane for managed Context Gateway deployments: tenants, plans, models, modules and billing, from one console.</p>

## Run

```bash
docker run -d --name contextgw-cp -p 8200:8200 \
  -e CP_DSN='postgresql://contextgw_cp:***@pg.example.com:5432/contextgw_cp' \
  -e CP_OIDC_ISSUER=https://idp.example.com \
  -e CP_OIDC_CLIENT_ID=control -e CP_OIDC_CLIENT_SECRET=*** \
  -e CP_SESSION_SECRET=$(openssl rand -hex 32) \
  -e CP_BASE_URL=https://control.example.com \
  ghcr.io/context2/cxt2/control:latest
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
- **Tenants and organizations.** Every person who signs in to a gateway is a tenant: the poller adopts it and puts its organizations on the Basic plan. Nobody makes tenants by hand. Change plan, limits and status; mint a first admin token; delete.
- **Plans and models.** Edit a plan's price, limits and features, and roll an embedder or reranker out to an organization, a tenant, a plan, a gateway or everything. Customers never see the models.

  | Plan id | Name | Price |
  |---|---|---|
  | `free` | Basic | $0 |
  | `basic` | Standard | $49 a month |
  | `pro` | Ultimate | $399 a month |

  The ids stay as they are; a state saved before keeps any name an operator chose.
- **Modules.** Each gateway's own module list (a module adds plugins to its gateway), installed, updated and uninstalled from here only; a gateway that runs module jobs installs in the background.
- **Accounts and agents.** The people and agents in the identity provider, tied to the tenant they own or the organization whose handle is their unit.
- **Usage and billing.** A poller keeps each gateway's daily counts, and a tenant's page shows its invoice; with Stripe set, invoices are made once per tenant and month.
- **Sign-up.** An optional page that makes a tenant, its organization on the Basic plan, and its first token.
- **Mail.** Invoices, plan and usage notices, suspensions, token notices and welcome mail go out over Resend, in 15 plain templates with a plain-text twin. The Mail page previews each one and sends a test.
- **Audit.** Every change names the operator who made it.

## Configuration

| Variable | Meaning |
|---|---|
| `CP_OIDC_ISSUER`, `CP_OIDC_CLIENT_ID`, `CP_OIDC_CLIENT_SECRET` | The OpenID Connect provider operators sign in with (code flow with PKCE) |
| `CP_SESSION_SECRET` | 32 or more characters; signs the session cookie |
| `CP_BASE_URL` | The console's public address; the callback is `/auth/callback` |
| `CP_ADMIN_GROUP`, `CP_VIEWER_GROUP` | The group or role claims that make an operator an admin or a viewer (`cp-admin`, `cp-viewer`) |
| `CP_FIRST_ADMIN`, `CP_FIRST_ADMIN_EMAIL` | With `CP_FIRST_ADMIN=true`, the person whose verified email or subject is `CP_FIRST_ADMIN_EMAIL` becomes the console's admin on an empty install (no owner, tenant or customer sign-in yet); the owner is kept by issuer and subject |
| `CP_AUTH=off` | Turns sign-in off, for local development only; refused unless `CP_HOST` is a loopback address, or `CP_AUTH_OFF_ANYWHERE=1` (test installs only) |
| `CP_DSN` | PostgreSQL address; unset keeps one JSON file at `CP_DATA` (default `data/cp.json`) |
| `CP_SECRET_KEY` | A Fernet key that encrypts the gateways' secrets at rest |
| `CP_ISSUER` | The `iss` of the tokens signed for gateways; a gateway's `control.issuer` must match it (default `control.cxt2.xyz`) |
| `CP_POLL_SECONDS` | Seconds between usage and health pulls (default 60) |
| `CP_SIGNUP_GATEWAY` | A registered gateway id; setting it opens `/signup` |
| `CP_SIGNUP_PLAN` | The plan a tenant made on `/signup` starts on (default `free`, the Basic plan) |
| `CP_ADOPT_PLAN` | The plan a tenant that signed in to a gateway gets when the control plane adopts it (default `free`, the Basic plan) |
| `CP_STRIPE_KEY` | A Stripe secret key; turns invoice creation on |
| `CP_IDP_URL`, `CP_IDP_CLIENT_ID`, `CP_IDP_CLIENT_SECRET` | The identity provider, for the accounts and agents: a client with the `system` scope |
| `CP_RESEND_API_KEY` | A Resend API key. Mail is off until it is set |
| `CP_SMTP_HOST`, `CP_SMTP_PORT`, `CP_SMTP_SECURITY` | `smtp-pulse.com`, `587` and `starttls`; use `465` and `ssl`, or `2525`, if your network needs it |
| `CP_MAIL_FROM`, `CP_MAIL_REPLY_TO` | The sender, an address on a domain verified in Resend, and where replies go |
| `CP_MAIL_TRANSPORT` | `api` (default), or `smtp` to send through `smtp.resend.com` with the same key |
| `CP_CONSOLE_URL`, `CP_SUPPORT_EMAIL` | The customers' console and the support address the mail names |
| `CP_MAIL_LOGO_URL`, `CP_MAIL_LOGO_DARK_URL` | PNG logos for the mail; they default to `/img/mail-logo.png` on `CP_BASE_URL` |
| `CP_HOST`, `CP_PORT` | Where it listens (default `127.0.0.1:8200`) |

The state is one document, so run a single replica.

## Mail templates

The templates are designed in [emails/index.html](emails/index.html), a gallery you can open in a browser (light, dark, mobile, HTML and text).
After a change, `node emails/build.mjs` writes the Jinja files the service sends from `src/cp/mail_templates`; CI checks they are current.

## Docs

[contextgw.cxt2.xyz/docs/administrator/control-plane](https://contextgw.cxt2.xyz/docs/administrator/control-plane)

## License

Proprietary: all rights reserved by CXT2.
