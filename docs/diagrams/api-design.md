# API software design (apps/api)

The API is a modular monolith (ADR-0001). Each bounded context is a folder under `apps/api/src/<context>/` with `domain/`, `application/` and `adapters/{http,persistence,llm}/`. `platform/` is shared technical policy, not a context.

Dependency injection is functional: there are no classes. A "port" is a TypeScript function or object type, and an adapter is a `createX(...)` factory that returns that type. The composition roots wire everything together.

## 1. Module map and dependency direction

`A --> B` means "A imports B". Dashed arrows are type-only imports.

```mermaid
flowchart TB
    subgraph Roots["Composition roots"]
        HApi["handlers/api.ts<br/>(Lambda, streamHandle)"]
        HSweep["handlers/sweeper.ts<br/>(Lambda)"]
        Dev["dev.ts / dev-sweep.ts<br/>(Bun, local)"]
        App["app.ts<br/>createApp(deps) -> Hono /api<br/>exports AppType"]
        Sweep["sweep.ts<br/>createSweep(deps),<br/>createSweeperHandler(deps)"]
    end

    subgraph Intentions["intentions/ (bounded context)"]
        IIndex["index.ts<br/>(public surface)"]
        IHttp["adapters/http<br/>routes.ts"]
        IApp["application<br/>submit-intention, follow-up,<br/>drain-outbox, moderate (port),<br/>intention-code"]
        ILlm["adapters/llm<br/>nova-moderator, anthropic-moderator"]
        IPers["adapters/persistence<br/>schema, intention-store, outbox-store"]
        IDom["domain<br/>intention, moderation-verdict,<br/>intention-event"]
    end

    subgraph Intercession["intercession/ (bounded context)"]
        XIndex["index.ts<br/>(public surface)"]
        XHttp["adapters/http<br/>routes.ts (search SSE),<br/>commit-routes.ts, most-needed-routes.ts"]
        XApp["application<br/>search, find-intentions, commit,<br/>suggest-most-needed,<br/>count-commitments, keep-catalog-in-step,<br/>embed (port), search-agent (port)"]
        XLlm["adapters/llm<br/>nova-search-agent, claude-search-agent,<br/>titan-embedder"]
        XPers["adapters/persistence<br/>schema, catalog-store,<br/>suggestion-store, commitment-store"]
        XDom["domain<br/>ranking, presentation,<br/>commitment, search-event"]
    end

    subgraph Platform["platform/ (not a context)"]
        PPorts["*-port.ts<br/>analytics, rate-limit, token-budget,<br/>signature, turnstile"]
        PImpl["implementations<br/>analytics, rate-limit, token-budget,<br/>signature, turnstile, database,<br/>visitor (cookie middleware)"]
        PResult["result.ts<br/>Result&lt;T, E&gt;"]
        PSchema["schema.ts<br/>rate_limit_counters"]
    end

    HApi --> App
    HApi --> IIndex
    HApi --> XIndex
    HApi --> PImpl
    HSweep --> Sweep
    HSweep --> XIndex
    HSweep --> PImpl
    Dev --> App
    Dev --> Sweep
    App --> IIndex
    App --> XIndex
    Sweep --> IIndex
    Sweep --> XIndex

    IIndex --> IHttp
    IIndex --> IApp
    IIndex --> ILlm
    IIndex -.-> IDom
    IHttp --> IApp
    IHttp --> PImpl
    ILlm --> IApp
    IApp --> IPers
    IApp --> IDom
    IPers --> IDom

    XIndex --> XHttp
    XIndex --> XApp
    XIndex --> XLlm
    XIndex -.-> XDom
    XHttp --> XApp
    XHttp --> XDom
    XHttp --> PImpl
    XLlm --> XApp
    XLlm --> XDom
    XApp --> XPers
    XApp --> XDom
    XPers --> XDom

    XApp -. "Language, IntentionEvent (types)" .-> IIndex
    XPers -. "Language (type)" .-> IIndex
    XLlm -. "languages" .-> IIndex

    IApp -.-> PPorts
    XApp -.-> PPorts
    IApp --> PResult
    XApp --> PResult
    IDom -.-> PResult
    PImpl --> PPorts
    PImpl --> PSchema
```

Notes:

