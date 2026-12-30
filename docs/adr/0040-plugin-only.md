# 0040. The Obsidian plugin is the only product

- Status: Accepted
- Date: 2026-12-27

## Context

The plugin runs the API and the UI in one process (ADR 0037) and is what gets
used. Keeping a standalone server, web app, chat gateway, CLI and container
beside it cost upkeep.

## Decision

Remove them. `apps/obsidian` holds the plugin shell, the in-process API and the
UI; `packages/*` stay. Authentication, Web Push, theme import by URL and server
configuration go with the server. The server-on-events plan is dropped.

## Consequences

- Superseded: 0006 (authentication), 0007 (deployment and gateways) and 0013
  (public API versioning).
- Superseded in part: 0008 (Zod schemas remain the contract source, for an API
  that is only called in-process), 0009 (no container image is built or
  signed) and 0015 (there is no server database; 0036 covers local data).
- The browser end-to-end and accessibility suite went with the web app. The
  plugin harness covers less of the UI.
- Authentication and push tables remain in the migrations, which are
  forward-only, and are unused.
- Natural-language input keeps its grammar document but has no code. Chat
  gateways and MCP would need a new decision.
