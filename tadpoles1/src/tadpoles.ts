import { definePluginElement, group, prop, tab } from "@mvmnt-app/plugin-sdk";
import {
  EmptyRenderObject,
  Line,
  Rectangle,
  type RenderObject,
} from "@mvmnt-app/plugin-sdk/render";
import type { MidiNoteEvent } from "@mvmnt-app/plugin-sdk/timeline";
import {
  buildChord,
  durations,
  normalizeMidiNotes,
  NotationRenderer,
  spellPitch,
  type Clef,
  type LayoutNode,
  type ScoreEvent,
  type Spelling,
} from "@mvmnt-app/engraving";
import {
  evaluateTadpole,
  tadpoleLookAhead,
  type MotionOptions,
} from "./motion";
import { demoNotes, selectDemoNotes } from "./demo";
import {
  detectMidiRange,
  noteRotationOffset,
  velocitySizeScale,
} from "./note-controls";

interface Resources {
  renderer: NotationRenderer;
  nodes: Map<string, { node: LayoutNode; headX: number; headY: number }>;
}
const radians = (degrees: number) => (degrees * Math.PI) / 180;
const exclude = <T extends RenderObject>(object: T): T =>
  object.setLayoutParticipation("exclude");

export const tadpoles = definePluginElement({
  type: "tadpoles1-moving-notes",
  metadata: {
    name: "Tadpoles · Moving Notes",
    description:
      "Engraved notes sweep through onset, settle on the left and linger until note-off.",
    category: "us.maok.tadpoles1",
  },
  schema: {
    presets: [
      {
        id: "sweep",
        label: "Tadpole sweep",
        values: {
          approach: 0.9,
          settle: 0.6,
          easingPower: 5,
          travelRotation: 24,
        },
      },
      {
        id: "dramatic",
        label: "Dramatic sweep",
        values: {
          approach: 1.4,
          settle: 0.85,
          easingPower: 7,
          travelRotation: 65,
          reveal: 0.7,
        },
      },
      {
        id: "clean",
        label: "Clean notation",
        values: {
          showPlayhead: false,
          showGuides: false,
          travelRotation: 12,
          background: "#00000000",
        },
      },
    ],
    tabs: [
      tab.content([
        group("source", "MIDI source", [
          prop.midiTrack("midiTrackId", "MIDI Track"),
          prop.boolean(
            "loopDemo",
            "Loop demo when no track is selected",
            true,
            { visibleWhen: [{ key: "midiTrackId", falsy: true }] },
          ),
          prop.boolean("autoRange", "Automatic MIDI range", false, {
            description:
              "Fit the pitch range to the entire selected MIDI track, keeping the range stable during playback.",
          }),
          prop.number("minNote", "Lowest MIDI note", 48, {
            visibleWhen: [{ key: "autoRange", notEquals: true }],
            min: 0,
            max: 127,
            step: 1,
          }),
          prop.number("maxNote", "Highest MIDI note", 84, {
            visibleWhen: [{ key: "autoRange", notEquals: true }],
            min: 0,
            max: 127,
            step: 1,
          }),
          prop.select("clef", "Engraving clef", "treble", [
            { value: "treble", label: "Treble" },
            { value: "bass", label: "Bass" },
          ]),
          prop.select("spelling", "Accidentals", "sharps", [
            { value: "sharps", label: "Sharps" },
            { value: "flats", label: "Flats" },
          ]),
          prop.select("noteValue", "Note values", "duration", [
            { value: "duration", label: "From MIDI duration" },
            { value: "quarter", label: "Quarter notes" },
            { value: "eighth", label: "Eighth notes" },
          ]),
          prop.number("notationTempo", "Fallback notation tempo (BPM)", 120, {
            min: 20,
            max: 400,
            description:
              "Used for the demo or when the host tempo map is unavailable. Timing of motion always follows the original MIDI seconds.",
          }),
        ]),
        group("timing", "Motion timing", [
          prop.boolean("restOnRight", "Pause on right", false, {
            description:
              "Finish revealing, pause at the right anchor, then sweep through the playhead at onset.",
          }),
          prop.number("rightRestDuration", "Right-side pause (s)", 0.25, {
            min: 0.01,
            max: 5,
            step: 0.05,
            visibleWhen: [{ key: "restOnRight", truthy: true }],
          }),
          prop.number("reveal", "Entrance duration (s)", 0.45, {
            description:
              "Overlaps the approach unless Pause on right is enabled. Revealing always finishes by onset.",
            min: 0,
            max: 5,
            step: 0.05,
          }),
          prop.number("approach", "Right side to onset (s)", 0.9, {
            min: 0.05,
            max: 8,
            step: 0.05,
          }),
          prop.number("settle", "Onset to left side (s)", 0.6, {
            min: 0.01,
            max: 5,
            step: 0.05,
            description:
              "Full travel duration from onset, independent of note length. Movement continues during the note-off fade.",
          }),
          prop.number("release", "Fade after note-off (s)", 0.35, {
            description:
              "Starts at note-off while any remaining movement to the left continues. The note disappears when the fade ends.",
            min: 0,
            max: 5,
            step: 0.05,
          }),
          prop.number("easingPower", "Sweep easing strength", 5, {
            min: 1,
            max: 10,
            step: 0.5,
          }),
        ]),
      ]),
      tab.appearance([
        group("layout", "Layout and engraving", [
          prop.number("width", "Width (px)", 1000, {
            min: 300,
            max: 4000,
            step: 10,
          }),
          prop.number("height", "Height (px)", 480, {
            min: 150,
            max: 2000,
            step: 10,
          }),
          prop.number("staffSize", "Glyph staff space (px)", 18, {
            min: 4,
            max: 40,
            step: 1,
          }),
          prop.number("velocitySize", "Velocity size influence", 0, {
            min: 0,
            max: 1,
            step: 0.05,
            description:
              "0 gives equal sizes. At 1, velocities 0–127 scale notes from 50% to 150% of the base size. Missing velocity keeps the base size.",
          }),
          prop.number("leftPosition", "Resting position (0–1)", 0.16, {
            min: 0,
            max: 0.45,
            step: 0.01,
          }),
          prop.number("rightPosition", "Entrance position (0–1)", 0.84, {
            min: 0.55,
            max: 1,
            step: 0.01,
          }),
          prop.number("playheadPosition", "Playhead position (0–1)", 0.5, {
            min: 0.2,
            max: 0.8,
            step: 0.01,
          }),
          prop.boolean(
            "showLedgerLines",
            "Show individual ledger lines",
            false,
          ),
          prop.boolean("showGuides", "Show octave guides", true),
          prop.colorAlpha("color", "Upcoming note color", "#000000FF"),
          prop.colorAlpha("activeColor", "Playing note color", "#000000FF"),
          prop.colorAlpha("background", "Background", "#FFFFFFFF"),
        ]),
        group("rotation", "Entrance, sweep and exit", [
          prop.number("entryDistance", "Entrance offset (px)", 36, {
            min: 0,
            max: 200,
          }),
          prop.number("entryRotation", "Entrance rotation (degrees)", -65, {
            min: -180,
            max: 180,
          }),
          prop.number(
            "entryRotationRandomness",
            "Initial rotation randomness (±degrees)",
            0,
            {
              min: 0,
              max: 180,
              step: 1,
              description:
                "Deterministic per-note variation around Entrance rotation; stable when seeking and exporting.",
            },
          ),
          prop.number("travelRotation", "Sweep rotation (degrees)", 24, {
            min: -180,
            max: 180,
          }),
          prop.number("exitDistance", "Exit drop (px)", 24, {
            min: 0,
            max: 200,
          }),
          prop.number("exitRotation", "Exit rotation (degrees)", 30, {
            min: -180,
            max: 180,
          }),
          prop.number(
            "exitRotationRandomness",
            "Final rotation randomness (±degrees)",
            0,
            {
              min: 0,
              max: 180,
              step: 1,
              description:
                "Independent deterministic variation around Exit rotation during the note-off fade.",
            },
          ),
        ]),
        group("playhead", "Playhead", [
          prop.boolean("showPlayhead", "Show playhead", true),
          prop.colorAlpha("playheadColor", "Playhead color", "#00000040", {
            visibleWhen: [{ key: "showPlayhead", truthy: true }],
          }),
          prop.number("playheadWidth", "Playhead width (px)", 2, {
            min: 0.5,
            max: 10,
            step: 0.5,
            visibleWhen: [{ key: "showPlayhead", truthy: true }],
          }),
        ]),
      ]),
    ],
  },
  createResources(): Resources {
    return { renderer: new NotationRenderer(), nodes: new Map() };
  },
  disposeResources(resources) {
    resources.nodes.clear();
  },
  render({ props, time, context, resources }) {
    const t = time.seconds;
    const width = props.width;
    const height = props.height;
    const marginY = Math.min(height * 0.3, Math.max(50, props.staffSize * 3));
    const left = width * props.leftPosition;
    const right = width * props.rightPosition;
    // Keep the playhead strictly between arrival and departure anchors.
    const playhead = Math.max(
      left + 1,
      Math.min(right - 1, width * props.playheadPosition),
    );
    const motion: MotionOptions = {
      left,
      right,
      playhead,
      reveal: props.reveal,
      approach: props.approach,
      settle: props.settle,
      release: props.release,
      restOnRight: props.restOnRight,
      rightRestDuration: props.rightRestDuration,
      easingPower: props.easingPower,
      entryDistance: props.entryDistance,
      entryRotation: radians(props.entryRotation),
      travelRotation: radians(props.travelRotation),
      exitDistance: props.exitDistance,
      exitRotation: radians(props.exitRotation),
    };
    const start = t - props.release;
    const end = t + tadpoleLookAhead(motion);
    let notes: readonly MidiNoteEvent[];
    if (props.midiTrackId) {
      const metadata = props.autoRange
        ? context.timeline?.getMetadata()
        : undefined;
      const duration = metadata?.ok
        ? metadata.value.durationSeconds
        : undefined;
      const selected = context.timeline?.selectNotes({
        trackIds: [props.midiTrackId],
        startSeconds: props.autoRange ? 0 : Math.max(0, start),
        endSeconds: props.autoRange
          ? duration !== undefined && Number.isFinite(duration) && duration > 0
            ? duration
            : Number.MAX_SAFE_INTEGER
          : Math.max(0, end),
      });
      notes = selected?.ok ? selected.value : [];
    } else notes = selectDemoNotes(start, end, props.loopDemo);
    const detected = props.autoRange
      ? detectMidiRange(props.midiTrackId ? notes : demoNotes)
      : null;
    const minNote = detected?.min ?? Math.min(props.minNote, props.maxNote);
    const maxNote = detected?.max ?? Math.max(props.minNote, props.maxNote);
    const pitchY = (pitch: number) =>
      minNote === maxNote
        ? height / 2
        : marginY +
          ((maxNote - pitch) / (maxNote - minNote)) * (height - marginY * 2);
    const objects: RenderObject[] = [
      new Rectangle(0, 0, width, height, {
        fillColor: props.background,
        layoutParticipation: "include",
      }),
    ];
    if (props.showGuides) {
      for (
        let pitch = Math.ceil(minNote / 12) * 12;
        pitch <= maxNote;
        pitch += 12
      ) {
        objects.push(
          exclude(
            new Line(24, pitchY(pitch), width - 24, pitchY(pitch), {
              color: props.color,
              lineWidth: 1,
            }).setOpacity(0.1),
          ),
        );
      }
    }
    if (props.showPlayhead)
      objects.push(
        exclude(
          new Line(playhead, 20, playhead, height - 20, {
            color: props.playheadColor,
            lineWidth: props.playheadWidth,
          }),
        ),
      );
    const used = new Set<string>();
    const visible = notes.filter(
      (note) => note.endSeconds > start && note.startSeconds < end,
    );
    for (const note of normalizeMidiNotes(visible).notes) {
      if (note.note < minNote || note.note > maxNote) continue;
      const pose = evaluateTadpole(t, note.startSeconds, note.endSeconds, {
        ...motion,
        entryRotation:
          motion.entryRotation +
          radians(
            noteRotationOffset(note.id, "entry", props.entryRotationRandomness),
          ),
        exitRotation:
          motion.exitRotation +
          radians(
            noteRotationOffset(note.id, "exit", props.exitRotationRandomness),
          ),
      });
      if (!pose || pose.opacity <= 0) continue;
      let beats =
        ((note.endSeconds - note.startSeconds) * props.notationTempo) / 60;
      if (props.midiTrackId) {
        const from = context.timing?.secondsToBeats(note.startSeconds);
        const to = context.timing?.secondsToBeats(note.endSeconds);
        if (from?.ok && to?.ok) beats = to.value - from.value;
        else {
          const metadata = context.timeline?.getMetadata();
          if (metadata?.ok)
            beats =
              ((note.endSeconds - note.startSeconds) *
                metadata.value.tempoBpm) /
              60;
        }
      }
      const duration =
        props.noteValue === "quarter"
          ? durations.find((d) => d.beats === 1)!
          : props.noteValue === "eighth"
            ? durations.find((d) => d.beats === 0.5)!
            : durations.reduce(
                (best, d) =>
                  Math.abs(d.beats - beats) < Math.abs(best.beats - beats)
                    ? d
                    : best,
                durations[0],
              );
      const key = JSON.stringify([
        note.id,
        duration.denominator,
        duration.dotted,
        props.clef,
        props.spelling,
        props.showLedgerLines,
      ]);
      used.add(key);
      let engraved = resources.nodes.get(key);
      if (!engraved) {
        const pitch = spellPitch(note.note, props.spelling as Spelling);
        const event: ScoreEvent = {
          id: note.id,
          beat: 0,
          duration,
          notes: [
            {
              id: note.id,
              sourceId: note.id,
              pitch,
              startSeconds: note.startSeconds,
              endSeconds: note.endSeconds,
              tieIn: false,
              tieOut: false,
              accidental: pitch.accidental || undefined,
            },
          ],
        };
        const node = buildChord(event, props.clef as Clef);
        const writtenNote = node.children!.find(
          (child) => child.role === "note",
        )!;
        if (!props.showLedgerLines)
          writtenNote.children = writtenNote.children?.filter(
            (child) => child.role !== "ledger",
          );
        const head = writtenNote.children!.find(
          (child) => child.role === "notehead",
        )!;
        engraved = {
          node,
          headX: writtenNote.x + head.x + head.bounds.x + head.bounds.width / 2,
          headY:
            writtenNote.y + head.y + head.bounds.y + head.bounds.height / 2,
        };
        resources.nodes.set(key, engraved);
      }
      // The notehead centre, rather than the symbol's bounding box, crosses at onset.
      const glyph = resources.renderer.renderNode(engraved.node, {
        time: t,
        color: pose.active ? props.activeColor : props.color,
        activeColor: props.activeColor,
        reveal: 0,
        release: 0,
        animate: false,
      });
      objects.push(
        exclude(
          new EmptyRenderObject()
            .addChild(glyph)
            .setOrigin(engraved.headX, engraved.headY)
            .setScale(
              props.staffSize *
                velocitySizeScale(note.velocity, props.velocitySize),
            )
            .setPosition(pose.x, pitchY(note.note) + pose.y)
            .setRotation(pose.rotation)
            .setOpacity(pose.opacity),
        ),
      );
    }
    for (const key of resources.nodes.keys())
      if (!used.has(key)) resources.nodes.delete(key);
    return objects;
  },
});
