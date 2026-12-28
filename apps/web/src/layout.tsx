import { Trans } from "@lingui/react/macro";
import { IconWifiOff } from "@tabler/icons-react";
import {
	Outlet,
	Link as RouterLink,
	useLocation,
	useSearch,
} from "@tanstack/react-router";
import markOnDark from "./assets/logos/intercede-mark-on-dark.svg";
import { isChatOpen } from "./chat";
import {
	ConsentBanner,
	PrivacyChoicesButton,
	PrivacyLink,
} from "./consent-banner";
import { useOnline } from "./hooks/useOnline";
import { LanguageToggle } from "./language-toggle";
import { Link } from "./ui/Link";

export function Layout() {
	const chatOpen = useSearch({ strict: false, select: isChatOpen });
	const online = useOnline();
	const isHome = useLocation({
		select: (location) => location.pathname === "/",
	});

	return (
		<div className="flex min-h-dvh flex-col px-space-4 pt-space-3 pb-above-consent-space-5 md:px-space-5">
			<header className="-mx-space-4 md:-mx-space-5">
				<div className="mx-auto flex h-header w-full max-w-page items-center justify-between gap-space-3 px-space-4 md:px-space-5">
					<RouterLink to="/" className="rounded-sm">
						<img src={markOnDark} alt="Intercede" className="h-control-md" />
					</RouterLink>
					<div className="flex items-center gap-space-4">
						{chatOpen && (
							<Link to="/pray">
								<Trans>New search</Trans>
							</Link>
						)}
						<LanguageToggle />
					</div>
				</div>
			</header>
			{!online && (
				<p
					role="status"
					className="-mx-space-4 mt-space-3 flex items-center gap-space-2 bg-violet-sunken px-space-4 py-space-3 text-small text-notice md:-mx-space-5 md:justify-center md:px-space-5"
				>
					<IconWifiOff aria-hidden className="size-icon shrink-0" />
					<Trans>
						You're offline. Sending and committing will come back when you
						reconnect.
					</Trans>
				</p>
			)}
			<main className="pt-space-5">
				<Outlet />
			</main>
			{!isHome && (
				<footer className="mt-auto flex flex-wrap justify-center gap-space-2 pt-space-6">
					<PrivacyLink />
					<PrivacyChoicesButton />
				</footer>
			)}
			<ConsentBanner />
		</div>
	);
}
