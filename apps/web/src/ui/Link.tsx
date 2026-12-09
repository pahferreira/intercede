import { createLink } from "@tanstack/react-router";
import { clsx } from "clsx";
import type { AnchorHTMLAttributes, Ref } from "react";

export const linkUnderline =
	"rounded-sm underline decoration-line-strong decoration-2 underline-offset-3 transition-colors hover:decoration-ivory";

export const linkLook = clsx(linkUnderline, "text-label text-ivory");

function Anchor(
	props: AnchorHTMLAttributes<HTMLAnchorElement> & {
		ref?: Ref<HTMLAnchorElement>;
	},
) {
	return <a {...props} className={clsx(linkLook, props.className)} />;
}

export const Link = createLink(Anchor);
