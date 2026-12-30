# Intercede

## Running locally

Requirements: [Bun](https://bun.sh) 1.5 and Docker.

```sh
bun install
docker compose up -d --wait
bun run db:migrate
bun run --filter @intercede/api dev
```

- `docker compose up -d --wait` starts Postgres 18 with pgvector and waits until it accepts connections.
- `bun run db:migrate` applies the SQL migrations in `apps/api/drizzle/`.
- The API listens on `http://localhost:3000`; `GET /api/health` reports whether the database is reachable.

Locally, the API and migrations connect to `postgres://intercede:intercede@localhost:5432/intercede` unless `DATABASE_URL` is set.

Publishing an Intention locally runs the sweep in the API process, in the background. If it leaves events pending, `bun run --cwd apps/api sweep` tries them again. Each sweep also archives the Intentions published more than 180 days ago and removes Suggestions and Commitments older than 180 days and rate limit windows older than 2 days, without lowering any prayer count (ADR-0018).

To reset the database, run `docker compose down -v`.

Analytics stay off unless `POSTHOG_KEY` is set; the API and the web app read the same variable. `POSTHOG_HOST` defaults to `https://us.i.posthog.com`.

Locally, Turnstile uses Cloudflare's always-passing test keys unless `TURNSTILE_SITE_KEY` (web) and `TURNSTILE_SECRET_KEY` (API) are set. A Visitor may submit 3 Intentions a day; `SUBMISSIONS_PER_VISITOR_PER_DAY` changes that.

A Visitor may run 20 search turns an hour (`SEARCH_TURNS_PER_VISITOR_PER_HOUR`) and ask for the Most Needed 20 times an hour (`MOST_NEEDED_PER_VISITOR_PER_HOUR`), and searches stop for everyone once the day's LLM tokens reach 2,000,000 (`SEARCH_TOKENS_PER_DAY`). Clarifying Questions are signed with `TRANSCRIPT_SIGNING_KEY`, which has a local default.

## Checks

```sh
bun run lint
bun run typecheck
bun run test
```

`bun run typecheck` runs `bun check` on each workspace's tsconfigs, which reports the same errors as `tsc`. The pre-push hook runs `bun run typecheck:incremental`, which saves its results in `*.bun-check.tsbuildinfo` (ignored by git) and checks only what changed; CI always runs the full check. Your editor keeps using the `typescript` package, which stays on the TypeScript version that `bun check` bundles, so the two agree. When you move to a new Bun, check `bun -e 'console.log(process.versions.typescript)'` and keep `typescript` on that version.

Tests need the local Postgres (`docker compose up -d --wait`). They create and migrate a separate `intercede_test` database on it, so the dev `intercede` database is never touched, and roll back each test's writes. The Compose project is named `intercede`, so every worktree shares one container; stop it with `docker compose down` when you are done.

```sh
bun run test:e2e
```

Runs the end-to-end journeys in `apps/e2e` with Playwright: Chromium, the production web build, the API with fake AI, and a new database on the local Postgres that is dropped at the end. The first run downloads Playwright's Chromium. It needs no AWS credentials, and neither `bun run test` nor the pre-push hook runs it. In CI, the `e2e` job runs on PRs that touch the apps, the workspace config, `docker-compose.yml` or the CI files; `ci-passed`, the required check, fails if `e2e` fails, is cancelled or times out. The job uploads the Playwright trace when a journey fails.

`bun fmt` formats the repo (TypeScript, JSON, CSS, HTML, Markdown and YAML) with the style in `.prettierrc`, and skips the generated files listed in `.prettierignore`. Biome lints and sorts imports but no longer formats. `bun run format` formats everything, `bun run format:check` is what CI runs, and the pre-commit hook formats staged files. For format-on-save, use the Prettier extension in your editor: it reads the same `.prettierrc` and `.prettierignore`.

## Evals

```sh
bun run eval:search
```

Scores search relevance as recall@5: it embeds the fixture Catalog and Entries in `apps/api/evals/search-relevance/` with Titan on Bedrock, searches with each Entry's text as the query (skipping the agent's rewrite), ranks the results with the production ranking, and prints each Entry's score and the mean per Language. It costs money, so CI runs it only on PRs that touch search (see below); locally it needs AWS credentials for Bedrock and the local Postgres, where it uses the `intercede_test` database and rolls its writes back.

