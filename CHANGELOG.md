# Changelog

## 0.7.1

### Fixed

- The published package no longer includes the tests and their audio files, which made
  up most of it: it installs at under 1 MB instead of 8 MB.
- Adding or removing markers while one is hovered no longer moves the hover, and its
  tooltip, on to a different marker. This needs the markers to have an `id`.

## 0.7.0

### Added

- **Custom drawing**: `renderWaveform` draws the waveform in place of the built-in
  bars, playhead and markers, from peaks fitted to the bars or at full resolution. It
  can return `true` to keep animating while paused.
- **`bleed`**: room to draw in past the edges of the waveform, for glows and oversized
  markers. It takes no space in the layout and no clicks.
- **`renderMarkerTooltip`**: shows your own component over the hovered marker, placed by
  the component and kept within the waveform's ends.
- Hover line and time label styling: `styles.hoverLineColor`, `hoverLabelColor` and
  `hoverLabelBackgroundColor`, plus CSS variables for these, the hover line's width, the
  label's border, padding and radius, and the waveform's shadow.
- Exported `RenderWaveformProps` type and a Custom Drawing demo tab.

### Fixed

- The playhead glides during playback. It used to move only on `timeupdate`, about four
  times a second.
- While paused, the waveform is redrawn when `duration`, `barColor` or `backgroundColor`
  changes, instead of on the next seek or play.

## 0.6.0

### Added

- **ITU-R BS.1770 integrated loudness (LUFS)** measurement from the already-decoded
  audio buffer used for peaks — no extra fetch or `decodeAudioData` call.
- New props: `onLoudnessComputed` / `precomputedLoudness`, mirroring the peaks
  persistence contract.
- Exported `LoudnessResult` type and pure helpers `computeIntegratedLoudness` /
  `computeKWeightingCoefficients`.
- Demo tab exercising loudness measurement and precomputed skip.

### Notes

- Hosts that omit `onLoudnessComputed` do zero additional work.
- `integratedLufs` is `-Infinity` for silence / sub-400 ms / no gated blocks (never `NaN`).
- Mono vs dual-mono stereo of the same content measures ~3 LU apart (correct per BS.1770).
- When `precomputedPeaks` skips decode, loudness cannot be measured either — persist both.
