import type { Suggestion } from "@intercede/api";
import { translationSourceOf } from "../translation-source";
import { SuggestionCard } from "./SuggestionCard";

type SuggestionListProps = {
	label: string;
	suggestions: (Suggestion & { unattended?: boolean })[];
	selected: ReadonlySet<string>;
	onToggle: (intentionId: string, checked: boolean) => void;
};

export function SuggestionList(props: SuggestionListProps) {
	return (
		<ul aria-label={props.label} className="flex flex-col gap-space-3">
			{props.suggestions.map((suggestion) => (
				<li key={suggestion.intentionId}>
					<SuggestionCard
						text={suggestion.text}
						whyNote={suggestion.whyNote}
						unattended={suggestion.unattended}
						translationSource={translationSourceOf(suggestion)}
						checked={props.selected.has(suggestion.intentionId)}
						onCheckedChange={(checked) =>
							props.onToggle(suggestion.intentionId, checked)
						}
					/>
				</li>
			))}
		</ul>
	);
}
