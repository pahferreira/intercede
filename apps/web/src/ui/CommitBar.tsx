import { Trans } from "@lingui/react/macro";
import { Button } from "./Button";
import { StatusMessage } from "./StatusMessage";

type CommitBarProps = {
	count: number;
	online: boolean;
	pending: boolean;
	failed: boolean;
	unavailable: boolean;
	onCommit: () => void;
	onRetry: () => void;
};

export function CommitBar(props: CommitBarProps) {
	return (
		<>
			{props.unavailable && (
				<StatusMessage tone="notice">
					<Trans>
						Some of the intentions you chose are no longer available.
					</Trans>
				</StatusMessage>
			)}
			{props.count > 0 && (
				<div className="sticky bottom-above-consent-space-4 flex flex-col items-center gap-space-2 pt-space-3">
					{props.failed && (
						<StatusMessage
							tone="danger"
							onRetry={props.onRetry}
							retryDisabled={!props.online}
						>
							<Trans>Couldn't save your commitment.</Trans>
						</StatusMessage>
					)}
					<Button
						variant="primary"
						size="lg"
						disabled={!props.online}
						loading={props.pending}
						loadingLabel={<Trans>Committing…</Trans>}
						onClick={props.onCommit}
					>
						<Trans>I commit!</Trans>
					</Button>
				</div>
			)}
		</>
	);
}
