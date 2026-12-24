import React, { useState, useEffect, useImperativeHandle, useRef } from 'react';
import './styles.css';
import { useAudioPlayer } from './hooks/useAudioPlayer';
import { useWaveformData } from './hooks/useWaveformData';
import { useWaveformCanvas } from './hooks/useWaveformCanvas';
import { useResponsiveWidth } from './hooks/useResponsiveWidth';
import { useKeyboardControls } from './hooks/useKeyboardControls';
import { MarkerTooltip } from './components/MarkerTooltip';
import { WaveformControls } from './components/WaveformControls';
import { formatTime } from './utils';
import { hitTestDefaultMarkerLabel } from './utils/defaultMarkerLabel';
import type { LoudnessResult } from './utils/loudnessComputation';

export type { LoudnessResult } from './utils/loudnessComputation';

type AudioProp = string | File | null | undefined;

export interface WaveformNavigatorHandle {
	play: () => Promise<void>;
	pause: () => void;
	seek: (time: number) => void;
	resumeAudioContext: () => Promise<void>;
}

/**
 * Props passed to the `renderButtons` render function.
 * Provides playback state and control handlers so custom button implementations
 * can fully integrate with the player without additional wiring.
 */
export interface RenderButtonsProps {
	/** Whether audio is currently playing */
	isPlaying: boolean;
	/** Whether audio is buffering/loading (mirrors the spinner on the built-in play button) */
	isLoading: boolean;
	/** Toggle play/pause */
	onTogglePlay: () => void;
	/** Seek by a relative delta in seconds (negative = rewind) */
	seek: (delta: number) => void;
	/** Seek to an absolute time in seconds */
	seekTo: (time: number) => void;
}

/**
 * Props for custom marker rendering.
 */
export interface MarkerRenderProps {
	/** Canvas 2D rendering context for drawing */
	ctx: CanvasRenderingContext2D;
	/** X position of the marker in pixels */
	x: number;
	/** Height of the waveform canvas in pixels */
	height: number;
	/** Index of the marker in the markers array */
	index: number;
	/** The marker object */
	marker: Marker;
	/** True while the pointer is over this marker's hit region (interactive mode only). */
	hovered?: boolean;
}

/**
 * Arguments passed to a marker's custom `hitTest` function.
 */
export interface MarkerHitTestArgs {
	/** Pointer position in canvas CSS-pixel (bounding-rect) coordinates. */
	x: number;
	/** Pointer position in canvas CSS-pixel (bounding-rect) coordinates. */
	y: number;
	/** The marker's x position: (marker.time / duration) * rect.width */
	markerX: number;
	/** Canvas bounding-rect width (CSS pixels). */
	width: number;
	/** Canvas bounding-rect height (CSS pixels). */
	height: number;
}

/**
 * Marker definition for displaying markers on the waveform.
 */
export interface Marker {
	/** Time position in seconds where the marker should be displayed */
	time: number;
	/** Optional stable identity echoed back in callbacks (e.g. a comment id). */
	id?: string;
	/** Optional custom rendering function. If not provided, uses default marker appearance. */
	markup?: (props: MarkerRenderProps) => void;
	/** Optional custom hit region; overrides the default label-badge hit region for this marker. */
	hitTest?: (args: MarkerHitTestArgs) => boolean;
}

/**
 * Everything a custom `renderWaveform` needs to draw one frame.
 */
export interface RenderWaveformProps {
	/**
	 * Canvas 2D rendering context, already cleared. It is scaled for HiDPI, so
	 * draw in CSS pixels, with 0,0 at the top left of the waveform.
	 */
	ctx: CanvasRenderingContext2D;
	/** Width of the waveform in pixels, without the bleed. */
	width: number;
	/** Height of the waveform in pixels, without the bleed. */
	height: number;
	/**
	 * Room to draw in beyond each edge: x runs from `-bleed` to `width + bleed`,
	 * and y from `-bleed` to `height + bleed`.
	 */
	bleed: number;
	/** Device pixels per CSS pixel. Size any offscreen canvas by it to stay sharp. */
	pixelRatio: number;
	/**
	 * Peaks from 0 to 1, one for each bar that fits the width at the current
	 * `barWidth` and `gap`. The array is replaced, never changed in place, so it
	 * is safe to key a cache on.
	 */
	peaks: Float32Array;
	/**
	 * The peaks at full resolution, as passed to `onPeaksComputed` or in through
	 * `precomputedPeaks`. Use these to draw at a level of detail of your own, such
	 * as an outline, or bars that average the peaks they cover.
	 */
	canonicalPeaks: Float32Array;
	/** The `barWidth` prop. */
	barWidth: number;
	/** The `gap` prop. */
	gap: number;
	/** Playback position in seconds. During playback it is fresh on every frame. */
	currentTime: number;
	/** Duration in seconds, or 0 while it is not known yet. */
	duration: number;
	/** Whether audio is playing. */
	isPlaying: boolean;
	/** The `markers` prop. Place each one at `(marker.time / duration) * width`. */
	markers: Marker[];
	/** Index of the marker being hovered, or null (interactive mode only). */
	hoveredMarkerIndex: number | null;
	/**
	 * Draws the markers the way the component does without `renderWaveform`:
	 * their own `markup`, or the M1/M2 labels. Call it to keep them, at the point
	 * in your drawing where they belong.
	 */
	drawMarkers: () => void;
}

