import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { track } from "../analytics";
import { type PublishedIntention, rememberPublished } from "../follow-ups";
import { rememberSubmitted } from "../submit-gate";

export function useSubmitRoute() {
	const navigate = useNavigate();
	const viewed = useRef(false);

	useEffect(() => {
		if (viewed.current) return;
		viewed.current = true;
		track("submit_viewed", {});
	}, []);

	const onPublished = (intention: PublishedIntention) => {
		rememberPublished(intention);
		rememberSubmitted();
		return navigate({ to: "/pray" });
	};

	return { onPublished };
}
