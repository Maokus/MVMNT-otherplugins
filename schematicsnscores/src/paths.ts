import { clamp } from './model';
import type { Point } from './geometry';

/** Arc-length trimming avoids trace speed changing with the number of samples. */
export function trimRange(points: Point[], start: number, end: number): Point[] {
    if (points.length < 2) return points;
    const lengths = points.slice(1).map((b, i) => Math.hypot(b[0] - points[i][0], b[1] - points[i][1]));
    const total = lengths.reduce((a, b) => a + b, 0), from = total * clamp(start, 0, 1), to = total * clamp(end, 0, 1);
    const output: Point[] = [];
    let distance = 0;
    for (let i = 0; i < lengths.length; i++) {
        const length = lengths[i], a = points[i], b = points[i + 1];
        if (length > 0 && distance + length >= from && distance <= to) {
            const t0 = clamp((from - distance) / length, 0, 1), t1 = clamp((to - distance) / length, 0, 1);
            if (!output.length) output.push([a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0]);
            output.push([a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1]);
        }
        distance += length;
        if (distance >= to) break;
    }
    return output.length ? output : [points[0], points[0]];
}
export const trim = (points: Point[], progress: number) => trimRange(points, 0, progress);

