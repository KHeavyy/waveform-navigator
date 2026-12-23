import React from 'react';
import { render, act, fireEvent } from '@testing-library/react';
import { vi, describe, beforeEach, afterEach, expect, it } from 'vitest';

import WaveformNavigator from '../WaveformNavigator';
import type {
	RenderWaveformProps,
	WaveformNavigatorProps,
} from '../WaveformNavigator';

const WIDTH = 600;
const HEIGHT = 100;
const DURATION = 60;
const MARKERS = [{ time: 15, id: 'a' }, { time: 30 }];

let frames: FrameRequestCallback[];

function runFrame() {
	const due = frames;
	frames = [];
	due.forEach((callback) => callback(performance.now()));
}

function rect(left: number, top: number, width: number, height: number) {
	return {
		left,
		top,
		width,
		height,
		right: left + width,
		bottom: top + height,
		x: left,
		y: top,
	} as DOMRect;
}

function setup(props: Partial<WaveformNavigatorProps> = {}) {
	const audioRef =
		React.createRef() as React.MutableRefObject<HTMLAudioElement | null>;
	const element = (more: Partial<WaveformNavigatorProps> = {}) => (
		<WaveformNavigator
			audio="/test.mp3"
			responsive={false}
			width={WIDTH}
			height={HEIGHT}
			precomputedPeaks={[0.2, 0.8, 0.4]}
			initialDuration={DURATION}
			audioElementRef={audioRef}
			markers={MARKERS}
			{...props}
			{...more}
		/>
	);
	const view = render(element());

	return {
		...view,
		audio: () => audioRef.current!,
		update: (more: Partial<WaveformNavigatorProps>) =>
			view.rerender(element(more)),
		canvas: () => view.container.querySelector('canvas')!,
		hitArea: () =>
			view.container.querySelector('.waveform-hit-area') as HTMLElement | null,
	};
}

function lastCall(renderWaveform: ReturnType<typeof vi.fn>) {
	return renderWaveform.mock.lastCall![0] as RenderWaveformProps;
}

