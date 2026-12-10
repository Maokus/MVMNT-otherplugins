import {
  buildChord,
  buildStaff,
  buildKeySignature,
  glyphNode,
  groupNode,
  GlyphRegistry,
  measureNodes,
  type Glyph,
  type LayoutNode,
  type ScoreLayout,
  type ScoreNote,
} from "@mvmnt-app/engraving";
import type { ScoreEvent } from "@mvmnt-app/engraving";
import type { SheetScore, SheetEvent } from "./sheet-model";
import { beamRuns, beamStemUp, buildBeams, type BeamItem } from "./sheet-beams";
import extraGlyphs from "./sheet-glyphs.json";

export type SheetClef =
  "treble" | "bass" | "grand" | "alto" | "tenor" | "percussion";
export type SheetSizing =
  | { mode: "adaptive"; scale: number }
  | {
      mode: "compress" | "shrink" | "overflow";
      width: number;
      height: number;
      staffSize: number;
    };

export const defaultStaffSize = 18;
export const sheetGlyphs = new GlyphRegistry();
for (const [name, glyph] of Object.entries(extraGlyphs))
  sheetGlyphs.register(name, glyph as Glyph);

/** Project written pitches onto the engraver's treble coordinates for C clefs. */
export function staffNote(note: ScoreNote, clef: SheetClef): ScoreNote {
  if (clef === "percussion")
    return {
      ...note,
      pitch: { ...note.pitch, step: 6, octave: 4, accidental: 0 },
      accidental: undefined,
    };
  const shift = clef === "alto" ? 6 : clef === "tenor" ? 8 : 0;
  const step = note.pitch.octave * 7 + note.pitch.step + shift;
  return {
    ...note,
    pitch: {
      ...note.pitch,
      octave: Math.floor(step / 7),
      step: ((step % 7) + 7) % 7,
    },
  };
}

function buildSheetChord(
  event: SheetEvent,
  clef: SheetClef,
  stemUp?: boolean,
): LayoutNode {
  const node = buildChord(
    {
      ...event,
      duration: {
        ...event.duration,
        denominator: Math.min(16, event.duration.denominator),
      },
    } as ScoreEvent,
    clef === "bass" ? "bass" : "treble",
    sheetGlyphs,
    stemUp,
  );
  if (event.duration.denominator > 16) {
    const suffix =
      event.duration.denominator === 32
        ? "32nd"
        : event.duration.denominator === 64
          ? "64th"
          : "128th";
    for (const part of node.children ?? []) {
      if (part.role === "flag" || part.role === "rest") {
        const name =
          part.role === "rest"
            ? `rest${suffix}`
            : `flag${suffix}${node.metadata?.stemUp ? "Up" : "Down"}`;
        Object.assign(
          part,
          glyphNode(
            part.id,
            name,
            part.x,
            part.y,
            part.role,
            sheetGlyphs,
          ),
        );
      }
    }
    node.bounds = measureNodes(node.children ?? []);
  }
  return node;
}