- **Context boundaries.** Each context exposes only `index.ts`. This is enforced by dependency-cruiser (`.dependency-cruiser.cjs`, tested in `apps/api/src/boundaries.test.ts`) with the rules `context-via-index`, `domain-not-adapters`, `domain-no-framework`, `domain-platform-result-only`, `no-foreign-persistence` and `index-not-persistence`.
- **Cross-context direction is one way: Intercession → Intentions, types only.** Intentions never imports Intercession.
- **`createCountCommitments` link:** the port is declared in `intentions/application/follow-up.ts` and implemented in `intercession/application/count-commitments.ts`. `handlers/api.ts` and `dev.ts` join them.
- **Outbox link:** `createDrainOutbox(dispatch)` takes a `DispatchIntentionEvent` callback. `sweep.ts` passes `createKeepCatalogInStep` as that callback.
- **Sweep request link:** `createSubmitIntention` takes a `RequestSweep` port (`platform/sweeper-port.ts`) and calls it once its transaction has committed. `handlers/api.ts` passes the adapter that invokes the sweeper Lambda asynchronously; `dev.ts` passes one that runs `createSweep` in the same process, in the background.
- **No repository ports.** `application/` imports its own `adapters/persistence/*` directly and takes the concrete `Database` type (`platform/database.ts`). ADR-0003 says otherwise.
- **`domain/` is pure TypeScript.** Its only platform import is `result.ts`.

## 2. Ports and the adapters that implement them

`<|..` means "implements".

```mermaid
classDiagram
    direction LR

    class Moderate {
        <<port: intentions/application/moderate.ts>>
        call(text, analytics) Result~ModerationVerdict, ModerationUnavailable~
    }
    class NovaModerator {
        <<adapter: intentions/adapters/llm/nova-moderator.ts>>
        Bedrock Converse, nova-lite, tool record_verdict
    }
    class AnthropicModerator {
        <<adapter, not wired>>
        Claude Haiku via Bedrock SDK
    }
    Moderate <|.. NovaModerator
    Moderate <|.. AnthropicModerator

    class CountCommitments {
        <<port: intentions/application/follow-up.ts>>
        call(intentionId) Promise~number~
    }
    class createCountCommitments {
        <<intercession use case, via index.ts>>
        counts distinct visitors in commitments
    }
    CountCommitments <|.. createCountCommitments

    class DispatchIntentionEvent {
        <<port: intentions/application/drain-outbox.ts>>
        call(IntentionEvent) Result~void, unknown~
    }
    class createKeepCatalogInStep {
        <<intercession use case, via index.ts>>
        upsert or delete catalog row
    }
    DispatchIntentionEvent <|.. createKeepCatalogInStep

    class Embed {
        <<port: intercession/application/embed.ts>>
        call(text, analytics) Result~number[], EmbeddingUnavailable~
    }
    class TitanEmbedder {
        <<adapter: intercession/adapters/llm/titan-embedder.ts>>
    }
    Embed <|.. TitanEmbedder

    class SearchAgent {
        <<port: intercession/application/search-agent.ts>>
        call(SearchAgentTurn, analytics) AsyncIterable~AgentEvent~
    }
    class NovaSearchAgent {
        <<adapter: intercession/adapters/llm/nova-search-agent.ts>>
        ConverseStream, tools find_intentions,
        present_suggestions, ask_clarifying_question
    }
    class ClaudeSearchAgent {
        <<adapter, not wired>>
    }
    SearchAgent <|.. NovaSearchAgent
    SearchAgent <|.. ClaudeSearchAgent

    class VerifyTurnstile {
        <<port: platform/turnstile-port.ts>>
        call(token) Promise~boolean~
    }
    class TurnstileVerifier {
        <<adapter: platform/turnstile.ts>>
        POST siteverify, 5 s timeout
    }
    VerifyTurnstile <|.. TurnstileVerifier

    class RequestSweep {
        <<port: platform/sweeper-port.ts>>
        call() Result~void, unknown~
    }
    class LambdaSweepRequest {
        <<adapter: platform/sweeper.ts>>
        Lambda Invoke, InvocationType Event, 3 s timeout
    }
    RequestSweep <|.. LambdaSweepRequest

    class ConsumeRateLimit {
        <<port: platform/rate-limit-port.ts>>
        call(subject) Promise~boolean~
    }
    class RateLimit {
        <<adapter: platform/rate-limit.ts>>
        createSubmissionLimit (3/day)
        createSearchTurnLimit (20/hour)
        createMostNeededLimit (20/hour)
    }
    ConsumeRateLimit <|.. RateLimit

    class TokenBudget {
        <<port: platform/token-budget-port.ts>>
        isSpent() / spend(tokens)
    }
    class DailyTokenBudget {
        <<adapter: platform/token-budget.ts>>
        global 2M tokens/day, subject everyone
    }
    TokenBudget <|.. DailyTokenBudget

    class Signer {
        <<port: platform/signature-port.ts>>
        sign(payload) / verify(payload, sig)
    }
    class HmacSigner {
        <<adapter: platform/signature.ts>>
        HMAC-SHA256, 15 min lifetime
    }
    Signer <|.. HmacSigner

    class OpenAnalytics {
        <<port: platform/analytics-port.ts>>
        open() Analytics captureException,
        captureLlmGeneration, shutdown
    }
    class PostHogAnalytics {
        <<adapter: platform/analytics.ts>>
        posthog-node; disabled if no key
    }
    OpenAnalytics <|.. PostHogAnalytics
```

