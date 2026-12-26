import { useLingui } from "@lingui/react";
import { useQuery } from "@tanstack/react-query";
import { useRouteContext } from "@tanstack/react-router";
import { useCommit } from "./useCommit";
import { useSelection } from "./useSelection";

export function useMostNeededRoute() {
	const { client } = useRouteContext({ from: "__root__" });
	const { i18n } = useLingui();
	const { selected: chosen, toggle, deselect } = useSelection();

	const query = useQuery({
		queryKey: ["most-needed", i18n.locale],
		queryFn: async () => {
			const response = await client.api["most-needed"].$post({
				json: { locale: i18n.locale },
			});
			const { status } = response;
			if (response.status === 200 || response.status === 429) {
				return response.json();
			}
			throw new Error(`unexpected status ${status}`);
		},
		retry: false,
		staleTime: Number.POSITIVE_INFINITY,
		gcTime: 0,
	});

	const suggestions =
		query.data?.status === "suggested" ? query.data.suggestions : [];
	const selected: ReadonlySet<string> = new Set(
		suggestions
			.map((suggestion) => suggestion.intentionId)
			.filter((intentionId) => chosen.has(intentionId)),
	);
	const commit = useCommit({
		selected,
		suggestions,
		onUnavailable: deselect,
	});

	return {
		suggestions,
		nothingLeft: query.data?.status === "suggested" && suggestions.length === 0,
		limitReached: query.data?.status === "limit_reached",
		loading: query.isFetching,
		failed: query.isError && !query.isFetching,
		retry: () => query.refetch(),
		selected,
		toggle,
		commit,
	};
}
