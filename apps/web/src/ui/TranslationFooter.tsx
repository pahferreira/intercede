import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { IconLanguage } from "@tabler/icons-react";
import { clsx } from "clsx";
import { useId, useState } from "react";
import type { TranslationSource } from "../translation-source";
import { DisclosureButton } from "./DisclosureButton";

const languageNames: Record<
	TranslationSource["translatedFrom"],
	MessageDescriptor
> = {
	en: msg`English`,
	pt: msg`Portuguese`,
};

type TranslationFooterProps = {
	translationSource: TranslationSource;
	highlighted?: boolean;
};

export function TranslationFooter(props: TranslationFooterProps) {
	const { i18n, t } = useLingui();
	const originalId = useId();
	const [shown, setShown] = useState(false);
	const { original, translatedFrom } = props.translationSource;
	const language = i18n._(languageNames[translatedFrom]);

	return (
		<div
			className={clsx(
				"flex flex-col gap-space-3 border-t-2 pt-space-3",
				props.highlighted ? "border-line-strong" : "border-line",
			)}
		>
			<div className="flex flex-wrap items-center justify-between gap-x-space-3 gap-y-space-2">
				<p className="flex items-center gap-space-1 text-small text-ivory-muted">
					<IconLanguage aria-hidden className="size-space-4 shrink-0" />
					{t`Translated from ${language}`}
				</p>
				<DisclosureButton
					label={
						shown
							? t`Hide original in ${language}`
							: t`Show original in ${language}`
					}
					expanded={shown}
					controls={originalId}
					onClick={() => setShown(!shown)}
				>
					{shown ? t`Hide original` : t`Show original`}
				</DisclosureButton>
			</div>
			<p
				id={originalId}
				lang={translatedFrom}
				hidden={!shown}
				className="text-body whitespace-pre-wrap text-ivory-muted"
			>
				{original}
			</p>
		</div>
	);
}