export function sheetLayout(
  score: SheetScore,
  options: {
    clef: SheetClef;
    sizing: SheetSizing;
    staffScores?: SheetScore[];
    barSizing?: "equal" | "proportional" | "natural";
  },
): ScoreLayout {
  const clefs: SheetClef[] =
    options.clef === "grand" ? ["treble", "bass"] : [options.clef];
  const staves: LayoutNode[][] = clefs.map(() => []);
  const placed: {
    node: LayoutNode;
    note: ScoreNote;
    x: number;
    staff: number;
    chord: LayoutNode;
  }[] = [];
  const key =
    options.clef === "percussion"
      ? { fifths: 0 }
      : (score.keySignature ?? { fifths: 0 });
  const keyWidth = Math.abs(key.fifths) * 0.95;
  const headerWidth = 8 + keyWidth;
  const bars: {
    start: number;
    end: number;
    groups: BeamItem[][];
    runs: BeamItem[][][];
  }[] = [];
  const beatGroups =
    score.beatGroups ?? Array(score.numerator).fill(4 / score.denominator);
  let x = headerWidth;
  for (const measure of score.measures) {
    const barStart = x;
    const groups = clefs.map((clef, staff) =>
      (
        options.staffScores?.[staff]?.measures.find(
          (m) => m.index === measure.index,
        )?.events ?? measure.events
      ).map((event) => {
        const notes = event.notes.filter(
          (n) =>
            options.clef !== "grand" ||
            (staff === 0 ? n.pitch.midi >= 60 : n.pitch.midi < 60),
        );
        const mapped = {
          ...event,
          notes: notes.map((n) => staffNote(n, clef)),
        };
        const node = buildSheetChord(mapped, clef);
        // An event on the other grand-staff hand is a spacing placeholder, not a rest.
        if (event.notes.length && !notes.length) node.opacity = 0;
        return { event: mapped, node };
      }),
    );
    const runs = groups.map((items, staff) => {
      const runs = beamRuns(
        items,
        beatGroups,
        measure.index * score.beatsPerMeasure,
      );
      for (const run of runs) {
        const stemUp = beamStemUp(run);
        for (const item of run) {
          // Displaced noteheads depend on the final stem direction.
          if (item.node.metadata?.stemUp !== stemUp)
            item.node = buildSheetChord(item.event, clefs[staff], stemUp);
        }
      }
      return runs;
    });
    const beats = [
      ...new Set(groups.flatMap((items) => items.map((g) => g.event.beat))),
    ].sort((a, b) => a - b);
    x += 1.5;
    for (let i = 0; i < beats.length; i++) {
      const at = groups.flatMap((g) =>
        g.filter((item) => item.event.beat === beats[i]),
      );
      x += Math.max(0, ...at.map((g) => -g.node.bounds.x));
      let right = 0;
      groups.forEach((items, staff) => {
        let collision = 0;
        for (const g of items.filter((item) => item.event.beat === beats[i])) {
          g.node.x = x + collision;
          staves[staff].push(g.node);
          for (const child of g.node.children ?? [])
            if (child.note)
              placed.push({
                node: child,
                note: child.note,
                x: g.node.x + child.x,
                staff,
                chord: g.node,
              });
          right = Math.max(
            right,
            collision + g.node.bounds.x + g.node.bounds.width,
          );
          collision += g.node.bounds.width + 1;
        }
      });
      const next = beats[i + 1] ?? (measure.index + 1) * score.beatsPerMeasure;
      x += Math.max(right + 1.5, (next - beats[i]) * 3);
    }
    bars.push({ start: barStart, end: x + 1, groups, runs });
    x += 1;
  }
  const sizing = options.barSizing ?? "equal";
  const pageSizing = options.sizing;
  const stableScale =
    pageSizing.mode === "adaptive"
      ? defaultStaffSize * pageSizing.scale
      : Math.min(
          pageSizing.staffSize,
          pageSizing.height / (options.clef === "grand" ? 30 : 18),
          pageSizing.width / (headerWidth + 6 + score.measures.length * 4),
        );
  const naturalWidth = x - headerWidth;
  const available =
    pageSizing.mode === "adaptive"
      ? naturalWidth
      : Math.max(4, pageSizing.width / stableScale - headerWidth - 6);
  let cursor = headerWidth;
  const widest = Math.max(...bars.map((bar) => bar.end - bar.start));
  bars.forEach((bar, index) => {
    const natural = bar.end - bar.start;
    const share =
      sizing === "equal"
        ? available / bars.length
        : sizing === "proportional"
          ? (available * natural) / naturalWidth
          : natural *
            (pageSizing.mode === "compress"
              ? Math.min(1, available / naturalWidth)
              : 1);
    const width =
      pageSizing.mode === "compress"
        ? share
        : Math.max(sizing === "equal" ? widest : natural, share);
    // Keep margins intact; compress glyph widths only when collision-free natural spacing will not fit.
    const factor = Math.max(0.01, (width - 1) / (natural - 1));
    bar.groups.forEach((items, staff) => {
      for (const { node } of items) {
        node.x = cursor + (node.x - bar.start) * factor;
        node.scaleX = Math.min(1, factor);
        node.scaleY = 1;
      }
      staves[staff].push(...buildBeams(bar.runs[staff]));
      staves[staff].push({
        id: `bar:${score.measures[index].index}`,
        role: "barline",
        x: cursor + width - 1,
        y: 0,
        line: { x: 0, y: 4, width: 0.12 },
        bounds: { x: 0, y: 0, width: 0.12, height: 4 },
        anchors: {},
      });
    });
    cursor += width;
  });
  x = cursor;
  for (const p of placed) p.x = p.chord.x + p.node.x * (p.chord.scaleX ?? 1);
  // Ties retain the source performance timing, including continuations into this window.
  for (const p of placed) {
    if (!p.note.tieOut && !p.note.tieIn) continue;
    const previous = placed.some(
      (q) =>
        q.staff === p.staff && q.note.sourceId === p.note.sourceId && q.x < p.x,
    );
    const next = placed.find(
      (q) =>
        q.staff === p.staff && q.note.sourceId === p.note.sourceId && q.x > p.x,
    );
    const start = p.note.tieOut ? p.x + 0.7 : 7 + keyWidth;
    const end = p.note.tieOut ? (next?.x ?? x - 1) : p.x;
    if (!p.note.tieOut && previous) continue;
    const y = p.node.y + 1;
    const width = Math.max(0.5, end - start);
    staves[p.staff].push({
      id: `${p.note.id}:tie`,
      role: "tie",
      x: start,
      y,
      timing: [p.note],
      anchors: {},
      bounds: { x: 0, y: 0, width, height: 0.8 },
      path: [
        { type: "moveTo", x: 0, y: 0 },
        {
          type: "bezierCurveTo",
          cp1x: width * 0.25,
          cp1y: 0.8,
          cp2x: width * 0.75,
          cp2y: 0.8,
          x: width,
          y: 0,
        },
        {
          type: "bezierCurveTo",
          cp1x: width * 0.75,
          cp1y: 0.55,
          cp2x: width * 0.25,
          cp2y: 0.55,
          x: 0,
          y: 0,
        },
        { type: "closePath" },
      ],
    });
  }
  const systems = clefs.map((clef, staff) => {
    const baseClef = clef === "bass" ? "bass" : "treble";
    const header = [
      buildStaff(`staff:${staff}`, x),
      glyphNode(
        `clef:${staff}`,
        clef === "alto" || clef === "tenor"
          ? "cClef"
          : clef === "percussion"
            ? "unpitchedPercussionClef1"
            : clef === "bass"
              ? "fClef"
              : "gClef",
        0.6,
        clef === "alto" || clef === "percussion"
          ? 2
          : clef === "tenor" || clef === "bass"
            ? 1
            : 3,
        "clef",
        sheetGlyphs,
      ),
    ];
    if (key.fifths) {
      const signature = buildKeySignature(
        `key:${staff}`,
        key,
        baseClef,
        sheetGlyphs,
      );
      signature.x = 3.8;
      if (clef === "alto" || clef === "tenor") {
        // C-clef signatures use their conventional octave placement.
        for (const accidental of signature.children ?? [])
          accidental.y =
            (((accidental.y + (clef === "alto" ? 0.5 : 1.5)) % 3.5) + 3.5) %
            3.5;
      }
      header.push(signature);
    }
    for (const [value, y] of [
      [score.numerator, 1],
      [score.denominator, 3],
    ])
      String(value)
        .split("")
        .forEach((digit, i) =>
          header.push(
            glyphNode(
              `meter:${staff}:${y}:${i}`,
              `timeSig${digit}`,
              4 + keyWidth + i * 1.1,
              y,
              "meter",
              sheetGlyphs,
            ),
          ),
        );
    return groupNode(`system:${staff}`, "system", [
      ...header,
      ...staves[staff],
    ]);
  });
  // Staff baselines depend on page settings, never the highest/lowest note in the current bar.
  systems.forEach((system, index) => {
    system.x = 3;
    system.y = 6 + index * 16;
  });
  const nodes: LayoutNode[] = [...systems];
  if (options.clef === "grand") {
    const top = systems[0].y,
      bottom = systems[1].y + 4;
    const brace = glyphNode(
      "grand-brace",
      "brace",
      1.7,
      (top + bottom) / 2,
      "brace",
      sheetGlyphs,
    );
    brace.originY = brace.bounds.y + brace.bounds.height / 2;
    brace.scaleY = (bottom - top) / brace.bounds.height;
    nodes.push(brace);
  }
  const page = groupNode("page", "page", nodes);
  if (pageSizing.mode === "adaptive") {
    const padding = 2;
    const bounds = page.bounds;
    page.scaleX = page.scaleY = stableScale;
    page.x = (padding - bounds.x) * stableScale;
    page.y = (padding - bounds.y) * stableScale;
    return {
      nodes: [page],
      width: (bounds.width + 2 * padding) * stableScale,
      height: (bounds.height + 2 * padding) * stableScale,
    };
  }
  const scale =
    pageSizing.mode === "shrink"
      ? Math.min(stableScale, pageSizing.width / (x + 6))
      : stableScale;
  page.scaleX = page.scaleY = scale;
  return { nodes: [page], width: pageSizing.width, height: pageSizing.height };
}