/**
 * Style configuration for WaveformNavigator appearance.
 * All color and visual properties can be customized via this object.
 */
export interface WaveformNavigatorStyles {
	// Waveform visual styles
	barColor?: string;
	progressColor?: string;
	backgroundColor?: string;
	playheadColor?: string;
	// Marker visual styles
	markerColor?: string;
	markerLabelColor?: string;
	// Hover line and time label styles
	/**
	 * The line that follows the pointer. Takes any CSS background, so a gradient
	 * works too.
	 * @default 'rgba(0, 0, 0, 0.45)'
	 */
	hoverLineColor?: string;
	/**
	 * Text color of the time label above the hover line.
	 * @default '#fff'
	 */
	hoverLabelColor?: string;
	/**
	 * Background of the time label above the hover line. Takes any CSS background.
	 * @default 'rgba(17, 24, 39, 0.95)'
	 */
	hoverLabelBackgroundColor?: string;
	// Control button styles
	playButtonColor?: string;
	playIconColor?: string;
	rewindButtonColor?: string;
	rewindIconColor?: string;
	forwardButtonColor?: string;
	forwardIconColor?: string;
	// Volume control styles
	volumeSliderFillColor?: string;
	volumeIconColor?: string;
	// Time display styles
	timeColor?: string;
}

