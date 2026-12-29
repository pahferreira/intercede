# Prod

The production stack, in `us-east-1` (ADR-0009). It creates:

- `intercede` on Neon: Postgres 18 (ADR-0003) in `aws-us-east-1`, with the `main` branch, the `intercede` role and the `intercede` database. Its primary compute is fixed at 0.25 CU so a spike can't drain the free plan's 100 CU-hours. It has `prevent_destroy`.
- `intercede-api`: the API Lambda on `nodejs24.x` ARM64 (ADR-0002) with an IAM-only Function URL that streams responses. Terraform creates it with placeholder code and ignores `filename` and `environment`; the deploy job ships the code and the secrets (ADR-0010). Its role, `intercede-api`, carries the workload boundary from bootstrap and may invoke `intercede-sweeper`, and no other function. `api_reserved_concurrency` can reserve concurrency to cap how many requests run at once (ADR-0012).
- `/aws/lambda/intercede-api`: the API's log group, kept for 7 days.
- `intercede-sweeper`: the outbox and retention sweeper Lambda (ADR-0005, ADR-0018), same runtime and bundle as the API, created and released the same way. The API invokes it asynchronously after each publication, and it fails when it leaves events pending, so Lambda retries it (two more attempts by default). An event that fails 5 times is no longer retried and raises a `StuckIntentionError` in PostHog (ADR-0005); see [Releasing a stuck event](#releasing-a-stuck-event). Its role, `intercede-sweeper`, carries the workload boundary and may call Titan Text Embeddings v2 on Bedrock (ADR-0004). It reaches Neon through the `DATABASE_URL` the deploy job injects, so it needs no AWS permission for the database. Its log group, `/aws/lambda/intercede-sweeper`, is kept for 7 days.
- `intercede-sweeper` on EventBridge Scheduler: invokes the sweeper through the `intercede-sweeper-scheduler` role, which may invoke only that function. It runs on `var.sweeper_schedule_expression`, `rate(1 day)` by default, as a safety net for events left when the API's call or its retries failed, and as the retention clock: each sweep archives the Intentions published more than 180 days ago and removes Suggestions, Commitments and rate limit windows past their age (ADR-0018), so a slower schedule delays both. The schedule itself doesn't retry an invocation Lambda refuses: the next publication or daily run picks up whatever is left.
- `intercede-monthly`: an AWS Budgets cost budget over the whole AWS account's spend, not just this stack's, that emails when the month's actual spend passes each alert threshold (ADR-0012).
- `intercede-web-<account-id>`: the private S3 bucket the SPA is served from.
- One CloudFront distribution on `useintercede.app`:
  - `/api/*` goes to the Function URL through origin access control, uncached.
  - `/ingest/*` goes to PostHog (`/ingest/static/*` to its assets host), uncached and without the `/ingest` prefix.
  - Everything else is the SPA from the bucket through origin access control; paths without a file extension get `index.html`.
- An ACM certificate in `us-east-1`, validated through DNS, and `A`/`AAAA` alias records in the `useintercede.app` zone. The zone is looked up, not owned.

## Variables

| Variable                       | Default        | Purpose                                                                                                                                                  |
| ------------------------------ | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `budget_alert_email`           | none, required | Address AWS Budgets emails at each threshold.                                                                                                            |
| `budget_alert_thresholds`      | `[1, 5, 10]`   | Monthly spend in USD that triggers an email (ADR-0012). The highest is the budget's limit. At most 5, the AWS Budgets limit on notifications per budget. |
| `api_reserved_concurrency`     | `null`         | Concurrent executions reserved for, and capping, the API Lambda. Null leaves it unreserved; otherwise at least 1.                                        |
| `sweeper_reserved_concurrency` | `null`         | Concurrent executions reserved for, and capping, the sweeper Lambda. Null leaves it unreserved; otherwise at least 1.                                    |
| `sweeper_schedule_expression`  | `rate(1 day)`  | How often EventBridge Scheduler runs the sweeper, as a `rate()` or `cron()` expression. Keep it above 5 minutes, or Neon never suspends (ADR-0005).      |

Pass `budget_alert_email` as `TF_VAR_budget_alert_email` (or `-var`) to every `plan` and `apply`, so the address stays out of the repository. The variable is sensitive, so plans, including the one CI posts on public pull requests, don't print it.

Both reservations default to null because Lambda refuses a reservation that leaves fewer than 10 unreserved executions in the account, and new accounts start with a limit of 10, which leaves nothing to reserve: until it is raised, the account limit is the cap. Once Service Quotas raises "Concurrent executions" (`L-B99A9384`), set `api_reserved_concurrency = 5` and `sweeper_reserved_concurrency = 1`, keeping their sum at least 10 below `aws lambda get-account-settings`' `ConcurrentExecutions`.

Budgets evaluates spend a few times a day, so an alert can arrive hours after the threshold is crossed.

## Request bodies through Lambda OAC

CloudFront signs requests to the Function URL but does not hash the body. A `PUT` or `POST` with a body is rejected unless the client sends `x-amz-content-sha256` with the SHA-256 hex digest of the body. Every write endpoint added under `/api/*` must have its client send that header.

## Secrets in state

Terraform never sets the Lambda's environment. The Neon provider does store the project's default role password and connection URIs in state (`neon_project.main`), because the Neon API returns them on creation. The state bucket is private, encrypted and TLS-only; this stack has no outputs that expose them. ADR-0010 allows this exception.

## Apply

A human applies this stack the first time, with their own AWS credentials and a Neon API key:

```sh
export NEON_API_KEY=<neon api key>
export TF_VAR_budget_alert_email=<alert address>
cd infra/envs/prod
terraform init -backend-config="bucket=<state_bucket_name>"
terraform apply
```

`<state_bucket_name>` is the bootstrap output, `intercede-tfstate-<account-id>`. The bucket is passed at `init` because it holds the account id.

Then check that a fresh plan is clean:

```sh
terraform plan -detailed-exitcode
```

Exit code `0` means no changes. Anything else is drift to fix before closing the ticket.

## Deploy

After the first apply, `.github/workflows/deploy.yml` deploys every push to `main` that changes more than Markdown, and runs again on demand from the Actions tab. One job, assuming `AWS_APPLY_ROLE_ARN`, runs in order:

1. `terraform apply` on this stack, reading the function names, web bucket, distribution and site URL from its outputs.
2. Drizzle migrations against Neon. `DATABASE_URL` is the pooled connection string; migrations use the direct one, the same URL without `-pooler` in the host. The job fails if the secret has no `-pooler` host.
3. The API and sweeper builds, each zipped with its source map and shipped after their environment, so new code never starts without a setting it requires. The environment goes through `update-function-configuration` (ADR-0010): `DATABASE_URL` and `POSTHOG_KEY` for both the API and the sweeper, and `TURNSTILE_SECRET_KEY`, `TRANSCRIPT_SIGNING_KEY` and `SWEEPER_FUNCTION_NAME` (from the Terraform output) for the API.
4. The web build, synced to the bucket (hashed `assets/` cached for a year, everything else `no-cache`), then a CloudFront invalidation of `/*`. Old hashed assets stay, so pages already open keep loading their chunks.
5. A check that `/api/health` and `/` answer on `useintercede.app`.

Every step is safe to re-run. A new run waits for the one in progress, and only the latest waiting run goes ahead.

| Name                              | Kind     | Used for                                      |
| --------------------------------- | -------- | --------------------------------------------- |
| `AWS_APPLY_ROLE_ARN`              | variable | The role the job assumes through GitHub OIDC. |
| `TF_STATE_BUCKET`                 | variable | `terraform init`'s backend bucket.            |
| `NEON_API_KEY`                    | secret   | The Neon provider.                            |
| `BUDGET_ALERT_EMAIL`              | secret   | `TF_VAR_budget_alert_email`.                  |
| `DATABASE_URL`                    | secret   | Neon's pooled connection string.              |
| `POSTHOG_KEY`                     | secret   | The API's environment and the web build.      |
| `CLOUDFLARE_TURNSTILE_SECRET_KEY` | secret   | The API's `TURNSTILE_SECRET_KEY`.             |
| `CLOUDFLARE_TURNSTILE_SITE_KEY`   | secret   | The web build's `TURNSTILE_SITE_KEY`.         |
| `TRANSCRIPT_SIGNING_KEY`          | secret   | The API's HMAC key for chat transcripts.      |

Some releases need a one-off command run by hand after their deploy. The deploy that adds Translations needs `bun run backfill:translations` against Neon once, before tiered search ships; see "Backfilling Translations" in the root README.

After a deploy, `terraform plan -detailed-exitcode` must still exit `0`: the new code and environment don't show up as changes.

## Releasing a stuck event

A `StuckIntentionError` in PostHog names an outbox event that failed 5 times and is no longer retried, with its Intention's later events held behind it (ADR-0005). Once the cause is fixed, reset the event against Neon so the next sweep claims it again, with the event id from PostHog:

```sql
update intentions.outbox
set attempts = 0, claimed_until = null
where id = '<event id>' and processed_at is null;
```

The next publication or daily run picks it up; to run it sooner, invoke `intercede-sweeper` once with `aws lambda invoke --function-name intercede-sweeper --invocation-type Event /dev/null`.

## Drift

`.github/workflows/terraform-drift.yml` plans this stack every Monday at 06:17 UTC, and on demand from the Actions tab on `main`. It assumes `AWS_PLAN_ROLE_ARN`, the read-only role, and reads the same variables and secrets as the plan in CI. Bootstrap keeps its state locally, so it isn't planned.

The plan runs with `-detailed-exitcode` and its output is discarded, since the plan role reads Lambda configuration and the output can hold ADR-0010 secrets. On drift the job fails and opens an issue labelled `terraform-drift`, listing only the resource addresses and their planned actions. Later runs update that issue instead of opening another, and the first run with no changes closes it. To see the changes, run `terraform plan` locally.

## Checks

```sh
terraform init -backend=false
terraform validate
terraform test
```

`terraform test` runs against mocked AWS and Neon providers and needs no credentials.
