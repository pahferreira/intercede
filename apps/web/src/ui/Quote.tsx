import type { ReactNode } from "react";

type QuoteProps = {
	citation: ReactNode;
	children: ReactNode;
};

export function Quote(props: QuoteProps) {
	return (
		<figure className="flex flex-col gap-space-3">
			<span aria-hidden className="h-space-6 text-display text-line-strong">
				“
			</span>
			<blockquote>
				<p className="text-body-lg">{props.children}</p>
			</blockquote>
			<span
				aria-hidden
				className="h-space-6 self-end text-display text-line-strong"
			>
				”
			</span>
			<figcaption className="text-small text-ivory-muted">
				{props.citation}
			</figcaption>
		</figure>
	);
}
