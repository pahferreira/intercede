import { useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { useTypingExample } from "./useTypingExample";

export function useEntryForm(options: { reducedMotion: boolean }) {
	const { t } = useLingui();
	const [text, setText] = useState("");
	const [focused, setFocused] = useState(false);
	const firstSample = t`For the families`;
	const example = useTypingExample({
		samples: [
			firstSample,
			t`For the health of the elderly`,
			t`For youth groups`,
			t`For Catholic communities and groups`,
		],
		paused: focused || text !== "",
		reducedMotion: options.reducedMotion,
	});

	return {
		text,
		setText,
		focus: () => setFocused(true),
		blur: () => setFocused(false),
		firstSample,
		example: text === "" ? example : undefined,
	};
}
