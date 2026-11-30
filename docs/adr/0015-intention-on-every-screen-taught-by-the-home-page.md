# Every screen says "intention"; the home page teaches the word

Supersedes ADR-0014. The home page now sits in front of both doors and says, in Catholic terms, that a prayer request is called an intention. Its doors read "Share your intention" and "Pray for an intention", so a Requester who lands on the submit screen expects the same word. Requester screens (submit and follow-up) therefore say "intention" too, and the domain, the code and the copy share one term.

## Considered Options

- **Keep "prayer request" on Requester screens (ADR-0014)**: rejected because the home page door says "intention" and the screen it opens would say "prayer request", which breaks the step from one to the other.
- **Rename only the submit screen's title**: rejected because the field label, errors and follow-up page would still say "prayer request" right under a heading that says "intention".

## Consequences

- The Requester funnel events keep their names, `prayer_request_submitted` and `prayer_request_rejected`, so funnels don't break. They are the only place "prayer request" remains.
- The follow-up link stays `/intention/$code`, and the Intention Code prefix stays `INT-`.
