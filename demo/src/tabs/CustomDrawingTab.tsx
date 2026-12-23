import React, { useState } from 'react';
import WaveformNavigator from '../../../src';
import type { Marker, RenderWaveformProps } from '../../../src';

const DEMO_AUDIO_PATH = `${import.meta.env.BASE_URL}media/Demo.mp3`;

const HEIGHT = 120;
const TOOLTIP_GAP = 22;
/** How far behind the playhead bars still move, in bars. */
const WAKE = 12;
/** Seconds for the bars to start or stop moving. */
const SETTLE_TIME = 0.4;

const NOTES: Record<string, { at: number; color: string; text: string }> = {
	intro: { at: 0.02, color: '#facc15', text: 'Love this way in' },
	verse: {
		at: 0.36,
		color: '#fb7185',
		text: 'Could the vocal come up a touch here?',
	},
	chorus: { at: 0.64, color: '#a3e635', text: 'Chorus lands perfectly' },
	outro: { at: 0.985, color: '#fb923c', text: 'Fade this out a bit slower' },
};

/** Rounded, glowing bars. Shadows are slow, so this is only drawn once per look. */
function drawBars(
	props: RenderWaveformProps,
	color: string,
	glow: number
): HTMLCanvasElement {
	const { width, height, bleed, pixelRatio, peaks, barWidth } = props;
	const layer = document.createElement('canvas');
	layer.width = Math.round((width + bleed * 2) * pixelRatio);
	layer.height = Math.round((height + bleed * 2) * pixelRatio);
	const ctx = layer.getContext('2d');
	if (ctx) {
		ctx.scale(pixelRatio, pixelRatio);
		ctx.translate(bleed, bleed);
		ctx.fillStyle = color;
		ctx.shadowColor = color;
		ctx.shadowBlur = glow * pixelRatio;
		peaks.forEach((peak, i) => {
			const x = barX(i, props);
			const h = Math.max(barWidth, peak * height);
			ctx.beginPath();
			ctx.roundRect(x, (height - h) / 2, barWidth, h, barWidth / 2);
			ctx.fill();
		});
	}

	return layer;
}

function barX(index: number, { width, barWidth, peaks }: RenderWaveformProps) {
	return peaks.length > 1
		? (index * (width - barWidth)) / (peaks.length - 1)
		: 0;
}

function createNeonRenderer() {
	const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	let layers: {
		peaks: Float32Array;
		size: string;
		waiting: HTMLCanvasElement;
		played: HTMLCanvasElement;
	} | null = null;
	let energy = 0;
	let lastFrame = 0;

	return (props: RenderWaveformProps) => {
		const { ctx, width, height, bleed, pixelRatio, peaks, barWidth } = props;
		const { currentTime, duration, isPlaying, markers } = props;

		const size = `${width}x${height}@${pixelRatio}`;
		if (!layers || layers.peaks !== peaks || layers.size !== size) {
			layers = {
				peaks,
				size,
				waiting: drawBars(props, '#4c5b8f', 0),
				played: drawBars(props, '#a78bfa', 9),
			};
		}

		// Ease the movement in and out, so pausing lets the bars settle
		const now = performance.now();
		const step = Math.min(0.05, (now - lastFrame) / 1000) / SETTLE_TIME;
		lastFrame = now;
		energy = still
			? 0
			: Math.max(0, Math.min(1, energy + (isPlaying ? step : -step)));

		const playedX = duration > 0 ? (currentTime / duration) * width : 0;
		const drawLayer = (layer: HTMLCanvasElement, from: number, to: number) => {
			ctx.save();
			ctx.beginPath();
			ctx.rect(from, -bleed, to - from, height + bleed * 2);
			ctx.clip();
			ctx.drawImage(layer, -bleed, -bleed, width + bleed * 2, height + bleed * 2);
			ctx.restore();
		};
		drawLayer(layers.waiting, playedX, width + bleed);
		if (playedX > 0) {
			drawLayer(layers.played, -bleed, playedX);
		}

		// The bars that were just played keep moving for a moment
		const head = (playedX / width) * (peaks.length - 1);
		for (let i = Math.max(0, Math.ceil(head - WAKE)); i <= head; i++) {
			const life = energy * (1 - (head - i) / WAKE);
			const jump = 1 + 0.35 * life * Math.abs(Math.sin(now / 90 + i * 1.7));
			const h = Math.min(height + bleed, peaks[i] * height * jump);
			ctx.globalAlpha = life;
			ctx.fillStyle = '#f5f3ff';
			ctx.beginPath();
			ctx.roundRect(barX(i, props), (height - h) / 2, barWidth, h, barWidth / 2);
			ctx.fill();
		}
		ctx.globalAlpha = 1;

		// Playhead
		ctx.shadowColor = '#22d3ee';
		ctx.shadowBlur = 12 * pixelRatio;
		ctx.fillStyle = '#cffafe';
		ctx.fillRect(playedX - 1, -6, 2, height + 12);

		// Notes
		markers.forEach((marker, index) => {
			const { color } = NOTES[marker.id ?? ''];
			ctx.fillStyle = color;
			ctx.shadowColor = color;
			ctx.beginPath();
			ctx.arc(
				(marker.time / duration) * width,
				height / 2,
				index === props.hoveredMarkerIndex ? 8 : 5.5,
				0,
				Math.PI * 2
			);
			ctx.fill();
		});

		// Keep going after a pause until the bars have settled
		return energy > 0;
	};
}

