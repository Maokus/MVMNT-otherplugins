import { describe, expect, it, vi } from "vitest";
vi.mock("@mvmnt-app/plugin-sdk/render", async () => ({
  ...(await import("../../../MVMNT/src/core/render/render-objects/bezier")),
  ...(await import("../../../MVMNT/src/core/render/render-objects/empty")),
  ...(await import("../../../MVMNT/src/core/render/render-objects/line")),
  ...(await import("../../../MVMNT/src/core/render/render-objects/rectangle")),
  ...(await import("../../../MVMNT/src/core/render/render-objects/text")),
}));
import { sheetMusic } from "../src/sheet-music";
import { adaptMidiNotes } from "../src/sheet-model";
import { staffNote } from "../src/sheet-layout";
import {
  measureNodes,
  type LayoutNode,
  type ScoreLayout,
} from "@mvmnt-app/engraving";
import type { RenderObject } from "@mvmnt-app/plugin-sdk/render";
import type { MidiNoteEvent } from "@mvmnt-app/plugin-sdk/timeline";
const defaults = Object.fromEntries(
  sheetMusic.schema.tabs.flatMap((t) =>
    t.groups.flatMap((g) => g.properties.map((p) => [p.key, p.default])),
  ),
);
const note = (pitch: number, start: number, end: number): MidiNoteEvent => ({
  note: pitch,
  startSeconds: start,
  endSeconds: end,
  durationSeconds: end - start,
  sourceId: `${pitch}:${start}`,
  trackId: "track",
  channel: 0,
});
const notes = [
  note(48, 0, 1),
  note(60, 0, 1),
  note(64, 1, 3),
  note(67, 2, 2.5),
  note(72, 3, 5),
];
const timeline = (input = notes) => ({
  selectNotes: vi.fn(() => ({ ok: true, value: input })),
  getMetadata: () => ({
    ok: true,
    value: { tempoBpm: 120, timeSignature: { numerator: 4, denominator: 4 } },
  }),
});
const resources = () =>
  sheetMusic.createResources!({} as never) as {
    renderer: never;
    layout?: ScoreLayout;
    key?: string;
  };
function render(
  seconds: number,
  overrides: Record<string, unknown> = {},
  context: unknown = {},
  r = resources(),
) {
  return sheetMusic.render({
    props: { ...defaults, shortestNote: "128", ...overrides },
    time: { seconds },
    context,
    resources: r,
  } as never);
}
const flatten = (nodes: readonly LayoutNode[]): LayoutNode[] =>
  nodes.flatMap((n) => [n, ...flatten(n.children ?? [])]);
const visibleInk = (objects: readonly RenderObject[], opacity = 1): number =>
  objects.reduce(
    (sum, o) =>
      sum +
      (opacity * o.opacity > 0
        ? ("commands" in o ? 1 : 0) +
          visibleInk(o.children, opacity * o.opacity)
        : 0),
    0,
  );

