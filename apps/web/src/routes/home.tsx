import { Trans } from "@lingui/react/macro";
import markOnDark from "../assets/logos/intercede-mark-on-dark.svg";
import { ButtonLink } from "../ui/ButtonLink";
import { useHomeRoute } from "./useHomeRoute";

export function Home() {
	useHomeRoute();

	return (
		<section className="mx-auto flex w-full max-w-column-chat flex-col items-start gap-space-4 pt-space-4 pb-space-7 md:gap-space-5 md:pt-space-8">
			<img src={markOnDark} alt="" className="mb-space-2 h-space-8" />
			<h1 className="text-display md:text-display-xl">Intercede</h1>
			<p className="text-heading text-ivory-muted md:text-title">
				<Trans>One candle lights another.</Trans>
			</p>
			<p className="mb-space-4 max-w-column-form text-body-lg md:mb-space-5">
				<Trans>
					Where <em className="text-flame">faith is shared</em> and intentions
					are answered. A place to entrust your most personal requests, and to
					make a difference in the intentions of people you have never met.
				</Trans>
			</p>
			<div className="flex w-full flex-col gap-space-3 md:w-auto md:flex-row">
				<ButtonLink to="/request-intention" variant="secondary" size="lg">
					<Trans>Share your intention</Trans>
				</ButtonLink>
				<ButtonLink to="/pray" variant="secondary" size="lg">
					<Trans>Pray for an intention</Trans>
				</ButtonLink>
			</div>
		</section>
	);
}
