// Extended sheet-music adapter based on the shared engraver's model.ts.
// Keep the moving-notes element on the shared adapter's existing rhythm behavior.
import type { MidiNoteEvent } from "@mvmnt-app/plugin-sdk/timeline";
import {
  constantTimeMap,
  finite,
  normalizeMidiNotes,
  meterGroups,
  keyAlterations,
  spellPitch,
  type MidiOptions,
  type ScoreNote,
  type Score,
  type ScoreEvent,
} from "@mvmnt-app/engraving";
export interface SheetDuration {
  beats: number;
  denominator: 1 | 2 | 4 | 8 | 16 | 32 | 64 | 128;
  dotted: boolean;
}
export interface SheetEvent extends Omit<ScoreEvent, "duration"> {
  duration: SheetDuration;
}
export interface SheetMeasure {
  index: number;
  events: SheetEvent[];
}
export interface SheetScore extends Omit<Score, "measures"> {
  measures: SheetMeasure[];
}
export interface SheetMidiOptions extends MidiOptions {
  shortestNote?: 16 | 32 | 64 | 128;
}
const durations: SheetDuration[] = [1, 2, 4, 8, 16, 32, 64, 128]
  .flatMap((denominator) => [
    {
      beats: 6 / denominator,
      denominator: denominator as SheetDuration["denominator"],
      dotted: true,
    },
    {
      beats: 4 / denominator,
      denominator: denominator as SheetDuration["denominator"],
      dotted: false,
    },
  ])
  .sort((a, b) => b.beats - a.beats);