describe("sheet music", () => {
  it("registers six clefs and both major and minor keys", () => {
    expect(defaults).toMatchObject({
      bars: 1,
      transpose: 0,
      shortestNote: "16",
      clef: "treble",
      denseBars: "adaptive",
      scale: 1,
      showNoteOnPlay: false,
      color: "#000000FF",
      background: "#FFFFFFFF",
    });
    expect(defaults).not.toHaveProperty("tempo");
    for (const clef of [
      "treble",
      "bass",
      "grand",
      "alto",
      "tenor",
      "percussion",
    ]) {
      const r = resources();
      const objects = render(
        0,
        { clef, midiTrackId: "track" },
        { timeline: timeline() },
        r,
      );
      expect(objects[0]).toMatchObject({
        width: r.layout!.width,
        height: r.layout!.height,
        layoutParticipation: "include",
      });
      expect(
        flatten(r.layout!.nodes).filter((n) => n.role === "staff"),
      ).toHaveLength(clef === "grand" ? 2 : 1);
      expect(
        flatten(r.layout!.nodes)
          .filter((n) => n.role === "clef")
          .map((n) => n.glyph),
      ).toEqual(
        clef === "grand"
          ? ["gClef", "fClef"]
          : [
              clef === "bass"
                ? "fClef"
                : clef === "alto" || clef === "tenor"
                  ? "cClef"
                  : clef === "percussion"
                    ? "unpitchedPercussionClef1"
                    : "gClef",
            ],
      );
    }
  });
  it("shows Scale for adaptive sizing and page dimensions for fixed modes", () => {
    const properties = sheetMusic.schema.tabs.flatMap((tab) =>
      tab.groups.flatMap((group) => group.properties),
    );
    const property = (key: string) => properties.find((prop) => prop.key === key);
    expect(property("denseBars")).toMatchObject({ label: "Sizing mode" });
    expect(property("scale")?.visibleWhen).toEqual([
      { key: "denseBars", equals: "adaptive" },
    ]);
    for (const key of ["width", "height", "staffSize"]) {
      expect(property(key)?.visibleWhen).toEqual([
        { key: "denseBars", notEquals: "adaptive" },
      ]);
    }
  });
  it("fits the current notation in both dimensions and scales the page and ink together", () => {
    const input = [
      note(71, 0, 1),
      ...Array.from({ length: 32 }, (_, i) =>
        note(i % 2 ? 100 : 35, 2 + i / 16, 2 + (i + 1) / 16),
      ),
    ];
    const context = { timeline: timeline(input) };
    const settings = { midiTrackId: "track", width: 200, height: 100 };
    const r = resources();
    render(0, settings, context, r);
    const sparse = r.layout!;
    const objects = render(2, settings, context, r);
    const dense = r.layout!;
    expect(dense.width).toBeGreaterThan(sparse.width);
    expect(dense.height).toBeGreaterThan(sparse.height);
    expect(objects[0]).toMatchObject({ width: dense.width, height: dense.height });
    const bounds = measureNodes(dense.nodes);
    expect(bounds.x).toBeGreaterThan(0);
    expect(bounds.y).toBeGreaterThan(0);
    expect(bounds.x + bounds.width).toBeLessThan(dense.width);
    expect(bounds.y + bounds.height).toBeLessThan(dense.height);
    expect(
      flatten(dense.nodes)
        .filter((node) => node.role === "chord")
        .every((node) => node.scaleX === 1),
    ).toBe(true);

    render(2, { ...settings, scale: 2 }, context, r);
    expect(r.layout!.width).toBeCloseTo(dense.width * 2);
    expect(r.layout!.height).toBeCloseTo(dense.height * 2);
    expect(r.layout!.nodes[0].scaleX).toBe(dense.nodes[0].scaleX! * 2);
  });
  it("transposes written pitches before the grand-staff split and preserves MIDI onset", () => {
    const r = resources();
    const input = [note(59, 0.123, 0.25)];
    const api = timeline(input);
    const settings = { midiTrackId: "track", clef: "grand" };
    const heads = (staff: number) =>
      flatten(r.layout!.nodes[0].children![staff].children!)
        .filter((node) => node.note)
        .map((node) => node.note);

    render(0, settings, { timeline: api }, r);
    expect(heads(0)).toEqual([]);
    expect(heads(1)).toMatchObject([{ pitch: { midi: 59 } }]);

    render(0, { ...settings, transpose: 2 }, { timeline: api }, r);
    expect(heads(0)).toMatchObject([
      { pitch: { midi: 61 }, startSeconds: 0.123, endSeconds: 0.25 },
    ]);
    expect(heads(1)).toEqual([]);
    expect(input[0].note).toBe(59);

    render(0, { ...settings, transpose: -12 }, { timeline: api }, r);
    expect(heads(1)).toMatchObject([{ pitch: { midi: 47 } }]);
  });
  it("clears previously displayed notes when the MIDI track is deselected", () => {
    const r = resources();
    const api = timeline();
    const context = { timeline: api };
    render(0, { midiTrackId: "track" }, context, r);
    expect(flatten(r.layout!.nodes).some((node) => node.note)).toBe(true);

    render(0, {}, context, r);
    const nodes = flatten(r.layout!.nodes);
    expect(api.selectNotes).toHaveBeenCalledTimes(1);
    expect(nodes.some((node) => node.note)).toBe(false);
    expect(nodes.some((node) => node.role === "staff")).toBe(true);
  });
  it("advances in groups of the requested size and restores the page on backward seeks", () => {
    const api = timeline();
    const context = { timeline: api };
    const r = resources();
    const settings = { midiTrackId: "track", bars: 3 };
    const barlines = () =>
      flatten(r.layout!.nodes)
        .filter((n) => n.role === "barline")
        .map((n) => n.id);
    render(0, settings, context, r);
    const firstPage = r.layout;
    expect(barlines()).toEqual(["bar:0", "bar:1", "bar:2"]);
    for (const time of [2, 4, 5.99]) {
      render(time, settings, context, r);
      expect(r.layout).toBe(firstPage);
    }
    expect(api.selectNotes).toHaveBeenLastCalledWith({
      trackIds: ["track"],
      startSeconds: 0,
      endSeconds: 6.0078125,
    });
    render(6, settings, context, r);
    expect(barlines()).toEqual(["bar:3", "bar:4", "bar:5"]);
    expect(api.selectNotes).toHaveBeenLastCalledWith({
      trackIds: ["track"],
      startSeconds: 5.9921875,
      endSeconds: 12.0078125,
    });
    render(4.5, settings, context, r);
    expect(barlines()).toEqual(["bar:0", "bar:1", "bar:2"]);
  });
  it("reveals notes at exact MIDI onset, retains completed notes, and leaves the full layout fixed", () => {
    const context = { timeline: timeline([note(60, 1.037, 1.5)]) },
      r = resources();
    const settings = { midiTrackId: "track", bars: 2, showNoteOnPlay: true };
    const before = render(1.036, settings, context, r),
      layout = r.layout;
    const onset = render(1.037, settings, context, r);
    const after = render(2.1, settings, context, r);
    expect(visibleInk(before)).toBeLessThan(visibleInk(onset));
    expect(visibleInk(after)).toBe(visibleInk(onset));
    expect(r.layout).toBe(layout);
    expect(
      visibleInk(
        render(1.036, { ...settings, showNoteOnPlay: false }, context, r),
      ),
    ).toBe(visibleInk(onset));
    expect(render(1.036, settings, context, r)).toEqual(before);
  });
  it("uses host beat conversion and meter to find the current page", () => {
    const api = timeline();
    api.getMetadata = () => ({
      ok: true,
      value: { tempoBpm: 120, timeSignature: { numerator: 3, denominator: 4 } },
    });
    const timing = {
      secondsToBeats: (s: number) => ({
        ok: true,
        value: s < 2 ? s * 2 : 4 + (s - 2),
      }),
      beatsToSeconds: (b: number) => ({
        ok: true,
        value: b < 4 ? b / 2 : 2 + b - 4,
      }),
    };
    const settings = { midiTrackId: "track", bars: 2 };
    render(3.99, settings, { timeline: api, timing });
    expect(api.selectNotes).toHaveBeenLastCalledWith({
      trackIds: ["track"],
      startSeconds: 0,
      endSeconds: 4.015625,
    });
    render(4, settings, { timeline: api, timing });
    expect(api.selectNotes).toHaveBeenLastCalledWith({
      trackIds: ["track"],
      startSeconds: 3.984375,
      endSeconds: 10.015625,
    });
  });
  it("uses 120 BPM when timeline tempo and beat conversion are unavailable", () => {
    const api = { ...timeline(), getMetadata: () => ({ ok: false }) };
    render(2, { midiTrackId: "track", tempo: 60 }, { timeline: api });
    expect(api.selectNotes).toHaveBeenCalledWith({
      trackIds: ["track"],
      startSeconds: 1.9921875,
      endSeconds: 4.0078125,
    });
  });
  it("aligns grand-staff onsets and barlines and spells key signatures", () => {
    const r = resources();
    render(
      0,
      { midiTrackId: "track", clef: "grand", key: "major:2" },
      { timeline: timeline() },
      r,
    );
    const systems = r.layout!.nodes[0].children!.filter(
      (n) => n.role === "system",
    );
    const chords = systems.map((s) =>
      s.children!.filter((n) => n.role === "chord" || n.timing?.length),
    );
    expect(chords[0].length).toBeGreaterThan(0);
    const simultaneous = systems.map(
      (s) =>
        s.children!.find((n) => n.role === "chord" && n.metadata?.beat === 0)!
          .x,
    );
    expect(simultaneous[0]).toBe(simultaneous[1]);
    expect(
      systems[1].children!.some(
        (n) => n.role === "rest-group" && n.opacity !== 0,
      ),
    ).toBe(true);
    const positions = systems.map((s) =>
      s.children!.filter((n) => n.role === "barline").map((n) => n.x),
    );
    expect(positions[0]).toEqual(positions[1]);
    expect(
      flatten(r.layout!.nodes).filter(
        (n) => n.role === "key-signature" && n.glyph,
      ),
    ).toHaveLength(4);
  });
  it("places middle C on the correct C-clef line", () => {
    const n = { pitch: { midi: 60, step: 0, octave: 4, accidental: 0 } };
    expect(staffNote(n as never, "alto").pitch).toMatchObject({
      octave: 4,
      step: 6,
    });
    expect(staffNote(n as never, "tenor").pitch).toMatchObject({
      octave: 5,
      step: 1,
    });
  });
  it("preserves written pitches below MIDI 12 in pitched clefs", () => {
    const n = { pitch: { midi: 2, step: 1, octave: -1, accidental: 0 } };
    expect(staffNote(n as never, "bass").pitch).toEqual(n.pitch);
  });
  it("preserves ties across a bar-window boundary and suppresses pitched signatures for percussion", () => {
    const r = resources();
    render(
      4,
      { midiTrackId: "track", bars: 2 },
      { timeline: timeline([note(60, 1, 5)]) },
      r,
    );
    expect(flatten(r.layout!.nodes).some((n) => n.role === "tie")).toBe(true);
    expect(
      flatten(r.layout!.nodes)
        .filter((n) => n.note)
        .every((n) => n.note!.startSeconds === 1),
    ).toBe(true);
    render(0, { clef: "percussion", key: "minor:-5" }, {}, r);
    expect(
      flatten(r.layout!.nodes).some((n) => n.role === "key-signature"),
    ).toBe(false);
  });
  it("keeps staff positions, scale, and equal bar widths steady across sparse and dense windows", () => {
    const input = [
      note(60, 0, 1),
      ...Array.from({ length: 128 }, (_, i) =>
        note(48 + (i % 24), 2 + i / 64, 2 + (i + 1) / 64),
      ),
    ];
    const r = resources(),
      context = { timeline: timeline(input) };
    const settings = { midiTrackId: "track", denseBars: "compress" };
    const compressed = render(0, settings, context, r);
    expect(compressed[0]).toMatchObject({ width: 1200, height: 400 });
    const firstPage = r.layout!.nodes[0],
      firstSystem = firstPage.children![0];
    const firstBar = firstSystem.children!.find((n) => n.role === "barline")!;
    render(2, settings, context, r);
    const secondPage = r.layout!.nodes[0],
      secondSystem = secondPage.children![0];
    expect(secondPage.scaleX).toBe(firstPage.scaleX);
    expect(secondSystem.y).toBe(firstSystem.y);
    expect(secondSystem.children!.find((n) => n.role === "barline")!.x).toBe(
      firstBar.x,
    );
    expect(
      secondSystem.children!.filter((n) => n.role === "chord"),
    ).toHaveLength(128);
    expect(
      secondSystem
        .children!.filter((n) => n.role === "chord")
        .every((n) => n.scaleY === 1),
    ).toBe(true);
    expect(
      secondSystem.children!.some((n) => n.role === "chord" && n.scaleX! < 1),
    ).toBe(true);
  });
  it("offers proportional widths, whole-score shrinking, and natural-size overflow", () => {
    const input = [
      note(60, 0, 1),
      ...Array.from({ length: 128 }, (_, i) =>
        note(60 + (i % 8), 2 + i / 64, 2 + (i + 1) / 64),
      ),
    ];
    const r = resources(),
      context = { timeline: timeline(input) };
    const settings = { midiTrackId: "track", bars: 2, denseBars: "compress" };
    render(0, { ...settings, barSizing: "proportional" }, context, r);
    const system = r.layout!.nodes[0].children![0];
    const bars = system.children!.filter((n) => n.role === "barline");
    expect(bars[1].x - bars[0].x).toBeGreaterThan(bars[0].x - 8);
    const overflow = render(0, { ...settings, denseBars: "overflow" }, context, r);
    expect(overflow[0]).toMatchObject({ width: 1200, height: 400 });
    const normalScale = r.layout!.nodes[0].scaleX!;
    const last = flatten(r.layout!.nodes)
      .filter((n) => n.role === "barline")
      .slice(-1)[0]!;
    expect(last.x * normalScale).toBeGreaterThan(1200);
    const shrink = render(0, { ...settings, denseBars: "shrink" }, context, r);
    expect(shrink[0]).toMatchObject({ width: 1200, height: 400 });
    expect(r.layout!.nodes[0].scaleX).toBeLessThan(normalScale);
    const shrinkLast = flatten(r.layout!.nodes)
      .filter((n) => n.role === "barline")
      .slice(-1)[0]!;
    expect(shrinkLast.x * r.layout!.nodes[0].scaleX!).toBeLessThan(1200);
  });
  it("supports manual 6/8 instead of the timeline meter", () => {
    const r = resources();
    render(
      1.5,
      {
        midiTrackId: "track",
        useTimelineMeter: false,
        numerator: 6,
        denominator: "8",
      },
      { timeline: timeline() },
      r,
    );
    expect(flatten(r.layout!.nodes).find((n) => n.role === "barline")!.id).toBe(
      "bar:1",
    );
  });
  it("keeps 32nd, 64th and 128th onsets separate and engraves all beam levels", () => {
    for (const denominator of [32, 64, 128]) {
      const duration = 2 / denominator;
      const input = Array.from({ length: 4 }, (_, i) =>
        note(60 + i, i * duration, (i + 1) * duration),
      );
      const score = adaptMidiNotes(input, {
        tempo: 120,
        numerator: 4,
        denominator: 4,
        measureCount: 1,
      });
      const events = score.measures[0].events.filter((e) => e.notes.length);
      expect(events.map((e) => e.beat)).toEqual(
        [0, 1, 2, 3].map((i) => (i * 4) / denominator),
      );
      expect(events.every((e) => e.duration.denominator === denominator)).toBe(
        true,
      );
      const r = resources();
      render(0, { midiTrackId: "track" }, { timeline: timeline(input) }, r);
      const beams = flatten(r.layout!.nodes).filter((n) => n.role === "beam");
      expect(beams).toHaveLength(3 * (Math.log2(denominator) - 2));
    }
  });
  it("keeps widely voiced chords attached to their stems, including when a beam changes the stem direction", () => {
    const isolated = [60, 83, 84].map((pitch) => note(pitch, 0, 0.5));
    const beamed = [
      ...[48, 59, 60].map((pitch) => note(pitch, 0, 0.125)),
      note(84, 0.125, 0.25),
      note(86, 0.25, 0.375),
      note(84, 0.375, 0.5),
    ];
    for (const input of [isolated, beamed]) {
      const r = resources();
      render(
        0,
        { midiTrackId: "track", denseBars: "compress", width: 2400 },
        { timeline: timeline(input) },
        r,
      );
      const nodes = flatten(r.layout!.nodes);
      const chord = nodes.find((node) => node.role === "chord")!;
      expect(chord.metadata?.stemUp).toBe(false);
      expect(nodes.some((node) => node.role === "beam")).toBe(input === beamed);
      const stem = chord.children!.find((node) => node.role === "stem")!;
      const heads = chord.children!.filter((node) => node.note);
      expect(heads).toHaveLength(3);
      for (const head of heads) {
        const glyph = head.children!.find((node) => node.role === "notehead")!;
        const left = head.x + glyph.x + glyph.bounds.x;
        const right = left + glyph.bounds.width;
        expect(stem.x + stem.line!.width / 2).toBeGreaterThan(left);
        expect(stem.x - stem.line!.width / 2).toBeLessThan(right);
      }
      expect(stem.y).toBeCloseTo(
        heads[2].y + heads[2].children![0].anchors.stemDownNW.y,
      );
      expect(stem.y + stem.line!.y).toBeGreaterThan(heads[0].y);
    }
  });
  it("uses fast rest and flag glyphs and supports a coarser notation grid", () => {
    const r = resources();
    render(
      0,
      { midiTrackId: "track" },
      { timeline: timeline([note(60, 1 / 64, 2 / 64)]) },
      r,
    );
    const nodes = flatten(r.layout!.nodes);
    expect(nodes.some((n) => n.glyph === "rest128th")).toBe(true);
    expect(nodes.some((n) => n.glyph === "flag128thUp")).toBe(true);
    const score = adaptMidiNotes([note(60, 0, 1 / 64)], {
      tempo: 120,
      numerator: 4,
      denominator: 4,
      measureCount: 1,
      shortestNote: 16,
    });
    expect(
      score.measures[0].events.find((e) => e.notes.length)!.duration
        .denominator,
    ).toBe(16);
  });
  it("refreshes for MIDI edits and keeps unavailable tracks empty", () => {
    const r = resources(),
      input = [note(60, 0, 1)],
      api = timeline(input);
    render(0, { midiTrackId: "track" }, { timeline: api }, r);
    const first = r.layout;
    input[0] = { ...input[0], note: 67 };
    render(0, { midiTrackId: "track" }, { timeline: api }, r);
    expect(r.layout).not.toBe(first);
    render(0, { midiTrackId: "missing" }, {}, r);
    expect(flatten(r.layout!.nodes).filter((n) => n.note)).toHaveLength(0);
  });
});

