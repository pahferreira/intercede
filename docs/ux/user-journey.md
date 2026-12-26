# User journey (mobile-first)

The brief for the visual design sessions. It fixes flows, states, rules and copy intent; layout, typography and final wording belong to the design. Terms follow `GLOSSARY.md`. Rough wireframes are in `wireframes/`.

**Final design:** the [Intercede screens](https://claude.ai/artifact/GmiXXnWm8SmPG6p3jxa1dA) in Claude Design, with page Mobile (390 px) and page Desktop (1440 px). They supersede `wireframes/` for layout and copy. Each section below names its screens. Read a screen with the Artifact tool: `read` with `path: "project/<Screen>.dc.html"`. Screens hard-code colours and load fonts from Google Fonts; take layout and copy from them, and styles from the Tailwind theme and `apps/web/src/ui/` components ([design system](https://claude.ai/artifact/JzVJJ5rhZi4k13uWySQyeW), #77).

## Routes

| Route                | Screen                                                                |
| -------------------- | --------------------------------------------------------------------- |
| `/`                  | Home page, always, whatever this browser did before                   |
| `/request-intention` | Submit screen                                                         |
| `/pray`              | Entry screen, which becomes the fullscreen chat after the first Entry |
| `/pray/committed`    | Commitment confirmation                                               |
| `/pray/most-needed`  | The Most Needed, with no Entry                                        |
| `/intention/:code`   | Follow-up page for a Requester                                        |

No locale prefix. The Intercede logo opens `/` on every screen. "Ask for prayer" always opens `/request-intention`.

## 1. Submit screen (`/request-intention`) — [wireframe](wireframes/01-submit.png)

Design: `Main`, `Submit-Rejected` · `Desktop-Submit`, `Desktop-Submit-Rejected`. The app shell (header, EN/PT segmented language toggle) follows `Main` and `Desktop-Submit` on every screen.

Laid out like `/pray`: Hero ("Welcome to Intercede", tagline), then the textarea (10–1000 characters) under its title "Share your intention", with **Pray for Others** on the left and **Submit** on the right. The language toggle is visible.

- **Submitting:** Turnstile runs invisibly; the button shows a spinner and the textarea is locked while moderation runs (~1–3 s).
- **Rejected:** the text stays in the textarea; the Moderation Verdict's reasons appear inline as actionable hints ("Use initials instead of full names"). The Requester edits and resubmits, or leaves for `/pray`.
- **Published:** go to `/pray` with the success confirmation (see 2).
- **Pray for Others:** a plain link to `/pray`; nothing is remembered or counted.
- **Moderation unavailable (503):** "We couldn't check your prayer request right now. Please try again in a moment." Text kept.
- **Submission limit reached (3/day):** inline message; Pray for Others still available.
- **Turnstile failed:** inline "Couldn't verify, try again". Text kept.

## 2. Entry screen (`/pray`) — [wireframe](wireframes/02-entry.png)

Design: `Entry-Published` · `Desktop-Entry-Published`. Reached by Skip, the Entry screen is the same without the success confirmation.

Same hero, heading "What would you like to pray for today?", textarea, **Start**. Turnstile runs invisibly on Start.

**Success confirmation** (only after publishing): a dismissible notice at the top: "Published ✓ — Intention INT-7K3QD" with a **Copy** button for the follow-up URL `/intention/<Intention Code>`. The URL carries the Intention Code, never the Intention id. The Intention Code is also kept in `localStorage`. The notice stays until dismissed.

## 3. Fullscreen chat (`/pray`) — [wireframe](wireframes/03-chat.png)

Design: `Chat-Searching`, `Chat-Clarify` · `Desktop-Chat-Searching`, `Desktop-Chat-Clarify`.

After Start the screen becomes a fullscreen chat, like a typical AI agent.

- **Header:** app name, **New search**, language toggle.
- **Thread:** the Intercessor's Entry as a right-aligned bubble; then a status line while the search runs ("Looking for intentions…"), replaced by the streamed note. Maps to the SSE events `status`, `note_delta`, `suggestions`, `question`, `done`, `error`.
- **Composer:** pinned at the bottom.
- **Clarifying Question:** rendered as an ordinary assistant message, answered in the composer. Does not count as a Refinement.
- **Refinements:** up to 2. After the second, the composer becomes a **New search** button.

## 4. Suggestions — [wireframe](wireframes/04-suggestions.png)

Design: `Chat-Suggestions`, `Chat-NoMatch` · `Desktop-Chat-Suggestions`, `Desktop-Chat-NoMatch`.

Up to 5 Suggestion cards appear in the thread under the note.

- **Card:** the first ~3 lines of the Intention, tap the card body to expand; the "why it fits" note in smaller muted text; a checkbox on the left. Only the checkbox selects, so expanding never commits.
- **I commit!:** a sticky button above the composer, shown only when at least 1 card is checked. Sends all checked Suggestions as one batch; each Commitment is idempotent.
- **No close match:** "I couldn't find a close match. These are still waiting for prayer:" followed by up to 5 Intentions with the fewest Commitments, selectable and committable as usual.
- **Catalog empty:** "No intentions yet. Be the first to ask for prayer" with a link to the submit screen.

## 5. Commitment confirmation (`/pray/committed`)

Design: `Committed` · `Desktop-Committed`.

"You committed to pray for these intentions:", the committed Intentions as full-text cards, and "Have a good prayer". Two quiet actions: **New search**, and **Ask for prayer** (hidden if this Visitor submitted an Intention in the last 24 h). The committed cards are kept in `sessionStorage` so a refresh does not lose them.

## 6. Most Needed (`/pray/most-needed`)

Design: `MostNeeded`, `MostNeeded-Few`, `MostNeeded-Empty` · `Desktop-MostNeeded`, `Desktop-MostNeeded-Few`, `Desktop-MostNeeded-Empty`.

"Who needs prayer most", then up to 5 Suggestion cards with no Entry: Unattended Intentions first (oldest first), then the fewest Commitments, without the ones this Visitor already committed to. Translations rank exactly like originals, unlike the chat, where originals come first. Only Unattended cards carry "No one has committed to pray for this yet"; no counts are shown. Selecting and **I commit!** work as in the chat and land on `/pray/committed`. No "Show others" and no link to write an Entry.

- **1 to 4 left**: shown as they are, with no filler or notice.
- **Limit reached (20 an hour)**: the search limit message, with no cards.
- **None left**: the intro gives way to "You're already praying for everyone here. Thank you.", with links to `/pray` and `/request-intention`.

## 7. Follow-up page (`/intention/:code`)

Design: `FollowUp` · `Desktop-FollowUp`.

The Intention text, its publication date, and "**N people committed to pray for this**" (committed, not prayed). If Archived: "This prayer request is no longer being suggested", count still shown. Unknown Intention Code: a neutral "Link not found". One call to action: **Pray for someone too** → `/pray`.

## Cross-cutting rules

### Language

- UI language comes from `navigator.language` on first visit (`pt-*` → pt-BR, else en), switchable by a toggle on every screen, kept in `localStorage`.
- An Intention's language is detected during moderation; the Requester never picks it.
- Suggestions only include Intentions in the Entry's language. The Most Needed follow the UI language.

### State and privacy

- The chat transcript lives in memory only: refresh or a new tab starts over at the Entry screen. Nothing the Intercessor writes is kept in browser storage.
- The browser back button inside the chat goes to the Entry screen, not to a previous turn.
- `localStorage`: UI language, submitted timestamp, Intention Codes. `sessionStorage`: committed cards only.
- Analytics consent: PostHog keeps the Visitor's answer in `localStorage` under `__ph_opt_in_out_<POSTHOG_KEY>` (`1` allowed, `0` declined). Until the Visitor allows, PostHog stores nothing else: no cookie and no other key. After **Allow** it keeps its anonymous id in the `ph_<POSTHOG_KEY>_posthog` cookie and `localStorage` key.

### Errors and limits

Design: `Chat-Errors`, `Chat-Limit` · `Desktop-Chat-Errors`, `Desktop-Chat-Limit`.

| Situation                                       | Behaviour                                                                                                                                 |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Stream fails mid-turn                           | Inline "Something went wrong" with **Retry**, resending the same Entry; does not use up a Refinement                                      |
| Search rate limit or daily token budget reached | "You've searched a lot today. Come back later. Meanwhile, the intentions you committed to are waiting for your prayer." Composer disabled |
| Commit fails                                    | Selection kept; **Retry** (Commitments are idempotent)                                                                                    |
| Offline                                         | Slim banner; send and commit disabled                                                                                                     |

### PWA

Installable (manifest, icons) with no custom install prompt; only the browser's own. Offline covers the app shell only; nothing for searching or committing.

### Analytics (PostHog)

No user text ever leaves in an event, through any channel:

- **Funnel events** go through `track` and carry only counts and enums: `home_viewed`, `submit_viewed`, `prayer_request_submitted`, `prayer_request_rejected{reason}`, `entry_sent`, `clarifying_question_shown`, `refinement_sent{n}`, `suggestions_shown{count, fallback, unattended}`, `commit_clicked{count}`, `followup_link_copied`, `followup_viewed`, `analytics_consent_answered{choice: allowed | declined}`.
- **Page views and page leaves** are captured, including client-side route changes, so visitors, sessions, bounce rate and referrers are counted.
- **Exceptions** are captured on the web and the API with their type and stack, never their message.
- **URLs** in any event have the Intention Code replaced: `/intention/<code>` becomes `/intention/:code`.
- **LLM calls** report provider, model, token counts, latency and cost, never the prompt or the output.
- **Off:** click autocapture, rage and dead clicks, heatmaps and session replay, since each records on-screen text such as Intentions.
- **Cookieless until consent:** every event (page views, `track` events, exceptions) is sent for every Visitor. Until the Visitor allows, and after they decline, events go out cookieless: PostHog hashes IP and user agent server-side into a daily id and nothing is stored in the browser. **Allow** turns on the persistent id, so returning Visitors and retention are counted for those who allow. **Don't allow** after allowing removes the persistent id and PostHog's stored data. This needs cookieless server hash mode on in the PostHog project, or cookieless events are dropped.

## Scope changes from the PRD

- The **follow-up page** moves from Phase 2 into Phase 1.
- The **"fewest Commitments" fallback** for no close match, a small part of Unattended surfacing, moves into Phase 1.
