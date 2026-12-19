# AGENTS.md — `@openrin/plugin-polls`

Official standalone post polls plugin (`rin.plugin.json`, `manifestVersion: 2`, id `polls`) for OpenRin apps: zero-extra-RTT `entry:after-prose` poll cards targeting `entrySlug`, standalone `/polls` + `/polls/page/:page` archive with `mirrorPaths` (up to 20 pages), zero-Vue vanilla TS island (`polls:polls`), privacy-preserving SHA-256 voter hashing (`poll_votes`), Admin `list-card` management UI with vote breakdown bars, 4 MCP tools, and 4-locale i18n.

## Commands

- `bun run check` (`tsc --noEmit`)
- `bun test`

## Boundaries

- Keep non-test source files `<300` lines; strict TypeScript, zero `any`, no `.mjs`, no Node-only imports in `src/`.
- Vue 3 (`<script setup lang="ts">`) + `@openrin/ui` `Rin*` primitives + `@openrin/admin-ui` (`AdminListState`, `AdminPagination`) + `lucide-vue-next` (`:size="N"`, no hand-written `<svg>`). Island (`src/island.ts`) is zero-Vue vanilla TS with zero `innerHTML` / `outerHTML` / `insertAdjacentHTML`.
- Pure `.less` consuming `var(--rin-*)` directly — never `@import "@openrin/ui/styles/*.less"`, never Tailwind, never decorative left borders.
- Use `<RinBadge>` built-in dot only with valid tones (`default`, `accent`, `muted`, `success`, `warning`, `danger`).
- Always call `setCacheScope(c, "none")` + `skipD1Bookmark(c)` on `POST /v1/polls/:id/vote`.
- Always call `setCacheScope(c, "plugin:polls")` on Admin and MCP mutations.
- Never store raw visitor IPs — only `sha256(ip + "|" + ua + "|" + pollId + "|rin-polls")`.
- Keep `docs/zh_CN/index.md` (`# 文章互动投票`) and `docs/en_US/index.md` (`# Post Polls`) synced whenever features, routes, or MCP tools change.
