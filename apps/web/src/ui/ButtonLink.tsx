import { Link, type LinkProps } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { buttonLook } from "./Button";

type Look = Parameters<typeof buttonLook>[0];

type ButtonLinkProps = {
	to: LinkProps["to"];
	variant: Look["variant"];
	size?: Look["size"];
	onClick?: () => void;
	children: ReactNode;
};

export function ButtonLink(props: ButtonLinkProps) {
	return (
		<Link
			to={props.to}
			onClick={props.onClick}
			className={buttonLook({
				variant: props.variant,
				size: props.size,
				interactive: true,
			})}
		>
			{props.children}
		</Link>
	);
}
