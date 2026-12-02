import type { ReactNode } from "react";

type StepListProps = {
	steps: ReactNode[];
};

export function StepList(props: StepListProps) {
	return (
		<ol className="flex flex-col gap-space-5 rounded-lg border-2 border-line bg-violet-raised px-space-4 py-space-5 shadow-sm md:p-space-6">
			{props.steps.map((step, index) => (
				<li key={String(index)} className="flex items-start gap-space-4">
					<span className="flex size-control-md shrink-0 items-center justify-center rounded-md border-2 border-line-strong text-label">
						{index + 1}
					</span>
					<p className="pt-space-2 text-body-lg text-ivory-muted">{step}</p>
				</li>
			))}
		</ol>
	);
}
