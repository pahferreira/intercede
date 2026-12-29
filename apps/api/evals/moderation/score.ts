import {
	type ModerationVerdict,
	type RejectionReason,
	rejectionReasons,
} from "../../src/intentions";

type ScoredText = {
	labelled: RejectionReason[];
	flagged: RejectionReason[];
};

type ReasonScore = { precision: number | null; recall: number | null };

const ratio = (part: number, whole: number) => {
	return whole === 0 ? null : part / whole;
};

export const flagged = (verdict: ModerationVerdict) => {
	return verdict.publishable ? [] : verdict.reasons;
};

export const sameReasons = (a: RejectionReason[], b: RejectionReason[]) => {
	return [...a].sort().join() === [...b].sort().join();
};

export const score = (texts: ScoredText[]) => {
	return Object.fromEntries(
		rejectionReasons.map((reason) => {
			let truePositives = 0;
			let falsePositives = 0;
			let falseNegatives = 0;
			for (const text of texts) {
				const expected = text.labelled.includes(reason);
				const predicted = text.flagged.includes(reason);
				if (expected && predicted) truePositives++;
				if (!expected && predicted) falsePositives++;
				if (expected && !predicted) falseNegatives++;
			}
			return [
				reason,
				{
					precision: ratio(truePositives, truePositives + falsePositives),
					recall: ratio(truePositives, truePositives + falseNegatives),
				},
			];
		}),
	) as Record<RejectionReason, ReasonScore>;
};
