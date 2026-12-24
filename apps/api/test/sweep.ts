import type { Embed, Translate } from "../src/intercession";
import { createPostHogAnalytics } from "../src/platform/analytics";
import type { OpenAnalytics } from "../src/platform/analytics-port";
import type { Database } from "../src/platform/database";
import { createSweep, createSweeperHandler } from "../src/sweep";
import { testDatabase } from "./database";

const embeddingNotExpected: Embed = async () => {
	throw new Error("this test does not expect an embedding call");
};

const translationNotExpected: Translate = async () => {
	throw new Error("this test does not expect a translation call");
};

type TestSweepOverrides = {
	database?: Database;
	embed?: Embed;
	translate?: Translate;
	openAnalytics?: OpenAnalytics;
};

const testSweepDeps = ({
	database = testDatabase(),
	embed = embeddingNotExpected,
	translate = translationNotExpected,
	openAnalytics = createPostHogAnalytics({
		key: undefined,
		host: "http://posthog.invalid",
	}),
}: TestSweepOverrides) => {
	return { database, embed, translate, openAnalytics };
};

export const createTestSweep = (overrides: TestSweepOverrides = {}) => {
	return createSweep(testSweepDeps(overrides));
};

export const createTestSweeperHandler = (
	overrides: TestSweepOverrides = {},
) => {
	return createSweeperHandler(testSweepDeps(overrides));
};
