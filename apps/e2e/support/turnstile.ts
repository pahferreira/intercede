import type { TurnstileApi, TurnstileOptions } from "../../web/src/turnstile";

export const turnstileScriptUrl =
	"https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

const installFakeTurnstile = (tokenPrefix: string) => {
	const widgets = new Map<string, TurnstileOptions>();
	let issued = 0;
	const fake: TurnstileApi = {
		render: (_container, options) => {
			const widgetId = `widget-${widgets.size + 1}`;
			widgets.set(widgetId, options);
			return widgetId;
		},
		execute: (widgetId) => {
			issued += 1;
			widgets.get(widgetId)?.callback(`${tokenPrefix}${issued}`);
		},
		reset: () => {},
		remove: () => {},
	};
	window.turnstile = fake;
};

export const fakeTurnstileScript = (tokenPrefix: string) => {
	return `(${installFakeTurnstile})(${JSON.stringify(tokenPrefix)});`;
};
