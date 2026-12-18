import { $ } from "bun";
import { z } from "zod";

const flag = z.enum(["true", "false"]).transform((value) => value === "true");

const ciSettingsSchema = z.object({
	EVAL_BASE_SHA: z.string().regex(/^[0-9a-f]{40}$/),
	EVAL_MIXED_CHANGE: flag,
	EVAL_ACCEPT_REGRESSION: flag,
	EVAL_COMMENT_FILE: z.string().min(1),
});

type CiSettings = z.infer<typeof ciSettingsSchema>;

export const readCiSettings = (): CiSettings | null => {
	return process.argv.includes("--ci")
		? ciSettingsSchema.parse(process.env)
		: null;
};

export const readBaseBaseline = async <T>(
	evalDirectory: string,
	sha: string,
	parse: (json: string) => T | null,
): Promise<T | null> => {
	await $`git cat-file -e ${`${sha}^{commit}`}`.cwd(evalDirectory).quiet();
	const shown = await $`git show ${`${sha}:./baseline.json`}`
		.cwd(evalDirectory)
		.nothrow()
		.quiet();
	if (shown.exitCode !== 0) return null;
	const parsed = parse(shown.text());
	if (!parsed)
		console.error("The base baseline is unreadable, checking freshness only.");
	return parsed;
};

export const writeDidNotRunComment = async (
	settings: CiSettings,
	heading: string,
	message: string,
) => {
	await Bun.write(settings.EVAL_COMMENT_FILE, `### ${heading}\n\n${message}\n`);
};
