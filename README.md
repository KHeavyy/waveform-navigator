# waveform-navigator

A small React component to render an audio waveform and provide navigation + playback controls.

**[Live Demo →](https://kheavyy.github.io/waveform-navigator/)**

## Installation

```
npm install waveform-navigator
```

## Visual Examples

Here are examples demonstrating the waveform navigator's visual customization options:

### Default Theme

<img src="screenshots/default-theme.png" alt="Waveform with default theme showing playhead position and progress" width="800"/>

The default blue theme with playhead (red line) showing current position and progress bar (darker blue) showing elapsed audio.

### All Customizable Colors

<img src="screenshots/custom-colors.png" alt="Waveform with all custom colors including waveform, buttons, icons, and volume slider" width="800"/>

Demonstrates every customizable color property with playhead and progress: waveform colors (bar, progress, playhead), button colors (play, rewind, forward), icon colors, and volume slider fill color.

### Custom Drawing

<img src="screenshots/custom-drawing.png" alt="Waveform drawn as glowing rounded bars on a dark background, with colored note markers and a tooltip connected to one of them by a line" width="800"/>

Drawn by your own function with [`renderWaveform`](#custom-drawing-1), with a glow in the `bleed` and your own component as the marker tooltip.

### Minimal UI

<img src="screenshots/minimal-ui.png" alt="Waveform navigator showing only the waveform visualization without playback controls" width="800"/>

Waveform only (`showControls={false}`), perfect for custom UI implementations using the component's ref API.

## Basic Usage

```jsx
import React from 'react';
import ReactDOM from 'react-dom';
import WaveformNavigator from 'waveform-navigator';
import 'waveform-navigator/styles.css'; // Don't forget to import styles!

function App() {
  // `audio` can be a URL string or a `File` object (from an `<input type="file"/>`).
  const url = '/path/to/audio.mp3';
  return (
    <div style={{ width: 900 }}>
      <WaveformNavigator audio={url} width={900} height={140} />
    </div>
  );
}

ReactDOM.render(<App />, document.getElementById('root'));
```

### TypeScript Support

The package includes full TypeScript type definitions. Types are automatically available when you import the component:

```tsx
import WaveformNavigator from 'waveform-navigator';
import type { WaveformNavigatorProps } from 'waveform-navigator';
```

## API Reference

### Props

#### Basic Props

- **`audio`** (string | File | null | undefined): The audio source - can be a URL string or a File object from an `<input type="file"/>`.
- **`width`** (number, default: 800): Width of the waveform canvas in pixels. When `responsive` is enabled, this serves as the fallback width.
- **`height`** (number, default: 120): Height of the waveform canvas in pixels.
- **`className`** (string, default: ''): Additional CSS class name for the container.

#### Responsive Props

- **`responsive`** (boolean, default: true): Enable automatic resizing to match container width using ResizeObserver. When enabled, the waveform adjusts the number of displayed bars by resampling the canonical peaks for the new width — the audio is not re-decoded and the saved canonical version is preserved.
- **`responsiveDebounceMs`** (number, default: 150): Debounce delay in milliseconds for resize events. Higher values reduce resample frequency during continuous resizing.

#### Worker Configuration Props

- **`workerUrl`** (string | undefined): Optional custom URL for the Web Worker that computes waveform peaks. When not provided, the component uses the bundled worker. Use this when hosting the worker file separately (e.g., on a CDN) or when your bundler requires a specific worker path.
- **`forceMainThread`** (boolean, default: false): Force peak computation to run on the main thread instead of using a Web Worker. Set to `true` to disable worker usage (useful for debugging or environments where workers are restricted).

#### Pre-computed Peaks

- **`precomputedPeaks`** (Float32Array | number[] | undefined): Optional pre-computed peaks data for instant waveform rendering without waiting for audio to load and decode.
- **`peakComputationWidth`** (number, default: 1400): Standard width in pixels used to determine how many peak samples are computed from the audio, independent of the rendered component width. Peaks are resampled at render time so the waveform fits the responsive display width. Setting this to a typical desktop width ensures peaks captured on a small screen still look good when reloaded on a large one.

`precomputedPeaks` accepts either a `Float32Array` (as returned by `onPeaksComputed`) or a plain `number[]` (e.g. after deserializing from JSON storage).

**How it works:**
- Peaks are always computed at `peakComputationWidth` (default 1400), so the canonical (saved) version is independent of the rendered width.
- For display, the canonical peaks are resampled to `Math.floor(width / (barWidth + gap))` so the waveform fits the responsive container.
- When `precomputedPeaks` is provided, it is treated as the canonical source — regardless of length — and the fetch and decode steps are **skipped entirely**. No network request is made for peak computation on subsequent views.
- When the `audio` prop changes, `precomputedPeaks` is treated as stale and ignored — the new audio always produces a freshly computed waveform.
- `onPeaksComputed` only fires when fresh peaks have actually been computed from the audio buffer (or progressively refined by the worker). It never fires for display-only resampling — your saved version is not overwritten with a smaller resampled copy when the user loads on a small screen.

**Typical workflow:**

```tsx
// First visit — audio loads, peaks are computed and exposed via callback
<WaveformNavigator
  audio={audioUrl}
  onPeaksComputed={(peaks) => {
    // Persist peaks (localStorage, database, cache, etc.)
    localStorage.setItem('peaks', JSON.stringify(Array.from(peaks)));
  }}
/>

// Subsequent visits — pass saved peaks for instant rendering
const savedPeaks = JSON.parse(localStorage.getItem('peaks') ?? 'null');

<WaveformNavigator
  audio={audioUrl}
  precomputedPeaks={savedPeaks ?? undefined}
  onPeaksComputed={(peaks) => {
    // Only called when freshly computed peaks differ from precomputedPeaks
    localStorage.setItem('peaks', JSON.stringify(Array.from(peaks)));
  }}
/>
```

This is especially useful for large audio files on slow connections: the waveform is immediately visible while the audio element itself continues loading in the background.

#### Integrated Loudness (LUFS)

ITU-R BS.1770 integrated (gated) loudness is measured from the **same** `AudioBuffer` already decoded for peaks — no extra network request and no second `decodeAudioData` call. Hosts that omit `onLoudnessComputed` do zero additional work.

- **`onLoudnessComputed`** ((result: `LoudnessResult`) => void): Fired once per decoded source, after `onPeaksComputed`, with:

  | Field | Meaning |
  |---|---|
  | `integratedLufs` | BS.1770 integrated loudness in LUFS. `-Infinity` for digital silence, files shorter than 400 ms, or when no gating block survives. Never `NaN`. |
  | `sampleRate` | Sample rate of the decoded buffer (Hz). |
  | `channels` | Channel count of the decoded buffer. |

- **`precomputedLoudness`** (number | undefined): When provided, skips loudness computation entirely (mirrors `precomputedPeaks`). Pass a previously persisted `integratedLufs` value.

**Interaction with `precomputedPeaks`:** when `precomputedPeaks` causes fetch/decode to be skipped, there is no `AudioBuffer` to measure — loudness cannot be computed either. Persist peaks and loudness together on the first load, and pass both back on subsequent mounts.

**Mono vs dual-mono:** a mono file and the same content as dual-mono stereo measure roughly **3 LU apart**, because the channel sum has two contributing channels rather than one. This is correct per BS.1770 (ffmpeg's `loudnorm` `input_i` shows the same gap).

**Typical workflow:**

```tsx
<WaveformNavigator
  audio={audioUrl}
  onLoudnessComputed={(result) => {
    // Persist for A/B level matching / skip on next mount
    localStorage.setItem('lufs', String(result.integratedLufs));
  }}
/>

// Later — skip recomputation
<WaveformNavigator
  audio={audioUrl}
  precomputedLoudness={Number(localStorage.getItem('lufs'))}
  onLoudnessComputed={(result) => {
    localStorage.setItem('lufs', String(result.integratedLufs));
  }}
/>
```

Measurement is time-sliced on the main thread so a multi-minute stereo file does not block the UI. The pure `computeIntegratedLoudness(channels, sampleRate)` helper is also exported for offline use.

- **`barWidth`** (number, default: 3): Width of each waveform bar in pixels.
- **`gap`** (number, default: 2): Gap between waveform bars in pixels.
- **`styles`** (WaveformNavigatorStyles | undefined): A centralized style configuration object for customizing all visual aspects of the waveform and controls. Provides a clean way to configure colors without needing individual props for each element.

##### WaveformNavigatorStyles Interface

The `styles` prop accepts an object with the following optional properties:

**Waveform Colors:**

- `barColor` (string, default: '#2b6ef6'): Color of the waveform bars.
- `progressColor` (string, default: '#0747a6'): Color of the played portion of the waveform.
- `backgroundColor` (string, default: 'transparent'): Background color of the waveform canvas.
- `playheadColor` (string, default: '#ff4d4f'): Color of the playhead indicator.

**Marker Colors:**

- `markerColor` (string, default: '#10b981'): Color of marker lines and background for default marker labels.
- `markerLabelColor` (string, default: '#ffffff'): Text color for default marker labels.

**Hover Line and Time Label:**

- `hoverLineColor` (string, default: 'rgba(0, 0, 0, 0.45)'): The line that follows the pointer. Takes any CSS background, so a gradient works too.
- `hoverLabelColor` (string, default: '#fff'): Text color of the time label above the hover line.
- `hoverLabelBackgroundColor` (string, default: 'rgba(17, 24, 39, 0.95)'): Background of the time label. Takes any CSS background.

**Control Button Colors:**

- `playButtonColor` (string, default: '#111827'): Background color of the play/pause button.
- `playIconColor` (string, default: '#fff'): Color of the play/pause icon.
- `rewindButtonColor` (string, default: '#fff'): Background color of the rewind button.
- `rewindIconColor` (string, default: '#111827'): Color of the rewind icon.
- `forwardButtonColor` (string, default: '#fff'): Background color of the forward button.
- `forwardIconColor` (string, default: '#111827'): Color of the forward icon.

**Volume Control Colors:**

- `volumeSliderFillColor` (string, default: '#111827'): Color of the volume slider fill and thumb.
- `volumeIconColor` (string, default: '#374151'): Color of the volume icon. The icon dynamically changes based on volume level (muted, low, high).

**Time Display Colors:**

- `timeColor` (string, default: '#374151'): Color of the elapsed/total time display below the waveform.

**Example:**

```tsx
<WaveformNavigator
  audio="/audio.mp3"
  styles={{
    barColor: '#8b5cf6',
    progressColor: '#6d28d9',
    playheadColor: '#ec4899',
    playButtonColor: '#7c3aed',
    playIconColor: '#fff',
    volumeSliderFillColor: '#7c3aed',
  }}
/>
```

##### CSS Variables

A few details can also be set from your stylesheet, on the component or on anything around it. This is handy for theming every player on a page at once:

| Variable                            | Default                             | What it sets                                                      |
| ----------------------------------- | ----------------------------------- | ----------------------------------------------------------------- |
| `--waveform-hover-line-color`       | `rgba(0, 0, 0, 0.45)`               | Hover line, same as `styles.hoverLineColor`                       |
| `--waveform-hover-line-width`       | `2px`                               | Width of the hover line                                           |
| `--waveform-hover-label-color`      | `#fff`                              | Time label text, same as `styles.hoverLabelColor`                 |
| `--waveform-hover-label-background` | `rgba(17, 24, 39, 0.95)`            | Time label background, same as `styles.hoverLabelBackgroundColor` |
| `--waveform-hover-label-border`     | `none`                              | Border of the time label                                          |
| `--waveform-hover-label-padding`    | `6px 8px`                           | Padding of the time label                                         |
| `--waveform-hover-label-radius`     | `6px`                               | Corner radius of the time label                                   |
| `--waveform-marker-tooltip-gap`     | `8px`                               | Space between a marker tooltip and the waveform                   |
| `--waveform-shadow`                 | `0 6px 18px rgba(16, 24, 40, 0.06)` | Shadow around the waveform; `none` removes it                     |

```css
.dark .waveform-navigator {
  --waveform-hover-line-color: rgba(255, 255, 255, 0.6);
  --waveform-shadow: none;
}
```

Where both are given, `styles` wins.

**Note:** The volume icon is clickable and will toggle mute/unmute. When unmuted, it automatically restores the previous volume level.

#### Markers

The component supports displaying markers at specific time positions on the waveform. Markers can be used to indicate important moments, chapters, or annotations in the audio.

- **`markers`** (Marker[] | undefined): Array of marker objects to display on the waveform. Each marker specifies a time position and optionally custom rendering.
- **`onMarkerClick`** ((marker, index, event) => void | undefined): Fires when a marker's hit region is clicked or tapped. Supplying this, `onMarkerHover` or `renderMarkerTooltip` enables marker hit-testing; when a click hits a marker, the default click-to-seek is suppressed so your handler decides what happens.
- **`onMarkerHover`** ((marker | null, index | null) => void | undefined): Fires when the hovered marker changes — with `(marker, index)` on enter/change and `(null, null)` when the pointer leaves all markers.
- **`renderMarkerTooltip`** ((marker, index) => ReactNode | undefined): Renders a tooltip for the hovered marker, which the component places above the waveform. Supplying it also enables marker hit-testing. See [Marker Tooltips](#marker-tooltips).
- **`markerHitRadius`** (number, default: `2`): Extra padding in CSS pixels around the default M1/M2/… label badge hit region. The stem below the label is not part of the default hit target.

**Marker Interface:**

```tsx
import type {
  Marker,
  MarkerRenderProps,
  MarkerHitTestArgs,
} from 'waveform-navigator';

interface Marker {
  time: number; // Time position in seconds where the marker should be displayed
  id?: string; // Optional stable identity echoed back in onMarkerClick/onMarkerHover. Keeps a hover on the right marker when the list changes
  markup?: (props: MarkerRenderProps) => void; // Optional custom rendering function
  hitTest?: (args: MarkerHitTestArgs) => boolean; // Optional custom hit region
}

interface MarkerRenderProps {
  ctx: CanvasRenderingContext2D; // Canvas context for drawing
  x: number; // X position of the marker in pixels
  height: number; // Height of the waveform canvas in pixels
  index: number; // Index of the marker in the markers array
  marker: Marker; // The marker object
  hovered?: boolean; // True while the pointer is over this marker's hit region
}

interface MarkerHitTestArgs {
  x: number; // Pointer x in canvas bounding-rect (CSS px) coordinates
  y: number; // Pointer y in canvas bounding-rect (CSS px) coordinates
  markerX: number; // (marker.time / duration) * width
  width: number; // Canvas bounding-rect width
  height: number; // Canvas bounding-rect height
}
```

**Default Marker Appearance:**

By default, markers are rendered as a vertical line spanning the full height of the waveform with a label showing the marker number (M1, M2, etc.):

```tsx
<WaveformNavigator
  audio="/audio.mp3"
  markers={[
    { time: 10 },  // Marker at 10 seconds (labeled M1)
    { time: 30 },  // Marker at 30 seconds (labeled M2)
    { time: 60 },  // Marker at 60 seconds (labeled M3)
  ]}
/>
```

<img src="screenshots/markers-default.png" alt="Default marker appearance showing three green markers (M1, M2, M3) on the waveform" width="800"/>

**Custom Marker Rendering:**

You can provide a custom `markup` function to render markers with your own design:

```tsx
const customMarker = ({ ctx, x, height }: MarkerRenderProps) => {
  // Draw a custom flag-style marker
  ctx.fillStyle = '#ff6b6b';
  ctx.beginPath();
  ctx.moveTo(x, 10);
  ctx.lineTo(x + 15, 20);
  ctx.lineTo(x, 30);
  ctx.closePath();
  ctx.fill();
  
  // Draw the pole
  ctx.fillRect(x - 1, 10, 2, height - 10);
};

<WaveformNavigator
  audio="/audio.mp3"
  markers={[
    { time: 15 },                          // Default marker at 15s
    { time: 45, markup: customMarker },   // Custom marker at 45s
  ]}
/>
```

<img src="screenshots/markers-custom.png" alt="Custom marker rendering showing default green markers and a custom red flag-style marker (M2)" width="800"/>

**Customizing Marker Colors:**

Use the `styles` prop to customize the default marker colors:

```tsx
<WaveformNavigator
  audio="/audio.mp3"
  markers={[
    { time: 20 },
    { time: 40 },
  ]}
  styles={{
    markerColor: '#ff6b6b',      // Red marker lines and label backgrounds
    markerLabelColor: '#ffffff',  // White label text
  }}
/>
```

**Interactive Markers (click & hover):**

Provide `onMarkerClick` and/or `onMarkerHover` to make markers individually clickable and hoverable — for example, to render speech-bubble comment markers and know exactly which comment was clicked:

```tsx
const commentMarker = ({ ctx, x, height, hovered, marker }: MarkerRenderProps) => {
  ctx.fillStyle = hovered ? '#1d4ed8' : '#2b6ef6';
  ctx.beginPath();
  ctx.arc(x, 16, hovered ? 10 : 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(x - 1, 16, 2, height - 16);
};

const comments = [
  { time: 12, id: 'comment-1' },
  { time: 48, id: 'comment-2' },
];

<WaveformNavigator
  audio="/audio.mp3"
  markers={comments.map((c) => ({ time: c.time, id: c.id, markup: commentMarker }))}
  onMarkerClick={(marker) => openComment(marker.id)}
  onMarkerHover={(marker) => setHoveredCommentId(marker?.id ?? null)}
/>
```

When none of `onMarkerClick`, `onMarkerHover` and `renderMarkerTooltip` is supplied, markers remain purely decorative and clicking anywhere on the waveform always seeks — the same behavior as before these props existed.

<a id="marker-tooltips"></a>
**Marker Tooltips:**

`renderMarkerTooltip` shows any component you like over the marker being hovered:

```tsx
<WaveformNavigator
  audio="/audio.mp3"
  markers={comments.map((c) => ({ time: c.time, id: c.id }))}
  renderMarkerTooltip={(marker) => <CommentCard id={marker.id} />}
/>
```

- It sits above the waveform, centered on the marker, and is kept within the waveform's left and right ends.
- The hover line and time label are hidden while it shows. Return `null` for a marker without a tooltip.
- It is a label: it does not take the pointer, so it is no place for buttons or links.
- `--waveform-marker-tooltip-gap` sets the space between it and the waveform.
- To point at the marker with an arrow or a line, position it with `left: var(--waveform-marker-tooltip-anchor)` inside your tooltip. That is where the marker is, also when the tooltip is held at an edge:

```tsx
const CommentCard = ({ id }) => (
  <div className="card">
    {comments[id].text}
    <div
      style={{
        position: 'absolute',
        top: '100%',
        left: 'var(--waveform-marker-tooltip-anchor)',
        width: 2,
        height: 8, // the default gap
        marginLeft: -1,
        background: 'currentColor',
      }}
    />
  </div>
);
```

**Notes:**

- Markers are positioned based on their `time` value relative to the audio duration.
- Markers outside the valid time range (time < 0 or time > duration) will not be rendered.
- The marker index (shown in default labels as M1, M2, etc.) corresponds to the marker's position in the array, starting from 1.
- Custom markup functions receive the canvas context and should handle all drawing operations.
- The default hit region for a marker is the M1/M2/… label badge (plus `markerHitRadius` padding), not the full-height stem — so clicks on the waveform near markers can still seek. Override the region per-marker with `hitTest`.
- When multiple markers' hit regions overlap, the nearest one to the pointer wins; ties resolve to the lowest array index.
- On touch devices, tapping a marker fires `onMarkerClick` without seeking; dragging away from the initial touch point falls back to the normal scrub-seek behavior.

#### Custom Drawing

- **`renderWaveform`** ((props: `RenderWaveformProps`) => boolean | void): Draws the waveform in place of the built-in bars, playhead and markers. The component keeps doing everything else: audio, seeking, marker hit-testing, keyboard, resizing and HiDPI.
- **`bleed`** (number, default: 0): Extra room to draw in around the waveform, in pixels on every side, so a glow or an oversized marker is not cut off at the edges. It takes up no space in the layout and does not react to the pointer. Works with and without `renderWaveform`.

```tsx
import type { RenderWaveformProps } from 'waveform-navigator';

function drawRoundedBars({
  ctx,
  width,
  height,
  peaks,
  barWidth,
  currentTime,
  duration,
  drawMarkers,
}: RenderWaveformProps) {
  const step = (width - barWidth) / (peaks.length - 1);
  peaks.forEach((peak, i) => {
    const played = i * step < (currentTime / duration) * width;
    const h = Math.max(barWidth, peak * height);
    ctx.fillStyle = played ? '#a78bfa' : '#4c5b8f';
    ctx.beginPath();
    ctx.roundRect(i * step, (height - h) / 2, barWidth, h, barWidth / 2);
    ctx.fill();
  });
  drawMarkers(); // keep the usual markers, or leave this out and draw your own
}

<WaveformNavigator audio="/audio.mp3" renderWaveform={drawRoundedBars} />
```

**RenderWaveformProps:**

```tsx
interface RenderWaveformProps {
  ctx: CanvasRenderingContext2D; // Cleared, scaled for HiDPI, with 0,0 at the waveform's top left
  width: number; // Size of the waveform in CSS pixels, without the bleed
  height: number;
  bleed: number; // You can draw from -bleed to width + bleed, and the same vertically
  pixelRatio: number; // Device pixels per CSS pixel, for sizing offscreen canvases
  peaks: Float32Array; // 0 to 1, one for each bar that fits at barWidth and gap
  canonicalPeaks: Float32Array; // The same at full resolution, to draw at a level of detail of your own
  barWidth: number;
  gap: number;
  currentTime: number; // Fresh on every frame during playback
  duration: number; // 0 while not known yet
  isPlaying: boolean;
  markers: Marker[]; // Place each at (marker.time / duration) * width
  hoveredMarkerIndex: number | null;
  drawMarkers: () => void; // Draws the markers as the component would
}
```

- It is called for every frame during playback, and otherwise when something it is given changes.
- Return `true` to be called again on the next frame anyway, for example until an animation has played out after a pause.
- Keep the function's identity stable, by defining it outside the component or with `useCallback`. A new function while paused is taken as a change, and redraws.
- Shadows and blurs are slow. Draw them once to an offscreen canvas and copy that on each frame; `peaks` and `canonicalPeaks` are replaced rather than changed in place, so they work as cache keys. The demo's [Custom Drawing tab](https://github.com/KHeavyy/waveform-navigator/blob/main/demo/src/tabs/CustomDrawingTab.tsx) does this.
- `styles.barColor`, `progressColor`, `playheadColor` and `backgroundColor` are not used, as nothing built in is drawn. The marker colors still apply to `drawMarkers`.

#### Controlled Props

The component supports both controlled and uncontrolled modes for playback position:

- **`controlledCurrentTime`** (number | undefined): When provided, the component operates in controlled mode where the parent manages the playback position. The audio element's currentTime will be synced with this value.
- **`onCurrentTimeChange`** ((time: number) => void): Callback fired when the internal time changes (in uncontrolled mode). Use this with `controlledCurrentTime` to implement controlled mode.
- **`audioElementRef`** (React.MutableRefObject<HTMLAudioElement | null>): A ref that will be populated with the internal audio element, allowing direct access to the HTMLAudioElement API.

#### Event Callbacks

- **`onPlay`** (() => void): Callback fired when audio playback starts.
- **`onPause`** (() => void): Callback fired when audio playback pauses.
- **`onEnded`** (() => void): Callback fired when audio playback ends.
- **`onLoaded`** ((duration: number) => void): Callback fired when audio metadata is loaded, providing the duration in seconds.
- **`onTimeUpdate`** ((currentTime: number) => void): Callback fired during playback as the current time updates, providing the current time in seconds.
- **`onPeaksComputed`** ((peaks: Float32Array) => void): Callback fired when canonical waveform peaks are freshly computed (and differ from any provided `precomputedPeaks`). The reported peaks are sampled at `peakComputationWidth`, not the current rendered width, so the same value renders well on any screen size. Use this to persist peaks for faster future loads. If `precomputedPeaks` were provided and the computed result matches, this callback is skipped. It does not fire for display-only resampling on resize.
- **`onLoudnessComputed`** ((result: `LoudnessResult`) => void): Callback fired once per decoded source with ITU-R BS.1770 integrated loudness, after `onPeaksComputed`. Only computed when this prop is set and `precomputedLoudness` is not provided. See [Integrated Loudness (LUFS)](#integrated-loudness-lufs).
- **`onLoadingChange`** ((isLoading: boolean) => void): Callback fired whenever the audio loading/buffering state changes. Receives `true` while the browser is fetching or buffering after play is requested, and `false` once playback starts, pauses, or errors. Mirrors the spinner shown on the play button during loading.
- **`onVolumeChange`** ((volume: number) => void): Callback fired whenever the user changes the volume via the slider or mute/unmute toggle. Receives the new clamped value (0–1). Pair with `defaultVolume` to persist and restore volume across sessions (e.g. `localStorage`).
- **`onError`** ((error: Error, type: 'audio' | 'waveform') => void): Callback fired when an error occurs during audio loading or waveform computation. The `type` parameter indicates whether the error occurred during audio playback ('audio') or waveform generation ('waveform'). Common errors include CORS issues, unsupported audio formats, and decoding failures.

#### Accessibility Props

- **`keyboardSmallStep`** (number, default: 5): Step size in seconds for small seek operations (ArrowLeft/ArrowRight keys).
- **`keyboardLargeStep`** (number | undefined): Step size in seconds for large seek operations (PageUp/PageDown keys). If not provided, defaults to 10% of the audio duration.
- **`disableKeyboardControls`** (boolean, default: false): Disable built-in keyboard navigation. Set to `true` if you want to implement custom keyboard handling.
- **`ariaLabel`** (string, default: 'Audio waveform seek bar'): Accessible label for the waveform control, announced to screen readers.

#### UI Control Props

- **`showControls`** (boolean, default: true): Show or hide the built-in playback controls. Set to `false` to display only the waveform, useful when implementing custom controls or minimal UI. When hidden, you can control playback programmatically using the component ref.
- **`showTime`** (boolean, default: true): Show or hide the playback time display inside the controls bar. Has no effect when `showControls` is `false`.
- **`showVolume`** (boolean, default: true): Show or hide the volume control inside the controls bar. Has no effect when `showControls` is `false`.
- **`defaultVolume`** (number, default: 1): Initial volume on mount, clamped to 0–1. Use this to restore a previously persisted level (e.g. from `localStorage`). The value is only read once on mount; it does not update the volume if changed after render.
- **`onVolumeChange`** ((volume: number) => void): Callback fired whenever the user changes the volume via the slider or mute/unmute toggle. Receives the new clamped value (0–1). Use this alongside `defaultVolume` to persist and restore volume across sessions.
- **`renderButtons`** ((props: `RenderButtonsProps`) => ReactNode | undefined): Render function that replaces the built-in rewind/play/forward button group with custom content. The function receives current playback state and control handlers (see `RenderButtonsProps` below). `showTime` and `showVolume` still apply, so you can keep the built-in time display and volume slider while supplying entirely custom buttons. Has no effect when `showControls` is `false`.
- **`preload`** (`'none'` | `'metadata'` | `'auto'`, default: `'none'`): Controls the initial [`preload`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/audio#preload) attribute of the underlying `<audio>` element.
  - `'none'` (default) — no bytes are downloaded until the user presses play. Combine with `precomputedPeaks` for a fully deferred-load experience.
  - `'metadata'` — only file headers are fetched on mount, enabling accurate duration display before the user interacts.
  - `'auto'` — the browser eagerly downloads the full file on mount (pre-v2 behaviour).
- **`initialDuration`** (number | undefined): Seed the displayed duration (in seconds) before the audio element has loaded any metadata. This is required when using `preload="none"` together with `precomputedPeaks` — without it `duration` stays at 0 and click-to-seek is disabled. Persist this value alongside your peaks (e.g. save it from `onLoaded`) and pass it back on subsequent page loads. The real duration reported by the audio element will override it once `loadedmetadata` fires.

### Programmatic Control (Ref Forwarding)

The component supports ref forwarding to expose imperative methods for programmatic control. This is useful for implementing custom UI controls or controlling playback from parent components.

#### Ref Handle Type

```tsx
import type { WaveformNavigatorHandle } from 'waveform-navigator';

interface WaveformNavigatorHandle {
  play: () => Promise<void>;
  pause: () => void;
  seek: (time: number) => void;
  resumeAudioContext: () => Promise<void>;
}
```

#### Methods

- **`play()`**: Start or resume audio playback. Returns a Promise that resolves when playback starts.
- **`pause()`**: Pause audio playback.
- **`seek(time)`**: Seek to a specific time in seconds.
- **`resumeAudioContext()`**: Resume any suspended AudioContext (required for Safari/iOS before playing audio). Returns a Promise that resolves when the context is resumed.

### RenderButtonsProps Type

Props passed to the `renderButtons` render function. Import this type when building custom button components.

```tsx
import type { RenderButtonsProps } from 'waveform-navigator';

interface RenderButtonsProps {
  /** Whether audio is currently playing */
  isPlaying: boolean;
  /** Whether audio is buffering/loading */
  isLoading: boolean;
  /** Toggle play/pause */
  onTogglePlay: () => void;
  /** Seek by a relative delta in seconds (negative = rewind) */
  seek: (delta: number) => void;
  /** Seek to an absolute time in seconds */
  seekTo: (time: number) => void;
}
```

## Usage Examples

### Custom Buttons with Built-in Time and Volume

Replace only the button group while keeping the time display and volume slider:

```tsx
import WaveformNavigator from 'waveform-navigator';
import type { RenderButtonsProps } from 'waveform-navigator';
import 'waveform-navigator/styles.css';

function App() {
  const renderButtons = ({
    isPlaying,
    isLoading,
    onTogglePlay,
    seek,
  }: RenderButtonsProps) => (
    <>
      <button onClick={() => seek(-10)}>⏮ −10s</button>
      <button onClick={onTogglePlay} disabled={isLoading}>
        {isPlaying ? '⏸ Pause' : '▶ Play'}
      </button>
      <button onClick={() => seek(10)}>+10s ⏭</button>
      {/* Add extra actions e.g. next track */}
      <button onClick={handleNextTrack}>Next ›</button>
    </>
  );

  return (
    <WaveformNavigator
      audio="/path/to/audio.mp3"
      renderButtons={renderButtons}
      showTime={true}   // keep built-in time display (default)
      showVolume={true} // keep built-in volume slider (default)
    />
  );
}
```

### Programmatic Control with Custom UI

Control playback from parent component without showing built-in controls:

```tsx
import { useRef } from 'react';
import WaveformNavigator from 'waveform-navigator';
import type { WaveformNavigatorHandle } from 'waveform-navigator';
import 'waveform-navigator/styles.css';

function App() {
  const waveformRef = useRef<WaveformNavigatorHandle>(null);

  const handlePlay = async () => {
    // Resume AudioContext first (required for Safari/iOS)
    await waveformRef.current?.resumeAudioContext();
    await waveformRef.current?.play();
  };

  const handlePause = () => {
    waveformRef.current?.pause();
  };

  const handleSeekTo30 = () => {
    waveformRef.current?.seek(30);
  };

  return (
    <div>
      <WaveformNavigator
        ref={waveformRef}
        audio="/path/to/audio.mp3"
        width={900}
        height={140}
        showControls={false} // Hide built-in controls
      />

      {/* Custom controls */}
      <div style={{ marginTop: 16, display: 'flex', gap: 8 }}>
        <button onClick={handlePlay}>Play</button>
        <button onClick={handlePause}>Pause</button>
        <button onClick={handleSeekTo30}>Jump to 30s</button>
      </div>
    </div>
  );
}
```

### Minimal Waveform-Only UI

Display only the waveform for visualization purposes:

```tsx
function App() {
  return (
    <div style={{ width: '100%', maxWidth: 1200 }}>
      <WaveformNavigator
        audio="/path/to/audio.mp3"
        height={80}
        showControls={false}
        styles={{
          barColor: '#38bdf8',
          progressColor: '#0284c7',
          playheadColor: '#f43f5e',
        }}
      />
    </div>
  );
}
```

### Custom Styled Controls

Customize the appearance of the waveform and playback controls:

```tsx
function App() {
  return (
    <div style={{ width: '100%', maxWidth: 1200 }}>
      <WaveformNavigator
        audio="/path/to/audio.mp3"
        styles={{
          // Waveform colors
          barColor: '#8b5cf6',
          progressColor: '#6d28d9',
          playheadColor: '#ec4899',
          // Control button colors
          playButtonColor: '#7c3aed',
          playIconColor: '#fff',
          rewindButtonColor: '#f3f4f6',
          rewindIconColor: '#6b7280',
          forwardButtonColor: '#f3f4f6',
          forwardIconColor: '#6b7280',
          // Volume control colors
          volumeSliderFillColor: '#7c3aed',
          volumeIconColor: '#6b7280',
        }}
      />
    </div>
  );
}
```

**Note:** The volume icon automatically changes based on the volume level:

- **Muted** (0%): Speaker with slash
- **Low** (< 50%): Speaker with one sound wave
- **High** (>50%): Speaker with two sound waves

Click the volume icon to toggle mute/unmute. When unmuted, it restores the previous volume level.

### Combining Ref Control with Event Callbacks

```tsx
function App() {
  const waveformRef = useRef<WaveformNavigatorHandle>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);

  const togglePlayback = async () => {
    if (isPlaying) {
      waveformRef.current?.pause();
    } else {
      await waveformRef.current?.resumeAudioContext();
      await waveformRef.current?.play();
    }
  };

  return (
    <div>
      <WaveformNavigator
        ref={waveformRef}
        audio="/path/to/audio.mp3"
        width={900}
        height={140}
        showControls={false}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onTimeUpdate={setCurrentTime}
      />

      <div style={{ marginTop: 16 }}>
        <button onClick={togglePlayback}>{isPlaying ? 'Pause' : 'Play'}</button>
        <span style={{ marginLeft: 16 }}>
          Current time: {currentTime.toFixed(2)}s
        </span>
      </div>
    </div>
  );
}
```

### Uncontrolled Mode (Default)

The component manages its own playback state:

```jsx
function App() {
  return (
    <WaveformNavigator
      audio="/path/to/audio.mp3"
      width={900}
      height={140}
      onPlay={() => console.log('Playing')}
      onPause={() => console.log('Paused')}
      onTimeUpdate={(time) => console.log('Current time:', time)}
    />
  );
}
```

### Controlled Mode

Parent component manages the playback position:

```jsx
function App() {
  const [currentTime, setCurrentTime] = useState(0);

  return (
    <div>
      <WaveformNavigator
        audio="/path/to/audio.mp3"
        width={900}
        height={140}
        controlledCurrentTime={currentTime}
        onCurrentTimeChange={setCurrentTime}
        onTimeUpdate={(time) => console.log('Time update:', time)}
      />
      <button onClick={() => setCurrentTime(30)}>Jump to 30s</button>
    </div>
  );
}
```

### Accessing the Audio Element

```tsx
function App() {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const handleCustomControl = () => {
    if (audioRef.current) {
      audioRef.current.playbackRate = 1.5; // Speed up playback
    }
  };

  return (
    <div>
      <WaveformNavigator
        audio="/path/to/audio.mp3"
        width={900}
        height={140}
        audioElementRef={audioRef}
      />
      <button onClick={handleCustomControl}>Speed up 1.5x</button>
    </div>
  );
}
```

### Monitoring Waveform Computation

```jsx
function App() {
  const [peaksReady, setPeaksReady] = useState(false);

  return (
    <div>
      {!peaksReady && <div>Computing waveform...</div>}
      <WaveformNavigator
        audio="/path/to/audio.mp3"
        width={900}
        height={140}
        onPeaksComputed={(peaks) => {
          console.log('Peaks computed:', peaks.length, 'bars');
          setPeaksReady(true);
        }}
        onLoaded={(duration) => {
          console.log('Audio loaded, duration:', duration, 'seconds');
        }}
      />
    </div>
  );
}
```

### Pre-computed Peaks for Instant Rendering

For large files or slow connections, save the peaks from the first load and pass them back on subsequent visits so the waveform renders before any audio is fetched:

```tsx
function AudioPlayer({ audioUrl }: { audioUrl: string }) {
  const storageKey = `peaks:${audioUrl}`;

  // Load any previously saved peaks from storage
  const [savedPeaks] = useState<number[] | null>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  return (
    <WaveformNavigator
      audio={audioUrl}
      // savedPeaks (if present) seed the waveform instantly and are
      // resampled to fit the current display width
      precomputedPeaks={savedPeaks ?? undefined}
      onPeaksComputed={(peaks) => {
        // Fired only when freshly computed peaks differ from savedPeaks
        // (or when no savedPeaks were provided)
        localStorage.setItem(storageKey, JSON.stringify(Array.from(peaks)));
      }}
    />
  );
}
```

**Notes:**
- `precomputedPeaks` accepts both `Float32Array` (direct from `onPeaksComputed`) and `number[]` (JSON-deserialized).
- The provided array is treated as the canonical source regardless of length and resampled to fit the current display width — saved peaks always render even if their length doesn't match the current dimensions.
- When `audio` changes (e.g. user selects a different file), `precomputedPeaks` is ignored for the new load so fresh peaks are always computed and exposed.

### Error Handling

The component provides comprehensive error handling for common failure scenarios:

```tsx
function App() {
  const [error, setError] = useState<string | null>(null);

  return (
    <div>
      {error && (
        <div style={{ color: 'red', padding: 12, marginBottom: 12 }}>
          Error: {error}
        </div>
      )}
      <WaveformNavigator
        audio="/path/to/audio.mp3"
        width={900}
        height={140}
        onError={(err, type) => {
          console.error(`${type} error:`, err.message);
          setError(err.message);
        }}
        onLoaded={() => {
          setError(null); // Clear error on successful load
        }}
      />
    </div>
  );
}
```

The `onError` callback receives two parameters:

- **error**: An Error object with a descriptive message
- **type**: Either 'audio' (playback errors) or 'waveform' (visualization errors)

Common error types and their meanings:

- **"Audio format not supported or CORS error"**: The audio file format is not supported by the browser, or cross-origin restrictions are preventing access
- **"Audio decode error: File format may be unsupported or corrupted"**: The audio file could not be decoded (may be corrupted or in an unsupported format)
- **"CORS error: Audio file cannot be loaded due to cross-origin restrictions"**: Cross-Origin Resource Sharing (CORS) policy is blocking access to the audio file
- **"Network error: Unable to fetch audio file"**: Network connectivity issue or the file doesn't exist

When an error occurs, the component displays a user-friendly error overlay on the waveform canvas with an icon and message.

### Responsive Mode (Default)

The component automatically adapts to container width changes:

```jsx
function App() {
  return (
    <div style={{ width: '100%', maxWidth: 1200 }}>
      <WaveformNavigator
        audio="/path/to/audio.mp3"
        height={140}
        // responsive is true by default
      />
    </div>
  );
}
```

#### Mobile-Adaptive Controls

The playback controls automatically reflow based on the **component's own width** (not the viewport), using CSS Container Queries. This means the layout adapts correctly whether the component is embedded in a narrow column, a modal, or an actual mobile browser.

- **≤ 640px container** — the horizontal volume slider narrows to save space.
- **≤ 480px container** — all controls collapse onto a single compact row (time · buttons · speaker icon). Button sizes reduce and the horizontal volume slider is hidden.
- **Volume on narrow containers** — tapping the speaker icon opens a floating vertical volume popup anchored above the speaker button. Tapping the icon again (or clicking anywhere outside) closes it. This keeps the layout stable without pushing content up or down.

No configuration is needed — this behaviour is automatic.

To disable responsive behavior and use fixed width:

```jsx
function App() {
  return (
    <div style={{ width: 900 }}>
      <WaveformNavigator
        audio="/path/to/audio.mp3"
        width={900}
        height={140}
        responsive={false}
      />
    </div>
  );
}
```

Customize debounce delay for responsive resizing:

```jsx
function App() {
  return (
    <div style={{ width: '100%' }}>
      <WaveformNavigator
        audio="/path/to/audio.mp3"
        height={140}
        responsive={true}
        responsiveDebounceMs={200} // Wait 200ms before recomputing
      />
    </div>
  );
}
```

## Web Worker and Performance

### How Peak Computation Works

The component uses a Web Worker to compute waveform peaks off the main thread for better performance, especially with large audio files. The worker processes audio data in chunks and streams partial results back, enabling progressive waveform rendering.

**Key features:**

- **Automatic fallback:** If Web Workers are not supported or worker creation fails (e.g., due to CSP restrictions), the component automatically falls back to main-thread computation.
- **Immediate display:** Initial peaks are computed synchronously on the main thread for instant display, then refined by the worker.
- **No blocking:** The worker runs asynchronously, keeping the UI responsive during peak computation.

### Bundler Configuration

**Default Behavior:** The component uses an inline worker that is bundled directly into the library (as a base64-encoded data URL). This works out of the box with all modern bundlers and requires no additional configuration. The worker code is automatically extracted and executed in a separate thread when needed.

The component is designed to work with modern bundlers that support `new URL(..., import.meta.url)` syntax for worker bundling.

#### Vite (Recommended - Works Out of the Box)

Vite automatically handles Web Worker bundling with no additional configuration needed:

```jsx
import WaveformNavigator from 'waveform-navigator';

function App() {
  return (
    <WaveformNavigator audio="/path/to/audio.mp3" width={900} height={140} />
  );
}
```

The component will use the inline worker by default, with zero configuration required.

#### Webpack 5

Webpack 5 supports the same syntax as Vite. No additional configuration is required for the bundled worker:

```jsx
import WaveformNavigator from 'waveform-navigator';

function App() {
  return (
    <WaveformNavigator audio="/path/to/audio.mp3" width={900} height={140} />
  );
}
```

#### Rollup

For Rollup, ensure you're using `@rollup/plugin-node-resolve` and your output format supports dynamic imports:

```js
// rollup.config.js
import resolve from '@rollup/plugin-node-resolve';

export default {
  // ... other config
  plugins: [
    resolve(),
    // ... other plugins
  ],
  output: {
    format: 'esm', // or 'system'
    // ...
  },
};
```

#### Custom Worker Hosting

In most cases, you don't need to use custom worker hosting. However, if you have specific requirements (e.g., strict Content Security Policy that blocks data URLs, or you want to host the worker on a CDN), you can provide a custom worker URL:

```jsx
import WaveformNavigator from 'waveform-navigator';

function App() {
  return (
    <WaveformNavigator
      audio="/path/to/audio.mp3"
      width={900}
      height={140}
      workerUrl="https://cdn.example.com/peaks.worker.js"
    />
  );
}
```

**Note:** The compiled worker file is available at `dist/peaks.worker.js` in the published package for custom hosting scenarios.

### Forcing Main-Thread Computation

For debugging or environments where Web Workers are problematic, you can force main-thread computation:

```jsx
import WaveformNavigator from 'waveform-navigator';

function App() {
  return (
    <WaveformNavigator
      audio="/path/to/audio.mp3"
      width={900}
      height={140}
      forceMainThread={true}
    />
  );
}
```

### Fallback Behavior

The component automatically detects and handles worker failures:

1. **Worker supported and created successfully:** Peak computation runs in worker (default behavior)
2. **Worker not supported:** Falls back to main-thread computation with a console warning
3. **Worker creation fails (CSP, CORS, etc.):** Falls back to main-thread computation with a console warning
4. **`forceMainThread={true}` provided:** Skips worker creation entirely and uses main-thread

In all cases, the waveform is rendered correctly—worker usage is a performance optimization, not a requirement.

## Accessibility

The waveform component is designed to be fully accessible to keyboard users and screen readers.

### Keyboard Navigation

The waveform can be focused and controlled entirely via keyboard:

| Key                    | Action                                                          |
| ---------------------- | --------------------------------------------------------------- |
| **Tab**                | Focus the waveform control                                      |
| **Arrow Left**         | Seek backward by small step (default: 5 seconds)                |
| **Arrow Right**        | Seek forward by small step (default: 5 seconds)                 |
| **Page Up**            | Seek backward by large step (default: 10% of duration)          |
| **Page Down**          | Seek forward by large step (default: 10% of duration)           |
| **Home**               | Jump to the start of the audio                                  |
| **End**                | Jump to the final moments of the audio (seeks close to the end) |
| **Space** or **Enter** | Toggle play/pause                                               |

### Screen Reader Support

- The waveform is exposed as a slider control (`role="slider"`) to assistive technologies
- Current time and duration are announced via `aria-valuetext` (e.g., "2:30 of 4:43")
- The control has an accessible name via `aria-label` (default: "Audio waveform seek bar")
- `aria-valuenow`, `aria-valuemin`, and `aria-valuemax` provide the numeric state

### Focus Indicators

- When focused via keyboard, the waveform displays a high-contrast blue outline
- The focus indicator meets WCAG AA contrast requirements
- Uses `:focus-visible` to show focus only for keyboard navigation (not mouse clicks)

### Customizing Accessibility

```jsx
<WaveformNavigator
  audio="/audio.mp3"
  ariaLabel="Podcast episode waveform"
  keyboardSmallStep={10} // Seek 10 seconds with arrow keys
  keyboardLargeStep={60} // Seek 60 seconds with PageUp/PageDown
  disableKeyboardControls={false} // Set true to disable built-in keyboard handling
/>
```

### Color Contrast

The default colors meet WCAG AA contrast requirements:

- Focus outline: `#0066cc` against white backgrounds (`#ffffff`, contrast ratio ≈4.54:1)
- Playhead: `#ff4d4f` (red) is visible against the waveform
- Hover tooltip: `rgba(17,24,39,0.95)` background with white text (contrast ratio 15:1)

For custom themes, ensure your colors maintain sufficient contrast for accessibility.

## Build and Development

### Building the Package

The package is built using Vite in library mode, which produces optimized ESM and CJS outputs along with TypeScript declarations.

```bash
# Build the library
npm run build

# Build in watch mode (useful during development)
npm run build:watch

# Run demo app alongside watch mode
npm run dev
```

#### Build Outputs

The build process generates the following files in `dist/`:

- **`index.mjs`** - ES module build (for modern bundlers and Node.js with ESM)
- **`index.cjs`** - CommonJS build (for older bundlers and Node.js with CJS)
- **`index.d.ts`** - TypeScript type declarations
- **`styles.css`** - Component styles (must be imported separately)
- **`peaks.worker.js`** - Compiled Web Worker script (for custom hosting scenarios)
- **Source maps** - For debugging (`.map` files)

### Package Exports

The package uses the modern `exports` field for proper ESM/CJS support and TypeScript types:

```json
{
  "main": "./dist/index.cjs",
  "module": "./dist/index.mjs",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "import": {
        "types": "./dist/index.d.ts",
        "default": "./dist/index.mjs"
      },
      "require": {
        "types": "./dist/index.d.ts",
        "default": "./dist/index.cjs"
      }
    },
    "./styles.css": "./dist/styles.css"
  }
}
```

This configuration ensures that:

- **ESM consumers** (modern bundlers, Node.js with `"type": "module"`) get the `.mjs` file
- **CJS consumers** (older Node.js, some bundlers) get the `.cjs` file
- **TypeScript users** get proper type definitions automatically
- **Bundlers** can perform optimal tree-shaking (package is marked with `"sideEffects": ["*.css"]`)

### Available Import Patterns

```jsx
// Default import (recommended)
import WaveformNavigator from 'waveform-navigator'

// Named import also available
import { WaveformNavigator } from 'waveform-navigator'

// Import styles
import 'waveform-navigator/styles.css'

// TypeScript types
import type { WaveformNavigatorProps } from 'waveform-navigator'
```

### Publishing

Before publishing to npm:

1. Ensure all changes are committed
2. Update version in `package.json` (e.g., `npm version patch/minor/major`)
3. Run `npm run build` to create fresh build outputs
4. Run `npm publish`

The package includes automated safeguards:

- The `prepare` script automatically runs the build before publishing, ensuring the latest code is always published
- The `prepublishOnly` script runs type-checking and tests before allowing a publish, preventing broken releases

### Available Scripts

```bash
# Build the library (cleans dist, builds main library + worker)
npm run build

# Clean build artifacts
npm run clean

# Type-check without emitting files
npm run type-check

# Run tests
npm test

# Build in watch mode (useful during development)
npm run build:watch

# Run demo app alongside watch mode
npm run dev
```

### Development Setup

To work on this package:

**Prerequisites:**

- Node.js 20+ (required for development dependencies)
- The package itself supports Node.js 14+ for consumers

```bash
# Install dependencies
npm install

# Build the package
npm run build

# Run demo app for testing changes
cd demo
npm install
npm run dev
```

The demo app imports the library from the parent directory, allowing you to test changes in a real application context.

## Notes

- This package expects a modern browser with `AudioContext` support.
- For remote audio URLs, ensure CORS is enabled to allow waveform decoding.
- In controlled mode, the component will sync the audio element's currentTime when `controlledCurrentTime` changes (with a threshold of 0.01 seconds to avoid feedback loops).
- The `onCurrentTimeChange` callback is only fired in uncontrolled mode (when `controlledCurrentTime` is undefined).
- **The playhead is drawn from the audio's live position on every frame**, while `onTimeUpdate` and `onCurrentTimeChange` keep the pace of the browser's `timeupdate` event (about four times a second). In controlled mode the playhead is wherever `controlledCurrentTime` puts it, so it moves as smoothly as you update that.
- **Canvas is HiDPI-aware.** The component automatically renders sharp waveforms on Retina displays and high-DPI devices (devicePixelRatio > 1). No extra work required from the consumer.
- **Responsive by default.** The component uses `ResizeObserver` to automatically adjust to container width changes. When the container is resized, the waveform recomputes peaks from the cached audio buffer without re-fetching the audio file.
- **Fallback for older browsers.** If `ResizeObserver` is not available (older browsers), a console warning is logged and the component falls back to using the fixed `width` prop.
- **Performance.** Peak resampling on resize is debounced (default 150ms) to avoid excessive computation during continuous resizing. The audio buffer is cached in memory to enable fast resampling without re-decoding.

## Troubleshooting

### CORS Errors

**Problem:** You see errors like "CORS error: Audio file cannot be loaded due to cross-origin restrictions" or "Audio format not supported or CORS error".

**Solution:** The component requires CORS to be properly configured when loading audio from remote URLs. This is necessary because the Web Audio API needs to decode the audio data to generate the waveform visualization.

**How to fix:**

1. **Server-side (Recommended):** Configure your server to include proper CORS headers:

   ```
   Access-Control-Allow-Origin: *
   # Or specify your domain:
   Access-Control-Allow-Origin: https://yourdomain.com
   ```

2. **Proxy through your backend:** If you don't control the audio server, proxy the audio through your own backend that adds CORS headers.

3. **For development:** Use a local development server that serves audio files with CORS headers, or use a CORS proxy service (not recommended for production).

4. **File objects:** If possible, use File objects from `<input type="file">` instead of remote URLs to avoid CORS issues entirely.

**Note:** The component sets `crossOrigin="anonymous"` on the audio element automatically. If your server requires credentials for CORS, you'll need to modify the component or proxy the requests.

### Audio Decoding Errors

**Problem:** You see "Audio decode error" or "Audio format not supported" messages.

**Causes:**

- The audio file is corrupted or incomplete
- The file format is not supported by the browser
- The file extension doesn't match the actual audio format

**Solutions:**

1. **Verify the file:** Ensure the audio file plays correctly in your browser by opening it directly
2. **Check browser support:** Use widely supported formats like MP3, WAV, or OGG. Check [MDN's audio format compatibility table](https://developer.mozilla.org/en-US/docs/Web/Media/Formats/Audio_codecs)
3. **Re-encode the file:** Use tools like FFmpeg to convert to a compatible format:
   ```bash
   ffmpeg -i input.audio -acodec libmp3lame -ab 192k output.mp3
   ```
4. **Check Content-Type:** Ensure your server sends the correct `Content-Type` header (e.g., `audio/mpeg` for MP3, `audio/wav` for WAV)

### Safari and iOS Limitations

**Problem:** Audio playback doesn't start, or you see AudioContext-related errors on Safari/iOS.

**Important Safari/iOS Behavior:**

Safari and iOS have special restrictions for audio playback to prevent unwanted sounds and conserve battery:

1. **User Gesture Requirement:** On Safari (especially iOS), audio playback and AudioContext must be initiated by a user gesture (click, tap, etc.). The browser will block playback that starts without user interaction.

2. **AudioContext Suspended State:** When you create an AudioContext on iOS Safari outside of a user gesture context, it will typically start in a "suspended" state. You should always check its state before attempting to resume it:

   ```jsx
   function App() {
     const audioRef = useRef<HTMLAudioElement | null>(null);

     const handleUserGesture = async () => {
       // Resume AudioContext on user gesture (required for Safari/iOS)
       const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
       if (AudioContextClass) {
         const tempCtx = new AudioContextClass();
         if (tempCtx.state === 'suspended') {
           await tempCtx.resume();
         }
         tempCtx.close();
       }

       // Now the audio element can play
       if (audioRef.current) {
         audioRef.current.play();
       }
     };

     return (
       <div>
         <button onClick={handleUserGesture}>Start Audio</button>
         <WaveformNavigator
           audio="/path/to/audio.mp3"
           audioElementRef={audioRef}
         />
       </div>
     );
   }
   ```

3. **Best Practices for Safari/iOS:**
   - Always initiate playback through a user action (button click, tap, etc.)
   - Display a "Tap to play" or "Enable audio" button before attempting playback
   - Handle the `play()` promise rejection gracefully when autoplay is blocked
   - Test your implementation on actual iOS devices, not just Safari on macOS

4. **Low Power Mode:** iOS Low Power Mode may further restrict audio playback

**More information:**

- [Apple's Web Audio Best Practices](https://developer.apple.com/documentation/webkit/delivering_video_content_for_safari)
- [MDN: Autoplay guide for media and Web Audio APIs](https://developer.mozilla.org/en-US/docs/Web/Media/Autoplay_guide)

### Network Errors

**Problem:** "Network error: Unable to fetch audio file" or fetch failures.

**Solutions:**

1. Verify the URL is correct and accessible
2. Check network connectivity
3. Ensure the server is running and responding
4. Check for firewall or security software blocking the request
5. Verify the file exists at the specified path

### Performance Issues with Large Files

**Problem:** The waveform takes a long time to load or the UI becomes unresponsive.

**Solutions:**

1. **Use Web Worker (default):** The component uses a Web Worker by default for peak computation. Ensure you haven't disabled it with `forceMainThread={true}`.
2. **Optimize audio files:** Use compressed formats (MP3, OGG) instead of uncompressed (WAV, AIFF).
3. **Reduce file size:** Lower the bitrate or sample rate of your audio files if waveform quality is more important than audio quality.
4. **Adjust responsive debounce:** Increase `responsiveDebounceMs` to reduce recomputation frequency during resizing.

## Development

### Running Tests

This project includes comprehensive test coverage with unit tests, integration tests, and visual regression tests.

#### Unit Tests

Run unit tests with Vitest:

```bash
# Run tests once
npm test

# Run tests in watch mode
npm run test:watch

# Run tests with coverage
npm run test:coverage

# Open Vitest UI
npm run test:ui
```

Unit tests cover:

- Utility functions (formatTime, peaksComputation, syncCanvasSize)
- Custom React hooks
- Component rendering logic

#### Integration and E2E Tests

Run integration tests with Playwright:

```bash
# Run all e2e tests
npm run e2e

# Run with UI mode (interactive)
npm run e2e:ui

# Run in headed mode (see browser)
npm run e2e:headed

# Debug tests
npm run e2e:debug
```

Integration tests cover:

- Audio loading and playback
- Seek/click-to-seek functionality
- Responsive resizing behavior
- Event callbacks
- Accessibility (a11y) with axe-core

#### Visual Regression Tests

Visual tests capture canvas snapshots and compare them to baselines:

```bash
# Run visual tests
npm run e2e -- e2e/visual.spec.ts

# Update visual snapshots (when making intentional visual changes)
npm run visual:update
```

Visual tests verify:

- Waveform rendering at DPR 1 and DPR 2
- Consistent rendering at different viewport widths
- Correct aspect ratios and canvas dimensions

**Updating Visual Snapshots:**

When you make intentional changes to the visual appearance of the waveform:

1. Run `npm run visual:update` to generate new baseline snapshots
2. Review the new snapshots in `e2e/__snapshots__/`
3. Commit the updated snapshots to version control
4. CI will use these baselines for future visual regression checks

### Type Checking and Linting

```bash
# Type check with TypeScript
npm run type-check

# Lint (currently runs type-check)
npm run lint
```

### Code Formatting

This project uses Prettier for code formatting with the following configuration:

- Tabs for indentation
- Always use semicolons
- Single quotes for strings

```bash
# Format all files
npm run format

# Check if files are formatted correctly
npm run format:check
```

The repository includes VS Code settings that automatically format files on save. For other editors, install the Prettier extension and configure it to format on save.

### Building

```bash
# Build the library
npm run build

# Build in watch mode
npm run build:watch
```

### CI/CD

This project uses GitHub Actions for continuous integration. The CI pipeline runs on every push and pull request:

- **Lint and Type Check:** Validates code quality and type safety
- **Unit Tests:** Runs unit tests with coverage reporting (Node 20)
- **Integration Tests:** Runs e2e tests with Playwright
- **Visual Tests:** Compares visual snapshots against baselines
- **Build:** Ensures the library builds successfully

Coverage reports are uploaded to Codecov, and test artifacts (screenshots, reports) are available for failed runs.

### Test Coverage

The project maintains these coverage thresholds:

- **Lines:** 70%
- **Functions:** 70%
- **Branches:** 70%
- **Statements:** 70%

Run `npm run test:coverage` to generate a detailed coverage report in the `coverage/` directory.
