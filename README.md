<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/public/logo-vertical-dark.svg" />
    <img src="docs/public/logo-vertical.svg" alt="Harnesst" width="180" />
  </picture>

  <h3>Your team's AI agents, self-hosted.</h3>

  <p>
    Plug in any remote MCP server, pick any model, and give the whole company<br />
    agents they can use from the browser, their phone, Slack or your own product.
  </p>

  <p>
    <a href="https://github.com/jr-k/harnesst/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/jr-k/harnesst?display_name=tag&sort=semver&color=E38F57"></a>
    <a href="https://jr-k.github.io/harnesst/"><img alt="Documentation" src="https://img.shields.io/badge/docs-jr--k.github.io%2Fharnesst-111111"></a>
    <a href="https://github.com/jr-k/harnesst/pkgs/container/harnesst-web"><img alt="Docker images" src="https://img.shields.io/badge/docker-GHCR-111111?logo=docker&logoColor=white"></a>
    <a href="./LICENSE"><img alt="AGPL-3.0 license" src="https://img.shields.io/github/license/jr-k/harnesst?color=111111"></a>
    <a href="https://github.com/jr-k/harnesst/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/jr-k/harnesst?style=flat&color=E38F57"></a>
  </p>

  <p>
    <a href="#quick-start"><strong>Quick start</strong></a>
    &nbsp;/&nbsp;
    <a href="#features"><strong>Features</strong></a>
    &nbsp;/&nbsp;
    <a href="https://jr-k.github.io/harnesst/"><strong>Documentation</strong></a>
  </p>

  <h3>Install with one command</h3>
  <p><code>curl -fsSL https://jr-k.github.io/harnesst/install.sh | bash</code></p>

  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/public/screenshots/chat-dark.png" />
    <img src="docs/public/screenshots/chat-light.png" alt="A conversation with the Docs Researcher agent, its MCP tool calls and the workspace's recent threads" />
  </picture>
</div>

---

Most agent tools are built for one person at a keyboard. Harnesst is built for
a team: an admin connects the tools and models once, anyone builds agents on
top, and everyone uses them wherever they already work. Conversations,
credentials and usage data never leave your infrastructure.

- **Everything through MCP.** Tools, search, skills and context all arrive over
  remote MCP, so the platform stays small and you stay free to swap any piece.
- **Any model.** Anthropic, OpenAI, Google, DeepSeek, OpenRouter, Ollama and
  more, configured from the admin UI.
- **Yours.** Open source, one install command, no telemetry, no lock-in.

## Features

**Agents that do real work.** Instructions, a model and a curated set of MCP
tools. Each tool can be disabled or put behind a human approval. Add skills,
subagents, sandboxed code execution and structured output when you need them.

**Available everywhere.** Web app, installable PWA with push notifications,
Slack, Telegram, WhatsApp, webhooks and an HTTP API to embed agents in your
own products.

**Running while you sleep.** Cron and webhook triggers, one-shot reminders and
durable background runs that stream, resume, cancel and survive restarts.

**Built for teams.** Workspaces, teams, roles and per-agent permissions.
Projects to group conversations, memories, file artifacts and shareable
read-only snapshots.

**Ready for production.** Usage and cost tracking, Langfuse tracing, TOTP
two-factor auth, Google sign-in, personal access tokens, secrets encrypted at
rest and full white-label branding.

**MCP without the friction.** A large catalog of remote servers, API key, OAuth
and shared service identities, connection diagnostics, and Harnesst itself
exposed as an MCP server.

<table>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/public/screenshots/project-dark.png" />
        <img src="docs/public/screenshots/project-light.png" alt="A project grouping conversations and a weekly trigger" />
      </picture>
      <p align="center"><sub>Projects group conversations and scheduled triggers.</sub></p>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/public/screenshots/users-dark.png" />
        <img src="docs/public/screenshots/users-light.png" alt="Users, teams and the workspace switcher" />
      </picture>
      <p align="center"><sub>Workspaces, users, roles and teams.</sub></p>
    </td>
  </tr>
</table>

## Quick start

One command installs and starts Harnesst on a Linux server or a Mac with Docker:

```bash
curl -fsSL https://jr-k.github.io/harnesst/install.sh | bash
```

The installer sets up Docker when it is missing (Linux), downloads the
production stack into `./harnesst`, generates its secrets in `.env` and starts
the published images. Run it again to update: `.env` and your data are kept.

Open the URL it prints ([localhost:9000](http://localhost:9000) by default).
The first account becomes the admin: add an LLM provider, create an agent,
start chatting.

Behind a reverse proxy with HTTPS, pass the public URL and secure cookies are
turned on:

```bash
curl -fsSL https://jr-k.github.io/harnesst/install.sh | HARNESST_URL=https://agents.example.com bash
```

`HARNESST_PORT`, `HARNESST_VERSION` and `HARNESST_INSTALL_DIR` are also
accepted, for unattended installs.

### From source

```bash
git clone https://github.com/jr-k/harnesst.git && cd harnesst
cp .env.example .env
make build && make up
```

Before going to production, set these in `.env`:

```dotenv
BACKEND_JWT_SECRET_KEY=a-long-random-secret
BACKEND_ENCRYPTION_SALT=a-stable-random-secret   # never change once secrets are stored
BACKEND_COOKIE_SECURE=true
```

Push notifications, email, object storage and side channels are optional and
documented in the [deployment guide](https://jr-k.github.io/harnesst/deploy/).

## Development

```bash
make dev   # Postgres, Redis, backend and frontend with hot reload
```

The [documentation](https://jr-k.github.io/harnesst/) lives in `docs/` (Nextra);
`cd docs && npm run dev` previews it, and every push to `main` that touches it
rebuilds and publishes it to GitHub Pages.

Next.js 16 and React 19 on the front, FastAPI, PostgreSQL and Redis on the
back, LangGraph and deepagents for the runtime. Conventions live in
[`CLAUDE.md`](./CLAUDE.md) and [`CONTRIBUTING.md`](./CONTRIBUTING.md).

## Credits

Harnesst started from [auxilia](https://github.com/keurcien/auxilia) by
[@keurcien](https://github.com/keurcien) and keeps its core idea: a simple web
MCP client where every piece of context arrives through MCP.

<div align="center">
  <sub>Released under the <a href="./LICENSE">AGPL-3.0 license</a>.</sub>
</div>
