import { type FoundIntention, maxSuggestions } from "./presentation";

const minimumSimilarity = 0.25;
const alreadySuggestedPenalty = 0.15;
const unattendedBonus = 0.1;
const unattendedAfterMs = 7 * 24 * 60 * 60 * 1000;
const intentionsPerSearch = 10;
export const candidatesPerSearch = intentionsPerSearch * 3;

export type Candidate = FoundIntention & {
	similarity: number;
	alreadySuggested: boolean;
	publishedAt: Date;
	committed: boolean;
};

export const unattendedPublishedBefore = (now: Date) => {
	return new Date(now.getTime() - unattendedAfterMs);
};

const isUnattended = (candidate: Candidate, now: Date) => {
	return (
		!candidate.committed &&
		candidate.publishedAt < unattendedPublishedBefore(now)
	);
};

const score = (candidate: Candidate, now: Date) => {
	return (
		candidate.similarity -
		(candidate.alreadySuggested ? alreadySuggestedPenalty : 0) +
		(isUnattended(candidate, now) ? unattendedBonus : 0)
	);
};

export const rank = (candidates: Candidate[], now: Date): FoundIntention[] => {
	return candidates
		.filter((candidate) => candidate.similarity >= minimumSimilarity)
		.toSorted((a, b) => score(b, now) - score(a, now))
		.slice(0, intentionsPerSearch)
		.map(
			({ similarity, alreadySuggested, publishedAt, committed, ...found }) =>
				found,
		);
};

type Tiers = { originals: Candidate[]; translations: Candidate[] };

export const rankOriginalsFirst = (
	{ originals, translations }: Tiers,
	now: Date,
): FoundIntention[] => {
	const ranked = rank(originals, now);
	return [
		...ranked,
		...rank(translations, now).slice(
			0,
			Math.max(0, maxSuggestions - ranked.length),
		),
	];
};
