import { useEffect, useRef } from 'react';
import { syncCanvasSize } from '../utils';
import {
	DEFAULT_MARKER_LABEL_FONT,
	DEFAULT_MARKER_LABEL_HEIGHT,
	DEFAULT_MARKER_LABEL_PAD_X,
	DEFAULT_MARKER_LABEL_Y,
} from '../utils/defaultMarkerLabel';
import type { Marker, RenderWaveformProps } from '../WaveformNavigator';

interface UseWaveformCanvasProps {
	width: number;
	height: number;
	/** Room to draw in around the waveform, on every side, in logical pixels. */
	bleed?: number;
	barWidth: number;
	gap: number;
	barColor: string;
	progressColor: string;
	backgroundColor: string;
	playheadColor: string;
	markerColor?: string;
	markerLabelColor?: string;
	markers?: Marker[];
	/** Index of the marker currently hovered by the pointer, or null when none. */
	hoveredMarkerIndex?: number | null;
	peaks: Float32Array | null;
	/** Reads the full-resolution peaks, for `renderWaveform`. */
	getCanonicalPeaks?: () => Float32Array | null;
	currentTime: number;
	/**
	 * Reads the live playback position, once per animation frame while playing.
	 * Without it the playhead follows `currentTime`, which only changes as often
	 * as the component re-renders.
	 */
	getPlaybackTime?: () => number;
	duration: number;
	isPlaying: boolean;
	/** Draws the waveform in place of the built-in bars, playhead and markers. */
	renderWaveform?: (props: RenderWaveformProps) => boolean | void;
}

interface UseWaveformCanvasReturn {
	canvasRef: React.RefObject<HTMLCanvasElement>;
}

// Minimum rendered bar height in logical pixels so silent sections remain visible
const MIN_BAR_HEIGHT = 2;

