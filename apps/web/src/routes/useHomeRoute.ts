import { useEffect, useRef } from "react";
import { type EventProps, track } from "../analytics";

type Door = EventProps<"home_door_clicked">;

export function useHomeRoute() {
	const viewed = useRef(false);

	useEffect(() => {
		if (viewed.current) return;
		viewed.current = true;
		track("home_viewed", {});
	}, []);

	return {
		doorClicked: (door: Door) => {
			return () => {
				track("home_door_clicked", door);
			};
		},
	};
}