export interface WaveformNavigatorProps {
	audio: AudioProp;
	/**
	 * Fallback width in pixels used when `responsive` is false or when ResizeObserver is unavailable.
	 * When `responsive` is true (the default), the width is automatically calculated from the
	 * component’s own rendered container (e.g., the `.waveform-navigator` root element), including
	 * any horizontal padding applied to that element via CSS.
	 * @default 800
	 */
	width?: number;
	height?: number;
	className?: string;
	// visual customizations
	barWidth?: number;
	gap?: number;
	/**
	 * Style configuration object for colors and visual customization.
	 * Provides a centralized way to configure all visual aspects.
	 * Example: styles={{ barColor: '#2b6ef6', playButtonColor: '#000' }}
	 */
	styles?: WaveformNavigatorStyles;
	/**
	 * Array of markers to display on the waveform.
	 * Each marker has a time position and optional custom markup.
	 * Example: markers={[{ time: 10 }, { time: 20, markup: customRenderFn }]}
	 */
	markers?: Marker[];
	/**
	 * Fires when a marker's hit region is clicked/tapped.
	 * When it fires, the default seek-to-click-position is suppressed — the host decides
	 * what to do (it can still call the seek handle itself).
	 * Supplying this, `onMarkerHover` or `renderMarkerTooltip` enables marker hit-testing.
	 */
	onMarkerClick?: (
		marker: Marker,
		index: number,
		event: React.MouseEvent | React.TouchEvent
	) => void;
	/**
	 * Extra padding in CSS px around the default M1/M2/… label badge hit region.
	 * The stem below the label is not part of the default hit target, so waveform
	 * clicks near markers can still seek.
	 * @default 2
	 */
	markerHitRadius?: number;
	/**
	 * Fires with the hovered marker, or (null, null) when leaving all markers.
	 * Supplying this, `onMarkerClick` or `renderMarkerTooltip` enables marker hit-testing.
	 */
	onMarkerHover?: (marker: Marker | null, index: number | null) => void;
	/**
	 * Renders a tooltip for the marker being hovered. It is placed above the
	 * waveform, centred on the marker, and kept within the waveform's ends.
	 * While it shows, the hover line and time label are hidden. Return `null` for
	 * a marker that has no tooltip.
	 *
	 * The tooltip is a label and does not take the pointer, so it is no place for
	 * buttons or links.
	 *
	 * Supplying this enables marker hit-testing, like `onMarkerHover`.
	 *
	 * Example: `renderMarkerTooltip={(marker) => <Card comment={byId[marker.id]} />}`
	 */
	renderMarkerTooltip?: (marker: Marker, index: number) => React.ReactNode;
	/**
	 * Draws the waveform in place of the built-in bars, playhead and markers.
	 * The component keeps everything else: audio, seeking, marker hit-testing,
	 * keyboard, resizing and HiDPI.
	 *
	 * Called for every frame during playback, and otherwise when something it is
	 * given changes. Return `true` to be called again on the next frame anyway,
	 * for example until an animation has played out after a pause.
	 *
	 * Keep the function's identity stable (`useCallback`): a new function while
	 * paused is taken as a change, and redraws. Not called before there are peaks.
	 */
	renderWaveform?: (props: RenderWaveformProps) => boolean | void;
	/**
	 * Extra room to draw in around the waveform, in pixels on every side, so a
	 * glow or an oversized marker is not cut off at the edges. It takes up no
	 * space in the layout and does not react to the pointer.
	 * @default 0
	 */
	bleed?: number;
	/**
	 * Pre-computed peaks for instant waveform rendering without waiting for audio to load.
	 * Accepts a `Float32Array` or plain `number[]` (e.g. from JSON-deserialized storage).
	 *
	 * Typical workflow: on the first load, capture peaks via `onPeaksComputed` and persist
	 * them. On subsequent loads, pass the saved peaks here — the waveform renders immediately
	 * using the pre-computed data while the worker verifies in the background.
	 * If the computed result differs from the provided peaks, the canvas updates and
	 * `onPeaksComputed` fires with fresh data. When the `audio` prop changes, this value
	 * is ignored so the new audio always produces a freshly computed waveform.
	 *
	 * Example: `precomputedPeaks={savedPeaksArray}`
	 */
	precomputedPeaks?: Float32Array | number[];
	/**
	 * When provided, skips BS.1770 integrated-loudness computation entirely
	 * (mirrors `precomputedPeaks`). Pass a previously persisted
	 * `integratedLufs` value from `onLoudnessComputed`.
	 *
	 * Note: loudness requires a decoded `AudioBuffer`. When `precomputedPeaks`
	 * causes fetch/decode to be skipped, loudness cannot be measured either —
	 * persist both peaks and loudness together on the first load.
	 */
	precomputedLoudness?: number;
	/**
	 * Width in pixels used to determine how many peak samples are computed from
	 * the audio, independent of the rendered component width. Peaks are
	 * resampled at render time so the waveform fits the responsive display
	 * width. Setting this to a typical desktop width (e.g. 1400) ensures peaks
	 * captured on a small screen still look good when reloaded on a large one.
	 * @default 1400
	 */
	peakComputationWidth?: number;
	// responsive props
	responsive?: boolean;
	responsiveDebounceMs?: number;
	// worker configuration
	workerUrl?: string;
	forceMainThread?: boolean;
	// controlled props
	controlledCurrentTime?: number;
	onCurrentTimeChange?: (time: number) => void;
	audioElementRef?: React.MutableRefObject<HTMLAudioElement | null>;
	// callback events
	onPlay?: () => void;
	onPause?: () => void;
	onEnded?: () => void;
	onLoaded?: (duration: number) => void;
	onTimeUpdate?: (currentTime: number) => void;
	onPeaksComputed?: (peaks: Float32Array) => void;
	/**
	 * Fired once per decoded source with ITU-R BS.1770 integrated (gated)
	 * loudness in LUFS, after `onPeaksComputed`. Only computed when this prop
	 * is set and `precomputedLoudness` is not provided. Hosts that omit this
	 * callback do zero additional work.
	 *
	 * `integratedLufs` is `-Infinity` for digital silence, files shorter than
	 * 400 ms, or when no gating block survives. Never `NaN`.
	 *
	 * Mono vs dual-mono stereo of the same content measure roughly 3 LU apart
	 * (two contributing channels vs one) — correct per BS.1770.
	 */
	onLoudnessComputed?: (result: LoudnessResult) => void;
	/**
	 * Called whenever the audio loading state changes.
	 * Receives `true` while the browser is fetching/buffering after play() is called,
	 * and `false` once playback starts, pauses, or errors.
	 * Mirrors the spinner that appears on the play button during loading.
	 */
	onLoadingChange?: (isLoading: boolean) => void;
	onError?: (error: Error, type: 'audio' | 'waveform') => void;
	// accessibility props
	keyboardSmallStep?: number;
	keyboardLargeStep?: number;
	disableKeyboardControls?: boolean;
	ariaLabel?: string;
	// UI control props
	showControls?: boolean;
	/**
	 * Whether to show the playback time display inside the controls bar.
	 * Has no effect when `showControls` is `false`.
	 * @default true
	 */
	showTime?: boolean;
	/**
	 * Whether to show the volume control inside the controls bar.
	 * Has no effect when `showControls` is `false`.
	 * @default true
	 */
	showVolume?: boolean;
	/**
	 * Initial volume on mount (0–1). Values outside this range are clamped.
	 * Use this to restore a previously persisted volume (e.g. from localStorage).
	 * @default 1
	 */
	defaultVolume?: number;
	/**
	 * Called whenever the user changes volume via the slider or mute toggle.
	 * Receives the new clamped volume (0–1). Use this to persist the value.
	 */
	onVolumeChange?: (volume: number) => void;
	/**
	 * Render function that replaces the built-in rewind/play/forward button group.
	 * Receives playback state and control handlers so you can render any combination
	 * of custom buttons — including extra actions like "next track" — without losing
	 * the built-in time display and volume slider.
	 * Has no effect when `showControls` is `false`.
	 *
	 * Example:
	 * ```tsx
	 * renderButtons={({ isPlaying, onTogglePlay, seek }) => (
	 *   <>
	 *     <button onClick={() => seek(-10)}>⏮</button>
	 *     <button onClick={onTogglePlay}>{isPlaying ? '⏸' : '▶'}</button>
	 *     <button onClick={() => seek(10)}>⏭</button>
	 *     <button onClick={handleNextTrack}>Next ›</button>
	 *   </>
	 * )}
	 * ```
	 */
	renderButtons?: (props: RenderButtonsProps) => React.ReactNode;
	/**
	 * Controls the initial `preload` attribute of the underlying `<audio>` element.
	 * Defaults to `'none'` — no bytes are downloaded until the user presses play.
	 * Set to `'metadata'` to download just file headers (enabling duration display
	 * before playback), or `'auto'` to restore eager loading.
	 */
	preload?: 'none' | 'metadata' | 'auto';
	/**
	 * Seed the displayed duration (in seconds) before the audio element loads metadata.
	 * Required when combining `preload="none"` with `precomputedPeaks` — without it
	 * the waveform renders but `duration` stays 0, blocking click-to-seek.
	 * Persist this value alongside your peaks (e.g. from `onLoaded`) and pass it back
	 * on subsequent renders. The real duration from the audio element overrides it
	 * once `loadedmetadata` fires.
	 */
	initialDuration?: number;
}

