# Retention runs in the sweep: Intentions leave Suggestions 180 days after publication

A prayer request is about a moment in someone's life. Months later it is likely resolved or stale, and an old Intention shown beside fresh ones takes prayer away from people who still need it. So 180 days after publication an Intention is Archived: it is never suggested again, by search, the fallback or Most Needed, and can no longer be committed to. Its text is kept and its Intention Code keeps working, so the Requester's follow-up page still shows it with its prayer count. The rule applies to Intentions published before it existed.

The 180 days is a named constant in the Intentions domain (`archivedAfterDays`), not a setting. Every sweep, before draining the outbox, marks the Published Intentions older than that as Archived and writes one `IntentionArchived` outbox row each, in the same transaction. The update filters on `status = 'published'`, so a repeated or overlapping sweep archives each Intention once. The Catalog consumer removes archived Intentions in that same sweep (ADR-0005).

The record of which Intentions a Visitor was shown and committed to is not kept either. Every sweep, after draining the outbox, removes the Suggestions whose `suggested_at` and the Commitments whose `committed_at` is more than 180 days old (`visitorHistoryKeptDays` in the Intercession domain), and the rate limit windows whose `window_start` is more than 2 days old (`rateLimitWindowsKeptDays` in `platform/rate-limit.ts`). The longest window is one day, so a window still in force is never removed. Prayer counts never go down because of this. The sweep first recounts `intercession.commitment_counts` from the Commitment rows in its own short transaction, keeping the larger number (ADR-0005), and only once that has committed does it remove them in a second transaction; a failed recount throws before anything is removed. Every removed Commitment is more than 180 days old, so it existed when the recount ran and has been counted. A Commitment recorded between the two transactions is recent, so the cutoff never removes it, and its own Commit raises the count. The recount must not make a Commit wait or fail: it raises only the rows whose stored count is short, locking them in `intention_id` order (an `UPDATE` over a `FOR UPDATE ... ORDER BY` selection), and adds missing rows with `ON CONFLICT DO NOTHING`. It does not use `ON CONFLICT DO UPDATE`, which locks every conflicting row even when its `WHERE` skips the update. Commit raises its counts in the same `intention_id` order, so the two cannot deadlock. The sweep never deletes from `commitment_counts`. Each removal filters on age alone, so a repeated or overlapping sweep removes nothing new. Indexes on `suggested_at` and `committed_at` keep these deletes off full scans. The rule applies to the records made before it existed.

Archiving waits for the next sweep, which can be up to a day away. So every Catalog read that shows or accepts Intentions (search, the fallback, Most Needed and Commit) also checks `published_at` against the same 180 days: an aged-out Intention is never shown, even before it is archived.

## Considered Options

- **Configurable retention (a setting or env var)**: nothing needs a different value per environment, and a constant keeps the rule in one place.
- **Only filter at read time, never archive**: the Catalog would keep growing with rows no one can be shown, and the follow-up page would never say the Intention was archived.
- **Only archive in the sweep, no read-time guard**: an Intention could be shown for up to a day past its 180 days.
- **Remove an Intention's Suggestions and Commitments when it is archived**: ties the removal to the outbox, and a Commitment made late in an Intention's 180 days would be removed long before its own age says so. Removing by each record's own age is one query per table.
- **A separate scheduled job for retention**: another schedule to keep less often than Neon's suspend timeout (ADR-0005), for work the daily sweep already reaches.

## Consequences

- The sweep is no longer only the outbox drain: it is also the retention clock, and the daily EventBridge run guarantees it ticks at least once a day.
- The first sweep after deploy may archive many Intentions. If draining their events runs past the sweeper's 60 s timeout, the next run picks up the rest.
- Every new Catalog query that shows or accepts Intentions must apply the same age guard.
- The follow-up count is stored in `intercession.commitment_counts` (ADR-0005), so it does not depend on Commitment rows being kept. Commit judges a Visitor's first Commitment to an Intention from the Commitment rows, which holds only while an Intention past its 180 days cannot be committed to: the Commitment rows the sweep removes then belong to Intentions no one can commit to any more. So `visitorHistoryKeptDays` must never be shorter than `archivedAfterDays`.
- Ranking's "already suggested" penalty, the 24 h commit window and Most Needed read only Suggestions and Commitments of Intentions still in the Catalog, which are all younger than 180 days, so removing older ones does not change them.
- The first sweep after the removal shipped may delete many rows, in one transaction after the recount.
- The age-based removal leans on the cutoff for safety: an Intention that can still be committed to has only Commitments younger than 180 days, so a Commit racing the sweep never touches a row the sweep removes. A test fails if `visitorHistoryKeptDays` drops below `archivedAfterDays`.
- Amends ADR-0006: the 180 days is a constant, not configurable, and the sweeper no longer only drains the outbox.
- The lifetime was 90 days until #223 raised it to 180, with the visitor history kept just as long. Intentions published before that change are archived 180 days after their own publication.
- Context: ADR-0005, ADR-0006, ADR-0013.
