/**
 * Syncs canvas display size and backing store with devicePixelRatio for crisp HiDPI rendering.
 * Sets CSS size (logical pixels) and backing store size (device pixels), then applies
 * transform to map drawing calls to logical pixels.
 * @param bleed Extra room on every side of the width and height. Drawing at 0,0 still
 * lands on the corner of the width by height box, with the bleed at negative coordinates.
 * @returns The calculated device pixel ratio
 */
export function syncCanvasSize(
	canvas: HTMLCanvasElement,
	width: number,
	height: number,
	bleed = 0
): number {
	const dpr = window.devicePixelRatio || 1;

	// CSS size (logical pixels)
	const fullWidth = width + bleed * 2;
	const fullHeight = height + bleed * 2;
	canvas.style.width = `${fullWidth}px`;
	canvas.style.height = `${fullHeight}px`;

	// Backing store size (device pixels) - ensure at least 1px to avoid invalid canvas
	const pixelWidth = Math.max(1, Math.floor(fullWidth * dpr));
	const pixelHeight = Math.max(1, Math.floor(fullHeight * dpr));

	if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
		canvas.width = pixelWidth;
		canvas.height = pixelHeight;
	}

	const ctx = canvas.getContext('2d');
	if (ctx) {
		// Map drawing calls to logical pixels
		ctx.setTransform(dpr, 0, 0, dpr, bleed * dpr, bleed * dpr);
	}

	return dpr;
}