Notes:

- The use cases that consume the ports:
  - `createSubmitIntention` uses `Moderate`, `VerifyTurnstile`, `ConsumeRateLimit` and `RequestSweep`.
  - `createFindFollowUp` uses `CountCommitments`.
  - `createSearch` uses `Embed`, `SearchAgent`, `Signer`, `VerifyTurnstile`, `ConsumeRateLimit` and `TokenBudget`.
  - `createKeepCatalogInStep` uses `Embed`.
  - `createDrainOutbox` uses `DispatchIntentionEvent`.
  - `createSuggestMostNeeded` uses `ConsumeRateLimit`.
  - `createCommit` and `createCountCommitments` take only `Database`.
- Tests replace Bedrock, Turnstile, PostHog and the sweep request with fakes but use the real Postgres (ADR-0013, `docs/agents/testing.md`).
- If a renderer rejects this block, the likeliest causes are the commas inside `~...~` generics and the `/` and `:` inside the `<<...>>` labels.

## 3. Composition roots (wiring)

```mermaid
flowchart LR
    subgraph Infra["platform factories"]
        DB["createDatabase(DATABASE_URL)"]
        Probe["createDatabaseProbe"]
        AN["createPostHogAnalytics"]
        TS["createTurnstileVerifier"]
        SG["createHmacSigner(TRANSCRIPT_SIGNING_KEY)"]
        SL["createSubmissionLimit"]
        LSR["createLambdaSweepRequest(SWEEPER_FUNCTION_NAME)"]
        STL["createSearchTurnLimit"]
        MNL["createMostNeededLimit"]
        TB["createSearchTokenBudget"]
    end

    subgraph IntentionsExports["intentions/index.ts"]
        SI["createSubmitIntention"]
        FF["createFindFollowUp"]
        NM["createNovaModerator"]
        DO["createDrainOutbox"]
        IR["intentionRoutes"]
    end

    subgraph IntercessionExports["intercession/index.ts"]
        CS["createSearch"]
        CC["createCommit"]
        CCC["createCountCommitments"]
        NSA["createNovaSearchAgent"]
        TE["createTitanEmbedder"]
        KCS["createKeepCatalogInStep"]
        SMN["createSuggestMostNeeded"]
        SR["searchRoutes / commitRoutes /<br/>mostNeededRoutes"]
    end

    HApi["handlers/api.ts"] --> CA["createApp(deps)"]
    CA --> IR
    CA --> SR

    NM -- moderate --> SI
    TS -- verifyTurnstile --> SI
    SL -- consumeSubmissionLimit --> SI
    LSR -- requestSweep --> SI
    DB --> SI
    CCC -- countCommitments --> FF
    DB --> FF
    TE -- embed --> CS
    NSA -- agent --> CS
    SG -- transcriptSigner --> CS
    TS -- verifyTurnstile --> CS
    STL -- consumeSearchTurn --> CS
    TB -- tokenBudget --> CS
    DB --> CS
    DB --> CC
    MNL -- consumeMostNeeded --> SMN
    DB --> SMN
    Probe -- isDatabaseReachable --> CA
    AN -- openAnalytics --> CA
    SI --> CA
    FF --> CA
    CS --> CA
    CC --> CA
    SMN --> CA

    HSweep["handlers/sweeper.ts"] --> CSH["createSweeperHandler(deps)<br/>fails when events are left pending"]
    CSH --> CSw["createSweep(deps)"]
    DB --> CSw
    TE -- embed --> CSw
    AN -- openAnalytics --> CSw
    CSw --> DO
    CSw --> KCS
```

