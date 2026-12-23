import type { Embed, Translate } from "../src/intercession";
import { createPostHogAnalytics } from "../src/platform/analytics";
import { createSweep } from "../src/sweep";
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

export const createTestSweep = ({
	embed = embeddingNotExpected,
	translate = translationNotExpected,
}: TestSweepOverrides = {}) => {
	return createSweep({
		database: testDatabase(),
		embed,
		translate,
		openAnalytics: createPostHogAnalytics({
			key: undefined,
			host: "http://posthog.invalid",
		}),
	});
};
