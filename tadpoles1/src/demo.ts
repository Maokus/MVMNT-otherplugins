import type { MidiNoteEvent } from "@mvmnt-app/plugin-sdk/timeline";
export const DEMO_PERIOD = 12;
export const demoNotes: readonly MidiNoteEvent[] = [
  [60, 2, 2],
  [64, 2, 2],
  [67, 2, 2],
  [62, 3, 0.18],
  [65, 3.25, 0.18],
  [69, 3.5, 0.4],
  [72, 4.5, 1.2],
  [70, 5.75, 0.5],
  [67, 6.5, 0.75],
  [55, 7, 2.5],
  [60, 8, 2],
  [64, 8, 2],
  [67, 8, 2],
  [74, 10, 0.6],
  [71, 10.75, 0.4],
].map(([note, start, duration], index) => ({
  trackId: "tadpoles-demo",
  sourceId: String(index),
  channel: 0,
  note,
  velocity: 96,
  startSeconds: start,
  endSeconds: start + duration,
  durationSeconds: duration,
}));
export function selectDemoNotes(
  start: number,
  end: number,
  loop: boolean,
): readonly MidiNoteEvent[] {
  if (!loop) return demoNotes;
  const result: MidiNoteEvent[] = [];
  for (
    let cycle = Math.max(0, Math.floor(start / DEMO_PERIOD) - 1);
    cycle <= Math.ceil(end / DEMO_PERIOD);
    cycle++
  ) {
    for (const note of demoNotes) {
      const shifted = {
        ...note,
        sourceId: `${cycle}:${note.sourceId}`,
        startSeconds: note.startSeconds + cycle * DEMO_PERIOD,
        endSeconds: note.endSeconds + cycle * DEMO_PERIOD,
      };
      if (shifted.startSeconds < end && shifted.endSeconds > start)
        result.push(shifted);
    }
  }
  return result;
}