Notes:

- **`app.ts`** builds a chained Hono app with base path `/api`. It also:
  - opens a per-request `Analytics` and shuts it down after the response, or after the SSE stream ends;
  - maps uncaught errors to 500 and sends them to `captureException`;
  - mounts `/health`, the intention, search, commit and Most Needed routes;
  - exports `AppType` for the web app's Hono RPC client.
- **`handlers/api.ts`** reads secrets and settings at cold start (each `require*` throws if one is missing) and wraps the app in `streamHandle`.
- **`dev.ts`** mirrors `handlers/api.ts` on `Bun.serve`, with local fallbacks and an in-process background sweep.
- **HTTP routes** validate input with Zod, attach `visitorCookie` (`platform/visitor.ts`) and map each `Result` error kind to a status code:
  - `POST /intentions` returns 201, 422, 429, 403 or 503.
  - `POST /commitments` returns 201 or 422.
  - `POST /most-needed` returns 200, with the Suggestions it recorded, or 429, with nothing recorded. It is a POST so nothing prefetches or caches it.
  - `POST /search` always opens an SSE stream and reports errors as `error` events.

## 4. Sequence: Requester submits an Intention

```mermaid
sequenceDiagram
    autonumber
    actor R as Requester (browser)
    participant H as intentions/adapters/http/routes.ts
    participant V as platform/visitor.ts
    participant U as submit-intention.ts
    participant T as Turnstile adapter
    participant L as Submission limit (rate_limit_counters)
    participant M as NovaModerator (Bedrock Nova Lite)
    participant S as intention-store.ts
    participant DB as Postgres
    participant Q as RequestSweep adapter (Lambda)

    R->>H: POST /api/intentions {text, turnstileToken}
    H->>V: read or set intercede_visitor cookie
    H->>H: Zod: text trimmed, 10..1000 chars
    H->>U: submitIntention({text, token, visitorId})
    U->>T: verify(token)
    alt token invalid
        U-->>H: error verification_failed
        H-->>R: 403
    end
    U->>L: consume(visitorId) [3 per day]
    alt over limit
        H-->>R: 429 limit_reached
    end
    U->>M: moderate(text)
    alt Bedrock unavailable
        H-->>R: 503 moderation_unavailable
    else verdict not publishable
        H-->>R: 422 rejected {reasons} (nothing stored)
    end
    U->>S: publish({text, language from verdict})
    S->>S: issueIntentionCode() INT-XXXXX
    S->>DB: BEGIN; INSERT intentions; INSERT outbox IntentionPublished; COMMIT
    Note over S,DB: retries up to 5 times on intentions_code_unique clash
    U->>Q: requestSweep() [waits only for Lambda to accept]
    opt request failed
        U->>U: captureException (the event stays in the outbox)
    end
    H-->>R: 201 {status: published, code}
```

## 5. Sequence: Intercessor search turn (SSE)