it("renders a preview of all six clefs", async () => {
  const { createCanvas } = await import("@napi-rs/canvas");
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const canvas = createCanvas(1200, 6 * 300),
    ctx = canvas.getContext("2d");
  ["treble", "bass", "grand", "alto", "tenor", "percussion"].forEach(
    (clef, index) => {
      ctx.save();
      ctx.translate(0, index * 300);
      for (const object of render(
        0,
        {
          clef,
          denseBars: "compress",
          height: 300,
          bars: 3,
          midiTrackId: "track",
          key: "major:-2",
        },
        { timeline: timeline() },
      ))
        (
          object as unknown as {
            render(ctx: unknown, config: unknown, time: number): void;
          }
        ).render(ctx, {}, 0);
      ctx.fillStyle = "#000";
      ctx.font = "14px sans-serif";
      ctx.fillText(clef, 1050, 25);
      ctx.restore();
    },
  );
  mkdirSync(".build/previews", { recursive: true });
  writeFileSync(
    ".build/previews/sheet-music.png",
    canvas.toBuffer("image/png"),
  );
});

it("renders fast notation and the three dense-bar fitting choices", async () => {
  const { createCanvas } = await import("@napi-rs/canvas");
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const canvas = createCanvas(1200, 1000),
    ctx = canvas.getContext("2d");
  const input = [
    ...Array.from({ length: 16 }, (_, i) =>
      note(60 + (i % 8), i / 64, (i + 1) / 64),
    ),
    note(64, 0.515625, 0.53125),
    ...Array.from({ length: 8 }, (_, i) =>
      note(60 + (i % 8), 0.75 + i / 32, 0.75 + (i + 1) / 32),
    ),
    ...Array.from({ length: 8 }, (_, i) =>
      note(60 + (i % 8), 1 + i / 16, 1 + (i + 1) / 16),
    ),
    note(72, 1.75, 2),
  ];
  ["compress", "shrink", "overflow"].forEach((denseBars, index) => {
    ctx.save();
    ctx.translate(0, index * 330);
    for (const object of render(
      0,
      { midiTrackId: "track", width: 900, height: 300, denseBars },
      { timeline: timeline(input) },
    ))
      (
        object as unknown as {
          render(ctx: unknown, config: unknown, time: number): void;
        }
      ).render(ctx, {}, 0);
    ctx.fillStyle = "#000";
    ctx.font = "14px sans-serif";
    ctx.fillText(denseBars, 24, 25);
    ctx.strokeStyle = "#D1D5DB";
    ctx.strokeRect(0, 0, 900, 300);
    ctx.restore();
  });
  mkdirSync(".build/previews", { recursive: true });
  writeFileSync(
    ".build/previews/fast-sheet-music.png",
    canvas.toBuffer("image/png"),
  );
});