export function useWaveformCanvas({
	width,
	height,
	bleed = 0,
	barWidth,
	gap,
	barColor,
	progressColor,
	backgroundColor,
	playheadColor,
	markerColor = '#10b981',
	markerLabelColor = '#ffffff',
	markers = [],
	hoveredMarkerIndex = null,
	peaks,
	getCanonicalPeaks,
	currentTime,
	getPlaybackTime,
	duration,
	isPlaying,
	renderWaveform,
}: UseWaveformCanvasProps): UseWaveformCanvasReturn {
	const canvasRef = useRef<HTMLCanvasElement | null>(null);
	const rafRef = useRef<number | null>(null);
	const dprRef = useRef<number>(1);

	// Whether we've signaled that the waveform has been drawn at least once
	const readyDispatchedRef = useRef<boolean>(false);

	// Cache the base waveform as ImageData for performance optimization
	// This avoids redrawing all bars on every progress update
	const baseWaveformCache = useRef<ImageData | null>(null);

	const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
	// The canvas element ctxRef belongs to
	const ctxCanvasRef = useRef<HTMLCanvasElement | null>(null);
	const isCustom = Boolean(renderWaveform);

	// Use refs for frequently changing values to avoid recreating RAF loop
	const currentTimeRef = useRef(currentTime);
	const durationRef = useRef(duration);
	const peaksRef = useRef(peaks);
	const hoveredMarkerIndexRef = useRef(hoveredMarkerIndex);
	const getPlaybackTimeRef = useRef(getPlaybackTime);
	// The latest draw function, so a running loop never draws with stale props
	const drawRef = useRef(draw);
	useEffect(() => {
		drawRef.current = draw;
	});

	// Keep refs updated
	useEffect(() => {
		currentTimeRef.current = currentTime;
		durationRef.current = duration;
		peaksRef.current = peaks;
		hoveredMarkerIndexRef.current = hoveredMarkerIndex;
		getPlaybackTimeRef.current = getPlaybackTime;
	}, [currentTime, duration, peaks, hoveredMarkerIndex, getPlaybackTime]);

	// Initialize canvas with HiDPI support
	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) {
			return;
		}

		if (ctxCanvasRef.current !== canvas) {
			// The built-in drawing reads its cached bars back with getImageData, which
			// willReadFrequently makes fast by keeping the canvas off the GPU. Custom
			// drawing is the other way round: gradients, shadows and layered images
			// need the GPU, and nothing reads them back.
			const context = canvas.getContext(
				'2d',
				isCustom ? undefined : { willReadFrequently: true }
			);
			if (!context) {
				console.warn('Failed to get 2D context for waveform canvas');
				return;
			}
			ctxRef.current = context;
			ctxCanvasRef.current = canvas;
		}

		// Sync canvas size with devicePixelRatio and store DPR
		dprRef.current = syncCanvasSize(canvas, width, height, bleed);

		// Invalidate cache on resize since canvas dimensions changed
		baseWaveformCache.current = null;
		// Resizing blanks the canvas. The effects below redraw it.
	}, [width, height, bleed, isCustom]);

	/** Map drawing calls to logical pixels, with 0,0 at the waveform's corner. */
	function applyTransform(ctx: CanvasRenderingContext2D) {
		const dpr = dprRef.current;
		ctx.setTransform(dpr, 0, 0, dpr, bleed * dpr, bleed * dpr);
	}

	function clearCanvas(
		ctx: CanvasRenderingContext2D,
		canvas: HTMLCanvasElement
	) {
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		applyTransform(ctx);
	}

	/** Dispatch a readiness event the first time the waveform has been drawn. */
	function signalReady() {
		if (readyDispatchedRef.current) {
			return;
		}
		readyDispatchedRef.current = true;
		try {
			(window as any).__waveformReady = true;
			window.dispatchEvent(new Event('waveform-ready'));
		} catch (err) {
			// Silence any environment errors (e.g., non-window global)
			console.warn('Could not dispatch waveform-ready event', err);
		}
	}

	/**
	 * Draw one frame.
	 * @returns Whether another frame is wanted even if nothing changes, which
	 * only a custom `renderWaveform` can ask for.
	 */
	function draw(peaksArr: Float32Array, time: number): boolean {
		if (!renderWaveform) {
			drawWaveform(peaksArr, time);

			return false;
		}
		const canvas = canvasRef.current;
		const ctx = ctxRef.current;
		if (!canvas || !ctx) {
			return false;
		}

		clearCanvas(ctx, canvas);
		ctx.save();
		const again = renderWaveform({
			ctx,
			width,
			height,
			bleed,
			pixelRatio: dprRef.current,
			peaks: peaksArr,
			canonicalPeaks: getCanonicalPeaks?.() ?? peaksArr,
			barWidth,
			gap,
			currentTime: time,
			duration: durationRef.current,
			isPlaying,
			markers,
			hoveredMarkerIndex: hoveredMarkerIndexRef.current,
			drawMarkers: () => drawAllMarkers(ctx),
		});
		ctx.restore();
		signalReady();

		return again === true;
	}

	function drawAllMarkers(ctx: CanvasRenderingContext2D) {
		if (markers.length > 0) {
			drawMarkers(
				ctx,
				markers,
				durationRef.current,
				width,
				height,
				hoveredMarkerIndexRef.current
			);
		}
	}

	/**
	 * Draw waveform with progress overlay.
	 * Uses cached base waveform (ImageData) and only draws progress bars + playhead.
	 * Builds and caches the base waveform on first render or after cache invalidation.
	 * Called on every frame during playback via requestAnimationFrame.
	 */
	function drawWaveform(peaksArr: Float32Array, time: number) {
		const canvas = canvasRef.current;
		if (!canvas) {
			return;
		}

		const ctx = ctxRef.current;
		if (!ctx) {
			return;
		}

		const dur = durationRef.current;
		const playedRatio = dur > 0 ? time / dur : 0;
		const playedWidth = Math.max(0, Math.min(1, playedRatio)) * width;
		const barCount = peaksArr.length;
		const effectiveBarWidth = Math.min(barWidth, width);
		const barStep =
			barCount > 1 ? (width - effectiveBarWidth) / (barCount - 1) : 0;

		// Restore cached base waveform for optimal performance
		// This avoids redrawing all base bars on every frame
		if (baseWaveformCache.current) {
			ctx.setTransform(1, 0, 0, 1, 0, 0);
			ctx.putImageData(baseWaveformCache.current, 0, 0);

			// Re-apply DPR transform for logical pixel drawing
			applyTransform(ctx);
		} else {
			// Build and cache base waveform if cache doesn't exist
			// This ensures cache is built on first render or after invalidation
			clearCanvas(ctx, canvas);

			if (backgroundColor && backgroundColor !== 'transparent') {
				ctx.fillStyle = backgroundColor;
				ctx.fillRect(0, 0, width, height);
			}

			for (let i = 0; i < barCount; i++) {
				const x = i * barStep;
				const w = effectiveBarWidth;
				const h = Math.max(MIN_BAR_HEIGHT, peaksArr[i] * (height * 0.95));
				const y = height / 2 - h / 2;
				ctx.fillStyle = barColor;
				ctx.fillRect(x, y, w, h);
			}

			// Cache the newly drawn base waveform
			ctx.setTransform(1, 0, 0, 1, 0, 0);
			baseWaveformCache.current = ctx.getImageData(
				0,
				0,
				canvas.width,
				canvas.height
			);
			applyTransform(ctx);
			signalReady();
		}

		// Draw progress overlay (using logical coordinates)
		for (let i = 0; i < barCount; i++) {
			const x = i * barStep;
			const w = effectiveBarWidth;
			const h = Math.max(MIN_BAR_HEIGHT, peaksArr[i] * (height * 0.95));
			const y = height / 2 - h / 2;
			if (x + w <= playedWidth) {
				ctx.fillStyle = progressColor;
				ctx.fillRect(x, y, w, h);
			} else if (x < playedWidth) {
				const partial = Math.max(0, playedWidth - x);
				ctx.fillStyle = progressColor;
				ctx.fillRect(x, y, partial, h);
			}
		}

		// Draw playhead (using logical coordinates)
		const px = playedWidth;
		ctx.fillStyle = playheadColor;
		ctx.fillRect(px - 1, 0, 2, height);

		// Draw markers (using logical coordinates)
		drawAllMarkers(ctx);
	}

	/**
	 * Draw markers on the waveform.
	 * Renders either default markers (line + label) or custom markup if provided.
	 */
	function drawMarkers(
		ctx: CanvasRenderingContext2D,
		markersArr: Marker[],
		dur: number,
		canvasWidth: number,
		canvasHeight: number,
		hoveredIndex: number | null
	) {
		if (dur <= 0) {
			return;
		}

		markersArr.forEach((marker, index) => {
			// Calculate x position from time
			const markerX = (marker.time / dur) * canvasWidth;

			// Skip markers outside the visible range
			if (markerX < 0 || markerX > canvasWidth) {
				return;
			}

			// Use custom markup if provided, otherwise use default
			if (marker.markup) {
				// Custom marker rendering
				ctx.save();
				marker.markup({
					ctx,
					x: markerX,
					height: canvasHeight,
					index,
					marker,
					hovered: index === hoveredIndex,
				});
				ctx.restore();
			} else {
				// Default marker rendering: vertical line with label
				ctx.save();

				// Draw vertical line
				ctx.fillStyle = markerColor;
				ctx.fillRect(markerX - 1, 0, 2, canvasHeight);

				// Draw label background and text
				const label = `M${index + 1}`;
				ctx.font = DEFAULT_MARKER_LABEL_FONT;
				const textMetrics = ctx.measureText(label);
				const labelWidth = textMetrics.width + DEFAULT_MARKER_LABEL_PAD_X;
				const labelHeight = DEFAULT_MARKER_LABEL_HEIGHT;
				// Clamp label position to stay within canvas bounds
				const labelX = Math.max(
					0,
					Math.min(canvasWidth - labelWidth, markerX - labelWidth / 2)
				);
				const labelY = DEFAULT_MARKER_LABEL_Y;

				// Draw label background
				ctx.fillStyle = markerColor;
				ctx.fillRect(labelX, labelY, labelWidth, labelHeight);

				// Draw label text
				ctx.fillStyle = markerLabelColor;
				ctx.textAlign = 'center';
				ctx.textBaseline = 'middle';
				// Center text within the clamped label bounds
				ctx.fillText(label, labelX + labelWidth / 2, labelY + labelHeight / 2);

				ctx.restore();
			}
		});
	}

	// Invalidate cache when base waveform properties change
	useEffect(() => {
		baseWaveformCache.current = null;
		// Allow readiness event to fire again after cache change
		readyDispatchedRef.current = false;
	}, [peaks, barWidth, gap, barColor, backgroundColor]);

	// Smooth progress updates while playing using requestAnimationFrame.
	// The loop reads the live position and the latest draw function itself, so it
	// is always up to date without restarting whenever a prop changes.
	useEffect(() => {
		if (!isPlaying || !peaks) {
			return;
		}

		function loop() {
			const currentPeaks = peaksRef.current;
			if (currentPeaks) {
				drawRef.current(
					currentPeaks,
					getPlaybackTimeRef.current?.() ?? currentTimeRef.current
				);
				rafRef.current = window.requestAnimationFrame(loop);
			}
		}

		// The first frame builds the cache if needed
		rafRef.current = window.requestAnimationFrame(loop);

		return cancelFrame;
	}, [isPlaying, peaks]);

	// When paused, redraw on seek or whenever anything visible changes, and keep
	// going for as long as a custom renderWaveform asks for more frames.
	useEffect(() => {
		if (isPlaying || !peaks) {
			return;
		}

		function settle() {
			const again = drawRef.current(peaks!, currentTimeRef.current);
			rafRef.current = again ? window.requestAnimationFrame(settle) : null;
		}

		settle();

		return cancelFrame;
	}, [
		width,
		height,
		bleed,
		currentTime,
		duration,
		isPlaying,
		peaks,
		barColor,
		progressColor,
		backgroundColor,
		playheadColor,
		markerColor,
		markerLabelColor,
		markers,
		hoveredMarkerIndex,
		renderWaveform,
	]);

	function cancelFrame() {
		if (rafRef.current !== null) {
			window.cancelAnimationFrame(rafRef.current);
			rafRef.current = null;
		}
	}

	return {
		canvasRef,
	};
}
