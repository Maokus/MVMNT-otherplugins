import { unionBounds } from './bounds';
import { clamp, hash, type Language, type Settings } from './model';
import { trimRange } from './paths';
import type { MarkGroup, Point, Shape } from './geometry';

export type MotionKind = 'none' | 'draw' | 'unfold' | 'step' | 'orbit' | 'rotate' | 'wave' | 'scan' | 'mechanical';
export interface MotionFrame {
    kind: MotionKind; center: Point; dx: number; dy: number; rotation: number; scaleX: number; scaleY: number;
    pulse: number; progress: number; phase: number;
}
export function languageMotion(language: Language | undefined, group: MarkGroup): MotionKind {
    switch (language) {
        case 'cage': return group.motion === 'trace' ? 'draw' : 'orbit';
        case 'penderecki': return 'unfold';
        case 'decesare': return 'step';
        case 'notation': case 'schematic': return 'draw';
        case 'isometric': return 'unfold';
        case 'wall': return 'wave';
        case 'mechanism': return 'mechanical';
        case 'field': return 'orbit';
        case 'matrix': return 'scan';
        default: return 'none';
    }
}
const boxCache = new WeakMap<MarkGroup, ReturnType<typeof unionBounds>>();
const fract = (n: number) => n - Math.floor(n);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export function motionFrame(language: Language | undefined, group: MarkGroup, s: Settings, seconds: number, pulse: number, progress: number): MotionFrame {
    let b = boxCache.get(group);
    if (!b) { b = unionBounds(group.shapes); boxCache.set(group, b); }
    const frame: MotionFrame = { kind: 'none', center: [b.x + b.w / 2, b.y + b.h / 2], dx: 0, dy: 0, rotation: 0, scaleX: 1, scaleY: 1, pulse, progress, phase: group.phase };
    if (!group.owners.length || s.motion === 0 || s.motionSpeed === 0 || s.motionStyle === 'none') return frame;
    const kind = s.motionStyle === 'character' ? languageMotion(language, group) : s.motionStyle;
    frame.kind = kind;
    const phase = seconds * s.motionSpeed * .7 + group.phase;
    switch (kind) {
        case 'orbit':
            frame.dx = Math.cos(phase) * s.motion * (2 + pulse * 3);
            frame.dy = Math.sin(phase) * s.motion * (1 + pulse * 1.5);
            break;
        case 'step': {
            const clock = seconds * s.motionSpeed * 1.5 + group.phase, index = Math.floor(clock);
            const t = 1 - (1 - clamp(fract(clock) * 4, 0, 1)) ** 3;
            const offset = (i: number, axis: string) => hash(`${group.phase}:${i}:${axis}`) % 5 - 2;
            frame.dx = mix(offset(index - 1, 'x'), offset(index, 'x'), t) * s.motion * (1 + pulse);
            frame.dy = mix(offset(index - 1, 'y'), offset(index, 'y'), t) * s.motion * (1 + pulse);
            break;
        }
        case 'unfold': {
            const opening = Math.sin(Math.min(1, progress * Math.abs(s.motionSpeed)) * Math.PI) * pulse * s.motion * Math.sign(s.motionSpeed);
            frame.scaleX = 1 + opening * (language === 'penderecki' ? .02 : .18);
            frame.scaleY = 1 + opening * (language === 'penderecki' ? .3 : -.08);
            // Keep the reflection-free, positive part of this geometric projection at extreme amounts.
            frame.scaleX = Math.max(Number.EPSILON, frame.scaleX);
            frame.scaleY = Math.max(Number.EPSILON, frame.scaleY);
            break;
        }
        case 'rotate': frame.rotation = seconds * s.motionSpeed * s.motion * .25; break;
    }
    return frame;
}

/** Contours deform in place; they are not translated back and forth as one object. */
export function warpShape(shape: Shape, frame: MotionFrame, s: Settings, seconds: number): Shape {
    if (frame.kind !== 'wave') return shape;
    const warp = ([x, y]: Point): Point => [x, y + Math.sin(x * .035 - seconds * s.motionSpeed * 1.8 + frame.phase) * s.motion * (1 + frame.pulse)];
    if (shape.kind === 'poly') return { ...shape, points: shape.points.map(warp) };
    if (shape.kind === 'line') return { ...shape, a: warp(shape.a), b: warp(shape.b) };
    return shape;
}

/** A moving stroke/scan is separate from color accents and follows the underlying geometry. */
export function motionOverlay(shape: Shape, frame: MotionFrame, s: Settings, seconds: number, width: number): Shape[] {
    if (frame.kind !== 'draw' && frame.kind !== 'scan') return [];
    const opacity = (shape.opacity ?? 1) * s.motion / (1 + s.motion);
    if (frame.kind === 'scan') {
        if (shape.kind !== 'rect') return [];
        const x = fract(seconds * s.motionSpeed * .18) * width;
        if (x < shape.x || x > shape.x + shape.w) return [];
        return [{ kind: 'line', a: [x, shape.y], b: [x, shape.y + shape.h], opacity, weight: 1.5 }];
    }
    if (frame.pulse <= 0) return [];
    const raw = frame.progress * Math.abs(s.motionSpeed);
    let head = raw <= 1 ? raw : fract(raw);
    if (s.motionSpeed < 0) head = 1 - head;
    const start = Math.max(0, head - .22), style = { opacity: opacity * frame.pulse, weight: (shape.weight ?? 1) + 1, fill: false };
    if (head <= 0) return [];
    if (shape.kind === 'line') return [{ ...shape, ...style, kind: 'poly', points: trimRange([shape.a, shape.b], start, head), closed: false }];
    if (shape.kind === 'poly') return [{ ...shape, ...style, points: trimRange(shape.closed ? [...shape.points, shape.points[0]] : shape.points, start, head), closed: false }];
    if (shape.kind === 'circle') return [{ ...shape, ...style, startAngle: start * Math.PI * 2, endAngle: head * Math.PI * 2 }];
    if (shape.kind === 'rect') {
        const x = shape.x + head * shape.w;
        return [{ kind: 'line', a: [x, shape.y], b: [x, shape.y + shape.h], ...style }];
    }
    return [];
}
