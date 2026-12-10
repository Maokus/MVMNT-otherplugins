import { describe, expect, it } from "vitest";
import {
  evaluateTadpole,
  tadpoleLookAhead,
  type MotionOptions,
} from "../src/motion";
const options: MotionOptions = {
  left: 160,
  right: 840,
  playhead: 500,
  reveal: 0.4,
  approach: 1,
  settle: 0.6,
  release: 0.3,
  easingPower: 5,
  entryDistance: 36,
  entryRotation: -1,
  travelRotation: 0.4,
  exitDistance: 24,
  exitRotation: 0.5,
};
const pose = (time: number, overrides: Partial<MotionOptions> = {}, end = 14) =>
  evaluateTadpole(time, 10, end, { ...options, ...overrides });

describe("tadpole lifecycle", () => {
  it("reveals with ease-out while the sweep is already moving", () => {
    expect(pose(8.99)).toBeNull();
    const a = pose(9.1)!;
    const b = pose(9.2)!;
    const c = pose(9.3)!;
    expect(a.phase).toBe("enter");
    expect(b.opacity - a.opacity).toBeGreaterThan(c.opacity - b.opacity);
    expect(a.x).toBeGreaterThan(b.x);
    expect(b.x).toBeGreaterThan(c.x);
    expect(Math.abs(a.rotation)).toBeGreaterThan(Math.abs(c.rotation));
    const sweep = pose(9.2, { entryDistance: 0, entryRotation: 0 })!;
    expect(sweep.x).toBeLessThan(options.right);
    expect(sweep.opacity).toBeGreaterThan(0);
    expect(sweep.opacity).toBeLessThan(1);
    expect(sweep.rotation).not.toBe(0);
    expect(pose(9.4)!.opacity).toBe(1);
  });
  it("honors a reveal longer than the approach while completing it by onset", () => {
    expect(pose(7.99, { reveal: 2 })).toBeNull();
    expect(pose(8.5, { reveal: 2 })!.opacity).toBeGreaterThan(0);
    expect(pose(9.5, { reveal: 2, entryDistance: 0 })!.x).toBeLessThan(
      options.right,
    );
    expect(pose(9.5, { reveal: 2 })!.opacity).toBeLessThan(1);
    expect(pose(10, { reveal: 2 })).toMatchObject({ x: 500, y: 0, opacity: 1 });
  });
  it("can reveal, pause at rest on the right, then sweep through onset", () => {
    const resting = { restOnRight: true, rightRestDuration: 0.25 };
    expect(tadpoleLookAhead({ ...options, ...resting })).toBeCloseTo(1.65);
    expect(pose(8.3, resting)).toBeNull();
    expect(pose(8.5, resting)!.opacity).toBeLessThan(1);
    for (const t of [8.8, 8.85, 8.95]) {
      expect(pose(t, resting)).toMatchObject({
        phase: "right-hold",
        x: 840,
        y: 0,
        rotation: expect.closeTo(0),
        opacity: 1,
      });
    }
    expect(pose(9.2, resting)!.x).toBeLessThan(840);
    expect(pose(9.2, resting)!.opacity).toBe(1);
    expect(pose(10, resting)!.x).toBe(500);
    expect(pose(9.2)!.opacity).toBeLessThan(1);
  });
  it("honors pause duration and supports a pause with instant reveal", () => {
    expect(pose(8, { restOnRight: true, rightRestDuration: 1 })!.phase).toBe(
      "right-hold",
    );
    expect(pose(8, { restOnRight: true, rightRestDuration: 0.25 })).toBeNull();
    expect(pose(8.9, { restOnRight: true, reveal: 0 })).toMatchObject({
      phase: "right-hold",
      x: 840,
      opacity: 1,
    });
    expect(pose(10, { restOnRight: true, reveal: 0 })!.x).toBe(500);
  });
  it.each([200, 375, 500, 700, 820])(
    "crosses playhead %s exactly at the unsnapped onset",
    (playhead) => {
      const start = 10.037;
      const sample = (time: number) =>
        evaluateTadpole(time, start, 14, { ...options, playhead })!;
      expect(sample(start).x).toBe(playhead);
      expect(sample(start - 0.00001).x).toBeGreaterThan(playhead);
      expect(sample(start + 0.00001).x).toBeLessThan(playhead);
      expect(sample(start).active).toBe(true);
      expect(sample(start).rotation).not.toBe(0);
    },
  );
  it("has strong ease-in-out motion and comes to rest on the left", () => {
    expect(pose(9.5)!.x).toBeGreaterThan(820);
    expect(pose(10.3)!.x).toBeLessThan(180);
    expect(pose(10.6)).toMatchObject({
      phase: "hold",
      x: 160,
      rotation: expect.closeTo(0),
      opacity: 1,
    });
    expect(pose(13.99)).toMatchObject({
      phase: "hold",
      x: 160,
      opacity: 1,
      active: true,
    });
  });
  it.each([0.0001, 0.02, 0.1, 0.5, 4])(
    "uses the same settling trajectory for a %s second note",
    (duration) => {
      const sample = pose(10.3, { release: 1 }, 10 + duration)!;
      expect(sample.x).toBe(pose(10.3)!.x);
      expect(sample.x).toBeGreaterThan(options.left);
      expect(sample.opacity).toBeGreaterThan(0);
      expect(pose(10.6, { release: 1 }, 10 + duration)!.x).toBe(options.left);
    },
  );
  it("honors different onset-to-left durations even for short notes", () => {
    const fast = pose(10.3, { settle: 0.6, release: 2 }, 10.1)!;
    const slow = pose(10.3, { settle: 2, release: 2 }, 10.1)!;
    expect(slow.x).toBeGreaterThan(fast.x);
    expect(slow.opacity).toBe(fast.opacity);
    expect(slow.phase).toBe("release");
    expect(pose(10.6, { settle: 0.6, release: 2 }, 10.1)!.x).toBe(options.left);
    expect(pose(10.6, { settle: 2, release: 2 }, 10.1)!.x).toBeGreaterThan(
      options.left,
    );
  });
  it("continues translating and rotating while fading, without snapping at note-off", () => {
    const params = { settle: 2, release: 1, easingPower: 1 };
    const atOff = pose(10.1, params, 10.1)!;
    expect(atOff.x).toBe(pose(10.1, params, 14)!.x);
    expect(atOff.rotation).toBe(pose(10.1, params, 14)!.rotation);
    expect(atOff.opacity).toBe(1);
    const a = pose(10.3, params, 10.1)!;
    const b = pose(10.6, params, 10.1)!;
    expect(b.x).toBeLessThan(a.x);
    expect(b.x).toBeGreaterThan(options.left);
    expect(b.opacity).toBeLessThan(a.opacity);
    expect(b.rotation).not.toBe(a.rotation);
    expect(pose(11.1, params, 10.1)).toBeNull();
  });
  it("starts fading only at note-off and is gone after release", () => {
    expect(pose(14)).toMatchObject({
      phase: "release",
      x: 160,
      opacity: 1,
      active: false,
    });
    expect(pose(14.15)!.opacity).toBeGreaterThan(0);
    expect(pose(14.15)!.opacity).toBeLessThan(1);
    expect(pose(14.3)).toBeNull();
  });
  it("supports instant entrance and release without non-finite poses", () => {
    expect(pose(8.99, { reveal: 0, release: 0 })).toBeNull();
    expect(pose(9, { reveal: 0, release: 0 })).toMatchObject({
      phase: "approach",
      x: 840,
      opacity: 1,
    });
    expect(pose(14, { reveal: 0, release: 0 })).toBeNull();
  });
  it("seeks backwards and renders out of order without accumulating state", () => {
    const before = pose(9.7);
    [11, 9, 1000, -50, 14.1, 10].forEach((t) => pose(t));
    expect(pose(9.7)).toEqual(before);
  });
  it("rejects invalid performance intervals", () => {
    expect(evaluateTadpole(1, 0, 0, options)).toBeNull();
    expect(evaluateTadpole(NaN, 0, 1, options)).toBeNull();
  });
});
