import { CandleDot } from "../CandleDot";
import { useGathering } from "./useGathering";

export function Gathering() {
	const dots = useGathering();

	return (
		<div
			aria-hidden="true"
			className="pointer-events-none absolute inset-x-0 top-0 h-gathering-strip md:relative md:col-start-2 md:row-span-2 md:row-start-1 md:h-gathering md:self-center"
		>
			{dots.map((dot) => (
				<CandleDot
					key={dot.id}
					x={dot.x}
					y={dot.y}
					lit={dot.lit}
					moving={dot.moving}
					glowing={dot.glowing}
				/>
			))}
		</div>
	);
}