interface HoveredMarker {
	index: number;
	id?: string;
}

/**
 * Where the hovered marker is in the list now. The list can change under a still
 * pointer, so a marker with an `id` is followed by it rather than by its place.
 */
function findHoveredMarker(
	hovered: HoveredMarker | null,
	markers: Marker[]
): number | null {
	if (!hovered) {
		return null;
	}
	const { index, id } = hovered;
	if (markers[index] && markers[index].id === id) {
		return index;
	}
	const moved =
		id === undefined ? -1 : markers.findIndex((marker) => marker.id === id);
	return moved >= 0 ? moved : null;
}

const WaveformNavigator = React.forwardRef<
	WaveformNavigatorHandle,
	WaveformNavigatorProps
>((props: WaveformNavigatorProps, ref: React.Ref<WaveformNavigatorHandle>) => {
	const {
		audio,
		width = 800,
		height = 120,
		className = '',
		barWidth = 3,
		gap = 2,
		styles = {},
		markers = [],
		onMarkerClick,
		markerHitRadius = 2,
		onMarkerHover,
		renderMarkerTooltip,
		renderWaveform,
		bleed = 0,
		precomputedPeaks,
		precomputedLoudness,
		peakComputationWidth = 1400,
		responsive = true,
		responsiveDebounceMs = 150,
		workerUrl,
		forceMainThread = false,
		controlledCurrentTime,
		onCurrentTimeChange,
		audioElementRef,
		onPlay,
		onPause,
		onEnded,
		onLoaded,
		onTimeUpdate,
		onPeaksComputed,
		onLoudnessComputed,
		onLoadingChange,
		onError,
		keyboardSmallStep = 5,
		keyboardLargeStep,
		disableKeyboardControls = false,
		ariaLabel = 'Audio waveform seek bar',
		showControls = true,
		showTime = true,
		showVolume = true,
		renderButtons,
		preload = 'none',
		initialDuration,
		defaultVolume,
		onVolumeChange,
	} = props;
	const [hoverX, setHoverX] = useState<number | null>(null);
	const [hoverTime, setHoverTime] = useState<number | null>(null);
	const [hovered, setHovered] = useState<HoveredMarker | null>(null);
	const hoveredRef = useRef<HoveredMarker | null>(null);
	const hoveredMarkerIndex = findHoveredMarker(hovered, markers);
	const pendingTouchMarkerRef = useRef<{
		marker: Marker;
		index: number;
		startX: number;
		startY: number;
	} | null>(null);
	// Browsers follow a tap with imitation mouse events, for pages that know nothing
	// of touch. The touch handlers have dealt with the tap by then, and no
	// mouseleave ever comes to end the hover, so the mouse handlers skip them.
	const wasTouchedRef = useRef(false);
	const interactiveMarkers = Boolean(
		onMarkerClick || onMarkerHover || renderMarkerTooltip
	);
	const clickableMarkers = Boolean(onMarkerClick);
	const [errorState, setErrorState] = useState<{
		message: string;
		type: 'audio' | 'waveform';
	} | null>(null);

	// Blob URL lifecycle: created by useWaveformData from the shared fetch buffer;
	// owned here so it can be revoked when the audio source changes or on unmount.
	// The entry also carries the audio source it was created for so late-arriving
	// fetches can be identified and rejected.
	type BlobEntry = { url: string; forAudio: string | File | null | undefined };
	const [audioBlobUrl, setAudioBlobUrl] = useState<BlobEntry | null>(null);
	const audioBlobUrlRef = useRef<BlobEntry | null>(null);

	function handleBlobUrlReady(url: string) {
		if (audioBlobUrlRef.current) {
			URL.revokeObjectURL(audioBlobUrlRef.current.url);
		}
		const entry: BlobEntry = { url, forAudio: audio };
		audioBlobUrlRef.current = entry;
		setAudioBlobUrl(entry);
	}

	// Extract style values with defaults
	const {
		barColor = '#2b6ef6',
		progressColor = '#0747a6',
		backgroundColor = 'transparent',
		playheadColor = '#ff4d4f',
		markerColor = '#10b981',
		markerLabelColor = '#ffffff',
		// No defaults for these: they live in styles.css, where a CSS variable set
		// further up the page can replace them.
		hoverLineColor,
		hoverLabelColor,
		hoverLabelBackgroundColor,
		playButtonColor = '#111827',
		playIconColor = '#fff',
		rewindButtonColor = '#fff',
		rewindIconColor = '#111827',
		forwardButtonColor = '#fff',
		forwardIconColor = '#111827',
		volumeSliderFillColor = '#111827',
		volumeIconColor = '#374151',
		timeColor = '#374151',
	} = styles;

	// Clear error state when audio prop changes
	useEffect(() => {
		setErrorState(null);
	}, [audio]);

	// Clear and revoke any shared Blob URL as soon as the audio source changes,
	// and also clean up on unmount. Clearing eagerly in the effect body ensures the
	// new audio value is never paired with a blob URL from a previous source.
	useEffect(() => {
		if (audioBlobUrlRef.current) {
			URL.revokeObjectURL(audioBlobUrlRef.current.url);
			audioBlobUrlRef.current = null;
		}
		setAudioBlobUrl(null);

		return () => {
			if (audioBlobUrlRef.current) {
				URL.revokeObjectURL(audioBlobUrlRef.current.url);
				audioBlobUrlRef.current = null;
			}
		};
	}, [audio]);

	// Use responsive width hook when responsive mode is enabled
	const { width: responsiveWidth, containerRef } = useResponsiveWidth({
		responsive,
		debounceMs: responsiveDebounceMs,
		fallbackWidth: width,
	});

	// Use responsive width if enabled, otherwise use the provided width prop
	const effectiveWidth = responsive ? responsiveWidth : width;

	// Use audio player hook
	const {
		audioRef,
		isPlaying,
		isLoading,
		duration,
		volume,
		setVolume,
		togglePlay,
		seek,
		seekTo,
		displayTime,
		getPlaybackTime,
	} = useAudioPlayer({
		audio,
		audioBlobUrl: audioBlobUrl ?? undefined,
		initialDuration,
		preload,
		controlledCurrentTime,
		onCurrentTimeChange,
		audioElementRef,
		onPlay,
		onPause,
		onEnded,
		onLoaded: (dur) => {
			setErrorState(null); // Clear error on successful load
			onLoaded?.(dur);
		},
		onTimeUpdate,
		onLoadingChange,
		onError: (error) => {
			setErrorState({ message: error.message, type: 'audio' });
			onError?.(error, 'audio');
		},
		defaultVolume,
		onVolumeChange,
	});

	// Use waveform data hook
	const { peaks, getCanonicalPeaks } = useWaveformData({
		audio,
		width: effectiveWidth,
		barWidth,
		gap,
		precomputedPeaks,
		peakComputationWidth,
		workerUrl,
		forceMainThread,
		precomputedLoudness,
		onBlobUrlReady: handleBlobUrlReady,
		onPeaksComputed: (peaks) => {
			setErrorState(null); // Clear error on successful peaks computation
			onPeaksComputed?.(peaks);
		},
		onLoudnessComputed,
		onError: (error) => {
			setErrorState({ message: error.message, type: 'waveform' });
			onError?.(error, 'waveform');
		},
	});

	// Use waveform canvas hook
	const { canvasRef } = useWaveformCanvas({
		width: effectiveWidth,
		height,
		bleed,
		barWidth,
		gap,
		barColor,
		progressColor,
		backgroundColor,
		playheadColor,
		markerColor,
		markerLabelColor,
		markers,
		hoveredMarkerIndex,
		peaks,
		getCanonicalPeaks,
		currentTime: displayTime,
		getPlaybackTime,
		duration,
		isPlaying,
		renderWaveform,
	});

	// With a bleed the canvas is larger than the waveform, so the pointer is
	// handled by an element the size of the waveform on top of it. Otherwise the
	// glow around the edges would take clicks meant for whatever is next to it.
	const hasBleed = bleed > 0;
	const hitAreaRef = useRef<HTMLDivElement | null>(null);

	/** The waveform's box on screen: what pointer positions are relative to. */
	function getWaveformRect() {
		return (hitAreaRef.current ?? canvasRef.current)?.getBoundingClientRect();
	}

	// Half-width in px within which a touch move is still considered "in place"
	// before falling back to scrub-seek behavior.
	const TOUCH_SLOP = 10;

	function hitTestMarkers(
		x: number,
		y: number,
		rectWidth: number,
		rectHeight: number
	): { marker: Marker; index: number } | null {
		if (duration <= 0) {
			return null;
		}

		let best: { marker: Marker; index: number } | null = null;
		let bestDist = Infinity;

		markers.forEach((marker, index) => {
			const markerX = (marker.time / duration) * rectWidth;
			if (markerX < 0 || markerX > rectWidth) {
				return;
			}
			const hit = marker.hitTest
				? marker.hitTest({ x, y, markerX, width: rectWidth, height: rectHeight })
				: hitTestDefaultMarkerLabel({
						x,
						y,
						markerX,
						index,
						canvasWidth: rectWidth,
						hitPadding: markerHitRadius,
					});

			if (!hit) {
				return;
			}

			const dist = Math.abs(x - markerX);
			if (dist < bestDist) {
				bestDist = dist;
				best = { marker, index };
			}
		});

		return best;
	}

	function updateHoveredMarker(index: number | null) {
		const before = hoveredRef.current;
		if (index === null && before === null) {
			return;
		}
		if (index !== null && findHoveredMarker(before, markers) === index) {
			return;
		}
		hoveredRef.current = index !== null ? { index, id: markers[index].id } : null;
		setHovered(hoveredRef.current);
		onMarkerHover?.(index !== null ? markers[index] : null, index);
	}

	/** Moving without pressing: a real mouse or pen, as touch cannot hover. */
	function onCanvasPointerMove(e: React.PointerEvent<HTMLElement>) {
		if (e.buttons === 0) {
			wasTouchedRef.current = false;
		}
	}

	function onCanvasClick(e: React.MouseEvent<HTMLElement>) {
		if (wasTouchedRef.current) {
			// The last of a tap's imitation events
			wasTouchedRef.current = false;
			return;
		}

		const rect = getWaveformRect();
		if (!rect || rect.width <= 0) {
			return;
		}

		const x = e.clientX - rect.left;

		if (clickableMarkers) {
			const y = e.clientY - rect.top;
			const hit = hitTestMarkers(x, y, rect.width, rect.height);
			if (hit) {
				onMarkerClick?.(hit.marker, hit.index, e);
				return;
			}
		}

		const t = (x / rect.width) * duration;
		if (!Number.isNaN(t)) {
			const newTime = Math.max(0, Math.min(duration, t));
			seekTo(newTime);
		}
	}

	function onCanvasMove(e: React.MouseEvent<HTMLElement>) {
		const rect = getWaveformRect();
		if (!rect || wasTouchedRef.current) {
			return;
		}
		const x = e.clientX - rect.left;
		setHoverX(x);
		const t = duration > 0 ? (x / rect.width) * duration : 0;
		setHoverTime(isFinite(t) ? t : null);

		if (interactiveMarkers) {
			const y = e.clientY - rect.top;
			const hit = hitTestMarkers(x, y, rect.width, rect.height);
			updateHoveredMarker(hit ? hit.index : null);
		}
	}

	function onCanvasLeave() {
		setHoverX(null);
		setHoverTime(null);
		if (interactiveMarkers) {
			updateHoveredMarker(null);
		}
	}

	function onCanvasTouchStart(e: React.TouchEvent<HTMLElement>) {
		wasTouchedRef.current = true;
		const touch = e.touches[0];
		if (!touch) {
			return;
		}

		const rect = getWaveformRect();
		if (!rect || rect.width <= 0) {
			return;
		}

		const x = Math.max(0, Math.min(rect.width, touch.clientX - rect.left));

		if (clickableMarkers) {
			const y = touch.clientY - rect.top;
			const hit = hitTestMarkers(x, y, rect.width, rect.height);
			if (hit) {
				pendingTouchMarkerRef.current = {
					marker: hit.marker,
					index: hit.index,
					startX: touch.clientX,
					startY: touch.clientY,
				};
				updateHoveredMarker(hit.index);
				setHoverX(x);
				const t = duration > 0 ? (x / rect.width) * duration : 0;
				setHoverTime(isFinite(t) ? t : null);
				return;
			}
			updateHoveredMarker(null);
		}

		pendingTouchMarkerRef.current = null;
		const t = (x / rect.width) * duration;
		if (!Number.isNaN(t)) {
			const newTime = Math.max(0, Math.min(duration, t));
			seekTo(newTime);
			setHoverX(x);
			setHoverTime(isFinite(newTime) ? newTime : null);
		}
	}

	function onCanvasTouchMove(e: React.TouchEvent<HTMLElement>) {
		const touch = e.touches[0];
		if (!touch) {
			return;
		}

		const rect = getWaveformRect();
		if (!rect || rect.width <= 0) {
			return;
		}

		const pending = pendingTouchMarkerRef.current;
		if (pending) {
			const dx = touch.clientX - pending.startX;
			const dy = touch.clientY - pending.startY;
			if (Math.sqrt(dx * dx + dy * dy) <= TOUCH_SLOP) {
				// Still within slop of the initial touch — keep the marker pending.
				return;
			}
			// Moved beyond slop: cancel the pending marker and fall back to scrub-seek.
			pendingTouchMarkerRef.current = null;
			updateHoveredMarker(null);
		}

		const x = Math.max(0, Math.min(rect.width, touch.clientX - rect.left));
		const t = (x / rect.width) * duration;
		if (!Number.isNaN(t)) {
			const newTime = Math.max(0, Math.min(duration, t));
			seekTo(newTime);
			setHoverX(x);
			setHoverTime(isFinite(newTime) ? newTime : null);
		}
	}

	function onCanvasTouchEnd(e: React.TouchEvent<HTMLElement>) {
		const pending = pendingTouchMarkerRef.current;
		pendingTouchMarkerRef.current = null;
		if (pending && e.type === 'touchend') {
			onMarkerClick?.(pending.marker, pending.index, e);
		}
		updateHoveredMarker(null);
		setHoverX(null);
		setHoverTime(null);
	}

	// Use keyboard controls hook
	const { onKeyDown } = useKeyboardControls({
		duration,
		keyboardSmallStep,
		keyboardLargeStep,
		disableKeyboardControls,
		seek,
		seekTo,
		togglePlay,
	});

	// Expose imperative methods via ref
	useImperativeHandle(
		ref,
		() => ({
			play: async () => {
				const a = audioRef.current;
				if (!a) {
					return;
				}
				try {
					a.preload = 'auto';
					await a.play();
				} catch (error) {
					// Re-throw with context about common issues
					if (error instanceof DOMException) {
						throw new Error(
							`Failed to play audio: ${error.message}. ` +
								'On Safari/iOS, playback must be initiated by a user gesture. ' +
								'Call resumeAudioContext() first if needed.'
						);
					}
					throw error;
				}
			},
			pause: () => {
				const a = audioRef.current;
				if (!a) {
					return;
				}
				a.pause();
			},
			seek: (time: number) => {
				seekTo(time);
			},
			resumeAudioContext: async () => {
				// Resume any suspended AudioContext (needed for Safari/iOS)
				// This creates a temporary AudioContext to trigger user activation
				// which enables audio playback across the page
				const AudioContextClass =
					(window as any).AudioContext ||
					((window as any).webkitAudioContext as typeof AudioContext | undefined);
				if (!AudioContextClass) {
					return;
				}

				try {
					const tempCtx = new AudioContextClass();
					if (tempCtx.state === 'suspended') {
						await tempCtx.resume();
					}
					await tempCtx.close();
				} catch (error) {
					// Silently fail if AudioContext creation fails
					// This is a best-effort attempt to enable audio
					if (import.meta.env.DEV) {
						console.warn('Failed to resume AudioContext:', error);
					}
				}
			},
		}),
		[seekTo, audioRef]
	);

	const pointerHandlers = {
		onClick: onCanvasClick,
		onPointerMove: onCanvasPointerMove,
		onMouseMove: onCanvasMove,
		onMouseLeave: onCanvasLeave,
		onTouchStart: onCanvasTouchStart,
		onTouchMove: onCanvasTouchMove,
		onTouchEnd: onCanvasTouchEnd,
		onTouchCancel: onCanvasTouchEnd,
	};

	const hoveredMarker =
		hoveredMarkerIndex !== null && duration > 0
			? markers[hoveredMarkerIndex]
			: undefined;
	const markerTooltip =
		renderMarkerTooltip && hoveredMarker && hoveredMarkerIndex !== null
			? renderMarkerTooltip(hoveredMarker, hoveredMarkerIndex)
			: null;
	const showMarkerTooltip =
		markerTooltip !== null &&
		markerTooltip !== undefined &&
		markerTooltip !== false;

	return (
		<div ref={containerRef} className={`waveform-navigator ${className}`}>
			<div
				className="waveform-interactive"
				role="slider"
				aria-label={ariaLabel}
				aria-valuemin={0}
				aria-valuemax={duration > 0 ? duration : 1}
				aria-valuenow={displayTime}
				aria-valuetext={`${formatTime(displayTime)} of ${formatTime(duration)}`}
				tabIndex={0}
				onKeyDown={onKeyDown}
				onMouseLeave={onCanvasLeave}
				style={
					{
						'--waveform-hover-line-color': hoverLineColor,
						'--waveform-hover-label-color': hoverLabelColor,
						'--waveform-hover-label-background': hoverLabelBackgroundColor,
					} as React.CSSProperties
				}
			>
				<canvas
					// The two ways of drawing need different canvas contexts, and an element
					// keeps the first one it is asked for.
					key={renderWaveform ? 'custom' : 'built-in'}
					ref={canvasRef}
					className={
						hasBleed ? 'waveform-canvas waveform-canvas--bleed' : 'waveform-canvas'
					}
					style={hasBleed ? { top: -bleed, left: -bleed } : undefined}
					tabIndex={-1}
					{...(hasBleed ? undefined : pointerHandlers)}
				/>
				{hasBleed && (
					<div
						ref={hitAreaRef}
						className="waveform-hit-area"
						style={{ width: effectiveWidth, height }}
						{...pointerHandlers}
					/>
				)}

				{errorState && (
					<div className="waveform-error" role="alert" aria-live="assertive">
						<div className="waveform-error-icon" aria-hidden="true">
							⚠️
						</div>
						<div className="waveform-error-message">{errorState.message}</div>
					</div>
				)}

				{hoveredMarker && showMarkerTooltip && !errorState && (
					<MarkerTooltip
						key={hoveredMarker.id ?? hoveredMarkerIndex}
						x={(hoveredMarker.time / duration) * effectiveWidth}
						waveformWidth={effectiveWidth}
					>
						{markerTooltip}
					</MarkerTooltip>
				)}

				{hoverX !== null && !errorState && !showMarkerTooltip && (
					<>
						<div className="hover-line" style={{ left: `${hoverX}px` }} />
						<div className="hover-tooltip" style={{ left: `${hoverX}px` }}>
							{hoverTime !== null ? formatTime(hoverTime) : ''}
						</div>
					</>
				)}
			</div>

			{showControls && (
				<WaveformControls
					isPlaying={isPlaying}
					isLoading={isLoading}
					displayTime={displayTime}
					duration={duration}
					volume={volume}
					onTogglePlay={togglePlay}
					onSeek={seek}
					onVolumeChange={setVolume}
					seekTo={seekTo}
					showTime={showTime}
					showVolume={showVolume}
					renderButtons={renderButtons}
					styles={{
						playButtonColor,
						playIconColor,
						rewindButtonColor,
						rewindIconColor,
						forwardButtonColor,
						forwardIconColor,
						volumeSliderFillColor,
						volumeIconColor,
						timeColor,
					}}
				/>
			)}
		</div>
	);
});

// Add display name for React DevTools
WaveformNavigator.displayName = 'WaveformNavigator';

export default WaveformNavigator;
export { WaveformNavigator };
