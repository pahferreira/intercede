# Infrastructure diagram

Runtime components, hosting and deploy pipeline, as defined in `infra/` and `.github/workflows/`.

```mermaid
flowchart LR
    subgraph Client["Visitor's browser"]
        SPA["Web SPA<br/>React 19 + TanStack Router/Query<br/>Lingui en / pt-BR<br/>apps/web"]
        Store[("localStorage / sessionStorage<br/>Locale, Intention Codes,<br/>remembered Commitments")]
        TSWidget["Turnstile widget<br/>(script from challenges.cloudflare.com)"]
        SPA --- Store
        SPA --- TSWidget
    end

    subgraph AWS["AWS account, us-east-1"]
        R53["Route 53<br/>zone useintercede.app (looked up, not owned)<br/>A/AAAA alias useintercede.app"]
        ACM["ACM certificate<br/>(DNS-validated)"]

        subgraph CF["CloudFront distribution (single origin host)"]
            CFDefault["default + /intention/*<br/>CachingOptimized<br/>fn: spa-routes -> /index.html"]
            CFApi["/api/*<br/>CachingDisabled<br/>OAC sigv4 to Lambda"]
            CFIngest["/ingest/* and /ingest/static/*<br/>CachingDisabled<br/>fn: strip-ingest-prefix"]
        end

        S3Web[("S3 bucket intercede-web-ACCOUNT<br/>private, OAC read only")]

        subgraph LambdaApi["Lambda intercede-api<br/>nodejs24.x arm64, 512 MB, 30 s<br/>Function URL: AWS_IAM, RESPONSE_STREAM"]
            Hono["Hono app /api<br/>POST /intentions<br/>GET /intentions/:code<br/>POST /search (SSE)<br/>POST /commitments<br/>GET /health"]
        end

        Scheduler["EventBridge Scheduler<br/>rate(1 day)"]

        subgraph LambdaSweeper["Lambda intercede-sweeper<br/>nodejs24.x arm64, 512 MB, 60 s"]
            Sweep["drain outbox -> keep Catalog in step"]
        end

        subgraph Bedrock["Amazon Bedrock"]
            Nova["Nova Lite<br/>amazon.nova-lite-v1:0<br/>Moderation + search agent"]
            Titan["Titan Text Embeddings v2<br/>amazon.titan-embed-text-v2:0<br/>512 dims"]
        end

        CW["CloudWatch Logs<br/>7-day retention"]
        Budgets["AWS Budgets<br/>email alerts at $1 / $5 / $10"]
    end

    subgraph Neon["Neon (aws-us-east-1)"]
        PG[("Postgres 18 + pgvector<br/>pooled connection (PgBouncer)<br/>schemas: intentions, intercession, platform")]
    end

    Turnstile["Cloudflare Turnstile<br/>siteverify API"]
    PostHog["PostHog US cloud<br/>us.i.posthog.com<br/>us-assets.i.posthog.com"]

    subgraph CICD["GitHub"]
        GHA["GitHub Actions<br/>ci.yml, deploy.yml"]
        Secrets["GitHub Secrets<br/>DATABASE_URL, POSTHOG_KEY,<br/>TURNSTILE keys, TRANSCRIPT_SIGNING_KEY,<br/>NEON_API_KEY, BUDGET_ALERT_EMAIL"]
    end

    subgraph Bootstrap["infra/bootstrap (AWS)"]
        StateBucket[("S3 Terraform state bucket<br/>versioned, encrypted")]
        Roles["IAM roles plan / apply<br/>via shared GitHub OIDC provider<br/>+ workload permissions boundary"]
    end

    SPA -- "HTTPS" --> R53
    R53 --> CF
    ACM -.-> CF
    CFDefault -- "GetObject" --> S3Web
    CFApi -- "InvokeFunctionUrl (signed)" --> Hono
    CFIngest -- "proxy" --> PostHog
    SPA -. "browser analytics via /ingest" .-> CFIngest
    TSWidget -. "challenge" .-> Turnstile

    Hono -- "verify token" --> Turnstile
    Hono -- "InvokeModel (+Stream)" --> Nova
    Hono -- "InvokeModel" --> Titan
    Hono -- "Drizzle + postgres.js" --> PG
    Hono -- "LLM metrics, exceptions<br/>(posthog-node, no content)" --> PostHog
    Hono --> CW

    Hono -- "invoke async after publishing" --> Sweep
    Scheduler -- "invoke daily" --> Sweep
    Sweep -- "read outbox, write Catalog" --> PG
    Sweep -- "InvokeModel" --> Titan
    Sweep -- "exceptions, metrics" --> PostHog
    Sweep --> CW

    GHA -- "assume role (OIDC)" --> Roles
    GHA -- "terraform apply" --> AWS
    GHA -- "terraform (neon provider)" --> Neon
    GHA -- "state + lock" --> StateBucket
    GHA -- "drizzle-kit migrate<br/>(direct, non-pooled URL)" --> PG
    GHA -- "update code + env vars" --> LambdaApi
    GHA -- "update code + env vars" --> LambdaSweeper
    GHA -- "s3 sync + invalidation" --> S3Web
    Secrets -.-> GHA
```

## Notes

- **Web SPA**:
  - React 19, Vite, Tailwind 4, TanStack Router/Query and Lingui.
  - Routes: `/` (submit), `/pray` (search chat), `/pray/committed` and `/intention/$code` (follow-up).
  - Calls the API through Hono RPC `hc<AppType>` (ADR-0011).
  - Files: `apps/web/src/router.tsx`, `apps/web/src/api.ts`, `apps/web/vite.config.ts`.
