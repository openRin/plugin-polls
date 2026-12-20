# Post Polls

Embed single-choice and multi-choice interactive polls below article prose or browse them on the standalone `/polls` archive page, backed by zero-extra-RTT entry SSR, R2 Static Mirror live hydration, and privacy-first vote hashing.

- **Privacy-First Voting**: Stores only `SHA-256(IP | UA | pollId)` hashes (never raw visitor IPs) with atomic D1 batch writes enforcing single vs. multi-choice rules and preventing duplicate votes.
- **R2 Static Mirror Compatible**: Entry-targeted polls piggyback onto the entry page's D1 `batch` via `extendPageBatch("entry")`. On mount, the zero-Vue vanilla TS island fetches `GET /api/v1/polls/results?ids=...` to hydrate live totals and voted state, while vote submissions call `setCacheScope("none")` so static mirrors are never busted.
- **Embedded & Standalone**: Bind a poll to an article via `entrySlug` to mount it in `entry:after-prose`, or leave it standalone for the paginated `/polls` and `/polls/page/:page` archive (mirrored up to 20 pages across locales).
- **Admin UI & MCP Tools**: Manage polls with pagination, status badges, vote breakdown bars, create/edit dialogs, and 4 MCP tools (`list_polls`, `create_poll`, `get_poll_results`, `close_poll`).

## Preview

![Post Polls /polls page supporting single-choice and multi-choice voting with deadlines](/screenshots/plugin-polls-public.webp)

![Post Polls admin management list with vote counts, result expansion, and status toggles](/screenshots/plugin-polls-admin.webp)

## Installation & Usage

1. Add the repository to `RIN_PLUGINS` in your deployment environment:

```bash
RIN_PLUGINS="openRin/plugin-polls#main"
```

2. Redeploy and run plugin migrations, then open **Admin -> Content -> Post Polls**:
   - Click **New Poll**, enter your question, and configure 2–8 options;
   - Optionally set **Target Post Slug** to embed the poll after that post's prose;
   - Toggle **Allow multiple choices**, and optionally set an **Expiration time** and initial status (`active` / `draft` / `closed`);
   - Monitor live vote breakdowns and close, reopen, edit, or delete polls at any time.

<details>
<summary>Developer Reference (Manifest, API, MCP & Tables)</summary>

### Manifest Summary

| Field | Value |
| --- | --- |
| `id` | `polls` |
| `version` | `1.0.0` |
| `defaultEnabled` | `true` |
| `islands` | `{ "polls": "./src/island.ts" }` |
| `ownedTables` | `polls`, `poll_options`, `poll_votes` |
| `serverCapabilities.routes` | `["/v1/admin/polls", "/v1/polls"]` |
| `serverCapabilities.publicReadRoutes` | `["/v1/polls"]` |
| `serverCapabilities.services` | `["db", "router", "mcp"]` |

### HTTP API

| Method & Path | Auth | Description |
| --- | --- | --- |
| `GET /api/v1/polls` | Public | Paginated public polls (`active` & `closed`, excluding `draft`); supports `?entrySlug=`, `?page=`, `?pageSize=`. |
| `GET /api/v1/polls/results?ids=...` | Public | Live counts, status, and caller `votedOptionIds` (`Cache-Control: no-store`). |
| `GET /api/v1/polls/:id` | Public | Single public poll details with caller `votedOptionIds` (`Cache-Control: no-store`). |
| `POST /api/v1/polls/:id/vote` | Public (rate-limited) | Accepts `{ optionIds: number[] }`, sets `setCacheScope("none")` and `skipD1Bookmark()`, atomically records votes and increments counts. |
| `GET /api/v1/admin/polls` | `site:manage` | Paginated admin poll listing (supports `?status=` and `?q=`). |
| `GET /api/v1/admin/polls/:id` | `site:manage` | Full poll detail including option counts. |
| `POST /api/v1/admin/polls` | `site:manage` | Create poll with 2–8 options; sets `setCacheScope("plugin:polls")`. |
| `PUT /api/v1/admin/polls/:id` | `site:manage` | Update poll settings and options (preserves counts on existing options); sets `setCacheScope("plugin:polls")`. |
| `POST /api/v1/admin/polls/:id/close` | `site:manage` | Close poll (`status = 'closed'`); sets `setCacheScope("plugin:polls")`. |
| `POST /api/v1/admin/polls/:id/reopen` | `site:manage` | Reopen poll (`status = 'active'`); sets `setCacheScope("plugin:polls")`. |
| `DELETE /api/v1/admin/polls/:id` | `site:manage` | Atomically delete poll, options, and votes; sets `setCacheScope("plugin:polls")`. |

### MCP Tools

| Tool | Mutating | Description |
| --- | --- | --- |
| `list_polls` | No | Paginated listing of polls with vote summary. |
| `create_poll` | Yes | Create a new poll with 2–8 options, optional `entrySlug`, `allowMultiple`, and `expiresAt`. |
| `get_poll_results` | No | Fetch option vote counts and percentages for a single poll. |
| `close_poll` | Yes | Mark a poll as `closed`. |

### Database Tables

- `polls`: `id`, `slug` (`UNIQUE`), `question`, `entry_slug`, `allow_multiple`, `status` (`active` / `closed` / `draft`), `expires_at`, `total_votes`, `created_at`, `updated_at`.
- `poll_options`: `id`, `poll_id`, `label`, `sort_order`, `vote_count`.
- `poll_votes`: `id`, `poll_id`, `option_id`, `voter_hash`, `created_at`, with `UNIQUE(poll_id, option_id, voter_hash)`.

</details>
