import { describe, expect, it, vi } from "vitest";
vi.mock("@mvmnt-app/plugin-sdk/render", async () => ({
  ...(await import("../../../MVMNT/src/core/render/render-objects/bezier")),
  ...(await import("../../../MVMNT/src/core/render/render-objects/empty")),
  ...(await import("../../../MVMNT/src/core/render/render-objects/line")),
  ...(await import("../../../MVMNT/src/core/render/render-objects/rectangle")),
  ...(await import("../../../MVMNT/src/core/render/render-objects/text")),
}));
import { tadpoles } from "../src/tadpoles";
import { buildChord, spellPitch } from "@mvmnt-app/engraving";
import type { MidiNoteEvent } from "@mvmnt-app/plugin-sdk/timeline";
import type { RenderObject } from "@mvmnt-app/plugin-sdk/render";
const defaults = Object.fromEntries(
  tadpoles.schema.tabs.flatMap((tab) =>
    tab.groups.flatMap((group) =>
      group.properties.map((p) => [p.key, p.default]),
    ),
  ),
);
const create = () =>
  tadpoles.createResources!({} as never) as Awaited<
    ReturnType<NonNullable<typeof tadpoles.createResources>>
  >;
const note: MidiNoteEvent = {
  trackId: "track",
  sourceId: "n",
  note: 60,
  channel: 0,
  startSeconds: 10.037,
  endSeconds: 14,
  durationSeconds: 3.963,
};
function render(
  t: number,
  overrides: Record<string, unknown> = {},
  context: unknown = {},
  resources = create(),
) {
  return tadpoles.render({
    props: { ...defaults, showGuides: false, ...overrides },
    time: { seconds: t, beats: null, ticks: null, frame: null },
    context,
    resources,
  } as never);
}
const timeline = (notes: readonly MidiNoteEvent[] = [note]) => ({
  selectNotes: vi.fn().mockReturnValue({ ok: true, value: notes }),
  getMetadata: vi
    .fn()
    .mockReturnValue({
      ok: true,
      value: { tempoBpm: 120, durationSeconds: 200 },
    }),
});
const moving = (objects: readonly RenderObject[]) =>
  objects.filter((o) => o.children.length > 0);

