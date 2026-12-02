import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { useOnline } from "../hooks/useOnline";
import {
	type RejectionReason,
	useSubmissionIntention,
} from "../hooks/useSubmissionIntention";
import { useTurnstile } from "../hooks/useTurnstile";
import { Button } from "../ui/Button";
import { Hero } from "../ui/Hero";
import { Link } from "../ui/Link";
import { Textarea } from "../ui/Textarea";
import { useSubmitRoute } from "./useSubmitRoute";

const minLength = 10;
const maxLength = 1000;

export function Submit() {
	const { t } = useLingui();
	const [text, setText] = useState("");
	const { onPublished } = useSubmitRoute();
	const turnstile = useTurnstile();
	const submission = useSubmissionIntention({
		onPublished,
		turnstileToken: turnstile.token,
	});
	const result = submission.data;
	const online = useOnline();

	const outsideLimits =
		text.trim().length < minLength || text.length > maxLength;
	const rejectionHints: Record<RejectionReason, string> = {
		personal_data: t`Use initials instead of full names, and leave out contact details.`,
		abuse: t`Keep it respectful: leave out insults and offensive language.`,
		spam: t`Leave out links, ads and repeated text.`,
		off_topic: t`Share something you'd like others to pray for.`,
	};
	const moderationHints =
		result?.status === "rejected"
			? result.reasons.map((reason) => rejectionHints[reason])
			: [];

	return (
		<>
			<div className="mx-auto flex w-full max-w-column-form flex-col gap-space-6 md:gap-space-7">
				<Hero />
				<form
					className="flex flex-col gap-space-4"
					onSubmit={(event) => {
						event.preventDefault();
						submission.mutate(text.trim());
					}}
				>
					<Textarea
						label={t({
							message: "Share your intention",
							context: "submit heading",
						})}
						labelStyle="title"
						value={text}
						onChange={setText}
						minLength={minLength}
						maxLength={maxLength}
						hint={
							moderationHints.length > 0
								? t`Your intention can't be published yet:`
								: t`Between ${minLength} and ${maxLength} characters.`
						}
						moderationHints={moderationHints}
						submitting={submission.isPending}
					/>
					{result?.status === "moderation_unavailable" && (
						<p role="alert" className="text-small text-notice">
							<Trans>
								We couldn't check your intention right now. Please try again in
								a moment.
							</Trans>
						</p>
					)}
					{result?.status === "verification_failed" && (
						<p role="alert" className="text-small text-notice">
							<Trans>Couldn't verify, try again.</Trans>
						</p>
					)}
					{result?.status === "limit_reached" && (
						<p role="alert" className="text-small text-notice">
							<Trans>
								You've reached today's limit for intentions. Come back tomorrow,
								or pray for others instead.
							</Trans>
						</p>
					)}
					{submission.isError && (
						<p role="alert" className="text-small text-danger">
							<Trans>Something went wrong. Please try again.</Trans>
						</p>
					)}
					<div className="flex items-center justify-between gap-space-3">
						<Link to="/pray">
							<Trans>Pray for Others</Trans>
						</Link>
						<Button
							variant="primary"
							type="submit"
							disabled={!online || outsideLimits}
							loading={submission.isPending}
							loadingLabel={<Trans>Submitting…</Trans>}
						>
							<Trans>Submit</Trans>
						</Button>
					</div>
				</form>
			</div>
			<div ref={turnstile.container} />
		</>
	);
}
