# Testing

Agreed test seams, so a TDD run without a human in the loop uses these instead of choosing its own.

**Run tests** with `bun run test` from the repo root, or `bun test` inside `apps/api` or `apps/web`: each app's `bunfig.toml` preloads its `test/setup.ts`.

## Third-party SDKs

- Run the real SDK and fake only its network layer (`fetch`), as `apps/api/src/platform/analytics.test.ts` does with `posthog-node`.
- Where the real SDK can't run in tests, the fake is a class whose methods read `this`, so a method passed around detached from its client fails the way the real one does.

## apps/api

- Endpoint tests follow ADR-0013: `app.request(...)` against the real local Postgres, faking only external services.
- **App:** build it with `createTestApp(overrides)` from `apps/api/test/app.ts`; it wires the real adapters onto the per-test transaction.
- **Persistence adapters:** build them from `testDatabase()` (`apps/api/test/database.ts`), never a fresh `createDatabase`, so the per-test rollback reaches them.
- **Database down:** use `unreachableDatabase()` from `apps/api/test/unreachable-database.ts`. A probe that throws is the one allowed database fake, since the real probe catches every error.

## apps/web

- **Runner:** `bun test`, preloading `apps/web/test/setup.ts` (happy-dom globals, Testing Library cleanup, `localStorage` reset).
- **Lingui in tests:** `bun test` skips Vite plugins, so `apps/web/test/lingui-plugin.ts` compiles Lingui macros and `.po` catalogs for the test run. Keep it in step with the Lingui settings in `vite.config.ts`.
- **Screens:** render `<App>` with Testing Library, with an `hc` client built from the real app (`createApiClient(app.request)`, where `app = createApp({ ... })` from `@intercede/api/testing` with its ports stubbed, e.g. `isDatabaseReachable: async () => true`) and a `createMemoryHistory` at the path under test. Set the language with `switchLocale` before rendering.
- **Assertions:** what the Visitor sees (`screen.findByText`, roles), in both `en` and `pt-BR` whenever copy is involved.
- **Components:** render the component directly with Testing Library and assert its behaviour through roles and visible text, as `apps/web/src/routes/design-system.test.tsx` does. A component that needs router context (anything rendering `Link`) renders through `renderWithRouter` from `apps/web/test/render-with-router.tsx`, and its assertions use `findBy*`. No snapshots and no assertions on class names or styles.
- **Pure modules** (for example `i18n.ts`): test their exported functions directly, passing collaborators such as the catalog loader as arguments.

## apps/e2e

End-to-end journeys in Playwright, run with `bun run test:e2e` (ADR-0017). `bun run test` and the pre-push hook don't run them; in CI the `e2e` job runs them on PRs that touch the apps, the workspace config or the CI files, and `ci-passed` fails unless it passes or is skipped.

- **What belongs here:** a failure in the connection between the real browser, API and database that no cheaper test could catch, exercised by a few long journeys. Edge cases go to the screen or endpoint tests.
- **Stack:** `playwright.config.ts` starts `apps/api/test/e2e/server.ts` (real use cases and persistence on a new `intercede_e2e_*` database, dropped at the end) and a preview of the production web build that forwards `/api` to it. Both pick a free port, so different worktrees can run at the same time; one worktree runs the suite once at a time.
- **Fakes:** moderation, the search agent, embeddings, translation and Turnstile answer from the text they receive (`apps/api/test/e2e/fakes.ts`). The marker phrases, the seeded Intentions and the Turnstile token prefix are declared once in `contract.ts` beside it; journeys import them from `@intercede/api/testing/e2e`.
- **Sweep:** publishing an Intention on the test API finishes its sweep before the response is sent, so a journey can search for it right away.
- **Journeys:** import `test` from `apps/e2e/support/test.ts`. It replaces Cloudflare's Turnstile script and fails the journey on any other request that would leave the machine. Find elements by role and visible text, never by class name, and use no fixed waits.
- **Sizes:** every journey runs in the `mobile` (390px) and `desktop` projects.
- **More than one Visitor:** the journey's `page` is the first Visitor; open each other one with `openVisitor()`, which gives it its own browser context under the same rules.
- **Shared database:** all runs share one database, so a journey that publishes an Intention gives it words no other journey searches for, and enough of them that a hash collision in the fake embeddings can't make it a Suggestion elsewhere.
- **Steps:** split each journey into named `test.step`s, each one thing the Visitor does and what they see as a result, titled in `GLOSSARY.md` terms.
- **A failed journey** leaves its trace in `apps/e2e/test-results/`; open it with `bunx playwright show-trace <trace.zip>` from `apps/e2e`.

## Boundary rules

- `.dependency-cruiser.cjs` rules are tested in `apps/api/src/boundaries.test.ts`, which cruises small fixture trees. Each rule gets a fixture that breaks it and the nearest legitimate shape that must still pass.

Temporary docs-only change to prove #213; this PR is closed without merging.
