import { CandleDot } from "../CandleDot";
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
				<CandleDot
					key={candle.id}
					x={candle.x}
					y={candle.y}
					lit={candle.lit}
					moving={candle.moving}
				/>
			))}
		</div>
	);
}
