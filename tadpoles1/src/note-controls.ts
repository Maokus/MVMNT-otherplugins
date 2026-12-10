import type { MidiNoteEvent } from "@mvmnt-app/plugin-sdk/timeline";
import { seededValue } from "@mvmnt-app/engraving/marks";

/** Signed degree offset, fixed by source identity rather than frame or query ordering. */
export function noteRotationOffset(
  id: string,
  phase: "entry" | "exit",
  amount: number,
): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return (seededValue(`tadpoles-${phase}`, id) * 2 - 1) * Math.max(0, amount);
}

/** At full influence, MIDI velocities 0–127 map to 0.5–1.5 times the base size. */
export function velocitySizeScale(
  velocity: number | undefined,
  influence: number,
): number {
  if (velocity === undefined || !Number.isFinite(velocity)) return 1;
  const strength = Number.isFinite(influence)
    ? Math.max(0, Math.min(1, influence))
    : 0;
  return 1 + strength * (Math.max(0, Math.min(127, velocity)) / 127 - 0.5);
}

export function detectMidiRange(
  notes: readonly MidiNoteEvent[],
): { min: number; max: number } | null {
  let min = Infinity;
  let max = -Infinity;
  for (const note of notes) {
    if (
      !Number.isInteger(note.note) ||
      note.note < 0 ||
      note.note > 127 ||
      !Number.isFinite(note.startSeconds) ||
      !Number.isFinite(note.endSeconds) ||
      note.endSeconds <= note.startSeconds ||
      typeof note.trackId !== "string" ||
      !Number.isInteger(note.channel) ||
      note.channel < 0 ||
      note.channel > 15
    )
      continue;
    min = Math.min(min, note.note);
    max = Math.max(max, note.note);
  }
  return min === Infinity ? null : { min, max };
}