describe('WaveformNavigator renderWaveform', () => {
	const origGetContext = HTMLCanvasElement.prototype.getContext;
	let ctx: Record<string, ReturnType<typeof vi.fn>>;

	beforeEach(() => {
		frames = [];
		vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
			frames.push(callback);

			return frames.length;
		});
		vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {
			frames = [];
		});
		ctx = Object.fromEntries(
			Object.keys(
				origGetContext.call(document.createElement('canvas'), '2d') as object
			).map((name) => [name, vi.fn()])
		);
		ctx.measureText.mockReturnValue({ width: 10 });
		HTMLCanvasElement.prototype.getContext = vi.fn(() => ctx) as any;
	});

	afterEach(() => {
		HTMLCanvasElement.prototype.getContext = origGetContext;
		vi.restoreAllMocks();
	});

	it('draws in place of the bars, the playhead and the markers', () => {
		const renderWaveform = vi.fn();
		(window as any).__waveformReady = false;
		setup({ renderWaveform, barWidth: 4, gap: 1 });

		expect(lastCall(renderWaveform)).toMatchObject({
			ctx,
			width: WIDTH,
			height: HEIGHT,
			bleed: 0,
			pixelRatio: 1,
			barWidth: 4,
			gap: 1,
			currentTime: 0,
			duration: DURATION,
			isPlaying: false,
			markers: MARKERS,
			hoveredMarkerIndex: null,
		});
		expect(lastCall(renderWaveform).peaks).toHaveLength(WIDTH / 5);
		expect(ctx.fillRect).not.toHaveBeenCalled();
		expect(ctx.fillText).not.toHaveBeenCalled();
		expect((window as any).__waveformReady).toBe(true);
	});

	it('gets the peaks fitted to the bars, and at full resolution', () => {
		const renderWaveform = vi.fn();
		const stored = Array.from({ length: 500 }, (_, i) => i / 500);
		const { update } = setup({ renderWaveform, precomputedPeaks: stored });
		const { peaks, canonicalPeaks } = lastCall(renderWaveform);
		expect(peaks).toHaveLength(120);
		expect(canonicalPeaks).toEqual(Float32Array.from(stored));

		update({ width: 300 });
		expect(lastCall(renderWaveform).peaks).toHaveLength(60);
		expect(lastCall(renderWaveform).canonicalPeaks).toBe(canonicalPeaks);
	});

	it('hands over a cleared canvas every time', () => {
		const order: string[] = [];
		ctx.clearRect.mockImplementation(() => order.push('clear'));
		const { update } = setup({ renderWaveform: () => void order.push('draw') });
		update({ renderWaveform: () => void order.push('draw') });

		expect(order.length).toBeGreaterThanOrEqual(4);
		expect(order.filter((_, i) => i % 2 === 0)).not.toContain('draw');
		expect(order.filter((_, i) => i % 2 === 1)).not.toContain('clear');
	});

	it('draws the usual markers when asked to', () => {
		const markup = vi.fn();
		setup({
			markers: [{ time: 15 }, { time: 30, markup }],
			renderWaveform: ({ drawMarkers }) => drawMarkers(),
		});

		expect(ctx.fillText).toHaveBeenCalledWith(
			'M1',
			expect.any(Number),
			expect.any(Number)
		);
		expect(markup).toHaveBeenCalledWith(
			expect.objectContaining({ x: 300, height: HEIGHT, index: 1 })
		);
	});

	it('is called every frame while playing, with the latest function', () => {
		const first = vi.fn();
		const second = vi.fn();
		const { audio, update } = setup({ renderWaveform: first });
		act(() => {
			audio().dispatchEvent(new Event('play'));
		});
		first.mockClear();

		runFrame();
		runFrame();
		expect(first).toHaveBeenCalledTimes(2);
		expect(lastCall(first).isPlaying).toBe(true);

		update({ renderWaveform: second });
		first.mockClear();
		runFrame();
		expect(first).not.toHaveBeenCalled();
		expect(second).toHaveBeenCalledTimes(1);
	});

	it('keeps drawing while paused for as long as it returns true', () => {
		let framesLeft = 3;
		const renderWaveform = vi.fn(() => framesLeft-- > 0);
		setup({ renderWaveform });

		for (let i = 0; i < 10; i++) {
			runFrame();
		}
		expect(renderWaveform).toHaveBeenCalledTimes(4);
		expect(frames).toHaveLength(0);
	});

	it('never has more than one frame on its way, and none once unmounted', () => {
		const { update, unmount } = setup({ renderWaveform: () => true });
		expect(frames).toHaveLength(1);
		update({ renderWaveform: () => true });
		expect(frames).toHaveLength(1);
		unmount();
		expect(frames).toHaveLength(0);
	});

	it('redraws while paused when a marker is hovered', () => {
		const renderWaveform = vi.fn();
		const { canvas } = setup({
			renderWaveform,
			onMarkerHover: vi.fn(),
			markers: [{ time: 30, hitTest: () => true }],
		});
		canvas().getBoundingClientRect = () => rect(0, 0, WIDTH, HEIGHT);

		fireEvent.mouseMove(canvas(), { clientX: 300, clientY: 50 });
		expect(lastCall(renderWaveform).hoveredMarkerIndex).toBe(0);
	});

	it('redraws while paused when the duration becomes known', () => {
		const renderWaveform = vi.fn();
		const { audio } = setup({ renderWaveform, initialDuration: undefined });
		expect(lastCall(renderWaveform).duration).toBe(0);

		Object.defineProperty(audio(), 'duration', { value: 90 });
		act(() => {
			audio().dispatchEvent(new Event('loadedmetadata'));
		});
		expect(lastCall(renderWaveform).duration).toBe(90);
	});

	it('gets a canvas of its own kind when switched on or off', () => {
		const getContext = HTMLCanvasElement.prototype.getContext as ReturnType<
			typeof vi.fn
		>;
		const { canvas, update } = setup();
		const builtIn = canvas();
		expect(getContext).toHaveBeenCalledWith('2d', { willReadFrequently: true });

		getContext.mockClear();
		update({ renderWaveform: vi.fn() });
		expect(canvas()).not.toBe(builtIn);
		expect(getContext.mock.calls[0]).toEqual(['2d', undefined]);
	});
});

