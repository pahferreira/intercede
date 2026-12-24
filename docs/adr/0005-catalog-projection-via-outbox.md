# Intercession keeps its own Catalog, fed by a transactional outbox

The embedding is a search concern, not part of what an Intention is, so Intentions owns text and lifecycle while Intercession keeps its own Catalog (text, language, embedding, suggestion and commitment counters) in its own schema. Intentions writes `IntentionPublished` and `IntentionArchived` to an outbox table in the same transaction as the state change. Right after commit, the API invokes the sweeper Lambda asynchronously, so the Requester never waits for embedding or translation. The sweeper drains the outbox. A daily scheduled run picks up anything left when that call or its retries failed. Without the outbox, a failure to embed would leave an Intention published but never findable.

## Consequences

- Event handlers must be idempotent (Catalog upserts are keyed by Intention id).
- Moving to SQS later means swapping the dispatcher adapter, not the domain.
- Anything scheduled that queries Postgres runs less often than Neon's 5-minute suspend timeout, or the compute never suspends and the free plan's 100 CU-hours run out mid-month. That happened with a 5-minute sweeper. A new Intention normally reaches the Catalog within seconds; if the call and its retries fail, it waits for the next publication or the daily run.
