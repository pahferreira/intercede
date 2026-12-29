# Domain diagram

The conceptual model in `GLOSSARY.md` terms: which concepts exist, which context owns them, and the rules between them. [entity.md](entity.md) shows tables and columns instead; several concepts here are never stored, such as the Moderation Verdict, Entry, Clarifying Question and Refinement.

## 1. Context map

```mermaid
flowchart LR
    Visitor(["Visitor<br/>(anonymous, cookie id)"])
    Visitor -- "acts as" --> Requester(["Requester"])
    Visitor -- "acts as" --> Intercessor(["Intercessor"])

    subgraph IntentionsCtx["Intentions context<br/>(upstream)"]
        IC1["Intention (aggregate)<br/>Intention Code<br/>Moderation Verdict<br/>Language<br/>lifecycle Published / Archived"]
    end

    subgraph IntercessionCtx["Intercession context<br/>(downstream)"]
        IC2["Catalog<br/>Entry, Clarifying Question, Refinement<br/>Suggestion, Most Needed<br/>Commitment<br/>Unattended Intention (fallback)"]
    end

    subgraph ScriptureCtx["Scripture context<br/>(Phase 2, not built)"]
        IC3["Passage Suggestion"]
    end

    subgraph PlatformPol["platform (shared policies, not a context)"]
        P["Visitor cookie, Turnstile,<br/>rate limits, token budget,<br/>transcript signing, Result"]
    end

    Requester -- "leaves" --> IntentionsCtx
    Intercessor -- "writes Entries, commits" --> IntercessionCtx
    IntentionsCtx == "domain events:<br/>IntentionPublished, IntentionArchived<br/>(published language, via outbox)" ==> IntercessionCtx
    IntercessionCtx -. "Commitment count per Intention<br/>(port CountCommitments)" .-> IntentionsCtx
    IntercessionCtx -. "a Commitment will trigger (future)" .-> ScriptureCtx
    PlatformPol -. "used by" .-> IntentionsCtx
    PlatformPol -. "used by" .-> IntercessionCtx
```

## 2. Domain model

```mermaid
classDiagram
    direction TB

    class Visitor {
        <<Identity, platform>>
        visitorId
        role Requester or Intercessor
    }

    namespace IntentionsContext {
        class Intention {
            <<Aggregate root>>
            id
            text 10..1000 chars
            Language language
            IntentionStatus status
            publishedAt
            IntentionCode code
        }
        class IntentionCode {
            <<Value object>>
            INT- + 5 chars of 0-9A-Z minus I L O U
            public, unique
        }
        class Language {
            <<Value object>>
            pt | en
        }
        class IntentionStatus {
            <<Value object>>
            published | archived
        }
        class ModerationVerdict {
            <<Value object, never stored>>
            publishable: true + language
            or publishable: false + reasons
        }
        class RejectionReason {
            <<Value object>>
            spam | abuse | personal_data | off_topic
        }
        class IntentionPublished {
            <<Domain event>>
            intentionId, text, language, publishedAt
        }
        class IntentionArchived {
            <<Domain event, not emitted yet>>
            intentionId
        }
    }

    namespace IntercessionContext {
        class Catalog {
            <<Read model / projection>>
            Published Intentions: text, language, embedding
        }
        class Entry {
            <<Value object, browser only>>
            1..1000 chars
        }
        class ClarifyingQuestion {
            <<Value object, signed>>
            at most 1, only on the first Entry
        }
        class Refinement {
            <<Value object, signed transcript>>
            at most 2 per conversation
        }
        class Suggestion {
            <<Entity, recorded server-side>>
            intentionId, text, whyNote?
            SuggestionMatch close | fallback | empty_catalog
        }
        class Commitment {
            <<Entity>>
            visitorId, intentionId, committedOn
        }
    }

    Visitor "1" --> "0..*" Intention : leaves as Requester (link not kept)
    Visitor "1" --> "0..*" Entry : writes as Intercessor
    Visitor "1" --> "0..*" Commitment : makes as Intercessor

    Intention *-- IntentionCode
    Intention *-- Language
    Intention *-- IntentionStatus
    ModerationVerdict ..> Intention : gates creation of
    ModerationVerdict o-- RejectionReason
    Intention ..> IntentionPublished : raises on publish
    Intention ..> IntentionArchived : raises on archive

    IntentionPublished ..> Catalog : adds to
    IntentionArchived ..> Catalog : removes from
    Entry "1" --> "0..1" ClarifyingQuestion : may get
    Entry "1" --> "0..2" Refinement : may be followed by
    Entry "1" --> "0..5" Suggestion : answered with
    Catalog "1" --> "0..*" Suggestion : source of
    Suggestion "1" --> "0..*" Commitment : enables within 24 h
```

## 3. Intention lifecycle

```mermaid
stateDiagram-v2
    [*] --> Submitted : Requester sends text
    state Submitted {
        [*] --> Checks
        Checks : Turnstile passed, under 3 per Visitor per day
        Checks --> Moderating
        Moderating : Moderation Verdict from Nova Lite
    }
    Submitted --> Discarded : verdict not publishable (reasons shown, text never stored)
    Submitted --> Discarded : Turnstile, rate limit or moderation unavailable
    Discarded --> [*]
    Submitted --> Published : verdict publishable / Intention Code issued, IntentionPublished in outbox
    Published --> Published : sweep requested after commit projects it into the Catalog (normally suggestable within seconds)
    Published --> Archived : 180 days after publication, by the sweep / IntentionArchived in outbox
    Archived --> [*] : kept and still counted, never suggested again
```

Notes:

