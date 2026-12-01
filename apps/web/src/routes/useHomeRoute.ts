import { useEffect, useRef } from "react";
import { track } from "../analytics";

export function useHomeRoute() {
	const viewed = useRef(false);

	useEffect(() => {
		if (viewed.current) return;
		viewed.current = true;
		track("home_viewed", {});
	}, []);
}
