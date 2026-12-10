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
import type { LayoutNode, ScoreLayout } from "@mvmnt-app/engraving";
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
      shortestNote: "16",
      clef: "treble",
      showNoteOnPlay: false,
      color: "#000000FF",
      background: "#FFFFFFFF",
    });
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
        width: 1200,
        height: 400,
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
  it("shows the current bar plus the requested following bars, advancing at a boundary and seeking backwards", () => {
    const api = timeline(),
      r = resources();
    const settings = { midiTrackId: "track", bars: 3 };
    render(1.99, settings, { timeline: api }, r);
    expect(api.selectNotes).toHaveBeenLastCalledWith({
      trackIds: ["track"],
      startSeconds: 0,
      endSeconds: 6.0078125,
    });
    expect(
      flatten(r.layout!.nodes)
        .filter((n) => n.role === "barline")
        .map((n) => n.id),
    ).toEqual(["bar:0", "bar:1", "bar:2"]);
    render(2, settings, { timeline: api }, r);
    expect(
      flatten(r.layout!.nodes)
        .filter((n) => n.role === "barline")
        .map((n) => n.id),
    ).toEqual(["bar:1", "bar:2", "bar:3"]);
    render(0, settings, { timeline: api }, r);
    expect(flatten(r.layout!.nodes).some((n) => n.id === "bar:0")).toBe(true);
  });
  it("reveals notes at exact MIDI onset, retains completed notes, and leaves the full layout fixed", () => {
    const context = { timeline: timeline([note(60, 1.037, 1.5)]) },
      r = resources();
    const settings = { midiTrackId: "track", showNoteOnPlay: true };
    const before = render(1.036, settings, context, r),
      layout = r.layout;
    const onset = render(1.037, settings, context, r);
    const after = render(1.9, settings, context, r);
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
  it("uses host beat conversion and meter to find the current bar", () => {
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
    render(4, { midiTrackId: "track", bars: 2 }, { timeline: api, timing });
    expect(api.selectNotes).toHaveBeenCalledWith({
      trackIds: ["track"],
      startSeconds: 3.984375,
      endSeconds: 10.015625,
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
      2,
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
    render(0, { midiTrackId: "track" }, context, r);
    const firstPage = r.layout!.nodes[0],
      firstSystem = firstPage.children![0];
    const firstBar = firstSystem.children!.find((n) => n.role === "barline")!;
    render(2, { midiTrackId: "track" }, context, r);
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
    const settings = { midiTrackId: "track", bars: 2 };
    render(0, { ...settings, barSizing: "proportional" }, context, r);
    const system = r.layout!.nodes[0].children![0];
    const bars = system.children!.filter((n) => n.role === "barline");
    expect(bars[1].x - bars[0].x).toBeGreaterThan(bars[0].x - 8);
    render(0, { ...settings, denseBars: "overflow" }, context, r);
    const normalScale = r.layout!.nodes[0].scaleX!;
    const last = flatten(r.layout!.nodes)
      .filter((n) => n.role === "barline")
      .slice(-1)[0]!;
    expect(last.x * normalScale).toBeGreaterThan(1200);
    render(0, { ...settings, denseBars: "shrink" }, context, r);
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
        { clef, height: 300, bars: 3, midiTrackId: "track", key: "major:-2" },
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