- "Submitted" and "Discarded" describe the request; they are not persisted. The stored status has only two values, `published` and `archived` (`apps/api/src/intentions/domain/intention.ts`). There is no Pending state (ADR-0006).
- Every sweep archives the Published Intentions older than 180 days (`archivedAfterDays` in `apps/api/src/intentions/domain/intention.ts`) before draining the outbox, and Catalog reads leave them out even before that sweep (ADR-0018).
- After draining the outbox, the sweep recounts the prayer counts and then removes the Suggestions and Commitments older than 180 days, so an Archived Intention keeps its count after its Commitments are gone (ADR-0018).

## 4. Intercessor conversation

```mermaid
stateDiagram-v2
    [*] --> FirstEntry : Entry + Turnstile token
    FirstEntry --> Searching
    Searching : agent calls find_intentions (max 3 per turn), ranking policy applies
    Searching --> AskedQuestion : Entry too vague (first turn only, once)
    AskedQuestion --> Searching : answer + signed question
    Searching --> Suggested : present_suggestions (up to 5, ids validated)
    Searching --> Fallback : nothing fits, so the fewest-Commitment Intentions are shown without a note
    Fallback --> Suggested
    Suggested --> Searching : Refinement + signed transcript (max 2)
    Suggested --> Committed : Commitment within 24 h of the Suggestion
    Committed --> [*]
    Suggested --> [*] : Visitor leaves (nothing stored except Suggestions)
```

## 5. Rules and invariants (as enforced in code)

| Rule                                                                                                                                                                                                            | Owner                                | Where enforced                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------ |
| An Intention exists only if its Moderation Verdict is publishable. Rejected text is never stored, and only the reasons go back to the Requester.                                                                | Intentions                           | `apps/api/src/intentions/application/submit-intention.ts`                                  |
| Intention text is 10..1000 chars. Its Language is `pt` or `en`, decided by the moderator.                                                                                                                       | Intentions                           | `apps/api/src/intentions/domain/intention.ts`, `nova-moderator.ts`                         |
| The Intention Code is unique and public (`INT-` + 5 chars from a 32-char alphabet). It is reissued up to 5 times on a clash.                                                                                    | Intentions                           | `apps/api/src/intentions/application/intention-code.ts`, `intention-store.ts`              |
| The state change and its event are written in one transaction (outbox). Events are delivered in order per Intention, and handlers are idempotent (upsert by id).                                                | Intentions to Intercession           | `intention-store.ts`, `drain-outbox.ts`, `catalog-store.ts`                                |
| An Intention is archived by the first sweep more than 180 days after publication, with its `IntentionArchived` event in the same transaction. Until then, Catalog reads already leave it out (ADR-0018).        | Intentions to Intercession           | `intention-store.ts` `archiveAgedOutIntentions`, `catalog-store.ts` `hasNotAgedOut`        |
| Suggestions and Commitments are removed 180 days after they were made, once the prayer count recount has committed, so no prayer count goes down. Stored counts are never deleted (ADR-0018).                   | Intercession                         | `remove-aged-visitor-history.ts`, `commitment-store.ts`, `suggestion-store.ts`             |
| Intercession only suggests what is in its Catalog, in the Intercessor's Language. It never reads Intentions' data.                                                                                              | Intercession                         | `catalog-store.ts`, ADR-0001                                                               |
| Ranking is domain policy: similarity must be at least 0.25, already-suggested ones lose 0.15 (not excluded), Unattended ones gain 0.10, and the top 10 per search are kept.                                     | Intercession                         | `apps/api/src/intercession/domain/ranking.ts`                                              |
| Fairness fallback: when nothing fits, show Unattended Intentions first (oldest first), then the fewest Commitments (ties random), without a note. Empty Catalog: `empty_catalog`.                               | Intercession                         | `catalog-store.ts` `findFallbackInCatalog`, `search-event.ts` `toMatch`                    |
| A turn allows at most 3 `find_intentions` calls, 5 Suggestions, 1 Clarifying Question (first turn only) and 2 Refinements.                                                                                      | Intercession                         | `apps/api/src/intercession/domain/presentation.ts`, `search-agent.ts`                      |
| Suggestions contain only ids that `find_intentions` returned in the same request.                                                                                                                               | Intercession                         | `presentation.ts` `toSuggestions`                                                          |
| Suggestions are recorded by the server, never by the client.                                                                                                                                                    | Intercession                         | `search.ts`, `suggest-most-needed.ts`, `suggestion-store.ts`                               |
| A Commitment is allowed only for an Intention suggested to the same Visitor in the last 24 h. A batch of 1..20 is all-or-nothing.                                                                               | Intercession                         | `apps/api/src/intercession/application/commit.ts`, `commitment-store.ts` `findCommittable` |
| Each Visitor can make one Commitment per Intention per UTC day. Repeats are silently ignored.                                                                                                                   | Intercession                         | PK on `commitments`, `ON CONFLICT DO NOTHING`                                              |
| The Commitment count shown to a Requester is the number of distinct committing Visitors.                                                                                                                        | Intercession, consumed by Intentions | `commitment-store.ts` `readPrayerCount`                                                    |
| Conversations are stateless. The transcript and question come back HMAC-signed and bound to the Visitor, valid for 15 min.                                                                                      | platform, used by Intercession       | `apps/api/src/platform/signature.ts`, `search.ts`                                          |
| Cost ceiling: 3 submissions per Visitor per day, 20 search turns and 20 Most Needed requests per Visitor per hour, a global 2M search tokens per day, and Turnstile on every submission and on the first Entry. | platform                             | `rate-limit.ts`, `token-budget.ts`, `turnstile.ts`                                         |
| A Visitor is anonymous and never linked to a person or to the Intentions it left.                                                                                                                               | platform                             | `apps/api/src/platform/visitor.ts`; the `intentions` schema has no visitor column          |
