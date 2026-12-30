## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues on `pahferreira/intercede` via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`. When a ticket can only be built by working around an ADR, stop and report the conflict.

### UI designs

Before building or changing a screen, read its board in the [Intercede Design artifact](https://claude.ai/artifact/GmiXXnWm8SmPG6p3jxa1dA): `<Screen>.dc.html` is mobile, `Desktop-<Screen>.dc.html` is desktop, and `project/ds/intercede/tokens.json` holds the tokens. The home page's boards (desktop and mobile) live in their own canvas, [Intercede home page](https://claude.ai/artifact/4NkbfCQR7X3aYRKJ2gixyd).

### Testing

Before writing tests, read `docs/agents/testing.md` for the agreed test seams.

### Review

Reviewers enforce `CODING_STANDARDS.md`.

### Formatting

`bun fmt` formats, not Biome. Run `bun run format` before committing if the pre-commit hook did not run; CI fails on an unformatted file.

### Worktrees

A fresh worktree has no `node_modules`: run `bun install` first.

### QA plans

QA plans land in the Notion database [Intercede QA Plans](https://app.notion.com/p/419d3d816ffc8095a752fac02c5e0a1a) (data source `collection://80ed3d81-6ffc-82a0-a790-070e0a348e31`). Write them with the `qa-plan` skill.
