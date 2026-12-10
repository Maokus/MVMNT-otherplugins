export type TadpolePhase =
  "enter" | "right-hold" | "approach" | "settle" | "hold" | "release";
export interface MotionOptions {
  left: number;
  right: number;
  playhead: number;
  reveal: number;
  approach: number;
  settle: number;
  release: number;
  restOnRight?: boolean;
  rightRestDuration?: number;
  easingPower: number;
  entryDistance: number;
  entryRotation: number;
  travelRotation: number;
  exitDistance: number;
  exitRotation: number;
}
export interface TadpolePose {
  phase: TadpolePhase;
  x: number;
  y: number;
  rotation: number;
  opacity: number;
  active: boolean;
}
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const easeOut = (n: number) => 1 - (1 - clamp(n)) ** 3;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Visibility window shared by the timeline query and the motion evaluator. */
export function tadpoleLookAhead(
  options: Pick<
    MotionOptions,
    "approach" | "reveal" | "restOnRight" | "rightRestDuration"
  >,
): number {
  const approach = Math.max(0.001, options.approach);
  const reveal = Math.max(0, options.reveal);
  return options.restOnRight
    ? approach + reveal + Math.max(0, options.rightRestDuration ?? 0.25)
    : Math.max(approach, reveal);
}

/** Random-access motion. The two halves of a strong ease-in-out meet at onset. */
export function evaluateTadpole(
  time: number,
  start: number,
  end: number,
  options: MotionOptions,
): TadpolePose | null {
  if (![time, start, end].every(Number.isFinite) || end <= start) return null;
  const { left, right, playhead } = options;
  const reveal = Math.max(0, options.reveal);
  const approach = Math.max(0.001, options.approach);
  const settle = Math.max(0.000001, options.settle);
  const release = Math.max(0, options.release);
  // The pause mode finishes revealing before a right-side hold; overlap mode reveals during travel.
  const enterAt = start - tadpoleLookAhead(options);
  if (time < enterAt || time >= end + release) return null;
  const power = Math.max(1, options.easingPower);
  const pose: TadpolePose = {
    phase: "hold",
    x: left,
    y: 0,
    rotation: 0,
    opacity: 1,
    active: time >= start && time < end,
  };
  if (time < start) {
    const progress = clamp((time - start + approach) / approach);
    pose.phase = "approach";
    pose.x = mix(right, playhead, progress ** power);
    pose.rotation =
      -options.travelRotation * Math.sin((progress * Math.PI) / 2);
  } else if (time < start + settle) {
    const progress = clamp((time - start) / settle);
    pose.phase = "settle";
    pose.x = mix(playhead, left, 1 - (1 - progress) ** power);
    pose.rotation =
      -options.travelRotation * Math.cos((progress * Math.PI) / 2);
  }

  // Entrance and exit are independent layers; neither replaces the sweep pose.
  const revealed = reveal > 0 ? easeOut((time - enterAt) / reveal) : 1;
  const entering = 1 - revealed;
  if (entering > 0) pose.phase = "enter";
  else if (options.restOnRight && time < start - approach)
    pose.phase = "right-hold";
  pose.x += entering * options.entryDistance;
  pose.y -= entering * options.entryDistance;
  pose.rotation += entering * options.entryRotation;
  pose.opacity *= revealed;

  if (time >= end) {
    const progress = clamp((time - end) / release);
    pose.phase = "release";
    pose.y += options.exitDistance * progress ** 2;
    pose.rotation += options.exitRotation * progress ** 2;
    pose.opacity *= 1 - easeOut(progress);
  }
  return pose;
}
