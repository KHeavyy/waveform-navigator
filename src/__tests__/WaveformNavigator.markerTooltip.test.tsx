import React from 'react';
import { render, fireEvent } from '@testing-library/react';
import { vi, describe, beforeEach, afterEach, expect, it } from 'vitest';

import WaveformNavigator from '../WaveformNavigator';
import type { Marker, WaveformNavigatorProps } from '../WaveformNavigator';

const near: Marker['hitTest'] = ({ x, markerX }) => Math.abs(x - markerX) < 10;
// At 600px for 60 seconds, a second is 10px
const MARKERS: Marker[] = [
	{ time: 10, id: 'a', hitTest: near },
	{ time: 40, id: 'b', hitTest: near },
];

function setup(props: Partial<WaveformNavigatorProps> = {}) {
	const element = (more: Partial<WaveformNavigatorProps> = {}) => (
		<WaveformNavigator
			audio="/test.mp3"
			responsive={false}
			width={600}
			precomputedPeaks={[0.2, 0.8, 0.4]}
			initialDuration={60}
			markers={MARKERS}
			renderMarkerTooltip={(marker) => <b>Note {marker.id}</b>}
			{...props}
			{...more}
		/>
	);
	const { container, rerender } = render(element());
	const find = (selector: string) =>
		container.querySelector<HTMLElement>(selector);

	return {
		moveTo: (x: number) =>
			fireEvent.mouseMove(find('canvas')!, { clientX: x, clientY: 20 }),
		leave: () => fireEvent.mouseLeave(find('canvas')!),
		update: (more: Partial<WaveformNavigatorProps>) => rerender(element(more)),
		tooltip: () => find('.marker-tooltip'),
		hoverLine: () => find('.hover-line'),
		timeLabel: () => find('.hover-tooltip'),
		interactive: () => find('.waveform-interactive')!,
	};
}

describe('WaveformNavigator renderMarkerTooltip', () => {
	const origGetBounding = HTMLCanvasElement.prototype.getBoundingClientRect;

	beforeEach(() => {
		HTMLCanvasElement.prototype.getBoundingClientRect = () =>
			({ left: 0, top: 0, width: 600, height: 120 }) as DOMRect;
	});

	afterEach(() => {
		HTMLCanvasElement.prototype.getBoundingClientRect = origGetBounding;
	});

	it('shows the hovered marker, placed at the marker', () => {
		const { moveTo, leave, tooltip } = setup();
		expect(tooltip()).toBeNull();

		moveTo(104);
		expect(tooltip()).toHaveTextContent('Note a');
		expect(tooltip()!.style.getPropertyValue('--waveform-marker-x')).toBe(
			'100px'
		);
		expect(tooltip()!.style.getPropertyValue('--waveform-width')).toBe('600px');

		moveTo(398);
		expect(tooltip()).toHaveTextContent('Note b');
		expect(tooltip()!.style.getPropertyValue('--waveform-marker-x')).toBe(
			'400px'
		);

		moveTo(250);
		expect(tooltip()).toBeNull();
		moveTo(100);
		leave();
		expect(tooltip()).toBeNull();
	});

	it('starts afresh for each marker, so entrance animations replay', () => {
		const { moveTo, tooltip } = setup();
		moveTo(100);
		const first = tooltip();
		moveTo(103);
		expect(tooltip()).toBe(first);
		moveTo(400);
		expect(tooltip()).not.toBe(first);
	});

	it('takes the place of the hover line and time label', () => {
		const { moveTo, hoverLine, timeLabel } = setup();
		moveTo(250);
		expect(hoverLine()).not.toBeNull();
		expect(timeLabel()).toHaveTextContent('0:25');

		moveTo(100);
		expect(hoverLine()).toBeNull();
		expect(timeLabel()).toBeNull();
	});

	it('leaves them alone for a marker without a tooltip', () => {
		const { moveTo, tooltip, hoverLine } = setup({
			renderMarkerTooltip: (marker) => (marker.id === 'a' ? null : 'b'),
		});
		moveTo(100);
		expect(tooltip()).toBeNull();
		expect(hoverLine()).not.toBeNull();
	});

	it('works alongside onMarkerHover, and does not stop a click from seeking', () => {
		const onMarkerHover = vi.fn();
		const onCurrentTimeChange = vi.fn();
		const { moveTo, interactive } = setup({ onMarkerHover, onCurrentTimeChange });
		moveTo(100);
		expect(onMarkerHover).toHaveBeenCalledWith(MARKERS[0], 0);

		fireEvent.click(interactive().querySelector('canvas')!, { clientX: 100 });
		expect(onCurrentTimeChange).toHaveBeenCalledWith(10);
	});

	it('survives the hovered marker being removed', () => {
		const { moveTo, update, tooltip } = setup();
		moveTo(400);
		update({ markers: MARKERS.slice(0, 1) });
		expect(tooltip()).toBeNull();
	});

	it('stays on the hovered marker when others are added or removed around it', () => {
		const renderWaveform = vi.fn();
		const onMarkerHover = vi.fn();
		const { moveTo, update, tooltip } = setup({ renderWaveform, onMarkerHover });
		const hovered = () => renderWaveform.mock.lastCall![0].hoveredMarkerIndex;
		moveTo(400);
		expect(hovered()).toBe(1);

		update({ markers: [{ time: 5, id: 'new', hitTest: near }, ...MARKERS] });
		expect(tooltip()).toHaveTextContent('Note b');
		expect(hovered()).toBe(2);

		update({ markers: MARKERS.slice(1) });
		expect(tooltip()).toHaveTextContent('Note b');
		expect(hovered()).toBe(0);

		moveTo(401);
		expect(onMarkerHover).toHaveBeenCalledOnce();
	});

	it('does not move on to the marker that takes the place of a removed one', () => {
		const onMarkerHover = vi.fn();
		const { moveTo, update, tooltip } = setup({ onMarkerHover });
		moveTo(100);
		update({ markers: MARKERS.slice(1) });
		expect(tooltip()).toBeNull();

		moveTo(400);
		expect(onMarkerHover).toHaveBeenLastCalledWith(MARKERS[1], 0);
		expect(tooltip()).toHaveTextContent('Note b');
	});

	it('reports the hover ending after the hovered marker was removed', () => {
		const onMarkerHover = vi.fn();
		const { moveTo, leave, update } = setup({ onMarkerHover });
		moveTo(100);
		update({ markers: MARKERS.slice(1) });
		leave();
		expect(onMarkerHover).toHaveBeenLastCalledWith(null, null);
	});
});

describe('WaveformNavigator hover styles', () => {
	const variable = (el: HTMLElement, name: string) =>
		el.style.getPropertyValue(`--waveform-${name}`);

	it('passes the hover colours on as CSS variables', () => {
		const { interactive } = setup({
			styles: {
				hoverLineColor: 'linear-gradient(red, blue)',
				hoverLabelColor: 'gold',
				hoverLabelBackgroundColor: 'navy',
			},
		});
		expect(variable(interactive(), 'hover-line-color')).toBe(
			'linear-gradient(red, blue)'
		);
		expect(variable(interactive(), 'hover-label-color')).toBe('gold');
		expect(variable(interactive(), 'hover-label-background')).toBe('navy');
	});

	it('sets none of them by default, so the page can', () => {
		const { interactive } = setup();
		expect(interactive().getAttribute('style') ?? '').toBe('');
	});
});
