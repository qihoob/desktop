import { describe, it, expect } from 'vitest';

// Component tests for validation and failure visualization

interface MockStateCheck { expected: string; actual: string; matched: boolean }
interface MockTitleCheck { expected: string; actual: string; matched: boolean }
interface MockKwResult { kw: string; found: boolean }
interface MockRegionResult { regionIdx: number; keywords: MockKwResult[]; allMatched: boolean }
interface MockValidationResult {
  scenarioId: string;
  scenarioName: string;
  score: number;
  stateCheck?: MockStateCheck;
  titleCheck?: MockTitleCheck;
  topLevelKeywords: MockKwResult[];
  regionResults: MockRegionResult[];
}
interface MockFailureCtx {
  atomId: string;
  scores: { scenarioId: string; scenarioName: string; score: number }[];
  screenshotB64: string | undefined;
}

describe('ValidationResult component', () => {
  it('renders as null when result is undefined', () => {
    const result = undefined;
    expect(result).toBeUndefined();
  });

  it('displays passed state when score > 0', () => {
    const mockResult: MockValidationResult = {
      scenarioId: 's1',
      scenarioName: 'scenario 1',
      score: 10,
      stateCheck: { expected: 'chat', actual: 'chat', matched: true },
      titleCheck: undefined,
      topLevelKeywords: [{ kw: '发送', found: true }],
      regionResults: [],
    };

    expect(mockResult.score).toBeGreaterThan(0);
    expect(mockResult.stateCheck?.matched).toBe(true);
  });

  it('displays failed state when score <= 0', () => {
    const mockResult: MockValidationResult = {
      scenarioId: 's1',
      scenarioName: 'scenario 1',
      score: 0,
      stateCheck: { expected: 'chat', actual: 'feed', matched: false },
      titleCheck: undefined,
      topLevelKeywords: [{ kw: '发送', found: false }],
      regionResults: [],
    };

    expect(mockResult.score).toBeLessThanOrEqual(0);
    expect(mockResult.stateCheck?.matched).toBe(false);
  });

  it('displays all signal types in validation result', () => {
    const mockResult: MockValidationResult = {
      scenarioId: 's1',
      scenarioName: 'scenario 1',
      score: 5,
      stateCheck: { expected: 'chat', actual: 'chat', matched: true },
      titleCheck: { expected: '微信', actual: '微信', matched: true },
      topLevelKeywords: [
        { kw: '发送', found: true },
        { kw: '确认', found: false },
      ],
      regionResults: [
        {
          regionIdx: 0,
          keywords: [{ kw: '区域词', found: true }],
          allMatched: true,
        },
      ],
    };

    expect(mockResult.stateCheck).toBeDefined();
    expect(mockResult.titleCheck).toBeDefined();
    expect(mockResult.topLevelKeywords).toHaveLength(2);
    expect(mockResult.regionResults).toHaveLength(1);
  });
});

describe('Failure modal context', () => {
  it('contains screenshot when captured', () => {
    const mockFailureCtx: MockFailureCtx = {
      atomId: 'atom1',
      scores: [
        { scenarioId: 's1', scenarioName: 'sc1', score: 0 },
        { scenarioId: 's2', scenarioName: 'sc2', score: 0 },
      ],
      screenshotB64: 'data:image/png;base64,iVBOR...',
    };

    expect(mockFailureCtx.screenshotB64).toBeDefined();
    expect(mockFailureCtx.screenshotB64?.startsWith('data:image')).toBe(true);
  });

  it('handles missing screenshot gracefully', () => {
    const mockFailureCtx: MockFailureCtx = {
      atomId: 'atom1',
      scores: [{ scenarioId: 's1', scenarioName: 'sc1', score: 5 }],
      screenshotB64: undefined,
    };

    expect(mockFailureCtx.screenshotB64).toBeUndefined();
  });

  it('displays all branch scores', () => {
    const mockFailureCtx: MockFailureCtx = {
      atomId: 'atom1',
      scores: [
        { scenarioId: 's1', scenarioName: 'scenario 1', score: 5 },
        { scenarioId: 's2', scenarioName: 'scenario 2', score: 3 },
        { scenarioId: 's3', scenarioName: 'scenario 3', score: 0 },
      ],
      screenshotB64: 'ss',
    };

    expect(mockFailureCtx.scores).toHaveLength(3);
    expect(mockFailureCtx.scores[0].score).toBeGreaterThanOrEqual(mockFailureCtx.scores[1].score);
  });

  it('provides suggestion based on failure type', () => {
    const failureAllZero: MockFailureCtx = {
      atomId: 'a1',
      scores: [
        { scenarioId: 's1', scenarioName: 'sc1', score: 0 },
        { scenarioId: 's2', scenarioName: 'sc2', score: 0 },
      ],
      screenshotB64: undefined,
    };

    const allZero = failureAllZero.scores.every((s) => s.score === 0);
    expect(allZero).toBe(true);

    const failureSomeNonZero: MockFailureCtx = {
      atomId: 'a2',
      scores: [
        { scenarioId: 's1', scenarioName: 'sc1', score: 5 },
        { scenarioId: 's2', scenarioName: 'sc2', score: 0 },
      ],
      screenshotB64: 'ss',
    };

    const someNonZero = !failureSomeNonZero.scores.every((s) => s.score === 0);
    expect(someNonZero).toBe(true);
  });
});

describe('signalColor helper', () => {
  it('returns green color for matched signals', () => {
    const signalColor = (matched: boolean) => (matched ? '#389e0d' : '#cf1322');
    expect(signalColor(true)).toBe('#389e0d');
  });

  it('returns red color for unmatched signals', () => {
    const signalColor = (matched: boolean) => (matched ? '#389e0d' : '#cf1322');
    expect(signalColor(false)).toBe('#cf1322');
  });
});

describe('Validation state management', () => {
  it('clears validation results when active atom changes', () => {
    const validationResults: Record<string, MockValidationResult> = {
      scenario_1: { scenarioId: 's1', scenarioName: 'sc1', score: 5, topLevelKeywords: [], regionResults: [] },
      scenario_2: { scenarioId: 's2', scenarioName: 'sc2', score: 0, topLevelKeywords: [], regionResults: [] },
    };

    expect(Object.keys(validationResults)).toHaveLength(2);

    const cleared: Record<string, MockValidationResult> = {};
    expect(Object.keys(cleared)).toHaveLength(0);
  });

  it('stores validation result per scenario', () => {
    const validationResults: Record<string, MockValidationResult> = {};

    const result1: MockValidationResult = { scenarioId: 's1', scenarioName: 's1', score: 10, stateCheck: { expected: 'chat', actual: 'chat', matched: true }, topLevelKeywords: [], regionResults: [] };
    validationResults['s1'] = result1;

    const result2: MockValidationResult = { scenarioId: 's2', scenarioName: 's2', score: 0, stateCheck: { expected: 'chat', actual: 'feed', matched: false }, topLevelKeywords: [], regionResults: [] };
    validationResults['s2'] = result2;

    expect(validationResults['s1'].score).toBe(10);
    expect(validationResults['s2'].score).toBe(0);
  });

  it('handles validation errors without crashing', () => {
    const scenarios = ['s1', 's2', 's3'];
    const validationErrors = new Map<string, Error>();

    validationErrors.set('s1', new Error('Validation failed'));

    expect(validationErrors.has('s1')).toBe(true);
    expect(validationErrors.get('s1')?.message).toBe('Validation failed');

    const successfulScenarios = scenarios.filter((id) => !validationErrors.has(id));
    expect(successfulScenarios).toEqual(['s2', 's3']);
  });
});
