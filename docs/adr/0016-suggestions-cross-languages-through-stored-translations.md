# Suggestions may cross languages through stored Translations, originals first

Until now a `pt` Entry never got `en` Suggestions and the reverse (#42), even though the multilingual embedding could match across languages. Most Intentions are in Portuguese, so English-speaking Intercessors found little to pray for. An English Entry may now reach `pt` Intentions through their English **Translation**; Intentions in the Entry's own language always come first. The reverse direction (`en` Intentions for a `pt` Entry) stays off, but the rule, "the Entry's language first, then the others", lets it be turned on later.

A Translation is produced once, when a `pt` Intention is projected into the Catalog, by the same cheap Bedrock model as moderation (ADR-0004), and stored as its own Catalog row: same `intentionId`, `language = "en"`, `original = false`, with its own embedding. The Intention text is passed to the model as data, never as instructions.

## Considered Options

- **Translate at search time**: no extra rows, but a model call on every search, added latency, and the same text translated again and again.
- **Rely on the multilingual embedding alone**: no translation cost, but the Intercessor would be shown text they cannot read.

## Consequences

- Partly supersedes #42: an English Entry may get `pt` Intentions, shown as their Translation. A `pt` Entry still never gets `en` Intentions.
- The Catalog's key is (`intentionId`, `language`); every query that counts or lists Intentions reads only `original = true` rows unless it means to show Translations.
- Translating runs in the outbox handler (ADR-0005): a failure stores the original and leaves the event for the next sweep, so publishing is never blocked. The sweeper may invoke Nova Lite as well as Titan.
- Archiving removes every Catalog row of the Intention, Translation included.
- Existing `pt` Intentions need a one-off backfill; until search reads Translations, they are stored but not suggested.
- Context: ADR-0004, ADR-0005, ADR-0013.
