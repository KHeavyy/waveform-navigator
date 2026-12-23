import { test, expect, Page } from '@playwright/test';
import { WaveformPage } from './helpers';

/**
 * Custom drawing, bleed, marker tooltips, and how the playhead moves: things
 * that only a real browser can lay out, paint or play.
 */

async function open(page: Page, tab: 'basic' | 'customdrawing') {
	await new WaveformPage(page).goto(tab);
	await page.waitForFunction(() => (window as any).__waveformReady === true, {
		timeout: 20000,
	});
}

/** The markers appear once the demo knows the duration. */
async function openCustomDrawing(page: Page) {
	await open(page, 'customdrawing');
	await expect(page.getByText(/^0:00 \/ 4:/)).toBeVisible({ timeout: 10000 });
	const area = page.locator('.waveform-hit-area');
	const box = (await area.boundingBox())!;

	return {
		area,
		box,
		hoverAt: (at: number) =>
			page.mouse.move(box.x + box.width * at, box.y + box.height / 2),
	};
}

test.describe('Playhead', () => {
	test('glides during playback instead of ticking along with timeupdate', async ({
		page,
	}) => {
		// The playhead is the only full-height, 2px wide bar the component draws
		await page.addInitScript(() => {
			const positions = ((window as any).__playheads = [] as number[]);
			const { fillRect } = CanvasRenderingContext2D.prototype;
			CanvasRenderingContext2D.prototype.fillRect = function (x, y, w, h) {
				if (w === 2 && y === 0 && h >= 100) {
					positions.push(x);
				}
				fillRect.call(this, x, y, w, h);
			};
		});
		await open(page, 'basic');
		await page.getByRole('button', { name: /play/i }).first().click();
		await expect(
			page.getByRole('button', { name: /pause/i }).first()
		).toBeVisible();
		await page.waitForTimeout(500);

		const positions = await page.evaluate(async () => {
			(window as any).__playheads.length = 0;
			await new Promise((resolve) => setTimeout(resolve, 1500));

			return [...(window as any).__playheads] as number[];
		});

		// timeupdate alone would give it about six places to be in this time
		expect(new Set(positions).size).toBeGreaterThan(15);
		expect(positions).toEqual([...positions].sort((a, b) => a - b));
	});
});

test.describe('Custom drawing', () => {
	test('paints into the bleed without taking room or clicks there', async ({
		page,
	}) => {
		const { area, box } = await openCustomDrawing(page);
		const canvas = (await page.locator('canvas').first().boundingBox())!;
		expect(canvas.x).toBeCloseTo(box.x - 16, 0);
		expect(canvas.width).toBeCloseTo(box.width + 32, 0);
		expect(canvas.height).toBeCloseTo(box.height + 32, 0);

		// The layout is that of the waveform alone
		const interactive = page.locator('.waveform-interactive');
		expect((await interactive.boundingBox())!.height).toBeCloseTo(box.height, 0);

		// The playhead at 0:00 glows past the left edge
		const painted = await page
			.locator('canvas')
			.first()
			.evaluate((el: HTMLCanvasElement) => {
				const scale = window.devicePixelRatio;
				const { data } = el
					.getContext('2d')!
					.getImageData(0, 0, 14 * scale, el.height);

				return data.some((value, i) => i % 4 === 3 && value > 0);
			});
		expect(painted).toBe(true);

		// A click on the glow goes to whatever is underneath
		await page.mouse.click(box.x + box.width / 2, box.y - 8);
		await expect(page.getByText(/^0:00 \/ 4:/)).toBeVisible();
		await area.click();
		await expect(page.getByText(/^2:\d\d \/ 4:/)).toBeVisible();
	});

	test('keeps marker tooltips over the waveform and tied to their marker', async ({
		page,
	}) => {
		const { box, hoverAt } = await openCustomDrawing(page);
		const tooltip = page.locator('.marker-tooltip');

		for (const { at, text } of [
			{ at: 0.02, text: 'Love this way in' },
			{ at: 0.64, text: 'Chorus lands perfectly' },
			{ at: 0.985, text: 'Fade this out a bit slower' },
		]) {
			await hoverAt(at);
			await expect(tooltip).toHaveText(text);
			await expect(page.locator('.hover-line')).toHaveCount(0);
			const card = (await tooltip.boundingBox())!;
			expect(card.x).toBeGreaterThanOrEqual(box.x - 1);
			expect(card.x + card.width).toBeLessThanOrEqual(box.x + box.width + 1);
			expect(card.y + card.height).toBeLessThan(box.y);

			// The line from the card stands on the marker, even at the edges
			const line = (await tooltip.locator('div div').boundingBox())!;
			expect(
				Math.abs(line.x + line.width / 2 - (box.x + box.width * at))
			).toBeLessThan(1);
		}

		await hoverAt(0.5);
		await expect(tooltip).toHaveCount(0);
		await expect(page.locator('.hover-line')).toBeVisible();
	});

	test('goes quiet once a paused animation has played out', async ({ page }) => {
		await openCustomDrawing(page);
		await page.getByRole('button', { name: /play/i }).click();
		await page.waitForTimeout(700);
		await page.getByRole('button', { name: /pause/i }).click();
		await page.waitForTimeout(1500);

		const frames = await page.evaluate(async () => {
			let drawn = 0;
			const { clearRect } = CanvasRenderingContext2D.prototype;
			CanvasRenderingContext2D.prototype.clearRect = function (...args) {
				drawn++;
				clearRect.apply(this, args);
			};
			await new Promise((resolve) => setTimeout(resolve, 500));

			return drawn;
		});
		expect(frames).toBe(0);
	});
});