const hitNote: NonNullable<Marker['hitTest']> = ({ x, y, markerX, height }) =>
	Math.hypot(x - markerX, y - height / 2) <= 13;

function NoteTooltip({ marker }: { marker: Marker }) {
	const { color, text } = NOTES[marker.id ?? ''];

	return (
		<div
			style={{
				maxWidth: 220,
				padding: '8px 12px',
				border: `1px solid ${color}`,
				borderRadius: 10,
				background: '#0b1020',
				color: '#e5e7eb',
				fontSize: 13,
			}}
		>
			{text}
			{/* A line down to the marker. The variable says where the marker is along
			    the tooltip, which is not the middle when it is held at an edge. */}
			<div
				style={{
					position: 'absolute',
					top: '100%',
					left: 'var(--waveform-marker-tooltip-anchor)',
					width: 2,
					marginLeft: -1,
					height: TOOLTIP_GAP + HEIGHT / 2 - 8,
					background: color,
				}}
			/>
		</div>
	);
}

export default function CustomDrawingTab() {
	const [duration, setDuration] = useState(0);
	const [renderWaveform] = useState(createNeonRenderer);
	const [markers, setMarkers] = useState<Marker[]>([]);

	return (
		<div>
			<h2>Custom Drawing</h2>
			<p style={{ color: '#6b7280', marginBottom: 24 }}>
				<code>renderWaveform</code> draws the waveform your way, with{' '}
				<code>bleed</code> giving the glow room past the edges and{' '}
				<code>renderMarkerTooltip</code> showing your own component over a hovered
				marker. Audio, seeking, keyboard and controls stay the component&apos;s job.
				Press play, then pause to see the bars settle.
			</p>

			<div
				className="demo-section custom-drawing"
				style={
					{
						backgroundColor: '#0b1020',
						padding: '88px 24px 24px',
						'--waveform-shadow': 'none',
						'--waveform-hover-line-width': '1px',
						'--waveform-hover-label-border': '1px solid #22d3ee',
						'--waveform-marker-tooltip-gap': `${TOOLTIP_GAP}px`,
					} as React.CSSProperties
				}
			>
				<WaveformNavigator
					audio={DEMO_AUDIO_PATH}
					height={HEIGHT}
					barWidth={4}
					gap={3}
					bleed={16}
					preload="metadata"
					markers={markers}
					renderWaveform={renderWaveform}
					renderMarkerTooltip={(marker) => <NoteTooltip marker={marker} />}
					onLoaded={(dur) => {
						setDuration(dur);
						setMarkers(
							Object.entries(NOTES).map(([id, { at }]) => ({
								id,
								time: at * dur,
								hitTest: hitNote,
							}))
						);
					}}
					styles={{
						hoverLineColor:
							'linear-gradient(transparent, #22d3ee 25%, #22d3ee 75%, transparent)',
						hoverLabelColor: '#cffafe',
						hoverLabelBackgroundColor: '#0b1020',
						playButtonColor: '#7c3aed',
						rewindButtonColor: '#1e293b',
						rewindIconColor: '#e5e7eb',
						forwardButtonColor: '#1e293b',
						forwardIconColor: '#e5e7eb',
						volumeSliderFillColor: '#a78bfa',
						volumeIconColor: '#e5e7eb',
						timeColor: '#e5e7eb',
					}}
				/>
			</div>
			{duration === 0 && (
				<p style={{ fontSize: 12, color: '#92400e' }}>
					⏳ Markers appear once the audio&apos;s duration is known.
				</p>
			)}

			<div
				className="demo-section"
				style={{ marginTop: 24, backgroundColor: '#f0fdf4' }}
			>
				<h3 style={{ marginTop: 0 }}>Usage</h3>
				<pre
					style={{ margin: 0, fontSize: 13, overflowX: 'auto' }}
				>{`const renderWaveform = useCallback(
  ({ ctx, width, height, peaks, barWidth, currentTime, duration, drawMarkers }) => {
    const step = (width - barWidth) / (peaks.length - 1);
    peaks.forEach((peak, i) => {
      const played = (i * step) / width < currentTime / duration;
      const h = Math.max(barWidth, peak * height);
      ctx.fillStyle = played ? '#a78bfa' : '#4c5b8f';
      ctx.beginPath();
      ctx.roundRect(i * step, (height - h) / 2, barWidth, h, barWidth / 2);
      ctx.fill();
    });
    drawMarkers(); // keep the built-in markers, or draw your own
  },
  []
);

<WaveformNavigator
  audio="/audio.mp3"
  renderWaveform={renderWaveform}
  bleed={16}
  markers={comments}
  renderMarkerTooltip={(marker) => <CommentCard id={marker.id} />}
/>`}</pre>
			</div>
		</div>
	);
}
