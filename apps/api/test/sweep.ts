import type { Embed, Translate } from "../src/intercession";
import { createPostHogAnalytics } from "../src/platform/analytics";
import { createSweep, createSweeperHandler } from "../src/sweep";
import { testDatabase } from "./database";

const embeddingNotExpected: Embed = async () => {
	throw new Error("this test does not expect an embedding call");
};

const translationNotExpected: Translate = async () => {
	throw new Error("this test does not expect a translation call");
};

type TestSweepOverrides = {
	embed?: Embed;
	translate?: Translate;
};

const testSweepDeps = ({
	embed = embeddingNotExpected,
	translate = translationNotExpected,
}: TestSweepOverrides) => {
	return {
		database: testDatabase(),
		embed,
		translate,
		openAnalytics: createPostHogAnalytics({
			key: undefined,
			host: "http://posthog.invalid",
		}),
	};
};

export const createTestSweep = (overrides: TestSweepOverrides = {}) => {
	return createSweep(testSweepDeps(overrides));
};

export const createTestSweeperHandler = (
	overrides: TestSweepOverrides = {},
) => {
	return createSweeperHandler(testSweepDeps(overrides));
};
