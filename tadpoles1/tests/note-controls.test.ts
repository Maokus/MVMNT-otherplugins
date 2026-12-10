import { describe, expect, it } from "vitest";
import type { MidiNoteEvent } from "@mvmnt-app/plugin-sdk/timeline";
import {
  detectMidiRange,
  noteRotationOffset,
  velocitySizeScale,
} from "../src/note-controls";
const note = (pitch: number) => ({
  trackId: "track",
  channel: 0,
  note: pitch,
  startSeconds: 1,
  endSeconds: 2,
  durationSeconds: 1,
});

describe("per-note controls", () => {
  it("keeps independent rotation offsets stable, bounded and varied across source identities", () => {
    const values = Array.from({ length: 30 }, (_, i) =>
      noteRotationOffset(`note:${i}`, "entry", 45),
    );
    expect(values.every((value) => Math.abs(value) <= 45)).toBe(true);
    expect(new Set(values).size).toBe(30);
    expect(values.some((value) => value < 0)).toBe(true);
    expect(values.some((value) => value > 0)).toBe(true);
    expect(noteRotationOffset("note:5", "entry", 45)).toBe(values[5]);
    expect(noteRotationOffset("note:5", "exit", 45)).not.toBe(values[5]);
    expect(noteRotationOffset("note:5", "entry", 0)).toBeCloseTo(0);
    expect(noteRotationOffset("note:5", "entry", 90)).toBe(values[5] * 2);
  });
  it("blends velocity sizing from uniform size to a bounded dynamic range", () => {
    expect(velocitySizeScale(0, 0)).toBe(1);
    expect(velocitySizeScale(127, 0)).toBe(1);
    expect(velocitySizeScale(0, 1)).toBe(0.5);
    expect(velocitySizeScale(127, 1)).toBe(1.5);
    expect(velocitySizeScale(127, 0.5)).toBe(1.25);
    expect(velocitySizeScale(undefined, 1)).toBe(1);
    expect(velocitySizeScale(NaN, 1)).toBe(1);
    expect(velocitySizeScale(-100, 1)).toBe(0.5);
    expect(velocitySizeScale(200, 1)).toBe(1.5);
  });
  it("detects the full pitch range, tolerating empty, malformed and single-pitch data", () => {
    expect(detectMidiRange([note(120), note(10), note(60)])).toEqual({
      min: 10,
      max: 120,
    });
    expect(detectMidiRange([note(61)])).toEqual({ min: 61, max: 61 });
    expect(detectMidiRange([])).toBeNull();
    expect(
      detectMidiRange([
        note(NaN),
        note(0.5),
        note(-1),
        note(128),
        { ...note(0), endSeconds: 1 },
        { ...note(127), startSeconds: NaN },
        { ...note(127), channel: 17 },
      ] as MidiNoteEvent[]),
    ).toBeNull();
  });
});
