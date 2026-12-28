import { Trans, useLingui } from "@lingui/react/macro";
import {
	type Icon,
	IconDatabaseOff,
	IconEyeOff,
	IconShieldCheck,
	IconUserOff,
} from "@tabler/icons-react";
import { Link as RouterLink } from "@tanstack/react-router";
import { clsx } from "clsx";
import type { PropsWithChildren, ReactNode } from "react";
import markOnDark from "../assets/logos/intercede-mark-on-dark.svg";
import { PrivacyChoicesButton, PrivacyLink } from "../consent-banner";
import { OtherLanguageLink } from "../language-toggle";
import { ButtonLink } from "../ui/ButtonLink";
import { CandleHalo } from "../ui/CandleHalo";
import { Candles } from "../ui/candles/Candles";
import { Gathering } from "../ui/gathering/Gathering";
import { linkLook } from "../ui/Link";
import { Quote } from "../ui/Quote";
import { StepList } from "../ui/StepList";
import { useHomeRoute } from "./useHomeRoute";

type BandProps = {
	labelledBy?: string;
	label?: string;
	sunken?: boolean;
	backdrop?: ReactNode;
	ornament?: ReactNode;
	className?: string;
	children: ReactNode;
};

function Band(props: BandProps) {
	return (
		<section
			aria-labelledby={props.labelledBy}
			aria-label={props.label}
			className={clsx(
				"-mx-space-4 flex min-h-viewport flex-col justify-center border-t-2 border-line md:-mx-space-5",
				props.sunken && "bg-violet-sunken",
				(props.backdrop || props.ornament) && "relative overflow-hidden",
			)}
		>
			{props.backdrop && (
				<div className="absolute inset-0 mx-auto max-w-page">
					{props.backdrop}
				</div>
			)}
			<div
				className={clsx(
					"mx-auto w-full max-w-page px-space-4 py-space-7 md:px-space-5 md:py-space-8",
					props.backdrop && "relative",
					props.ornament && "relative isolate",
					props.className,
				)}
			>
				{props.ornament}
				{props.children}
			</div>
		</section>
	);
}

function Emphasis(props: PropsWithChildren) {
	return <em className="text-flame">{props.children}</em>;
}

function Lead(props: PropsWithChildren) {
	return <strong className="text-ivory">{props.children}</strong>;
}

function TrustLabel(props: PropsWithChildren) {
	return (
		<strong className="mb-space-1 block text-label text-ivory md:mb-space-3">
			{props.children}
		</strong>
	);
}

type TrustItemProps = {
	icon: Icon;
	children: ReactNode;
};

function TrustItem(props: TrustItemProps) {
	return (
		<li className="flex items-start gap-space-4 border-t-2 border-line py-space-4 md:flex-col md:gap-space-3 md:rounded-lg md:border-2 md:bg-violet-raised md:p-space-5 md:shadow-sm">
			<span className="flex size-control-md shrink-0 items-center justify-center rounded-md bg-violet-raised md:border-2 md:border-line">
				<props.icon aria-hidden className="size-icon" />
			</span>
			<span className="text-ivory-muted">{props.children}</span>
		</li>
	);
}