describe("engraved moving notes", () => {
  it("places the notehead centre on the playhead exactly at onset, with a fixed layout rectangle", () => {
    const objects = render(
      note.startSeconds,
      { midiTrackId: "track" },
      { timeline: timeline() },
    );
    expect(
      objects.filter((o) => o.layoutParticipation === "include"),
    ).toHaveLength(1);
    expect(objects[0]).toMatchObject({ width: 1000, height: 480 });
    const glyph = moving(objects)[0];
    expect(glyph.x).toBe(500);
    expect(glyph.originX).toBeGreaterThan(0);
    expect(glyph.rotation).not.toBe(0);
    expect(
      objects.slice(1).every((o) => o.layoutParticipation === "exclude"),
    ).toBe(true);
  });
  it("queries overlapping notes so long held notes remain visible", () => {
    const api = timeline([
      { ...note, startSeconds: 0, endSeconds: 100, durationSeconds: 100 },
    ]);
    const objects = render(90, { midiTrackId: "track" }, { timeline: api });
    expect(api.selectNotes).toHaveBeenCalledWith({
      trackIds: ["track"],
      startSeconds: 89.65,
      endSeconds: expect.closeTo(90.9),
    });
    expect(moving(objects)[0]).toMatchObject({ x: 160, opacity: 1 });
  });
  it("combines entrance opacity with note movement and queries the overlapping window", () => {
    const api = timeline();
    const t = note.startSeconds - 0.7;
    const glyph = moving(
      render(
        t,
        { midiTrackId: "track", entryDistance: 0, entryRotation: 0 },
        { timeline: api },
      ),
    )[0];
    expect(glyph.opacity).toBeGreaterThan(0);
    expect(glyph.opacity).toBeLessThan(1);
    expect(glyph.x).toBeLessThan(840);
    expect(api.selectNotes).toHaveBeenCalledWith(
      expect.objectContaining({ endSeconds: expect.closeTo(t + 0.9) }),
    );
    render(t, { midiTrackId: "track", reveal: 2 }, { timeline: api });
    expect(api.selectNotes).toHaveBeenLastCalledWith(
      expect.objectContaining({ endSeconds: expect.closeTo(t + 2) }),
    );
  });
  it("lets the onset-to-left control change a fading short note's position", () => {
    const short = {
      ...note,
      endSeconds: note.startSeconds + 0.1,
      durationSeconds: 0.1,
    };
    const context = { timeline: timeline([short]) };
    const t = note.startSeconds + 0.3;
    const settings = { midiTrackId: "track", release: 2 };
    const fast = moving(render(t, { ...settings, settle: 0.6 }, context))[0];
    const slow = moving(render(t, { ...settings, settle: 2 }, context))[0];
    expect(slow.x).toBeGreaterThan(fast.x);
    expect(slow.x).toBeGreaterThan(160);
    expect(slow.opacity).toBeGreaterThan(0);
    expect(slow.opacity).toBeLessThan(1);
    expect(slow.opacity).toBeCloseTo(fast.opacity);
  });
  it("applies initial and final rotation randomness independently without flicker or timing changes", () => {
    const api = timeline([note, { ...note, sourceId: "other", note: 64 }]);
    const context = { timeline: api };
    const initialTime = note.startSeconds - 0.7;
    const base = { midiTrackId: "track" };
    const initial = moving(
      render(initialTime, { ...base, entryRotationRandomness: 90 }, context),
    );
    expect(initial[0].rotation).not.toBe(initial[1].rotation);
    const baselineInitial = moving(render(initialTime, base, context));
    expect(initial[0].rotation).not.toBe(baselineInitial[0].rotation);
    expect(
      moving(
        render(initialTime, { ...base, exitRotationRandomness: 90 }, context),
      ),
    ).toEqual(baselineInitial);
    const finalTime = note.endSeconds + 0.15;
    const final = moving(
      render(finalTime, { ...base, exitRotationRandomness: 90 }, context),
    );
    expect(final[0].rotation).not.toBe(final[1].rotation);
    expect(
      moving(
        render(finalTime, { ...base, entryRotationRandomness: 90 }, context),
      ),
    ).toEqual(moving(render(finalTime, base, context)));
    render(100, base, context);
    api.selectNotes.mockReturnValue({
      ok: true,
      value: [{ ...note, sourceId: "other", note: 64 }, note],
    });
    expect(
      moving(
        render(initialTime, { ...base, entryRotationRandomness: 90 }, context),
      ),
    ).toEqual(initial);
    expect(
      moving(
        render(
          note.startSeconds,
          {
            ...base,
            entryRotationRandomness: 180,
            exitRotationRandomness: 180,
          },
          context,
        ),
      ).every((glyph) => glyph.x === 500),
    ).toBe(true);
  });
  it("scales the full note from velocity while keeping its notehead on the playhead", () => {
    const notes = [0, 127].map((velocity, i) => ({
      ...note,
      sourceId: String(i),
      note: 60 + i * 4,
      velocity,
    }));
    const context = { timeline: timeline(notes) };
    const glyphs = moving(
      render(
        note.startSeconds,
        { midiTrackId: "track", velocitySize: 1 },
        context,
      ),
    );
    expect(glyphs.map((glyph) => glyph.scaleX)).toEqual([9, 27]);
    expect(glyphs.every((glyph) => glyph.x === 500)).toBe(true);
    const uniform = moving(
      render(
        note.startSeconds,
        { midiTrackId: "track", velocitySize: 0 },
        context,
      ),
    );
    expect(uniform.map((glyph) => glyph.scaleX)).toEqual([18, 18]);
    expect(
      moving(
        render(
          note.startSeconds,
          { midiTrackId: "track", velocitySize: 1 },
          { timeline: timeline() },
        ),
      )[0].scaleX,
    ).toBe(18);
  });
  it("queries and renders the right-side pause without moving the onset", () => {
    const api = timeline();
    const settings = {
      midiTrackId: "track",
      restOnRight: true,
      rightRestDuration: 0.25,
    };
    const t = note.startSeconds - 1;
    const glyph = moving(render(t, settings, { timeline: api }))[0];
    expect(glyph).toMatchObject({
      x: 840,
      rotation: expect.closeTo(0),
      opacity: 1,
    });
    expect(api.selectNotes).toHaveBeenCalledWith(
      expect.objectContaining({ endSeconds: expect.closeTo(t + 1.6) }),
    );
    expect(
      moving(render(note.startSeconds, settings, { timeline: api }))[0].x,
    ).toBe(500);
  });
  it("detects the complete track range and keeps it stable across seeks and track edits", () => {
    const notes = [
      { ...note, note: 20, startSeconds: 0, endSeconds: 1 },
      note,
      { ...note, note: 60, startSeconds: 30, endSeconds: 31 },
      { ...note, note: 110, startSeconds: 100, endSeconds: 101 },
    ];
    const api = timeline(notes);
    api.selectNotes.mockImplementation(({ startSeconds, endSeconds }) => ({
      ok: true,
      value: notes.filter(
        (note) =>
          note.startSeconds < endSeconds && note.endSeconds > startSeconds,
      ),
    }));
    const context = { timeline: api };
    const settings = { midiTrackId: "track", autoRange: true };
    const first = moving(render(note.startSeconds, settings, context))[0];
    expect(api.selectNotes).toHaveBeenCalledWith({
      trackIds: ["track"],
      startSeconds: 0,
      endSeconds: 200,
    });
    expect(first.y).toBeCloseTo(54 + ((110 - 60) / 90) * (480 - 108));
    expect(moving(render(30, settings, context))[0].y).toBe(first.y);
    notes[3] = { ...notes[3], note: 100 };
    expect(moving(render(note.startSeconds, settings, context))[0].y).not.toBe(
      first.y,
    );
    expect(moving(render(100, settings, context))).toHaveLength(1);
    expect(
      moving(render(100, { ...settings, autoRange: false }, context)),
    ).toHaveLength(0);
    api.selectNotes.mockReturnValue({ ok: true, value: [] });
    expect(moving(render(note.startSeconds, settings, context))).toHaveLength(
      0,
    );
  });
  it("handles a single detected pitch, missing metadata and demo auto range", () => {
    const settings = { midiTrackId: "track", autoRange: true };
    const api = timeline();
    expect(
      moving(render(note.startSeconds, settings, { timeline: api }))[0].y,
    ).toBe(240);
    api.getMetadata.mockReturnValue({ ok: false } as never);
    expect(
      moving(render(note.startSeconds, settings, { timeline: api }))[0].y,
    ).toBe(240);
    expect(api.selectNotes).toHaveBeenLastCalledWith({
      trackIds: ["track"],
      startSeconds: 0,
      endSeconds: Number.MAX_SAFE_INTEGER,
    });
    const demo = moving(render(2, { autoRange: true }));
    expect(demo).toHaveLength(3);
    expect(demo[0].y).toBeGreaterThan(demo[1].y);
  });
  it("hides only the playhead when toggled, preserving note timing", () => {
    const context = { timeline: timeline() };
    const a = render(note.startSeconds, { midiTrackId: "track" }, context);
    const b = render(
      note.startSeconds,
      { midiTrackId: "track", showPlayhead: false },
      context,
    );
    expect(a.length).toBe(b.length + 1);
    expect(moving(a)).toEqual(moving(b));
  });
  it("retains stable rendering through backward seeks and MIDI edits", () => {
    const resources = create();
    const api = timeline();
    const first = render(
      10.037,
      { midiTrackId: "track" },
      { timeline: api },
      resources,
    );
    render(14.2, { midiTrackId: "track" }, { timeline: api }, resources);
    expect(
      render(10.037, { midiTrackId: "track" }, { timeline: api }, resources),
    ).toEqual(first);
    api.selectNotes.mockReturnValue({ ok: true, value: [] });
    expect(
      moving(
        render(10.037, { midiTrackId: "track" }, { timeline: api }, resources),
      ),
    ).toHaveLength(0);
    expect(resources.nodes.size).toBe(0);
    tadpoles.disposeResources!(resources, {} as never);
  });
  it("leaves an unavailable track empty without substituting demo notes or a caption", () => {
    const objects = render(2, { midiTrackId: "track" });
    expect(objects).toHaveLength(2);
    expect(moving(objects)).toHaveLength(0);
  });
  it("supports an empty track, malformed notes, reversed ranges and a single-pitch range", () => {
    expect(
      moving(
        render(
          10,
          { midiTrackId: "track" },
          { timeline: timeline([{ ...note, note: NaN }]) },
        ),
      ),
    ).toHaveLength(0);
    const context = { timeline: timeline() };
    const a = moving(
      render(
        10.037,
        { midiTrackId: "track", minNote: 84, maxNote: 48 },
        context,
      ),
    );
    const b = moving(
      render(
        10.037,
        { midiTrackId: "track", minNote: 60, maxNote: 60 },
        context,
      ),
    );
    expect(a).toHaveLength(1);
    expect(b[0].y).toBe(240);
  });
  it("uses the host tempo map for engraving while preserving performance onset", () => {
    const secondsToBeats = vi.fn((s: number) => ({
      ok: true,
      value: s * 0.05,
    }));
    const objects = render(
      10.037,
      { midiTrackId: "track" },
      { timeline: timeline(), timing: { secondsToBeats } },
    );
    expect(secondsToBeats).toHaveBeenCalledWith(note.startSeconds);
    expect(secondsToBeats).toHaveBeenCalledWith(note.endSeconds);
    expect(moving(objects)[0].x).toBe(500);
    const expected = buildChord(
      {
        id: "x",
        beat: 0,
        duration: { beats: 0.25, denominator: 16, dotted: false },
        notes: [
          {
            id: "n",
            sourceId: "n",
            pitch: spellPitch(60),
            startSeconds: 10.037,
            endSeconds: 14,
            tieIn: false,
            tieOut: false,
          },
        ],
      },
      "treble",
    );
    expect(moving(objects)[0].children[0].children.length).toBe(
      expected.children!.length,
    );
  });
  it("renders the demo across a loop boundary and removes released notes", () => {
    expect(moving(render(2)).length).toBeGreaterThanOrEqual(3);
    const first = moving(render(2));
    const repeated = moving(render(14));
    expect(repeated).toHaveLength(first.length);
    repeated.forEach((object, i) => {
      expect(object.x).toBeCloseTo(first[i].x);
      expect(object.y).toBeCloseTo(first[i].y);
      expect(object.opacity).toBeCloseTo(first[i].opacity);
      expect(object.rotation).toBeCloseTo(first[i].rotation);
    });
    expect(moving(render(50, { loopDemo: false }))).toHaveLength(0);
  });
  it("renders simultaneous notes and prunes its engraving cache after notes disappear", () => {
    const notes = Array.from({ length: 12 }, (_, i) => ({
      ...note,
      sourceId: String(i),
      note: 60 + i,
    }));
    const context = { timeline: timeline(notes) };
    const resources = create();
    expect(
      moving(render(10.037, { midiTrackId: "track" }, context, resources)),
    ).toHaveLength(12);
    expect(resources.nodes.size).toBe(12);
    render(16, { midiTrackId: "track" }, context, resources);
    expect(resources.nodes.size).toBe(0);
  });
});

