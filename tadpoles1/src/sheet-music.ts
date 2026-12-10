import { definePluginElement, group, prop, tab } from "@mvmnt-app/plugin-sdk";
import { Rectangle } from "@mvmnt-app/plugin-sdk/render";
import {
  constantTimeMap,
  keyName,
  NotationRenderer,
  sameMidiNotes,
  type ScoreLayout,
  type TimeMap,
} from "@mvmnt-app/engraving";
import type { MidiNoteEvent } from "@mvmnt-app/plugin-sdk/timeline";
import { selectDemoNotes } from "./demo";
import { adaptMidiNotes } from "./sheet-model";
import { sheetGlyphs, sheetLayout, type SheetClef } from "./sheet-layout";

interface Resources {
  renderer: NotationRenderer;
  layout?: ScoreLayout;
  key?: string;
  notes?: readonly MidiNoteEvent[];
}
export const sheetMusic = definePluginElement({
  type: "tadpoles1-sheet-music",
  metadata: {
    name: "Sheet Music",
    description:
      "A rolling window of engraved MIDI bars, with optional reveal on play.",
    category: "us.maok.tadpoles1",
  },
  schema: {
    tabs: [
      tab.content([
        group("score", "Sheet music", [
          prop.midiTrack("midiTrackId", "MIDI Track"),
          prop.number("bars", "Number of bars", 1, {
            min: 1,
            max: 16,
            step: 1,
            description:
              "Show the current bar and the following bars; advance at each bar boundary.",
          }),
          prop.select(
            "key",
            "Key",
            "major:0",
            ["major", "minor"].flatMap((mode) =>
              Array.from({ length: 15 }, (_, i) => ({
                value: `${mode}:${i - 7}`,
                label: keyName({
                  fifths: i - 7,
                  mode: mode as "major" | "minor",
                }),
              })),
            ),
          ),
          prop.select(
            "clef",
            "Clef",
            "treble",
            ["treble", "bass", "grand", "alto", "tenor", "percussion"].map(
              (value) => ({
                value,
                label: value[0].toUpperCase() + value.slice(1),
              }),
            ),
          ),
          prop.boolean("showNoteOnPlay", "Show note on play", false, {
            description:
              "Reveal notes at their original MIDI onset, then keep them visible for the rest of the displayed window.",
          }),
          prop.select(
            "shortestNote",
            "Smallest note value",
            "16",
            [
              { value: "16", label: "Sixteenth note (1/16)" },
              { value: "32", label: "Thirty-second note (1/32)" },
              { value: "64", label: "Sixty-fourth note (1/64)" },
              { value: "128", label: "128th note (1/128)" },
            ],
            {
              description:
                "Round written timing to this note value. Choose a larger value to simplify fast passages. MIDI reveal timing stays exact.",
            },
          ),
          prop.boolean(
            "useTimelineMeter",
            "Use timeline time signature",
            true,
            {
              description:
                "Read the time signature from the selected MIDI timeline. Turn off to set it below. Without a track or timeline time signature, the values below are used.",
            },
          ),
          prop.number(
            "tempo",
            "Tempo when timeline is unavailable (BPM)",
            120,
            {
              min: 20,
              max: 400,
              description:
                "Used for the demo and when the selected timeline does not supply a tempo.",
            },
          ),
          prop.number("numerator", "Time signature: beats in each bar", 4, {
            min: 1,
            max: 16,
            step: 1,
            description:
              "The top number: 4 gives four beats in 4/4; 6 gives six beats in 6/8. Used when timeline time signature is off or unavailable.",
          }),
          prop.select(
            "denominator",
            "Time signature: note value for one beat",
            "4",
            [
              { value: "1", label: "Whole note (1)" },
              { value: "2", label: "Half note (2)" },
              { value: "4", label: "Quarter note (4), as in 4/4" },
              { value: "8", label: "Eighth note (8), as in 6/8" },
              { value: "16", label: "Sixteenth note (16)" },
            ],
            {
              description:
                "The bottom number. For 6/8, set six beats in each bar and eighth note here. Used when timeline time signature is off or unavailable.",
            },
          ),
        ]),
      ]),
      tab.appearance([
        group("page", "Page", [
          prop.select(
            "barSizing",
            "Bar widths",
            "equal",
            [
              { value: "equal", label: "Equal widths — steady bar positions" },
              {
                value: "proportional",
                label: "More space for bars with more notes",
              },
              { value: "natural", label: "Natural engraving widths" },
            ],
            {
              description:
                "Equal widths keeps barlines in the same positions as playback advances. Other choices let busy bars take more room.",
            },
          ),
          prop.select(
            "denseBars",
            "When notes need more room",
            "compress",
            [
              {
                value: "compress",
                label: "Compress horizontally — keep staff size",
              },
              { value: "shrink", label: "Shrink the score to fit" },
              { value: "overflow", label: "Expand beyond page width" },
            ],
            {
              description:
                "Horizontal compression keeps staff height and vertical positions steady; very dense bars may look narrow. Shrinking keeps the full score visible at a smaller size. Expanding preserves natural spacing and can extend outside the page.",
            },
          ),
          prop.number("width", "Width (px)", 1200, { min: 200, max: 4000 }),
          prop.number("height", "Height (px)", 400, { min: 100, max: 2000 }),
          prop.number("staffSize", "Staff space (px)", 18, { min: 4, max: 40 }),
          prop.colorAlpha("color", "Notation color", "#000000FF"),
          prop.colorAlpha("background", "Background", "#FFFFFFFF"),
        ]),
      ]),
    ],
  },
  createResources(): Resources {
    return { renderer: new NotationRenderer(sheetGlyphs) };
  },
  disposeResources(resources) {
    resources.layout = undefined;
    resources.notes = undefined;
    resources.key = undefined;
  },
  render({ props, time, context, resources }) {
    const metadata = props.midiTrackId
      ? context.timeline?.getMetadata()
      : undefined;
    const tempo =
      metadata?.ok && metadata.value.tempoBpm > 0
        ? metadata.value.tempoBpm
        : props.tempo;
    const hostMeter =
      props.useTimelineMeter && metadata?.ok
        ? metadata.value.timeSignature
        : undefined;
    const numerator = hostMeter?.numerator ?? Math.round(props.numerator);
    const denominator = hostMeter?.denominator ?? Number(props.denominator);
    const fallback = constantTimeMap(tempo);
    const timing = props.midiTrackId ? context.timing : undefined;
    // A conversion probe ensures unavailable optional timing uses the same fallback throughout.
    const probe = timing?.secondsToBeats(time.seconds);
    const inverse = probe?.ok ? timing?.beatsToSeconds(probe.value) : undefined;
    let map: TimeMap = fallback;
    if (timing && probe?.ok && inverse?.ok)
      map = {
        secondsToBeats(s) {
          const r = timing.secondsToBeats(s);
          return r.ok ? r.value : fallback.secondsToBeats(s);
        },
        beatsToSeconds(b) {
          const r = timing.beatsToSeconds(b);
          return r.ok ? r.value : fallback.beatsToSeconds(b);
        },
      };
    const bar = (numerator * 4) / denominator;
    const firstMeasure = Math.max(
      0,
      Math.floor(map.secondsToBeats(time.seconds) / bar),
    );
    const count = Math.max(1, Math.min(16, Math.round(props.bars)));
    // Half a quantization cell in beat space also works across tempo changes.
    const paddingBeats = 2 / Number(props.shortestNote);
    const queryStart = Math.max(
      0,
      map.beatsToSeconds(firstMeasure * bar - paddingBeats),
    );
    const queryEnd = map.beatsToSeconds(
      (firstMeasure + count) * bar + paddingBeats,
    );
    const selected = props.midiTrackId
      ? context.timeline?.selectNotes({
          trackIds: [props.midiTrackId],
          startSeconds: queryStart,
          endSeconds: queryEnd,
        })
      : undefined;
    const notes = props.midiTrackId
      ? selected?.ok
        ? selected.value
        : []
      : selectDemoNotes(queryStart, queryEnd, true);
    const [mode, fifths] = props.key.split(":");
    const samples = notes.flatMap((n) => [
      map.secondsToBeats(n.startSeconds),
      map.secondsToBeats(n.endSeconds),
    ]);
    const key = JSON.stringify([
      firstMeasure,
      count,
      numerator,
      denominator,
      tempo,
      props.key,
      props.clef,
      props.width,
      props.height,
      props.staffSize,
      props.shortestNote,
      props.barSizing,
      props.denseBars,
      samples,
    ]);
    if (
      !resources.layout ||
      resources.key !== key ||
      !sameMidiNotes(notes, resources.notes ?? [])
    ) {
      const scoreOptions = {
        tempo,
        numerator,
        denominator,
        firstMeasure,
        measureCount: count,
        timeMap: map,
        keySignature: {
          fifths: Number(fifths),
          mode: mode as "major" | "minor",
        },
        spelling: Number(fifths) < 0 ? ("flats" as const) : ("sharps" as const),
        rhythm: "metrical" as const,
        shortestNote: Number(props.shortestNote) as 16 | 32 | 64 | 128,
      };
      const score = adaptMidiNotes(notes, scoreOptions);
      const staffScores =
        props.clef === "grand"
          ? [
              adaptMidiNotes(
                notes.filter((n) => n.note >= 60),
                scoreOptions,
              ),
              adaptMidiNotes(
                notes.filter((n) => n.note < 60),
                scoreOptions,
              ),
            ]
          : undefined;
      resources.layout = sheetLayout(score, {
        clef: props.clef as SheetClef,
        width: props.width,
        height: props.height,
        staffSize: props.staffSize,
        staffScores,
        barSizing: props.barSizing as "equal" | "proportional" | "natural",
        denseBars: props.denseBars as "compress" | "shrink" | "overflow",
      });
      resources.key = key;
      resources.notes = notes.map((n) => ({ ...n }));
    }
    const objects = resources.renderer.render(resources.layout, {
      time: time.seconds,
      color: props.color,
      activeColor: props.color,
      reveal: 0,
      release: 0,
      animate: false,
      componentStyle: (node) => {
        const notes = node.note ? [node.note] : node.timing;
        return props.showNoteOnPlay &&
          notes?.length &&
          (node.role === "beam"
            ? notes.some((n) => n.startSeconds > time.seconds)
            : notes.every((n) => n.startSeconds > time.seconds))
          ? { opacity: 0 }
          : {};
      },
    });
    objects[0] = new Rectangle(0, 0, props.width, props.height, {
      fillColor: props.background,
      layoutParticipation: "include",
    });
    return objects;
  },
});
