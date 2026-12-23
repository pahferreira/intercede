import { expect, test } from "bun:test";

test("temporary: fails in CI to show ci-passed failing", () => {
	expect(process.env.CI).toBeUndefined();
});
