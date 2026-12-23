import { useEffect, useRef } from 'react';
import { syncCanvasSize } from '../utils';
import {
	DEFAULT_MARKER_LABEL_FONT,
	DEFAULT_MARKER_LABEL_HEIGHT,
	DEFAULT_MARKER_LABEL_PAD_X,
	DEFAULT_MARKER_LABEL_Y,
} from '../utils/defaultMarkerLabel';
import type { Marker } from '../WaveformNavigator';

interface UseWaveformCanvasProps {
	width: number;
	height: number;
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
	currentTime: number;
	/**
	 * Reads the live playback position, once per animation frame while playing.
	 * Without it the playhead follows `currentTime`, which only changes as often
	 * as the component re-renders.
	 */
	getPlaybackTime?: () => number;
	duration: number;
	isPlaying: boolean;
}

interface UseWaveformCanvasReturn {
	canvasRef: React.RefObject<HTMLCanvasElement>;
}

// Minimum rendered bar height in logical pixels so silent sections remain visible
const MIN_BAR_HEIGHT = 2;

export function useWaveformCanvas({
	width,
	height,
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
	currentTime,
	getPlaybackTime,
	duration,
	isPlaying,
}: UseWaveformCanvasProps): UseWaveformCanvasReturn {
	const canvasRef = useRef<HTMLCanvasElement | null>(null);
	const rafRef = useRef<number | null>(null);
	const dprRef = useRef<number>(1);

	// Whether we've signaled that the waveform has been drawn at least once
	const readyDispatchedRef = useRef<boolean>(false);

	// Cache the base waveform as ImageData for performance optimization
	// This avoids redrawing all bars on every progress update
	const baseWaveformCache = useRef<ImageData | null>(null);

	// Cache the canvas context with willReadFrequently hint for optimal getImageData performance
	const ctxRef = useRef<CanvasRenderingContext2D | null>(null);

	// Use refs for frequently changing values to avoid recreating RAF loop
	const currentTimeRef = useRef(currentTime);
	const durationRef = useRef(duration);
	const peaksRef = useRef(peaks);
	const hoveredMarkerIndexRef = useRef(hoveredMarkerIndex);
	const getPlaybackTimeRef = useRef(getPlaybackTime);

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

		// Initialize canvas context with willReadFrequently hint for optimal ImageData operations
		if (!ctxRef.current) {
			const context = canvas.getContext('2d', { willReadFrequently: true });
			if (!context) {
				console.warn('Failed to get 2D context for waveform canvas');
				return;
			}
			ctxRef.current = context;
		}

		// Sync canvas size with devicePixelRatio and store DPR
		dprRef.current = syncCanvasSize(canvas, width, height);

		// Invalidate cache on resize since canvas dimensions changed
		baseWaveformCache.current = null;

		// Redraw after canvas resize to prevent blank canvas
		// drawWaveform will handle building the cache via fallback if needed
		if (peaks && !isPlaying) {
			drawWaveform(peaks, currentTime);
		}
	}, [width, height]);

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
		const dpr = dprRef.current;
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
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		} else {
			// Build and cache base waveform if cache doesn't exist
			// This ensures cache is built on first render or after invalidation
			ctx.setTransform(1, 0, 0, 1, 0, 0);
			ctx.clearRect(0, 0, canvas.width, canvas.height);

			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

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
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

			// Dispatch a readiness event once the waveform has been drawn and cached
			if (!readyDispatchedRef.current) {
				readyDispatchedRef.current = true;
				try {
					(window as any).__waveformReady = true;
					window.dispatchEvent(new Event('waveform-ready'));
				} catch (err) {
					// Silence any environment errors (e.g., non-window global)
					console.warn('Could not dispatch waveform-ready event', err);
				}
			}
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
		if (markers && markers.length > 0) {
			drawMarkers(ctx, markers, dur, width, height, hoveredMarkerIndexRef.current);
		}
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
	// currentTime is intentionally excluded — the loop reads the live position (or
	// currentTimeRef.current) itself, so it is always up to date without
	// restarting on every timeupdate.
	useEffect(() => {
		function loop() {
			const currentPeaks = peaksRef.current;
			if (currentPeaks) {
				drawWaveform(
					currentPeaks,
					getPlaybackTimeRef.current?.() ?? currentTimeRef.current
				);
				rafRef.current = window.requestAnimationFrame(loop);
			}
		}

		if (isPlaying && peaks) {
			// Start animation loop - drawWaveform will build cache on first frame if needed
			rafRef.current = window.requestAnimationFrame(loop);
		} else {
			if (rafRef.current) {
				window.cancelAnimationFrame(rafRef.current);
				rafRef.current = null;
			}
		}

		return () => {
			if (rafRef.current) {
				window.cancelAnimationFrame(rafRef.current);
				rafRef.current = null;
			}
		};
	}, [
		isPlaying,
		peaks,
		progressColor,
		playheadColor,
		markerColor,
		markerLabelColor,
		markers,
	]);

	// When paused, redraw on seek or whenever any visual prop changes.
	// Mirrors the deps the original combined effect used for the non-playing branch,
	// restoring immediate canvas updates when e.g. progressColor or markers change.
	useEffect(() => {
		if (!isPlaying && peaks) {
			drawWaveform(peaks, currentTime);
		}
	}, [
		currentTime,
		isPlaying,
		peaks,
		progressColor,
		playheadColor,
		markerColor,
		markerLabelColor,
		markers,
		hoveredMarkerIndex,
	]);

	return {
		canvasRef,
	};
}
