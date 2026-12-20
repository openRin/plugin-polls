# @openrin/plugin-polls

Official standalone interactive polls plugin (`manifestVersion: 2`, id `polls`) for OpenRin apps.

- Privacy-first single-choice and multi-choice voting with SHA-256 voter hashing (never stores raw IP addresses)
- Embedded poll cards in `entry:after-prose` targeting posts by `entrySlug`, plus standalone `/polls` and `/polls/page/:page` archive pages with `mirrorPaths`
- Zero-Vue vanilla TS island (`polls:polls`) that live-hydrates counts and voter state under R2 Static Mirror
- Full Admin list-card management UI, vote breakdown bars, and 4 MCP tools (`list_polls`, `create_poll`, `get_poll_results`, `close_poll`)
- 4-locale i18n (`en`, `zh-CN`, `zh-TW`, `ja`)

## Preview

<a href="https://docs.openrin.org/screenshots/plugin-polls-public.webp"><img src="https://docs.openrin.org/screenshots/plugin-polls-public-1440w.webp" alt="Post Polls /polls page supporting single-choice and multi-choice voting with deadlines" /></a>

<a href="https://docs.openrin.org/screenshots/plugin-polls-admin.webp"><img src="https://docs.openrin.org/screenshots/plugin-polls-admin-1440w.webp" alt="Post Polls admin management list with vote counts, result expansion, and status toggles" /></a>

## Documentation

- [中文文档](./docs/zh_CN/index.md)
- [English Documentation](./docs/en_US/index.md)

## Development

```bash
bun install
bun run check
bun test
```

## License

MIT