/** Integer ticks avoid rounding drift in dense passages and tied bar continuations. */
function splitRhythm(
  start: number,
  length: number,
  groups: readonly number[],
  ticks: number,
): SheetDuration[] {
  const bar = Math.round(groups.reduce((a, b) => a + b, 0) * ticks);
  const boundaries = [0];
  for (const group of groups)
    boundaries.push(
      boundaries[boundaries.length - 1] + Math.round(group * ticks),
    );
  let cursor = Math.round(start * ticks),
    remaining = Math.round(length * ticks);
  const values = durations.filter((d) => Number.isInteger(d.beats * ticks));
  const result: SheetDuration[] = [];
  while (remaining > 0) {
    const local = ((cursor % bar) + bar) % bar;
    const boundary = boundaries.find((b) => b > local) ?? bar;
    const d = values.find((d) => {
      const size = d.beats * ticks;
      return (
        size <= remaining &&
        size <= bar - local &&
        (local % size === 0 || size === 1) &&
        (size <= boundary - local ||
          (boundaries.includes(local) && boundaries.includes(local + size)))
      );
    });
    if (!d) throw new Error("Unable to spell rhythm at selected precision");
    result.push({ ...d });
    cursor += d.beats * ticks;
    remaining -= d.beats * ticks;
  }
  return result;
}
export function adaptMidiNotes(
  input: readonly MidiNoteEvent[],
  options: SheetMidiOptions,
): SheetScore {
  const { tempo, numerator, denominator } = options;
  if (
    !Number.isFinite(tempo) ||
    tempo <= 0 ||
    !Number.isInteger(numerator) ||
    numerator < 1 ||
    ![1, 2, 4, 8, 16].includes(denominator)
  )
    throw new Error("Invalid score tempo or meter");
  const bar = (numerator * 4) / denominator,
    origin = options.startSeconds ?? 0;
  const first = Math.max(0, Math.floor(options.firstMeasure ?? 0)),
    count = Math.max(1, Math.floor(options.measureCount ?? 4));
  finite(count, "Measure count", 1, 4096);
  const measures: SheetMeasure[] = Array.from({ length: count }, (_, i) => ({
    index: first + i,
    events: [],
  }));
  finite(origin, "Score start");
  finite(first, "First measure", 0, 10000000);
  finite(count, "Measure count", 1, 4096);
  if (
    !Number.isFinite(options.firstMeasure ?? 0) ||
    !Number.isFinite(options.measureCount ?? 4)
  )
    throw new RangeError("Invalid measure range");
  const map = options.timeMap ?? constantTimeMap(tempo),
    originBeat = finite(map.secondsToBeats(origin), "Origin beat");
  const groups = meterGroups(numerator, denominator, options.beatGroups);
  const ticks = (options.shortestNote ?? 128) / 4;
  const split = (start: number, beats: number) =>
    splitRhythm(start, beats, groups, ticks);
  const sorted = normalizeMidiNotes(input).notes;
  const lanes = new Map<string, { end: number; voice: string }[]>(),
    assignments = new Map<string, string>(),
    usedVoices = new Set<string>();
  for (const n of sorted) {
    const sourceId = n.id;
    const start =
      Math.round(
        (finite(map.secondsToBeats(n.startSeconds), "Note beat") - originBeat) *
          ticks,
      ) / ticks;
    const end = Math.max(
      start + 1 / ticks,
      Math.round(
        (finite(map.secondsToBeats(n.endSeconds), "Note end beat") -
          originBeat) *
          ticks,
      ) / ticks,
    );
    const partition = `${n.trackId}:${n.channel}`,
      chordKey = `${partition}:${start}:${end}`;
    let voice = options.voiceIds?.[sourceId] ?? assignments.get(chordKey);
    if (!voice) {
      const list = lanes.get(partition) ?? [];
      let lane = list.findIndex((l) => l.end <= start);
      if (lane < 0) {
        lane = list.length;
        list.push({ end, voice: `${partition}:${lane}` });
      } else list[lane].end = end;
      lanes.set(partition, list);
      voice = list[lane].voice;
      assignments.set(chordKey, voice);
    }
    usedVoices.add(voice);
    for (
      let measureIndex = Math.max(0, Math.floor(start / bar) - first);
      measureIndex < Math.min(count, Math.ceil(end / bar) - first);
      measureIndex++
    ) {
      const measure = measures[measureIndex];
      const left = measure.index * bar,
        right = left + bar;
      let cursor = Math.max(start, left);
      const stop = Math.min(end, right);
      if (cursor >= stop) continue;
      for (const duration of split(cursor, stop - cursor)) {
        const note: ScoreNote = {
          id: `${sourceId}@${cursor}`,
          sourceId,
          pitch: spellPitch(n.note, options.spelling, options.keySignature),
          velocity: n.velocity,
          channel: n.channel,
          trackId: n.trackId,
          voiceId: options.voices ? voice : undefined,
          startSeconds: n.startSeconds,
          endSeconds: n.endSeconds,
          tieIn: cursor > start,
          tieOut: cursor + duration.beats < end,
        };
        let event = measure.events.find(
          (e) =>
            e.beat === cursor &&
            e.duration.beats === duration.beats &&
            (!options.voices || e.voiceId === voice),
        );
        if (!event) {
          event = {
            id: `m${measure.index}:${cursor}:${duration.beats}${options.voices ? `:${voice}` : ""}`,
            beat: cursor,
            duration,
            notes: [],
            voiceId: options.voices ? voice : undefined,
          };
          measure.events.push(event);
        }
        event.notes.push(note);
        cursor += duration.beats;
      }
    }
  }
  for (const measure of measures) {
    measure.events.sort(
      (a, b) => a.beat - b.beat || b.duration.beats - a.duration.beats,
    );
    let cursor = measure.index * bar;
    const gaps: SheetEvent[] = [];
    const rest = (from: number, to: number) => {
      for (const duration of split(from, to - from)) {
        gaps.push({ id: `rest:${from}`, beat: from, duration, notes: [] });
        from += duration.beats;
      }
    };
    const accidentals = new Map<number, number>();
    const alterations = new Map<string, Set<number>>();
    for (const event of measure.events)
      for (const note of event.notes) {
        const key = `${event.beat}:${note.pitch.octave * 7 + note.pitch.step}`,
          set = alterations.get(key) ?? new Set<number>();
        set.add(note.pitch.accidental);
        alterations.set(key, set);
      }
    const defaults = keyAlterations(options.keySignature);
    for (const event of measure.events) {
      if (event.beat > cursor) rest(cursor, event.beat);
      cursor = Math.max(cursor, event.beat + event.duration.beats);
      event.notes.sort(
        (a, b) => a.pitch.midi - b.pitch.midi || a.id.localeCompare(b.id),
      );
      for (const note of event.notes) {
        const p = note.pitch,
          key = p.octave * 7 + p.step;
        const previous = accidentals.get(key) ?? defaults[p.step];
        if ((alterations.get(`${event.beat}:${key}`)?.size ?? 0) > 1) {
          note.accidental = p.accidental;
          accidentals.set(key, NaN);
        } else if (!note.tieIn) {
          if (previous !== p.accidental) note.accidental = p.accidental;
          accidentals.set(key, p.accidental);
        }
      }
    }
    rest(cursor, (measure.index + 1) * bar);
    measure.events.push(...gaps);
    measure.events.sort((a, b) => a.beat - b.beat);
  }
  if (options.voices) {
    const voices = [...usedVoices];
    for (const measure of measures) {
      measure.events = measure.events.filter((e) => e.notes.length);
      for (const voice of voices) {
        let cursor = measure.index * bar;
        const events = measure.events.filter((e) => e.voiceId === voice);
        const rests: SheetEvent[] = [];
        const rest = (end: number) => {
          for (const duration of split(cursor, end - cursor)) {
            rests.push({
              id: `rest:${voice}:${cursor}`,
              beat: cursor,
              duration,
              notes: [],
              voiceId: voice,
            });
            cursor += duration.beats;
          }
        };
        for (const event of events) {
          if (event.beat > cursor) rest(event.beat);
          cursor = Math.max(cursor, event.beat + event.duration.beats);
        }
        rest((measure.index + 1) * bar);
        measure.events.push(...rests);
      }
      measure.events.sort(
        (a, b) =>
          a.beat - b.beat || (a.voiceId ?? "").localeCompare(b.voiceId ?? ""),
      );
    }
  }
  return {
    measures,
    beatsPerMeasure: bar,
    numerator,
    denominator,
    keySignature: options.keySignature,
    beatGroups: groups,
  };
}
