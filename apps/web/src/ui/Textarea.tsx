import { IconAlertCircle } from "@tabler/icons-react";
import { clsx } from "clsx";
import { type ReactNode, useId } from "react";

type TextareaProps = {
	label: string;
	labelStyle?: "label" | "title";
	placeholder?: string;
	placeholderLayer?: ReactNode;
	description?: string;
	value: string;
	onChange: (value: string) => void;
	onFocus?: () => void;
	onBlur?: () => void;
	minLength: number;
	maxLength: number;
	hint?: string;
	moderationHints?: readonly string[];
	submitting?: boolean;
};

export function Textarea(props: TextareaProps) {
	const {
		labelStyle = "label",
		moderationHints = [],
		submitting = false,
	} = props;
	const id = useId();
	const descriptionId = `${id}-description`;
	const hintId = `${id}-hint`;
	const moderationHintsId = `${id}-moderation-hints`;
	const rejected = moderationHints.length > 0;
	const outsideLimits =
		props.value.length < props.minLength ||
		props.value.length > props.maxLength;
	const describedBy = [
		props.description && descriptionId,
		props.hint && hintId,
		rejected && moderationHintsId,
	]
		.filter(Boolean)
		.join(" ");

	return (
		<div className="flex flex-col gap-space-2">
			<label
				htmlFor={id}
				className={labelStyle === "title" ? "text-title" : "text-label"}
			>
				{props.label}
			</label>
			<div className="relative flex flex-col">
				<textarea
					id={id}
					placeholder={props.placeholder}
					value={props.value}
					onChange={(event) => props.onChange(event.target.value)}
					onFocus={props.onFocus}
					onBlur={props.onBlur}
					readOnly={submitting}
					aria-invalid={rejected || undefined}
					aria-describedby={describedBy || undefined}
					className="field-sizing-content min-h-field resize-y rounded-lg border-2 border-line-strong bg-violet-raised p-space-4 text-body-lg text-ivory outline-none transition duration-fast ease-out placeholder:text-ivory-subtle hover:not-read-only:border-ivory-muted focus:border-ivory focus:ring-4 focus:ring-ivory-tint aria-invalid:border-notice read-only:cursor-progress read-only:opacity-60 motion-reduce:transition-none"
				/>
				{props.placeholderLayer !== undefined && (
					<div
						aria-hidden
						className="pointer-events-none absolute inset-x-0 top-0 select-none border-2 border-transparent p-space-4 text-body-lg text-ivory-subtle"
					>
						{props.placeholderLayer}
					</div>
				)}
				{props.description && (
					<span id={descriptionId} className="sr-only">
						{props.description}
					</span>
				)}
			</div>
			<div className="flex justify-between gap-space-4 text-small">
				<span id={hintId} className="text-ivory-subtle">
					{props.hint}
				</span>
				<span
					className={clsx(
						"shrink-0 tabular-nums",
						outsideLimits ? "text-notice" : "text-ivory-muted",
					)}
				>
					{props.value.length} / {props.maxLength}
				</span>
			</div>
			{rejected && (
				<ul
					id={moderationHintsId}
					className="flex flex-col gap-space-2 text-small"
				>
					{moderationHints.map((reason) => (
						<li key={reason} className="flex gap-space-2">
							<IconAlertCircle
								aria-hidden
								className="size-icon shrink-0 text-notice"
							/>
							{reason}
						</li>
					))}
				</ul>
			)}
		</div>
	);
}
