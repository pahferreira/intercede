import { Trans, useLingui } from "@lingui/react/macro";
import { IconCandle } from "@tabler/icons-react";
import { useOnline } from "../hooks/useOnline";
import { ButtonLink } from "../ui/ButtonLink";
import { CommitBar } from "../ui/CommitBar";
import { SearchingStatus } from "../ui/Message";
import { StatusMessage } from "../ui/StatusMessage";
import { SuggestionList } from "../ui/SuggestionList";
import { useMostNeededRoute } from "./useMostNeededRoute";

function NothingLeft() {
	const { t } = useLingui();

	return (
		<section
			aria-label={t`Nothing left to pray for`}
			className="flex flex-col gap-space-4"
		>
			<div className="flex flex-col gap-space-4 rounded-lg border-2 border-line bg-violet-raised p-space-5 shadow-sm md:p-space-6">
				<IconCandle aria-hidden size={40} className="text-flame" />
				<p className="font-display text-heading">
					<Trans>You're already praying for everyone here. Thank you.</Trans>
				</p>
			</div>
			<nav className="grid gap-space-2 md:grid-cols-2">
				<ButtonLink to="/pray" variant="secondary" size="lg">
					<Trans>Pray for an intention</Trans>
				</ButtonLink>
				<ButtonLink to="/request-intention" variant="secondary" size="lg">
					<Trans>Share your intention</Trans>
				</ButtonLink>
			</nav>
		</section>
	);
}

export function MostNeeded() {
	const { t } = useLingui();
	const online = useOnline();
	const {
		suggestions,
		nothingLeft,
		limitReached,
		loading,
		failed,
		retry,
		selected,
		toggle,
		commit,
	} = useMostNeededRoute();

	return (
		<div className="mx-auto flex w-full max-w-column-chat flex-col gap-space-5">
			<div className="flex flex-col gap-space-3">
				<h1 className="text-title">
					<Trans>Who needs prayer most</Trans>
				</h1>
				{!nothingLeft && !limitReached && (
					<p className="text-body-lg text-ivory-muted">
						<Trans>
							These intentions have waited longest for someone to pray for them.
							Choose the ones you'd like to hold today.
						</Trans>
					</p>
				)}
			</div>
			{loading && <SearchingStatus />}
			{failed && (
				<StatusMessage tone="danger" onRetry={retry} retryDisabled={!online}>
					<Trans>Something went wrong.</Trans>
				</StatusMessage>
			)}
			{limitReached && (
				<StatusMessage tone="notice">
					<Trans>
						You've searched a lot today. Come back later. Meanwhile, the
						intentions you committed to are waiting for your prayer.
					</Trans>
				</StatusMessage>
			)}
			{nothingLeft && <NothingLeft />}
			{suggestions.length > 0 && (
				<SuggestionList
					label={t`Intentions that need prayer most`}
					suggestions={suggestions}
					selected={selected}
					onToggle={toggle}
				/>
			)}
			<CommitBar
				count={selected.size}
				online={online}
				pending={commit.pending}
				failed={commit.failed}
				unavailable={commit.unavailable}
				onCommit={commit.commit}
				onRetry={commit.retry}
			/>
		</div>
	);
}
