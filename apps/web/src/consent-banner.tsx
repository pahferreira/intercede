import { Trans, useLingui } from "@lingui/react/macro";
import { clsx } from "clsx";
import type { ConsentChoice } from "./analytics";
import {
	answerConsent,
	hasConsentChoices,
	reopenConsentBanner,
} from "./consent";
import { Button } from "./ui/Button";
import { linkUnderline } from "./ui/Link";
import { useConsentBanner } from "./useConsentBanner";

const privacyChoicesId = "privacy-choices";

function answer(choice: ConsentChoice) {
	answerConsent(choice);
	document.getElementById(privacyChoicesId)?.focus();
}

export function ConsentBanner() {
	const { t } = useLingui();
	const banner = useConsentBanner();

	if (!banner.visible) {
		return null;
	}

	return (
		<section
			ref={banner.measure}
			aria-label={t`Privacy choices`}
			className="fixed inset-x-0 bottom-0 z-10 border-t-2 border-line bg-violet-raised shadow-md-up motion-safe:animate-rise"
		>
			<div className="mx-auto flex max-w-page flex-col gap-space-3 px-space-4 pt-space-3 pb-safe-space-4 md:flex-row md:items-center md:gap-space-5 md:px-space-5 md:pb-safe-space-3">
				<p className="min-w-0 text-small text-ivory md:flex-1">
					<Trans>
						We count visits anonymously to improve Intercede. May we remember
						this device between visits? Nothing you write is ever included.
					</Trans>
				</p>
				<div className="grid shrink-0 grid-cols-2 gap-space-2">
					<Button variant="secondary" block onClick={() => answer("allowed")}>
						<Trans>Allow</Trans>
					</Button>
					<Button variant="secondary" block onClick={() => answer("declined")}>
						<Trans>Don't allow</Trans>
					</Button>
				</div>
			</div>
		</section>
	);
}

export function PrivacyChoicesButton() {
	if (!hasConsentChoices()) {
		return null;
	}

	return (
		<button
			type="button"
			id={privacyChoicesId}
			onClick={reopenConsentBanner}
			className={clsx(
				linkUnderline,
				"inline-flex min-h-control-md cursor-pointer items-center px-space-2 text-small text-ivory-muted hover:text-ivory",
			)}
		>
			<Trans>Privacy choices</Trans>
		</button>
	);
}