it("renders previews through the host canvas primitives", async () => {
  const { createCanvas } = await import("@napi-rs/canvas");
  const { mkdirSync, writeFileSync } = await import("node:fs");
  mkdirSync(".build/previews", { recursive: true });
  const times = [1.2, 1.4, 1.95, 2, 2.1, 3.18, 3.3, 3.45];
  const canvas = createCanvas(1000, times.length * 270);
  const ctx = canvas.getContext("2d");
  times.forEach((t, i) => {
    ctx.save();
    ctx.translate(0, i * 270);
    for (const object of render(t, {
      height: 270,
      showGuides: true,
    })) {
      (
        object as unknown as {
          render(ctx: unknown, config: unknown, time: number): void;
        }
      ).render(ctx, {}, t);
    }
    ctx.fillStyle = "#000000";
    ctx.font = "14px sans-serif";
    ctx.fillText(`${t.toFixed(2)}s`, 920, 28);
    ctx.restore();
  });
  writeFileSync(".build/previews/lifecycle.png", canvas.toBuffer("image/png"));
  const pixels = ctx.getImageData(0, 0, 1000, 2160).data;
  expect(
    pixels.filter((v, i) => i % 4 === 0 && v > 100).length,
  ).toBeGreaterThan(2500);
});

it("renders a visual study of rotation, velocity sizing, right-side pause and auto range", async () => {
  const { createCanvas } = await import("@napi-rs/canvas");
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const notes = [30, 64, 127].map((velocity, i) => ({
    ...note,
    sourceId: String(i),
    note: 60 + i * 4,
    velocity,
    startSeconds: 2,
    endSeconds: 3,
    durationSeconds: 1,
  }));
  const context = { timeline: timeline(notes) };
  const canvas = createCanvas(1000, 1200);
  const ctx = canvas.getContext("2d");
  for (const [index, [seconds, label]] of (
    [
      [0.55, "Reveal: stable random angles and velocity sizes"],
      [1.0, "Paused on right"],
      [2, "Onset: noteheads cross exactly"],
      [3.15, "Fade: independent final rotation randomness"],
    ] as const
  ).entries()) {
    ctx.save();
    ctx.translate(0, index * 300);
    for (const object of render(
      seconds,
      {
        midiTrackId: "track",
        height: 300,
        autoRange: true,
        velocitySize: 1,
        entryRotationRandomness: 90,
        exitRotationRandomness: 120,
        restOnRight: true,
        rightRestDuration: 0.25,
      },
      context,
    )) {
      (
        object as unknown as {
          render(ctx: unknown, config: unknown, time: number): void;
        }
      ).render(ctx, {}, seconds);
    }
    ctx.fillStyle = "#000000";
    ctx.font = "14px sans-serif";
    ctx.fillText(label, 24, 28);
    ctx.restore();
  }
  mkdirSync(".build/previews", { recursive: true });
  writeFileSync(".build/previews/controls.png", canvas.toBuffer("image/png"));
});
