import React from 'react';

export interface MarkerTooltipProps {
	/** The marker's x position on the waveform, in CSS pixels. */
	x: number;
	/** Width of the waveform, which the tooltip stays within. */
	waveformWidth: number;
	children: React.ReactNode;
}

/**
 * Places a marker's tooltip above the waveform, centred on the marker but never
 * past the waveform's ends. The placement is all CSS (`.marker-tooltip`), so it
 * stays right when the content changes size on its own.
 */
export function MarkerTooltip({
	x,
	waveformWidth,
	children,
}: MarkerTooltipProps) {
	return (
		<div
			className="marker-tooltip"
			style={
				{
					'--waveform-marker-x': `${x}px`,
					'--waveform-width': `${waveformWidth}px`,
				} as React.CSSProperties
			}
		>
			{children}
		</div>
	);
}
