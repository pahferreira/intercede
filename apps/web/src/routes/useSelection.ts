import { useCallback, useState } from "react";

export function useSelection() {
	const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());

	const toggle = (intentionId: string, checked: boolean) => {
		setSelected((current) => {
			const next = new Set(current);
			if (checked) {
				next.add(intentionId);
			} else {
				next.delete(intentionId);
			}
			return next;
		});
	};

	const deselect = (intentionIds: string[]) => {
		setSelected((current) => {
			const next = new Set(current);
			for (const intentionId of intentionIds) next.delete(intentionId);
			return next;
		});
	};

	const clear = useCallback(() => setSelected(new Set()), []);

	return { selected, toggle, deselect, clear };
}
