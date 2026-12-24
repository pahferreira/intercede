import type { Suggestion } from "@intercede/api";
import { useMutation } from "@tanstack/react-query";
import { useNavigate, useRouteContext } from "@tanstack/react-router";
import { track } from "../analytics";
import { rememberCommitments } from "../commitments";

type CommitRequest = {
	intentionIds: string[];
	suggestions: Suggestion[];
};

type UseCommitOptions = {
	selected: ReadonlySet<string>;
	suggestions: Suggestion[];
	onUnavailable: (intentionIds: string[]) => void;
};

export function useCommit(options: UseCommitOptions) {
	const navigate = useNavigate();
	const { client } = useRouteContext({ from: "__root__" });

	const mutation = useMutation({
		mutationFn: async ({ intentionIds }: CommitRequest) => {
			const response = await client.api.commitments.$post({
				json: { intentionIds },
			});
			if (response.status === 201 || response.status === 422) {
				return response.json();
			}
			throw new Error(`unexpected status ${response.status}`);
		},
		onSuccess: (result, { suggestions }) => {
			if (result.status === "not_suggested") {
				options.onUnavailable(result.intentionIds);
				return;
			}
			const suggested = new Map(
				suggestions.map((suggestion) => [suggestion.intentionId, suggestion]),
			);
			rememberCommitments(
				result.commitments.map(
					(commitment) => suggested.get(commitment.intentionId) ?? commitment,
				),
			);
			return navigate({ to: "/pray/committed" });
		},
	});

	const sendSelected = () => {
		mutation.mutate({
			intentionIds: [...options.selected],
			suggestions: options.suggestions,
		});
	};

	return {
		commit: () => {
			track("commit_clicked", { count: options.selected.size });
			sendSelected();
		},
		retry: sendSelected,
		reset: mutation.reset,
		pending: mutation.isPending,
		failed: mutation.isError,
		unavailable: mutation.data?.status === "not_suggested",
	};
}

export type CommitControls = ReturnType<typeof useCommit>;