The last accepted result is committed as `apps/api/evals/search-relevance/baseline.json`: a fingerprint of the eval set (Catalog and Entries), recall per Language and overall, and each Entry's recall and ranked Intentions. Every run compares itself with it exactly, with no tolerance, and prints recall per scope as base → head, the Entries that got worse and better with their rankings before and after, a count of the unchanged ones, and a status line saying whether the baseline is fresh and whether recall dropped. If the eval set's fingerprint differs from the baseline's, the deltas are skipped.

```sh
bun run eval:search -- --update
```

Rewrites the baseline instead of comparing, and prints the recall per scope it wrote. A PR that changes search commits the new baseline, so its diff shows the effect on every Entry.

In CI, the `search-eval` job runs the eval on PRs that touch the Intercession or Intentions modules, the database client, the API's migrations or dependencies, the search relevance eval or the CI files; it's skipped on fork PRs. It reaches Bedrock through the `AWS_EVAL_ROLE_ARN` role, compares the run with the committed baseline and with the PR base's baseline, and posts the comparison as a sticky PR comment. It fails when:

- the committed baseline is stale;
- recall drops overall or in any Language against the base, unless the PR has the `eval:accept-regression` label, which the comment then reports as overridden (add the label, then re-run the job);
- the PR changes the eval set (Catalog or Entries) together with search logic (the Intercession or Intentions modules, the database client or the migrations);
- the eval still fails after one retry, for example when Bedrock is down.

When the base has no baseline yet, or its baseline can't be read in the current format, it checks freshness only.

```sh
bun run eval:moderation
```

Scores moderation: it sends each labelled text in `apps/api/evals/moderation/labelled-texts.ts` to the Nova moderator on Bedrock 3 times (`runsPerText` in `run.ts`; `bun run eval:moderation -- anthropic` uses the Anthropic one) and prints the mismatched Moderation Verdicts, the unstable texts and the precision and recall per rejection reason, per Language and overall. Locally it needs AWS credentials for Bedrock. It exits 1 when moderation was unavailable for any labelled text.

The last accepted Nova result is committed as `apps/api/evals/moderation/baseline.json`: the moderator, a fingerprint of the labelled set (each text's text, Language and labelled reasons), precision and recall per rejection reason for each Language and overall (`null` where there's nothing to score), and each labelled text's flagged reasons. Bedrock doesn't promise the same Verdict every time, even at `temperature: 0`, so a text whose runs agree is stable and records the reasons they agree on, and a text whose runs disagree is unstable and records each distinct set of reasons it got (`{ "unstable": [...] }`). Unstable texts are left out of the scores. Every run compares the texts that are stable both in it and in the baseline: it prints precision and recall over those texts as base → head, the labelled texts whose flagged reasons changed, grouped as now wrong (including a text that went from one wrong verdict to another) and now right, with their flagged reasons before and after, the unstable texts (in the run, or in the baseline it compares with) under their own heading, a count of the unchanged ones, and a status line saying whether the baseline is fresh and whether any reason × scope cell dropped. The baseline is fresh when it records the same moderator and labelled set and every text stable in both has the same flagged reasons, so a text getting a different answer on one run never makes it stale or counts as a drop. A cell going to or from `null` is reported but isn't a drop. The deltas are skipped when the labelled set's fingerprint or the moderator differs from the baseline's, or when moderation was unavailable for some labelled texts. Running with `anthropic` prints the scores and skips the comparison.

```sh
bun run eval:moderation -- --update
```

