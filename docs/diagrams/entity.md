# Entity diagram

Tables and columns as defined in code (Drizzle schemas and migrations). For the conceptual model, see [domain.md](domain.md).

```mermaid
erDiagram
    VISITOR {
        uuid visitorId "httpOnly cookie intercede_visitor, 1 year; NOT a table"
    }

    INTENTION {
        uuid id PK "gen_random_uuid()"
        text code UK "Intention Code, e.g. INT-7K3QD"
        text text "10 to 1000 chars"
        text language "pt | en"
        text status "published | archived"
        timestamptz published_at "default now()"
    }

    OUTBOX_EVENT {
        uuid id PK
        text type "IntentionPublished | IntentionArchived"
        jsonb payload "intentionId, text, language, publishedAt"
        timestamptz occurred_at
        timestamptz processed_at "null = pending"
        timestamptz claimed_until "lease of the sweep dispatching it"
        int attempts "failed after 5 = stuck"
    }

    CATALOG_ENTRY {
        uuid intention_id PK "same value as INTENTION.id"
        text text "copy of the Intention text"
        text language "pt | en"
        vector embedding "vector(512), Titan v2"
    }

    SUGGESTION {
        uuid visitor_id "Intercessor"
        uuid intention_id
        timestamptz suggested_at "no PK; indexed (visitor, intention, at) and (at)"
    }

    COMMITMENT {
        uuid visitor_id PK "Intercessor"
        uuid intention_id PK "indexed (intention, visitor)"
        date committed_on PK "UTC day; 1 per Visitor per Intention per day"
        timestamptz committed_at "indexed"
    }

    COMMITMENT_COUNT {
        uuid intention_id PK "same value as INTENTION.id"
        int intercessors "distinct Visitors who committed"
    }

    RATE_LIMIT_COUNTER {
        text action PK "submission | search_turn | search_tokens"
        text subject PK "visitorId, or 'everyone' for search_tokens"
        timestamptz window_start PK "UTC day or hour bucket"
        int count
    }

    VISITOR |o..o{ INTENTION : "leaves as Requester (link NOT stored)"
    INTENTION ||--|{ OUTBOX_EVENT : "announces (same transaction)"
    OUTBOX_EVENT }o--o| CATALOG_ENTRY : "sweeper upserts / deletes"
    INTENTION ||--o| CATALOG_ENTRY : "projected while Published"
    CATALOG_ENTRY |o--o{ SUGGESTION : "shown to Intercessor"
    CATALOG_ENTRY |o--o{ COMMITMENT : "prayed for"
    INTENTION ||--o| COMMITMENT_COUNT : "counted by"
    VISITOR ||--o{ SUGGESTION : "receives"
    VISITOR ||--o{ COMMITMENT : "makes as Intercessor"
    VISITOR ||--o{ RATE_LIMIT_COUNTER : "is the subject of"
```

## Notes

There are no foreign keys anywhere (ADR-0001: no cross-schema joins or FKs). Every relationship is logical, through a shared `intention_id` or `visitor_id` value. Solid lines are links the code queries or writes; dotted lines are conceptual links that are deliberately not stored. There is one Postgres schema per context: `intentions`, `intercession` and `platform`.

- **Visitor** (not a table): a random UUID stored in the httpOnly cookie `intercede_visitor`. The same Visitor can be a Requester and an Intercessor. Defined in `apps/api/src/platform/visitor.ts`.
- **Intention** (`intentions.intentions`):
  - Created only after a publishable Moderation Verdict; rejected text is never stored.
  - Lifecycle is `published` → `archived`, with no Pending state. The sweep archives it 180 days after `published_at` (ADR-0018).
  - Carries a unique public Intention Code: `INT-` plus 5 characters.
  - Files: `apps/api/src/intentions/adapters/persistence/schema.ts`, `apps/api/src/intentions/domain/intention.ts`, migrations 0001 and 0003.
- **Outbox event** (`intentions.outbox`):
  - Transactional outbox. The `IntentionPublished` row is written in the same transaction as the Intention insert, and the `IntentionArchived` row in the same transaction as the archive.
  - `processed_at` is set once the Catalog has caught up.
  - `claimed_until` is the lease of the sweep dispatching the event, and `attempts` counts its dispatches. An event that fails 5 times is no longer claimed (ADR-0005). Migration 0011.
  - Files: `apps/api/src/intentions/domain/intention-event.ts`, `apps/api/src/intentions/adapters/persistence/intention-store.ts`.
