import { Trans, useLingui } from "@lingui/react/macro";
import { useOnline } from "../hooks/useOnline";
import { CommitBar } from "../ui/CommitBar";
import { SearchingStatus } from "../ui/Message";
import { StatusMessage } from "../ui/StatusMessage";
import { SuggestionList } from "../ui/SuggestionList";
import { useMostNeededRoute } from "./useMostNeededRoute";

export function MostNeeded() {
	const { t } = useLingui();
	const online = useOnline();
	const { suggestions, loading, failed, retry, selected, toggle, commit } =
		useMostNeededRoute();

	return (
		<div className="mx-auto flex w-full max-w-column-chat flex-col gap-space-5">
			<div className="flex flex-col gap-space-3">
				<h1 className="text-title">
					<Trans>Who needs prayer most</Trans>
				</h1>
				<p className="text-body-lg text-ivory-muted">
					<Trans>
						These intentions have waited longest for someone to pray for them.
						Choose the ones you'd like to hold today.
					</Trans>
				</p>
			</div>
			{loading && <SearchingStatus />}
			{failed && (
				<StatusMessage tone="danger" onRetry={retry} retryDisabled={!online}>
					<Trans>Something went wrong.</Trans>
				</StatusMessage>
			)}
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
