import { clsx } from "clsx";

type CandleDotProps = {
	x: number;
	y: number;
	lit: boolean;
	moving: boolean;
	glowing?: boolean;
};

export function CandleDot(props: CandleDotProps) {
	return (
		<span
			style={{ left: `${props.x}%`, top: `${props.y}%` }}
			className={clsx(
				"absolute -translate-1/2 rounded-full transition-candle motion-reduce:transition-none",
				props.lit ? "size-candle-lit bg-flame" : "size-dot bg-ivory-muted",
				!props.lit && "shadow-candle-out",
				props.lit && (props.glowing ? "shadow-candle-glow" : "shadow-candle"),
				props.moving ? "z-2" : "z-1",
			)}
		/>
	);
}
