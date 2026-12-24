import type { ReactNode } from "react";

type DisclosureButtonProps = {
	label?: string;
	expanded: boolean;
	controls: string;
	onClick?: () => void;
	children: ReactNode;
};

export function DisclosureButton(props: DisclosureButtonProps) {
	return (
		<button
			type="button"
			aria-label={props.label}
			aria-expanded={props.expanded}
			aria-controls={props.controls}
			onClick={props.onClick}
			className="relative cursor-pointer self-start rounded-sm text-label underline decoration-line-strong decoration-2 underline-offset-3 transition-colors duration-base ease-out after:absolute after:inset-x-0 after:-inset-y-space-3 hover:decoration-ivory"
		>
			{props.children}
		</button>
	);
}