describe('WaveformNavigator bleed', () => {
	const origGetContext = HTMLCanvasElement.prototype.getContext;

	afterEach(() => {
		HTMLCanvasElement.prototype.getContext = origGetContext;
	});

	it('changes nothing by default', () => {
		const { canvas, hitArea } = setup();

		expect(hitArea()).toBeNull();
		expect(canvas().className).toBe('waveform-canvas');
		expect(canvas().style.width).toBe('600px');
		expect(canvas().style.top).toBe('');
	});

	it('spreads the canvas past every edge of the waveform', () => {
		const setTransform = vi.fn();
		HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
			...(origGetContext.call(document.createElement('canvas'), '2d') as object),
			setTransform,
		})) as any;
		const renderWaveform = vi.fn();
		const { canvas, hitArea } = setup({ bleed: 20, renderWaveform });

		expect(canvas().style).toMatchObject({
			width: '640px',
			height: '140px',
			top: '-20px',
			left: '-20px',
		});
		expect(canvas().width).toBe(640);
		expect(hitArea()!.style).toMatchObject({ width: '600px', height: '100px' });
		expect(lastCall(renderWaveform)).toMatchObject({
			width: WIDTH,
			height: HEIGHT,
			bleed: 20,
		});
		// 0,0 is still the corner of the waveform
		expect(setTransform).toHaveBeenLastCalledWith(1, 0, 0, 1, 20, 20);
	});

	it('takes the pointer on the waveform itself, not on the bleed', () => {
		const onCurrentTimeChange = vi.fn();
		const onMarkerClick = vi.fn();
		const hitTest = vi.fn(({ x, markerX }) => Math.abs(x - markerX) < 5);
		const { canvas, hitArea } = setup({
			bleed: 20,
			onCurrentTimeChange,
			onMarkerClick,
			markers: [{ time: 15, hitTest }],
		});
		const area = hitArea()!;
		area.getBoundingClientRect = () => rect(50, 10, WIDTH, HEIGHT);

		fireEvent.click(canvas(), { clientX: 40, clientY: 5 });
		expect(onCurrentTimeChange).not.toHaveBeenCalled();

		fireEvent.click(area, { clientX: 350, clientY: 60 });
		expect(onCurrentTimeChange).toHaveBeenCalledWith(30);

		fireEvent.click(area, { clientX: 200, clientY: 60 });
		expect(hitTest).toHaveBeenLastCalledWith({
			x: 150,
			y: 50,
			markerX: 150,
			width: WIDTH,
			height: HEIGHT,
		});
		expect(onMarkerClick).toHaveBeenCalledTimes(1);
		expect(onCurrentTimeChange).toHaveBeenCalledTimes(1);
	});

	it('scrubs by touch', () => {
		const onCurrentTimeChange = vi.fn();
		const { hitArea } = setup({ bleed: 20, onCurrentTimeChange });
		const area = hitArea()!;
		area.getBoundingClientRect = () => rect(0, 0, WIDTH, HEIGHT);

		fireEvent.touchStart(area, { touches: [{ clientX: 150, clientY: 50 }] });
		fireEvent.touchMove(area, { touches: [{ clientX: 450, clientY: 50 }] });
		expect(onCurrentTimeChange.mock.calls).toEqual([[15], [45]]);
	});
});
