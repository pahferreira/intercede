import { clsx } from "clsx";
import { useCandles } from "./useCandles";

export function Candles() {
	const { box, candles } = useCandles();

	return (
		<div
			ref={box}
			aria-hidden="true"
			className="pointer-events-none absolute inset-x-0 top-0 h-candle-strip md:bottom-0 md:left-candle-inset md:h-auto"
		>
			{candles.map((candle) => (
				<span
					key={candle.id}
					style={{ left: `${candle.x}%`, top: `${candle.y}%` }}
					className={clsx(
						"absolute -translate-1/2 rounded-full transition-candle motion-reduce:transition-none",
						candle.lit
							? "size-candle-lit bg-flame shadow-candle"
							: "size-dot bg-ivory-muted shadow-candle-out",
						candle.moving ? "z-2" : "z-1",
					)}
				/>
			))}
		</div>
	);
}