```mermaid
sequenceDiagram
    autonumber
    actor I as Intercessor (browser)
    participant H as intercession/adapters/http/routes.ts
    participant S as search.ts (createSearch)
    participant G as Guards: Signer, Turnstile, TokenBudget, turn limit
    participant A as NovaSearchAgent (Bedrock ConverseStream)
    participant F as find-intentions.ts + ranking.ts
    participant E as TitanEmbedder
    participant DB as Postgres (catalog, suggestions)

    I->>H: POST /api/search {entry, turnstileToken? | clarification+sig? | transcript+sig?}
    H->>S: search(request) and open SSE stream
    S->>G: first Entry: verify Turnstile.<br/>Refinement or answer: verify HMAC signature
    S->>G: tokenBudget.isSpent()? consumeSearchTurn(visitorId)?
    alt refused
        S-->>I: event error {invalid_transcript | verification_failed | limit_reached}
    end
    S-->>I: event status {searching}
    loop agent rounds (up to 3 find_intentions calls in total)
        S->>A: turn {transcript, entry, clarification, steps, mustPresent}
        A-->>S: note_delta*
        S-->>I: event note_delta
        alt tool find_intentions
            A-->>S: calls [{query, language}]
            S->>F: find(query, language, visitorId)
            F->>E: embed(query)
            F->>DB: top 30 by cosine distance, same language,<br/>flag alreadySuggested
            F->>F: rank: drop similarity below 0.25,<br/>penalise seen by 0.15, boost Unattended by 0.10, keep 10
            F-->>S: FoundIntention[] fed back as a step
        else tool present_suggestions
            A-->>S: [{intentionId, whyNote}]
            S->>S: toSuggestions: keep only ids found this request, max 5
            opt none left
                S->>DB: fallback: Unattended oldest first,<br/>then fewest Commitments, in language
            end
            S->>DB: INSERT suggestions (visitorId, intentionId)
            S->>DB: count Unattended among the shown
            S-->>I: event suggestions {match, suggestions, unattended, signature if Refinements remain}
            S-->>I: event done
        else tool ask_clarifying_question (first turn only)
            S-->>I: event question {question, signature}
            S-->>I: event done
        end
    end
    S->>DB: tokenBudget.spend(tokens used)
```

## 6. Sequence: commit

```mermaid
sequenceDiagram
    autonumber
    actor I as Intercessor (browser)
    participant H as commit-routes.ts
    participant C as commit.ts
    participant DB as Postgres

    I->>H: POST /api/commitments {intentionIds[1..20]}
    H->>C: commit({visitorId, intentionIds})
    C->>DB: BEGIN
    C->>DB: SELECT catalog JOIN suggestions<br/>WHERE this visitor, suggested within last 24 h
    alt any id not suggested
        C->>DB: ROLLBACK
        H-->>I: 422 not_suggested {intentionIds}
    else all committable
        C->>DB: INSERT commitments ON CONFLICT DO NOTHING; COMMIT
        H-->>I: 201 committed {commitments}
    end
```

## 7. Sequence: sweeper archives aged-out Intentions, keeps the Catalog in step and removes old history

```mermaid
sequenceDiagram
    autonumber
    participant EB as API after publishing / EventBridge Scheduler (daily)
    participant SW as handlers/sweeper.ts + sweep.ts
    participant AR as archive-aged-out.ts (Intentions)
    participant DO as drain-outbox.ts (Intentions)
    participant K as keep-catalog-in-step.ts (Intercession)
    participant RH as remove-aged-visitor-history.ts (Intercession)
    participant E as TitanEmbedder
    participant DB as Postgres

    EB->>SW: invoke (async)
    SW->>AR: archiveAgedOut()
    AR->>DB: BEGIN; UPDATE intentions SET status = 'archived'<br/>WHERE status = 'published' AND published_at < now() - 180 days;<br/>INSERT one IntentionArchived outbox row each; COMMIT
    SW->>DO: drainOutbox(dispatch = K)
    DO->>DB: SELECT outbox WHERE processed_at IS NULL ORDER BY occurred_at
    loop each pending event
        alt an earlier event for this Intention failed this tick
            DO->>DO: skip (keeps per-Intention order)
        else
            DO->>K: dispatch(event)
            alt IntentionPublished
                K->>E: embed(text)
                K->>DB: UPSERT catalog by intention_id
            else IntentionArchived
                K->>DB: DELETE catalog row
            end
            DO->>DB: UPDATE outbox SET processed_at = now()
        end
    end
    SW->>RH: removeAgedVisitorHistory()
    RH->>DB: BEGIN; UPDATE commitment_counts that are short of count distinct visitors (locked in intention_id order);<br/>INSERT missing commitment_counts ON CONFLICT DO NOTHING; COMMIT
    RH->>DB: BEGIN; DELETE commitments WHERE committed_at < now() - 180 days;<br/>DELETE suggestions WHERE suggested_at < now() - 180 days; COMMIT
    SW->>DB: DELETE rate_limit_counters WHERE window_start < now() - 2 days
    SW->>SW: log "A archived, N dispatched, M left, S, C and W removed"
    opt M > 0
        SW-->>EB: fail, so Lambda retries (two more attempts by default)
    end
```