export function Home() {
	const { doorClicked } = useHomeRoute();
	const { t } = useLingui();

	return (
		<>
			<section className="-mx-space-4 flex min-h-below-header flex-col justify-center md:-mx-space-5">
				<div className="mx-auto flex w-full max-w-page flex-col items-start gap-space-4 px-space-4 pt-space-4 pb-space-7 md:gap-space-5 md:px-space-5 md:pt-space-8 md:pb-space-8">
					<img src={markOnDark} alt="" className="mb-space-2 h-space-8" />
					<h1 className="text-display md:text-display-xl">Intercede</h1>
					<p className="text-heading text-ivory-muted md:text-title">
						<Trans>One candle lights another.</Trans>
					</p>
					<p className="mb-space-4 max-w-column-form text-body-lg md:mb-space-5">
						<Trans>
							Where <em className="text-flame">faith is shared</em> and
							intentions are answered. A place to entrust your most personal
							requests, and to make a difference in the intentions of people you
							have never met.
						</Trans>
					</p>
					<div className="flex w-full flex-col gap-space-3 md:w-auto md:flex-row">
						<ButtonLink
							to="/request-intention"
							variant="secondary"
							size="lg"
							onClick={doorClicked({ door: "request", position: "hero" })}
						>
							<Trans>Share your intention</Trans>
						</ButtonLink>
						<ButtonLink
							to="/pray"
							variant="secondary"
							size="lg"
							onClick={doorClicked({ door: "pray", position: "hero" })}
						>
							<Trans>Pray for an intention</Trans>
						</ButtonLink>
					</div>
				</div>
			</section>

			<Band
				labelledBy="home-motivation"
				sunken
				ornament={<CandleHalo />}
				className="flex flex-col gap-space-4 pt-halo-clearance md:gap-space-5"
			>
				<h2 id="home-motivation" className="text-heading">
					<Trans>Our motivation</Trans>
				</h2>
				<div className="flex max-w-column-form flex-col gap-space-4 text-body-lg md:gap-space-5">
					<p>
						<Trans>
							Saint Francis of Assisi saw a brother in every person and in all
							of creation. Praying for someone you have never met is living that
							brotherhood as a <em>pure gift</em>: you don't know who you are
							praying for, and no one owes you anything in return. Prayer is a
							gift, not an exchange of favors. Through it we reach heaven, and
							bring it down to earth.
						</Trans>
					</p>
					<p>
						<Trans>
							As one candle lights another, may your{" "}
							<Emphasis>sincere prayer</Emphasis> set the world on fire with
							love, and make us, the Church, "of one heart and mind"{" "}
							<span className="text-ivory-muted">(Acts 4:32)</span>.
						</Trans>
					</p>
				</div>
			</Band>

			<Band
				labelledBy="home-mission"
				sunken
				backdrop={<Candles />}
				className="flex flex-col gap-space-4 pt-candle-clearance md:gap-space-5"
			>
				<h2 id="home-mission" className="text-heading">
					<Trans>Our mission</Trans>
				</h2>
				<div className="flex max-w-column-form flex-col gap-space-4 md:gap-space-5">
					<Quote
						citation={
							<a
								href={t`https://www.vatican.va/archive/ENG0015/__P98.HTM`}
								target="_blank"
								rel="noopener"
								className={linkLook}
							>
								<Trans>Catechism of the Catholic Church, §2635</Trans>
								<span className="sr-only">
									{" "}
									<Trans>(opens the original on vatican.va)</Trans>
								</span>
							</a>
						}
					>
						<Trans>
							Since Abraham, intercession — asking on behalf of another — has
							been characteristic of a{" "}
							<Emphasis>heart attuned to God's mercy</Emphasis>. In the age of
							the Church, Christian intercession participates in Christ's, as an
							expression of the communion of saints. In intercession, he who
							prays looks 'not only to his own interests, but also to the
							interests of others,' even to the point of praying for those who
							do him harm.
						</Trans>
					</Quote>
					<p className="border-t-2 border-line pt-space-5 text-body-lg">
						<Trans>
							Intercede brings together those who need prayer and those who want
							to pray for someone. No names, no sign-up, nothing in return: only
							prayer, with purpose, freely offered, so that no intention is left
							without someone to pray for it.
						</Trans>
					</p>
				</div>
			</Band>

			<Band
				labelledBy="home-ask"
				className="flex flex-col gap-space-5 md:grid md:grid-cols-2 md:gap-x-space-8 md:gap-y-space-5"
			>
				<div className="flex flex-col gap-space-3 md:self-end">
					<h2 id="home-ask" className="text-title">
						<Trans>Need prayer?</Trans>
					</h2>
					<p className="text-body-lg text-ivory-muted">
						<Trans>
							Write your <Emphasis>intention</Emphasis> and entrust it to God,
							knowing that others can intercede for you. In the Church, a prayer
							request is called an intention.
						</Trans>
					</p>
				</div>
				<div className="md:col-start-2 md:row-span-2 md:row-start-1 md:self-center">
					<StepList
						steps={[
							<Trans key="write">
								<Lead>Write your intention</Lead> without saying who you are.
								Use initials instead of names.
							</Trans>,
							<Trans key="checked">
								<Lead>It's checked, then published</Lead> for intercessors, to
								keep every intention private and its wording appropriate.
							</Trans>,
							<Trans key="link">
								<Lead>Keep your private link</Lead> and see how many people have
								committed to pray for it.
							</Trans>,
						]}
					/>
				</div>
				<div className="flex flex-col md:items-start md:self-start">
					<ButtonLink
						to="/request-intention"
						variant="primary"
						size="lg"
						onClick={doorClicked({ door: "request", position: "section" })}
					>
						<Trans>Share your intention</Trans>
					</ButtonLink>
				</div>
			</Band>

			<Band
				labelledBy="home-pray"
				className="flex flex-col gap-space-5 md:grid md:grid-cols-2 md:gap-x-space-8 md:gap-y-space-5"
			>
				<div className="flex flex-col gap-space-3 md:self-end">
					<h2 id="home-pray" className="text-title">
						<Trans>Want to pray for someone?</Trans>
					</h2>
					<p className="text-body-lg text-ivory-muted">
						<Trans>
							Share what's on your heart today and what you want to{" "}
							<Emphasis>intercede for</Emphasis>, and receive the intentions of
							people who need prayer.
						</Trans>
					</p>
				</div>
				<div className="md:col-start-2 md:row-span-2 md:row-start-1 md:self-center">
					<StepList
						steps={[
							<Trans key="say">
								<Lead>Say what you want to pray for</Lead> today.
							</Trans>,
							<Trans key="receive">
								<Lead>Receive intentions</Lead> from people who need prayer.
							</Trans>,
							<Trans key="commit">
								<Lead>Commit to pray</Lead> for the ones that touch your heart.
							</Trans>,
						]}
					/>
				</div>
				<div className="flex flex-col md:items-start md:self-start">
					<ButtonLink
						to="/pray"
						variant="primary"
						size="lg"
						onClick={doorClicked({ door: "pray", position: "section" })}
					>
						<Trans>Pray for an intention</Trans>
					</ButtonLink>
				</div>
			</Band>

			<Band
				labelledBy="home-most-needed"
				ornament={<Gathering />}
				className="flex flex-col gap-space-5 pt-gathering-clearance md:grid md:grid-cols-2 md:gap-x-space-8 md:gap-y-space-5"
			>
				<div className="flex flex-col gap-space-3 md:self-end">
					<h2 id="home-most-needed" className="text-title">
						<Trans>Who needs prayer most</Trans>
					</h2>
					<p className="text-body-lg text-ivory-muted">
						<Trans>
							Some intentions are <Emphasis>still waiting</Emphasis> for someone
							to pray for them. No need to write anything: see the ones that
							need prayer most right now.
						</Trans>
					</p>
				</div>
				<div className="flex flex-col md:items-start md:self-start">
					<ButtonLink
						to="/pray/most-needed"
						variant="primary"
						size="lg"
						onClick={doorClicked({ door: "most-needed", position: "section" })}
					>
						<Trans>See who needs prayer most</Trans>
					</ButtonLink>
				</div>
			</Band>

			<Band
				labelledBy="home-trust"
				className="flex flex-col gap-space-4 md:flex-row md:items-start md:gap-space-8"
			>
				<div className="flex flex-col gap-space-4 md:flex-1 md:gap-space-5">
					<h2 id="home-trust" className="text-heading md:text-title">
						<Trans>Why you can trust it</Trans>
					</h2>
					<p className="text-body-lg text-ivory-muted">
						<Trans>
							<Lead>Independent:</Lead> Intercede is an independent Catholic lay
							initiative, not linked to any parish or diocese. These are not
							Mass intentions.
						</Trans>
					</p>
				</div>
				<ul className="mt-space-2 flex flex-col md:mt-0 md:grid md:flex-2 md:grid-cols-2 md:gap-space-4">
					<TrustItem icon={IconUserOff}>
						<Trans>
							<TrustLabel>No account:</TrustLabel> you don't need to sign up.
						</Trans>
					</TrustItem>
					<TrustItem icon={IconEyeOff}>
						<Trans>
							<TrustLabel>Anonymous:</TrustLabel> no one knows who asked or who
							prayed.
						</Trans>
					</TrustItem>
					<TrustItem icon={IconShieldCheck}>
						<Trans>
							<TrustLabel>Checked:</TrustLabel> every intention is checked
							automatically before it is published.
						</Trans>
					</TrustItem>
					<TrustItem icon={IconDatabaseOff}>
						<Trans>
							<TrustLabel>Nothing kept:</TrustLabel> what you type when looking
							for intentions is not stored.
						</Trans>
					</TrustItem>
				</ul>
			</Band>

			<Band
				label={t`Closing`}
				className="flex flex-col gap-space-7 md:flex-row md:gap-space-8"
			>
				<div className="flex flex-col gap-space-5 md:flex-1 md:items-start md:justify-between">
					<Quote citation={<Trans>1 Timothy 2:1-2</Trans>}>
						<Trans>
							First of all, then, I ask that supplications, prayers, petitions,
							and thanksgivings be offered for <Emphasis>everyone</Emphasis>,
							for kings and for all in authority, that we may lead a quiet and
							tranquil life in all devotion and dignity.
						</Trans>
					</Quote>
					<ButtonLink
						to="/request-intention"
						variant="secondary"
						size="lg"
						onClick={doorClicked({ door: "request", position: "closing" })}
					>
						<Trans>Share your intention</Trans>
					</ButtonLink>
				</div>
				<div className="flex flex-col gap-space-5 md:flex-1 md:items-start md:justify-between">
					<Quote citation={<Trans>James 5:16</Trans>}>
						<Trans>
							Therefore, confess your sins to one another and{" "}
							<Emphasis>pray for one another</Emphasis>, that you may be healed.
							The fervent prayer of a righteous person is very powerful.
						</Trans>
					</Quote>
					<ButtonLink
						to="/pray"
						variant="secondary"
						size="lg"
						onClick={doorClicked({ door: "pray", position: "closing" })}
					>
						<Trans>Pray for an intention</Trans>
					</ButtonLink>
				</div>
			</Band>

			<footer className="-mx-space-4 -mb-space-5 border-t-2 border-line bg-violet-sunken md:-mx-space-5">
				<div className="mx-auto flex max-w-page flex-wrap items-center justify-between gap-space-4 px-space-4 pt-space-5 pb-space-6 md:px-space-5 md:pt-space-6 md:pb-space-7">
					<div className="flex flex-col gap-space-2">
						<RouterLink to="/" className="self-start rounded-sm">
							<img src={markOnDark} alt="Intercede" className="h-space-5" />
						</RouterLink>
						<p className="text-small text-ivory-muted">
							<Trans>One candle lights another.</Trans>
						</p>
					</div>
					<div className="flex flex-wrap items-center gap-space-4">
						<PrivacyLink />
						<PrivacyChoicesButton />
						<OtherLanguageLink />
					</div>
				</div>
			</footer>
		</>
	);
}
