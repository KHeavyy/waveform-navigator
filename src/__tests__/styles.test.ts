import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../styles.css'), 'utf8').replace(
	/\/\*[\s\S]*?\*\//g,
	''
);

describe('styles.css', () => {
	// On a zoomed page, Safari applies the zoom twice to a percentage inside a
	// product, which put the line from a tooltip next to its marker. None of the
	// browsers we test in has this fault, so watch the source instead.
	it('does not multiply percentages to place the marker tooltip anchor', () => {
		const anchor = css.match(/--waveform-marker-tooltip-anchor:([^;]+);/)?.[1];
		expect(anchor).toContain('50%');
		expect(anchor).not.toMatch(/[*/]|--marker-tooltip-shift/);
	});
});
