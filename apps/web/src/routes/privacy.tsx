import { Trans, useLingui } from "@lingui/react/macro";
import { clsx } from "clsx";
import type { ReactNode } from "react";
import { PrivacyChoicesInline } from "../consent-banner";
import { linkLook } from "../ui/Link";
import { usePrivacyRoute } from "./usePrivacyRoute";

const updatedOn = new Date(Date.UTC(2026, 11, 28));

const privacyEmail = "contact@useintercede.app";

const sectionIds = [
	"in-short",
	"what-you-write",
	"how-long-it-stays",
	"automatic-checking",
	"your-browser",
	"counting-visits",
	"who-else",
	"contact",
] as const;

type SectionId = (typeof sectionIds)[number];

type ColumnsProps = {
	aside?: ReactNode;
	children: ReactNode;
};

function Columns(props: ColumnsProps) {
	return (
		<div className="lg:flex lg:justify-center">
			<div className="hidden lg:mr-space-8 lg:block lg:w-toc lg:shrink-0">
				{props.aside}
			</div>
			<div className="mx-auto min-w-0 max-w-reply lg:mx-0 lg:w-reply">
				{props.children}
			</div>
			<div className="hidden lg:block lg:w-toc-gutter lg:min-w-0 lg:shrink-100" />
		</div>
	);
}

type SectionProps = {
	id: SectionId;
	title: string;
	children: ReactNode;
};

function Section(props: SectionProps) {
	return (
		<section
			id={props.id}
			aria-labelledby={`${props.id}-title`}
			className="scroll-mt-space-5 border-t-2 border-line pt-space-5 pb-space-3"
		>
			<h2 id={`${props.id}-title`} className="mb-space-2 text-heading">
				{props.title}
			</h2>
			{props.children}
		</section>
	);
}

type ParagraphProps = {
	children: ReactNode;
};

function Paragraph(props: ParagraphProps) {
	return <p className="mb-space-3 text-body">{props.children}</p>;
}

export function Privacy() {
	const { t, i18n } = useLingui();
	const { current } = usePrivacyRoute(sectionIds);

	const titles: Record<SectionId, string> = {
		"in-short": t`In short`,
		"what-you-write": t`What you write`,
		"how-long-it-stays": t`How long it stays`,
		"automatic-checking": t`Automatic checking`,
		"your-browser": t`What stays in your browser`,
		"counting-visits": t`Counting visits`,
		"who-else": t`Who else is involved`,
		contact: t`Contact`,
	};
	const updated = i18n.date(updatedOn, {
		dateStyle: "long",
		timeZone: "UTC",
	});

	return (
		<div className="flex flex-col">
			<Columns>
				<p className="mb-space-1 text-eyebrow text-flame md:mb-space-2">
					Intercede
				</p>
				<h1 className="mb-space-2 text-title md:mb-space-3 md:text-display">
					<Trans>Privacy</Trans>
				</h1>
				<p className="mb-space-2 text-body-lg text-ivory-muted">
					<Trans>
						What Intercede keeps, for how long, and who else is involved.
					</Trans>
				</p>
				<p className="mb-space-5 text-caption text-ivory-subtle uppercase md:mb-space-6">
					<Trans>Updated {updated}</Trans>
				</p>
			</Columns>
			<Columns
				aside={
					<nav aria-labelledby="on-this-page" className="sticky top-space-5">
						<p
							id="on-this-page"
							className="mb-space-2 text-caption text-ivory-subtle uppercase"
						>
							<Trans>On this page</Trans>
						</p>
						<ul>
							{sectionIds.map((id) => (
								<li key={id}>
									<a
										href={`#${id}`}
										aria-current={id === current ? "location" : undefined}
										className={clsx(
											"block border-l-2 px-space-3 py-space-2 text-small transition-colors",
											id === current
												? "border-flame text-ivory"
												: "border-line text-ivory-muted hover:text-ivory",
										)}
									>
										{titles[id]}
									</a>
								</li>
							))}
						</ul>
					</nav>
				}
			>
				<section
					id="in-short"
					aria-labelledby="in-short-title"
					className="mb-space-5 scroll-mt-space-5 rounded-lg bg-violet-raised p-space-4 shadow-sm md:mb-space-6 md:p-space-5"
				>
					<h2 id="in-short-title" className="mb-space-2 text-heading">
						{titles["in-short"]}
					</h2>
					<p className="text-body md:text-body-lg">
						<Trans>
							We don’t ask who you are. We don’t store your name, email or IP
							address with your intention.
						</Trans>
					</p>
				</section>
				<Section id="what-you-write" title={titles["what-you-write"]}>
					<Paragraph>
						<Trans>
							Accepted intentions are shown to people who come to pray, and may
							be translated automatically.
						</Trans>
					</Paragraph>
					<Paragraph>
						<Trans>
							Please don’t include full names or details that identify someone.
						</Trans>
					</Paragraph>
				</Section>
				<Section id="how-long-it-stays" title={titles["how-long-it-stays"]}>
					<Paragraph>
						<Trans>
							After 180 days an intention is no longer shown to people praying.
							We keep its text, and its follow-up link keeps working.
						</Trans>
					</Paragraph>
					<Paragraph>
						<Trans>Anyone who has the link can open it.</Trans>
					</Paragraph>
				</Section>
				<Section id="automatic-checking" title={titles["automatic-checking"]}>
					<Paragraph>
						<Trans>
							An AI service run by Amazon in the United States reads every text
							sent, including ones we don’t accept, and what is written in the
							chat.
						</Trans>
					</Paragraph>
				</Section>
				<Section id="your-browser" title={titles["your-browser"]}>
					<Paragraph>
						<Trans>Your browser keeps:</Trans>
					</Paragraph>
					<ul className="mb-space-3 list-disc pl-space-5 text-body">
						<li className="mb-space-1">
							<Trans>your language</Trans>
						</li>
						<li className="mb-space-1">
							<Trans>your recent requests and their codes</Trans>
						</li>
						<li className="mb-space-1">
							<Trans>the intentions you are praying for</Trans>
						</li>
						<li className="mb-space-1">
							<Trans>your analytics choice</Trans>
						</li>
						<li className="mb-space-1">
							<Trans>a visitor cookie that lasts one year</Trans>
						</li>
					</ul>
					<Paragraph>
						<Trans>
							We keep, for 180 days, the history of which intentions this
							browser was shown and prayed for.
						</Trans>
					</Paragraph>
				</Section>
				<Section id="counting-visits" title={titles["counting-visits"]}>
					<Paragraph>
						<Trans>
							We always count visits without cookies, even if you decline
							analytics.
						</Trans>
					</Paragraph>
					<Paragraph>
						<Trans>
							If you allow it, we also use another cookie to recognise your
							browser. Analytics never include anything you write.
						</Trans>
					</Paragraph>
					<Paragraph>
						<Trans>
							To change your choice, use{" "}
							<PrivacyChoicesInline>Privacy choices</PrivacyChoicesInline>.
						</Trans>
					</Paragraph>
				</Section>
				<Section id="who-else" title={titles["who-else"]}>
					<Paragraph>
						<Trans>
							We use services to host Intercede, block spam, count visits and
							receive email. The hosting and visit-counting ones are in the
							United States.
						</Trans>
					</Paragraph>
				</Section>
				<Section id="contact" title={titles.contact}>
					<Paragraph>
						<Trans>For privacy questions, write to:</Trans>
					</Paragraph>
					<a href={`mailto:${privacyEmail}`} className={linkLook}>
						{privacyEmail}
					</a>
				</Section>
			</Columns>
		</div>
	);
}
