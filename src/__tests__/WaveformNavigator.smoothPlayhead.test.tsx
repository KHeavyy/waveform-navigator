import React from 'react';
import { render, act, waitFor } from '@testing-library/react';
import { vi, describe, beforeEach, afterEach, expect, it } from 'vitest';

import WaveformNavigator from '../WaveformNavigator';
import type {
	WaveformNavigatorHandle,
	WaveformNavigatorProps,
} from '../WaveformNavigator';

const WIDTH = 600;
const DURATION = 60;
const PLAYHEAD = '#123456';

/** Stands in for the media element's clock, which moves between timeupdates. */
let clock: { time: number; readyState: number };
let frames: FrameRequestCallback[];
let playheads: number[];

function runFrame() {
	const due = frames;
	frames = [];
	due.forEach((callback) => callback(performance.now()));
}

/** Where the playhead was last drawn, as a time in seconds. */
function drawnTime() {
	return (playheads[playheads.length - 1] / WIDTH) * DURATION;
}

async function renderPlaying(props: Partial<WaveformNavigatorProps> = {}) {
	const audioRef =
		React.createRef() as React.MutableRefObject<HTMLAudioElement | null>;
	const view = render(
		<WaveformNavigator
			audio="/test.mp3"
			responsive={false}
			width={WIDTH}
			precomputedPeaks={[0.2, 0.8, 0.4]}
			initialDuration={DURATION}
			styles={{ playheadColor: PLAYHEAD }}
			audioElementRef={audioRef}
			{...props}
		/>
	);
	const el = audioRef.current!;
	Object.defineProperties(el, {
		currentTime: {
			configurable: true,
			get: () => clock.time,
			set: (value: number) => {
				clock.time = value;
			},
		},
		readyState: { configurable: true, get: () => clock.readyState },
	});
	act(() => {
		el.dispatchEvent(new Event('play'));
		el.dispatchEvent(new Event('playing'));
	});
	await waitFor(() => expect(frames.length).toBeGreaterThan(0));

	return { ...view, el };
}

describe('WaveformNavigator playhead during playback', () => {
	const origGetContext = HTMLCanvasElement.prototype.getContext;

	beforeEach(() => {
		clock = { time: 0, readyState: 4 };
		frames = [];
		playheads = [];
		vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
			frames.push(callback);

			return frames.length;
		});
		vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {
			frames = [];
		});
		const ctx = {
			...(origGetContext.call(document.createElement('canvas'), '2d') as object),
			fillStyle: '',
			fillRect(x: number, _y: number, w: number) {
				if (this.fillStyle === PLAYHEAD) {
					playheads.push(x + w / 2);
				}
			},
		};
		HTMLCanvasElement.prototype.getContext = vi.fn(() => ctx) as any;
	});

	afterEach(() => {
		HTMLCanvasElement.prototype.getContext = origGetContext;
		vi.restoreAllMocks();
	});

	it('follows the audio on every frame, without waiting for a timeupdate', async () => {
		await renderPlaying();

		[1, 1.016, 1.033, 1.05].forEach((time) => {
			clock.time = time;
			runFrame();
			expect(drawnTime()).toBeCloseTo(time, 5);
		});
	});

	it('leaves the callbacks at the pace of timeupdate', async () => {
		const onTimeUpdate = vi.fn();
		const onCurrentTimeChange = vi.fn();
		const { el } = await renderPlaying({ onTimeUpdate, onCurrentTimeChange });

		clock.time = 2;
		runFrame();
		runFrame();
		expect(onTimeUpdate).not.toHaveBeenCalled();
		expect(onCurrentTimeChange).not.toHaveBeenCalled();

		act(() => {
			el.dispatchEvent(new Event('timeupdate'));
		});
		expect(onTimeUpdate).toHaveBeenCalledTimes(1);
		expect(onTimeUpdate).toHaveBeenCalledWith(2);
	});

	it('stays where a controlling parent puts it', async () => {
		await renderPlaying({ controlledCurrentTime: 10 });

		clock.time = 42;
		runFrame();
		expect(drawnTime()).toBeCloseTo(10, 5);
	});

	it('holds the position picked before the media was loaded', async () => {
		// Some browsers report 0 until there is media to seek in
		clock.readyState = 0;
		const handle = React.createRef<WaveformNavigatorHandle>();
		await renderPlaying({ ref: handle } as Partial<WaveformNavigatorProps>);
		act(() => handle.current!.seek(30));
		clock.time = 0;

		runFrame();
		expect(drawnTime()).toBeCloseTo(30, 5);
	});

	it('does not jump to the start when a background tab loses its media', async () => {
		const { el } = await renderPlaying();
		clock.time = 30;
		act(() => {
			el.dispatchEvent(new Event('timeupdate'));
			window.dispatchEvent(new Event('blur'));
		});

		// The browser drops the media, then loads it again from the start.
		clock = { time: 0, readyState: 0 };
		runFrame();
		expect(drawnTime()).toBeCloseTo(30, 5);
		clock = { time: 0.1, readyState: 4 };
		runFrame();
		expect(drawnTime()).toBeCloseTo(30, 5);
	});
});
