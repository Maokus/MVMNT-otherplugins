# Tadpoles 1

An SDK 2.2 plugin with **Tadpoles · Moving Notes** and **Sheet Music**.
The moving-notes element is `tadpoles1-moving-notes`. Both elements use the private local `@mvmnt-app/engraving` package
at `../shared/engraving`, shared with CommonNotation.

## Run and install

Keep this plugin in the plugin collection next to the MVMNT checkout, matching the other plugins:

```sh
cd tadpoles1
npm install
npm run test
npm run check
npm run build
npm run dev
```

Connect through **Scene Settings → Developer**, or import
`dist/us.maok.tadpoles1-0.1.0.mvmnt-plugin` in the plugin settings. Add
**Tadpoles · Moving Notes** and select a MIDI track. With no track selected, a looping example
shows chords, staccato, accidentals and long notes. An empty or unavailable selected track never
falls back to the demo.

## Sheet Music

Add **Sheet Music** (`tadpoles1-sheet-music`) and select a MIDI track. **Number of bars**
sets the number of bars per page (1–16, default 1). The page advances after its last bar.
The staff shows no notes when the track is unselected, empty, or unavailable.

**Transpose** shifts written pitches by up to 48 semitones in either direction. It leaves MIDI playback and the selected key signature unchanged.
Choose a major or minor **Key** and **Clef**: treble, bass, grand, alto, tenor or percussion.
Grand staff splits at middle C (MIDI 60) and aligns rhythmic columns across both hands.
Percussion uses unpitched notes on the middle line and omits key signatures.
The score uses the host tempo conversion and time signature when available. **Use timeline time
signature** can be turned off to enter a meter manually. **Time signature: beats in each bar**
is the top number, and **Time signature: note value for one beat** is the bottom number with
named choices such as quarter note (4) and eighth note (8). For 6/8, choose 6 and eighth note.
These manual values also apply when timeline meter is unavailable. If the host supplies neither
beat conversion nor tempo, the score uses 120 BPM.

**Smallest note value** defaults to sixteenth notes, with 32nd, 64th and 128th choices for faster
passages. Fast notes have matching rest glyphs, flags and up to five beam levels. Original MIDI
onset seconds still control reveal timing; written quantization does not delay reveal.

**Show note on play** defaults to off, displaying all notes as normal sheet music.
When enabled, notes appear at their original onset and stay visible until their bar leaves the
window. Seeking backwards hides future notes again. Staff lines, clefs, meters and rests stay
visible, and revealing notes does not alter spacing. Notes default to black on a white page.
Selected bars use a single system (or a paired system for grand staff). **Sizing mode** defaults to
**Adaptive width**, which fits the page width and height to the notation in the current window.
Use **Scale** to resize the page and notation together. The other modes expose **Width**,
**Height**, and **Staff space**. They can compress horizontally, shrink the score to fit, or
preserve the engraving size and allow it to extend beyond the page.
**Bar widths** defaults to equal widths. In Adaptive width the widest bar sets the width for
all displayed bars. Choose proportional or natural engraving widths to let shorter bars take up
less space. The notation and background colors are editable in every sizing mode.

Additional Bravura clef, brace, fast flag and rest vector outlines are stored in `src/sheet-glyphs.json`.
Regenerate them from the shared pinned font with `node scripts/sheet-glyphs.mjs`.

## Animation

Each note is evaluated directly from the requested timeline time, including backward seeks and
exports. Original MIDI onset seconds are preserved; notation quantization does not shift motion.

1. Before onset, the symbol appears on the right. Opacity, position and rotation ease out over
   **Entrance duration**, overlapping its approach to the playhead. If the entrance duration exceeds
   the approach duration, the entrance starts earlier so it still finishes at onset.
2. It accelerates strongly toward the playhead over **Right side to onset**. The **notehead centre**
   passes the playhead exactly at onset. Hiding the playhead does not change this timing.
3. It decelerates to the left resting position over the full **Onset to left side** duration.
   Note length does not shorten this control: travel can continue after note-off during the fade.
4. Once it reaches the left side, it holds there for the remainder of its sounding duration.
5. At note-off it fades, drops and turns over **Fade after note-off**. A zero fade removes it
   immediately. The fade can overlap travel to the left; if it ends before arrival, the note
   disappears in transit.

The two sweep halves use matching power easing (default exponent 5), with onset at their join.
Entrance and release are independent layers combined with the sweep. Position, glyph scale, rotation, pitch range,
colors, guides and playhead visibility are editable. The playhead is clamped between the left and
right anchors. Pitches use piano-roll spacing; note values, flags, dots and accidentals use the
engraving library. Individual ledger lines are optional. Simultaneous pitches remain independent
symbols rather than sharing a stem. Repeated unison notes can overlap at the resting position.

**Initial rotation randomness** and **Final rotation randomness** add independent per-note
angle offsets (in ±degrees) around the entrance and exit rotations. The offsets come from the note's
source identity, so they stay fixed across frames, seeking, query ordering and exports. Zero disables
variation. Entrance variation settles away before onset; exit variation applies during note-off fade.

**Velocity size influence** blends between equal sizes (0) and MIDI velocity sizing (1). At full
influence, velocities 0–127 produce 50%–150% of the base glyph size; missing velocity uses the base
size. Scaling happens around the notehead, preserving exact playhead crossing and fixed layout bounds.

**Pause on right** switches to a reveal → right-side pause → sweep sequence. **Right-side pause**
sets the pause duration in seconds. Entrance begins earlier so the note still crosses at its original
onset. With the toggle off, reveal continues to overlap the approach as before. Note-off fade still
runs independently of travel to the left in both modes.

**Automatic MIDI range** fits pitches from the entire selected track, including notes outside the
visible animation window. This keeps the range stable as playback advances and updates it after MIDI
edits. With no track selected it uses the complete demo. Empty/invalid data falls back to the manual
range; a single pitch is centred. Disable it to use the manual minimum/maximum controls.

**From MIDI duration** chooses the nearest supported written duration using the host tempo map.
If the map is unavailable, it uses host tempo, then the fallback notation tempo. This only controls
notation appearance. Quarter-note and eighth-note overrides are available.

One fixed rectangle establishes selection/layout bounds; moving symbols never resize those bounds.
The engraving cache retains only currently visible notes and is cleared on disposal.

## Engraving provenance

The shared package at `../shared/engraving` owns the engraving modules extracted from CommonNotation,
the glyph-generation script and the pinned font/metadata. `npm run glyphs` delegates to that package.
Builds copy the canonical font notices into this plugin's `assets/licenses/`, and the archive embeds
the vector glyph data. No font download or font installation is required at runtime.

## Shared npm engraving package

Both Tadpoles and CommonNotation depend on `@mvmnt-app/engraving` via a local `file:` dependency.
It is private and unpublished. Its source compiles directly into each normal plugin build; the SDK
remains a host-injected peer dependency. See [the package README](../shared/engraving/README.md) for
installation, exports, font regeneration and checks. Restart the plugin dev server after editing
the shared package, since its watcher monitors only the plugin directory.

## Verification

`npm run test` covers entrance easing, exact onset crossing, overlapping reveal and release, independent settling durations, long sustains,
release, seek determinism, pitch ranges, tempo mapping, cache invalidation, unavailable tracks,
polyphony, deterministic rotation variation, velocity sizing, right-side pauses and full-track range detection. Shared engraving and archive integration tests live in the package. It also renders a contact sheet using the same
canvas primitives the host injects, saved to `.build/previews/lifecycle.png`.
`npm run check` type-checks and validates the actual bundled definition and archive.