Rewrites the baseline from the same 3-run pass instead of comparing. It refuses when the run is incomplete or the moderator isn't Nova. A PR that changes the moderation instructions or model commits the new baseline, so its diff shows the effect on every labelled text.

In CI, the `moderation-eval` job runs the eval on PRs that touch the moderation adapters (`apps/api/src/intentions/adapters/llm/`), `moderate.ts`, the Intentions domain, the API's dependencies, the moderation eval or the CI files; it's skipped on fork PRs. It reaches Bedrock through the same `AWS_EVAL_ROLE_ARN` role, re-moderates once the runs for which moderation was unavailable, checks that the committed baseline is fresh, compares the run with the PR base's baseline, and posts the comparison as a sticky PR comment. It fails when:

- the committed baseline is stale, including when it records another moderator;
- precision or recall drops in any rejection reason × scope cell against the base, unless the PR has the `eval:accept-moderation-regression` label, which the comment then reports as overridden (add the label, then re-run the job). It's separate from `eval:accept-regression`, so one label never overrides both gates;
- the PR changes the labelled set together with moderation logic (the moderation adapters, `moderate.ts` or the Intentions domain);
- moderation is still unavailable for some labelled texts after the retry.

When the base has no baseline yet, its baseline can't be read in the current format, or the labelled set's fingerprint differs from the base's, it checks freshness only.

## Backfilling Translations

```sh
bun run backfill:translations
```

Stores an English Translation for every `pt` Intention in the Catalog that has none yet, the ones published before the sweeper started translating. It translates with Nova Lite and embeds with Titan on Bedrock, so it needs AWS credentials that may invoke both in `us-east-1`. It prints how many Translations it stored and how many failed, and exits 1 when any failed. It is idempotent: running it again skips the Intentions that already have a Translation and retries only the failures. Archived Intentions have left the Catalog, so they are never translated. When `POSTHOG_KEY` is set, it reports each model call's cost like the sweeper does.

Run it once per environment, after the deploy that adds Translations and before tiered search ships:

- **Locally:** against the dev database, with no `DATABASE_URL` set.
- **Prod:** with `DATABASE_URL` set to Neon's connection string (the `DATABASE_URL` deploy secret) and your own AWS credentials:

  ```sh
  DATABASE_URL=<neon url> AWS_REGION=us-east-1 bun run backfill:translations
  ```

## Architecture

### Infrastructure

![Infrastructure diagram](docs/diagrams/infrastructure.png)

The web app is a static SPA in S3. CloudFront serves it and sends `/api/*` to the `intercede-api` Lambda, so the app and the API share one origin. The API moderates and searches with Nova Lite and embeds with Titan, both on Bedrock, stores everything in Neon Postgres with pgvector, and checks Cloudflare Turnstile tokens. When an Intention is published, the API asynchronously invokes the `intercede-sweeper` Lambda, which archives Intentions published more than 180 days ago, drains the outbox into the Catalog and removes old Suggestions, Commitments and rate limit windows; EventBridge also runs it once a day, which makes that daily run the retention clock and picks up anything left over. Details: [docs/diagrams/infrastructure.md](docs/diagrams/infrastructure.md).

### Entities

![Entity diagram](docs/diagrams/entities.png)

Colours mark the owner: Intentions, Intercession or platform. A Visitor is an anonymous cookie id, not a table, and the link from a Requester to their Intentions is deliberately not stored. A published Intention reaches Intercession's Catalog through the outbox; Suggestions and Commitments point at the Catalog, and a Commitment needs a Suggestion from the last 24 hours. Details: [docs/diagrams/entity.md](docs/diagrams/entity.md).

The API's internal design and the domain model are in [docs/diagrams/api-design.md](docs/diagrams/api-design.md) and [docs/diagrams/domain.md](docs/diagrams/domain.md).

## Infrastructure

Terraform lives in `infra/`. Start with `infra/bootstrap`, which a human applies once; see its README.
