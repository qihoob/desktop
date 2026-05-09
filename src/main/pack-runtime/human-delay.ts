import type { StepType } from '@shared/anchor-studio-schema';
import { sleep, randMs } from '../utils/sleep';

// 'init' is a synthetic sentinel for the pre-first-step reaction pause in PackRunnerService.
type DelayStepType = StepType | 'init';

const DELAY_RANGES: Partial<Record<DelayStepType, readonly [number, number]>> = {
  init:      [50,   200],
  input:     [300,   800],
  click:     [200,   600],
  scroll:    [200,   500],
  pressKey:  [100,   300],
  callAtom:  [200,   500],
};
const DEFAULT_RANGE = [150, 400] as const;

export function humanDelayMs(stepType: DelayStepType): number {
  return randMs(DELAY_RANGES[stepType] ?? DEFAULT_RANGE);
}

export function humanDelay(stepType: DelayStepType): Promise<void> {
  return sleep(humanDelayMs(stepType));
}