- **Catalog entry** (`intercession.catalog`):
  - Intercession's own copy of a Published Intention: text, language and a 512-dimension embedding.
  - Upserted on `IntentionPublished`, deleted on `IntentionArchived`.
  - Files: `apps/api/src/intercession/adapters/persistence/schema.ts`, `catalog-store.ts`, `apps/api/src/intercession/application/keep-catalog-in-step.ts`, migration 0002.
- **Suggestion** (`intercession.suggestions`):
  - A log of which Intention was shown to which Visitor and when, appended to as Suggestions are made. The server records it, never the client.
  - Used to penalise already-seen Intentions in ranking, and to allow a Commitment only within 24 hours of the Suggestion.
  - The sweep removes it 180 days after `suggested_at` (`visitorHistoryKeptDays`, ADR-0018).
  - Files: `suggestion-store.ts`, `apps/api/src/intercession/domain/visitor-history.ts`, migrations 0005 and 0010.
- **Commitment** (`intercession.commitments`):
  - The composite key allows one per Visitor per Intention per UTC day (insert with `ON CONFLICT DO NOTHING`). A batch holds up to 20 ids.
  - The sweep removes it 180 days after `committed_at` (`visitorHistoryKeptDays`, ADR-0018), right after recounting the Commitment counts in their own transaction, so removing it never lowers a count.
  - Files: `commitment-store.ts`, `apps/api/src/intercession/domain/commitment.ts`, migrations 0006 and 0010.
- **Commitment count** (`intercession.commitment_counts`):
  - The prayer count on the follow-up page: the number of distinct Visitors who committed to the Intention. A missing row means 0. The follow-up shows the larger of this and the distinct Visitors in the Commitment rows still kept.
  - Kept beside the Catalog, not in it, so it survives archiving (ADR-0005). Raised by one inside the Commit transaction when a Visitor commits to an Intention for the first time. Each sweep recounts it from the Commitments and keeps the larger number, before removing the Commitments older than 180 days. Rows are never deleted, not even when the Intention is archived or its Commitments are gone.
  - Migration 0009 filled it from the Commitments that existed then. Most Needed and ranking still count Commitment rows.
  - Files: `commitment-store.ts`, migration 0009.
- **Rate limit counter** (`platform.rate_limit_counters`): a fixed-window counter with four actions.
  - `submission`: per Visitor per day, default 3.
  - `search_turn`: per Visitor per hour, default 20.
  - `most_needed`: per Visitor per hour, default 20.
  - `search_tokens`: a global daily budget with subject `everyone`, default 2,000,000.
  - The sweep removes windows whose `window_start` is more than 2 days old (`rateLimitWindowsKeptDays`, ADR-0018). The longest window is a day, so a window in force is never removed.
  - Files: `apps/api/src/platform/schema.ts`, `rate-limit.ts`, `token-budget.ts`, migration 0004.

Not stored, so not drawn as tables:

- **Moderation Verdict**: rejection reasons are `spam`, `abuse`, `personal_data` and `off_topic` (`apps/api/src/intentions/domain/moderation-verdict.ts`).
- **Entry, Clarifying Question, Refinement and the transcript**: kept in the browser and HMAC-signed by the server on each turn (ADR-0008, `apps/api/src/intercession/application/search.ts`). Limits: 3 `find_intentions` calls, 5 Suggestions and 2 Refinements (`apps/api/src/intercession/domain/presentation.ts`).

Points worth knowing:

- The Requester-to-Intention link is absent on purpose: `intentions` has no `visitor_id`. The browser keeps its own Intention Codes in `localStorage` (`apps/web/src/follow-ups.ts`).
- The Intentions context never reads Intercession tables. It gets the Commitment count through `createCountCommitments`, exported from `apps/api/src/intercession/index.ts` and wired in `apps/api/src/handlers/api.ts`.
- Suggestions and Commitments outlive their Catalog entry until the sweep removes them at 180 days, which is why the Catalog side of those links is zero-or-one (`|o`).
- The Catalog has no counters. The follow-up count is stored in `commitment_counts`, with the live Commitment count as a floor; ranking and Most Needed count the `suggestions` and `commitments` tables at query time.
- IDs are UUIDv4 (`gen_random_uuid()`, `randomUUID()`), not the UUIDv7 that ADR-0003 describes.
