// Extended from the shared engraver beamGroups to support 32nd–128th beams.
import { measureNodes, type LayoutNode } from "@mvmnt-app/engraving";
import type { SheetEvent } from "./sheet-model";
export interface BeamItem {
  event: SheetEvent;
  node: LayoutNode;
}
/** Conservative: only contiguous, non-overlapping events in the same voice and beat group. */
export function beamRuns(
  items: readonly BeamItem[],
  groups: readonly number[],
  barStart: number,
): BeamItem[][] {
  const runs: BeamItem[][] = [];
  const voices = [...new Set(items.map((i) => i.event.voiceId ?? "default"))];
  const boundary = (beat: number) => {
    let sum = barStart;
    for (let i = 0; i < groups.length; i++) {
      sum += groups[i];
      if (beat < sum - 1e-7) return i;
    }
    return groups.length - 1;
  };
  for (const voice of voices) {
    let run: BeamItem[] = [];
    const flush = () => {
      if (run.length >= 2) runs.push(run);
      run = [];
    };
    const events = items
      .filter((i) => (i.event.voiceId ?? "default") === voice)
      .sort((a, b) => a.event.beat - b.event.beat);
    for (const item of events) {
      const previous = run[run.length - 1],
        e = item.event;
      if (!e.notes.length || e.duration.denominator < 8) {
        flush();
        continue;
      }
      if (
        previous &&
        (Math.abs(
          previous.event.beat + previous.event.duration.beats - e.beat,
        ) > 1e-7 ||
          boundary(previous.event.beat) !== boundary(e.beat))
      )
        flush();
      run.push(item);
    }
    flush();
  }
  return runs;
}

export function beamStemUp(run: readonly BeamItem[]): boolean {
  return (
    run.reduce((sum, item) => sum + (item.node.metadata?.stemUp ? 1 : -1), 0) >= 0
  );
}

export function buildBeams(runs: readonly (readonly BeamItem[])[]): LayoutNode[] {
  const beams: LayoutNode[] = [];
  for (const run of runs) {
    const up = run[0].node.metadata?.stemUp === true;
    const first = run[0].node;
    const last = run[run.length - 1].node;
    const stemX = (node: LayoutNode) =>
      node.x + node.anchors.stemTip.x * (node.scaleX ?? 1);
    const slope = Math.max(
      -0.2,
      Math.min(
        0.2,
        (last.anchors.stemTip.y - first.anchors.stemTip.y) /
          Math.max(1, stemX(last) - stemX(first)),
      ),
    );
    const tips = run.map(
      ({ node }) => node.anchors.stemTip.y - slope * stemX(node),
    );
    const baseline = up ? Math.min(...tips) : Math.max(...tips);
    for (const { node } of run) {
      const stem = node.children?.find((child) => child.role === "stem");
      if (!stem?.line) continue;
      node.children = node.children?.filter((child) => child.role !== "flag");
      const target = baseline + slope * stemX(node);
      const length = target - stem.y;
      const width = stem.line.width;
      stem.line.y = length;
      stem.bounds = {
        x: -width / 2,
        y: Math.min(0, length) - width / 2,
        width,
        height: Math.abs(length) + width,
      };
      node.anchors.stemTip.y = target;
      node.bounds = measureNodes(node.children ?? []);
    }
    const timing = run.flatMap((i) => i.event.notes);
    for (let i = 0; i < run.length - 1; i++) {
      const a = run[i],
        b = run[i + 1];
      const create = (level: number, partial = false, reverse = false) => {
        const start = (reverse ? b : a).node;
        const end = (reverse ? a : b).node;
        const fraction = partial ? 0.4 : 1;
        const thickness = up ? 0.45 : -0.45;
        const offset = level * (up ? 0.75 : -0.75);
        const x = stemX(start);
        const y = start.anchors.stemTip.y + offset;
        const dx = (stemX(end) - x) * fraction;
        const dy = (end.anchors.stemTip.y - start.anchors.stemTip.y) * fraction;
        beams.push({
          id: `beam:${a.node.id}:${b.node.id}:${level}${partial ? "p" : ""}`,
          role: "beam",
          x: 0,
          y: 0,
          bounds: {
            x: x + Math.min(0, dx),
            y: y + Math.min(0, dy) + Math.min(0, thickness),
            width: Math.abs(dx),
            height: Math.abs(dy) + Math.abs(thickness),
          },
          anchors: {},
          timing,
          connection: {
            from: { id: start.id, anchor: "stemTip" },
            to: { id: end.id, anchor: "stemTip" },
            kind: "beam",
            thickness,
            offset,
            fraction,
          },
        });
      };
      create(0);
      const levels =
        Math.max(
          Math.log2(a.event.duration.denominator),
          Math.log2(b.event.duration.denominator),
        ) - 3;
      for (let level = 1; level <= levels; level++) {
        const threshold = 8 * 2 ** level;
        const left = a.event.duration.denominator >= threshold;
        const right = b.event.duration.denominator >= threshold;
        if (left && right) create(level);
        else if (
          left &&
          (i === 0 || run[i - 1].event.duration.denominator < threshold)
        )
          create(level, true);
        else if (
          right &&
          (i === run.length - 2 ||
            run[i + 2].event.duration.denominator < threshold)
        )
          create(level, true, true);
      }
    }
  }
  return beams;
}