- **Browser storage**:
  - `localStorage` holds the Locale, Intention Codes and the submit gate.
  - `sessionStorage` holds remembered Commitments.
  - The transcript is client-side only (ADR-0008).
  - Files: `apps/web/src/i18n.ts`, `follow-ups.ts`, `submit-gate.ts`, `commitments.ts`.
- **Route 53 and ACM**: the existing zone `useintercede.app` is looked up by Terraform, not owned. It holds the A/AAAA alias to CloudFront and the DNS-validated certificate (`infra/envs/prod/dns.tf`).
- **CloudFront**: one distribution, so everything is same-origin. That means no CORS and an httpOnly Visitor cookie (ADR-0009). Behaviours (`infra/envs/prod/cdn.tf`):
  - The default and `/intention/*` serve the SPA from S3. `/intention/*` also adds a `noindex` header.
  - `/api/*` goes to the Lambda Function URL, signed with OAC sigv4, with no caching.
  - `/ingest/*` proxies to PostHog so ad blockers don't drop analytics.
- **S3 web bucket**: private, readable only through CloudFront OAC, TLS-only (`infra/envs/prod/web.tf`).
- **Lambda `intercede-api`**:
  - The Hono app wrapped in `streamHandle` for SSE streaming.
  - Built with `bun build --target=node`.
  - Its IAM role may call Bedrock only on Nova Lite and Titan, and invoke only `intercede-sweeper`.
  - Files: `infra/envs/prod/api.tf`, `apps/api/src/handlers/api.ts`, `apps/api/src/app.ts`.
- **Lambda `intercede-sweeper`**:
  - Same bundle, entry `sweeper.handler`.
  - Archives the Intentions published more than 180 days ago (ADR-0018), then drains the outbox, embeds with Titan, and upserts or deletes Catalog rows. Then it recounts the prayer counts and removes Suggestions and Commitments older than 180 days and rate limit windows older than 2 days. Idempotent.
  - The API invokes it asynchronously right after an Intention is published, so a new Intention normally reaches the Catalog within seconds (ADR-0005).
  - Overlapping sweeps claim each pending event for one of them (ADR-0005). It fails when any event is left pending, so Lambda retries it (two more attempts by default). After that, the event waits for the next publication or the daily run. An event that fails 5 times is no longer retried and raises a stuck Intention alert in PostHog.
  - Files: `infra/envs/prod/sweeper.tf`, `apps/api/src/handlers/sweeper.ts`, `apps/api/src/sweep.ts`.
- **EventBridge Scheduler**: runs the sweeper once a day as a safety net and the retention clock, without retrying an invocation Lambda refuses (`sweeper.tf`).
- **Bedrock**:
  - Nova Lite handles moderation through a verdict tool, and the bounded search agent through the `find_intentions` and `present_suggestions` tools.
  - Titan v2 makes the embeddings.
  - The Claude adapters exist in code but are not wired (ADR-0004).
  - Files: `apps/api/src/intentions/adapters/llm/`, `apps/api/src/intercession/adapters/llm/`.
- **Neon Postgres**:
  - Postgres 18 with pgvector, created by the Terraform `neon` provider.
  - The app uses the pooled URL. Migrations use the direct (non-pooled) URL because PgBouncer runs in transaction mode.
  - Files: `infra/envs/prod/database.tf`, `apps/api/src/platform/database.ts`, `apps/api/drizzle/`, `.github/workflows/deploy.yml`.
- **Cloudflare Turnstile**: the widget runs in the browser. The server checks the token with `siteverify` on submission and on the first Entry (`apps/web/src/turnstile.ts`, `apps/api/src/platform/turnstile.ts`).
- **PostHog**:
  - Browser analytics go through `/ingest`.
  - The Lambdas send LLM metrics and exceptions with `posthog-node`, never prompt or Entry content (ADR-0008).
  - Files: `apps/web/src/analytics.ts`, `apps/api/src/platform/analytics.ts`.
- **CloudWatch Logs**: one log group per Lambda, kept 7 days.
- **AWS Budgets**: emails at $1, $5 and $10 (`infra/envs/prod/budgets.tf`).
- **GitHub Actions**:
  - `deploy.yml` steps, in order:
    1. terraform apply
    2. migrate
    3. build and release both Lambdas, with code and env vars from GitHub Secrets (ADR-0010)
    4. web build
    5. S3 sync and CloudFront invalidation
    6. health check of `/api/health`
  - `ci.yml` runs the tests against a pgvector service container.
  - Files: `.github/workflows/`, `.github/scripts/deploy-lambda.sh`.
- **Bootstrap**: the Terraform state bucket, the plan and apply IAM roles that trust the shared GitHub OIDC provider, and the workload permissions boundary (`infra/bootstrap/main.tf`).

Runtime env vars:

- API Lambda: `DATABASE_URL`, `POSTHOG_KEY`, `TURNSTILE_SECRET_KEY`, `TRANSCRIPT_SIGNING_KEY` and `SWEEPER_FUNCTION_NAME`. Optional: `POSTHOG_HOST`, `SUBMISSIONS_PER_VISITOR_PER_DAY`, `SEARCH_TURNS_PER_VISITOR_PER_HOUR`, `MOST_NEEDED_PER_VISITOR_PER_HOUR` and `SEARCH_TOKENS_PER_DAY`.
- Sweeper Lambda: `DATABASE_URL` and `POSTHOG_KEY`.
- Web build: `POSTHOG_KEY` and `TURNSTILE_SITE_KEY`.

Local development is not drawn: `docker-compose.yml` runs `pgvector/pgvector:0.8.7-pg18`, and the Vite dev server proxies `/api` and `/ingest` the way CloudFront does. The Scripture context is Phase 2 and not built, so it is left out.
