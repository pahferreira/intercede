import { useLingui } from "@lingui/react/macro";
import { type Locale, locales, switchLocale } from "./i18n";
import { linkLook } from "./ui/Link";

const languages: Record<Locale, { name: string; short: string; read: string }> =
	{
		en: { name: "English", short: "EN", read: "Read in English" },
		"pt-BR": { name: "Português", short: "PT", read: "Ler em português" },
	};

export function LanguageToggle() {
	const { i18n, t } = useLingui();

	return (
		<fieldset aria-label={t`Language`} className="flex h-control-md">
			{locales.map((locale) => {
				const selected = locale === i18n.locale;
				return (
					<button
						key={locale}
						type="button"
						lang={locale}
						aria-label={languages[locale].name}
						aria-pressed={selected}
						onClick={() => switchLocale(locale)}
						className={`border-2 border-line-strong px-space-4 text-label first:rounded-l-md last:rounded-r-md not-first:border-l-0 transition-colors duration-fast ease-out ${
							selected
								? "bg-ivory text-on-ivory"
								: "text-ivory-muted hover:bg-ivory-tint"
						}`}
					>
						{languages[locale].short}
					</button>
				);
			})}
		</fieldset>
	);
}

export function OtherLanguageLink() {
	const { i18n } = useLingui();
	const other = locales.find((locale) => locale !== i18n.locale) ?? locales[0];

	return (
		<button
			type="button"
			lang={other}
			onClick={() => switchLocale(other)}
			className={`cursor-pointer ${linkLook}`}
		>
			{languages[other].read}
		</button>
	);
}
