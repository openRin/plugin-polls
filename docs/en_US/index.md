# Post Polls

Embed single-choice and multi-choice interactive polls inline inside articles via `[[poll:<slug>]]` shortcodes, or optionally enable the standalone `/polls` archive page—backed by zero-extra-RTT SSR embed loading, R2 Static Mirror live hydration, and privacy-first vote hashing.

- **Inline Shortcodes & Editor Toolbar**: Click the poll button in the article editor toolbar to search and insert existing polls, or create a new poll and insert `[[poll:<slug>]]` directly. Legacy `entrySlug` bindings remain supported and automatically deduplicate against inline embeds.
- **Privacy-First Voting**: Stores only `SHA-256(IP | UA | pollId)` hashes (never raw visitor IPs) with atomic D1 batch writes enforcing single vs. multi-choice rules and preventing duplicate votes.
- **R2 Static Mirror Compatible**: Inline polls load in batch via `ssr.addProseEmbed("poll")` and invalidate `plugin:polls|embed:poll:<slug>` on mutations. On mount, the zero-Vue vanilla TS island fetches `GET /api/v1/polls/results?ids=...` to hydrate live totals and voted state, while vote submissions call `setCacheScope("none")` so static mirrors are never busted.
- **Default-Off Standalone Archive**: The standalone `/polls` (and `/polls/page/:page`) archive and navigation item default to off (`showPublicPage: false`). When enabled, each poll card displays related post links resolved from `entry_embeds` and legacy `entry_slug` bindings (mirrored up to 20 pages across locales).
- **Admin UI & MCP Tools**: Manage polls with pagination, one-click shortcode copy, status badges, vote breakdown bars, a settings dialog to toggle `/polls`, create/edit dialogs, and 4 MCP tools (`list_polls`, `create_poll`, `get_poll_results`, `close_poll`).

## Preview

![Post Polls /polls page supporting single-choice and multi-choice voting with deadlines](/screenshots/plugin-polls-public.webp)

![Post Polls admin management list with vote counts, result expansion, and status toggles](/screenshots/plugin-polls-admin.webp)

## Installation & Usage

1. Add the repository to `RIN_PLUGINS` in your deployment environment:

```bash
RIN_PLUGINS="openRin/plugin-polls#main"
```

2. Redeploy and run plugin migrations, then open **Admin -> Content -> Post Polls**:
   - Click **New Poll**, enter your question, configure 2–8 options, toggle **Allow multiple choices** if needed, and optionally set an **Expiration time** and initial status (`active` / `draft` / `closed`);
   - In the article editor, click the **Insert poll** toolbar button to attach an existing poll or create a new one and insert `[[poll:<slug>]]` inline (or copy any poll's shortcode from the admin list);
   - Click **Settings** in the Polls toolbar to enable or disable the standalone `/polls` archive page and navigation link (disabled by default; when enabled, cards show related post links);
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
| `GET /api/v1/admin/polls/settings` | `site:manage` | Read plugin settings (`{ showPublicPage }`, defaults to `false`). |
| `PUT /api/v1/admin/polls/settings` | `site:manage` | Update `site_settings.polls.settings` and set `setCacheScope("full")`. |
| `GET /api/v1/admin/polls/:id` | `site:manage` | Full poll detail including option counts. |
| `POST /api/v1/admin/polls` | `site:manage` | Create poll with 2–8 options; sets `setCacheScope("plugin:polls|embed:poll:<slug>")`. |
| `PUT /api/v1/admin/polls/:id` | `site:manage` | Update poll settings and options (preserves counts on existing options); invalidates `embed:poll:<slug>` or `embed:poll` when slug changes. |
| `POST /api/v1/admin/polls/:id/close` | `site:manage` | Close poll (`status = 'closed'`); sets `setCacheScope("plugin:polls|embed:poll:<slug>")`. |
| `POST /api/v1/admin/polls/:id/reopen` | `site:manage` | Reopen poll (`status = 'active'`); sets `setCacheScope("plugin:polls|embed:poll:<slug>")`. |
| `DELETE /api/v1/admin/polls/:id` | `site:manage` | Atomically delete poll, options, and votes; sets `setCacheScope("plugin:polls|embed:poll:<slug>")`. |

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
