# Retention runs in the sweep: Intentions leave Suggestions 90 days after publication

A prayer request is about a moment in someone's life. Months later it is likely resolved or stale, and an old Intention shown beside fresh ones takes prayer away from people who still need it. So 90 days after publication an Intention is Archived: it is never suggested again, by search, the fallback or Most Needed, and can no longer be committed to. Its text is kept and its Intention Code keeps working, so the Requester's follow-up page still shows it with its prayer count. The rule applies to Intentions published before it existed.

The 90 days is a named constant in the Intentions domain (`archivedAfterDays`), not a setting. Every sweep, before draining the outbox, marks the Published Intentions older than that as Archived and writes one `IntentionArchived` outbox row each, in the same transaction. The update filters on `status = 'published'`, so a repeated or overlapping sweep archives each Intention once. The Catalog consumer removes archived Intentions in that same sweep (ADR-0005).

Archiving waits for the next sweep, which can be up to a day away. So every Catalog read that shows or accepts Intentions (search, the fallback, Most Needed and Commit) also checks `published_at` against the same 90 days: an aged-out Intention is never shown, even before it is archived.

## Considered Options

- **Configurable retention (a setting or env var)**: nothing needs a different value per environment, and a constant keeps the rule in one place.
- **Only filter at read time, never archive**: the Catalog would keep growing with rows no one can be shown, and the follow-up page would never say the Intention was archived.
- **Only archive in the sweep, no read-time guard**: an Intention could be shown for up to a day past its 90 days.
- **A separate scheduled job for retention**: another schedule to keep less often than Neon's suspend timeout (ADR-0005), for work the daily sweep already reaches.

## Consequences

- The sweep is no longer only the outbox drain: it is also the retention clock, and the daily EventBridge run guarantees it ticks at least once a day.
- The first sweep after deploy may archive many Intentions. If draining their events runs past the sweeper's 60 s timeout, the next run picks up the rest.
- Every new Catalog query that shows or accepts Intentions must apply the same age guard.
- The follow-up count is stored in `intercession.commitment_counts` (ADR-0005), so it does not depend on Commitment rows being kept. Commit judges a Visitor's first Commitment to an Intention from the Commitment rows, which holds only while an Intention past its 90 days cannot be committed to: its Commitment rows are then all younger than 90 days.
- Amends ADR-0006: the 90 days is a constant, not configurable, and the sweeper no longer only drains the outbox.
- Context: ADR-0005, ADR-0006, ADR-0013.
