import { clsx } from "clsx";

const rings = [
	"size-halo-1 opacity-70 md:size-halo-wide-1",
	"size-halo-2 opacity-42 md:size-halo-wide-2",
	"size-halo-3 opacity-20 md:size-halo-wide-3",
];

export function CandleHalo() {
	return (
		<div
			aria-hidden="true"
			className="pointer-events-none absolute inset-x-0 top-0 -z-1 h-halo-band md:inset-y-0 md:h-auto"
		>
			<div className="absolute top-1/2 left-1/2 md:left-halo-x">
				{rings.map((ring) => (
					<div
						key={ring}
						className={clsx(
							"absolute -translate-1/2 rounded-full border-2 border-ivory-muted",
							ring,
						)}
					/>
				))}
				<div className="absolute size-halo-glow -translate-1/2 rounded-full bg-glow-flame md:size-halo-glow-wide" />
				<svg
					aria-hidden="true"
					viewBox="30 20 24 34"
					className="absolute w-halo-flame -translate-x-1/2 -translate-y-5/8 overflow-visible fill-flame drop-shadow-flame md:w-halo-flame-wide"
				>
					<path d="M42,22 C44.4,30.4 52,34.6 52,41.8 C52,48.4 47.2,52 42,52 C36.8,52 32,48.4 32,41.8 C32,34.6 39.6,30.4 42,22 Z" />
				</svg>
			</div>
		</div>
	);
}
