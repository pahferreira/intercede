# End-to-end tests cover only the connections between parts, with fake AI

Screen tests run the web app in a simulated browser with the API stubbed, and endpoint tests run the API against real Postgres (ADR-0013). Nothing ran the real browser, API and database together. The end-to-end suite fills only that gap: a few long journeys in Playwright. A test belongs there only if no cheaper test could catch the failure.

Moderation, the search agent, embeddings and translation are faked to avoid paying for Bedrock on every run. This doesn't affect the experience under test: the Visitor goes through the same screens and steps whichever text the model writes. The quality of the answers is measured by the evals.

## Considered Options

- **Every user journey end to end**: repeats what the screen and endpoint tests already prove, and is slower and more fragile.
- **Real Bedrock calls**: costs money on every PR, and answers that vary would make the tests fail at random.
- **Recorded Bedrock responses**: free to replay, but they must be recorded again whenever a prompt changes.

## Consequences

- The suite doesn't notice a broken Bedrock integration or a worse model answer.
- It runs against a local stack, so failures that only happen behind CloudFront or on Lambda (such as #95) are not caught.
- New edge cases go to the screen or endpoint tests by default.
- Context: ADR-0007, ADR-0013.
