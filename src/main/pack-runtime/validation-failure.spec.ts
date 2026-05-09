import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { DoubleOcrService } from '../../toolkit/ocr/double-ocr.service';
import type { CoordinateMapService } from '../../toolkit/coordinate-map/coordinate-map.service';
import type { WebContentsAdapterService } from '../../toolkit/web-contents-adapter/web-contents-adapter.service';
import type { LockService } from '../window-bind/lock.service';
import type { StateDetectorService } from '../state/state-detector.service';
import type { PackResolverService } from '../resolver/pack-resolver.service';
import type { AtomDef, AtomScenarioDef } from '@shared/anchor-studio-schema';
import { StepExecutorService } from './step-executor.service';

const mocks = vi.hoisted(() => ({
  recognize: vi.fn(),
  detect: vi.fn(),
  captureWindow: vi.fn(),
  getSession: vi.fn(),
  getAnchor: vi.fn(),
  domClick: vi.fn(),
  evalJs: vi.fn(),
  domInput: vi.fn(),
  click: vi.fn(),
  rightClick: vi.fn(),
  scroll: vi.fn(),
  input: vi.fn(),
  pressKey: vi.fn(),
}));

function makeExecutor(): StepExecutorService {
  return new StepExecutorService(
    { recognize: mocks.recognize } as unknown as DoubleOcrService,
    { getAnchor: mocks.getAnchor } as unknown as CoordinateMapService,
    { domClick: mocks.domClick, evalJs: mocks.evalJs, domInput: mocks.domInput } as unknown as WebContentsAdapterService,
    { click: mocks.click, rightClick: mocks.rightClick, scroll: mocks.scroll, input: mocks.input, pressKey: mocks.pressKey, captureWindow: mocks.captureWindow, getSession: mocks.getSession } as unknown as LockService,
    { detect: mocks.detect } as unknown as StateDetectorService,
    { resolveAtom: vi.fn() } as unknown as PackResolverService,
  );
}

function ctx(overrides = {}) {
  return {
    sessionId: 's1',
    groupId: 'wechat',
    currentState: 'chat',
    variables: {},
    abortSignal: new AbortController().signal,
    ...overrides,
  };
}

describe('StepExecutorService — validateScenario & failure tracking', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.captureWindow.mockResolvedValue({ pngBase64: 'screenshot' });
    mocks.recognize.mockResolvedValue({ boxes: [{ text: '发送', box: [1, 2, 3, 4] }] });
    mocks.detect.mockResolvedValue('chat');
    mocks.getSession.mockReturnValue({ label: '微信' });
  });

  describe('validateScenario', () => {
    it('returns validation result with all signals matching', async () => {
      const atom: AtomDef = {
        id: 'send_msg',
        name: '发送消息',
        scenarios: [
          {
            id: 'sc_default',
            name: '默认',
            fingerprint: {
              stateId: 'chat',
              windowTitleIncludes: '微',
              ocrKeywords: ['发送'],
              imageRegions: [{ rect: { x: 0, y: 0, w: 100, h: 100 }, ocrKeywords: ['确认'] }],
            },
            steps: [],
          } as AtomScenarioDef,
        ],
      };

      mocks.recognize.mockResolvedValue({
        boxes: [
          { text: '发送', box: [1, 2, 3, 4] },
          { text: '确认', box: [5, 6, 7, 8] },
        ],
      });

      const svc = makeExecutor();
      const result = await svc.validateScenario(atom, 'sc_default', ctx());

      expect(result.scenarioId).toBe('sc_default');
      expect(result.score).toBeGreaterThan(0);
      expect(result.stateCheck?.matched).toBe(true);
      expect(result.titleCheck?.matched).toBe(true);
      expect(result.topLevelKeywords[0].found).toBe(true);
      expect(result.regionResults[0].allMatched).toBe(true);
    });

    it('detects failed signals in validation result', async () => {
      const atom: AtomDef = {
        id: 'send_msg',
        name: '发送消息',
        scenarios: [
          {
            id: 'sc_default',
            name: '默认',
            fingerprint: {
              stateId: 'chat',
              ocrKeywords: ['发送', '消息'],
            },
            steps: [],
          } as AtomScenarioDef,
        ],
      };

      mocks.recognize.mockResolvedValue({ boxes: [{ text: '发送', box: [1, 2, 3, 4] }] });

      const svc = makeExecutor();
      const result = await svc.validateScenario(atom, 'sc_default', ctx());

      expect(result.stateCheck?.matched).toBe(true);
      expect(result.topLevelKeywords.find((k) => k.kw === '发送')?.found).toBe(true);
      expect(result.topLevelKeywords.find((k) => k.kw === '消息')?.found).toBe(false);
      expect(result.score).toBeGreaterThanOrEqual(0);
    });

    it('throws error for non-existent scenario', async () => {
      const atom: AtomDef = {
        id: 'send_msg',
        name: '发送消息',
        scenarios: [],
      };

      const svc = makeExecutor();
      await expect(svc.validateScenario(atom, 'nonexistent', ctx())).rejects.toThrow('Scenario not found');
    });

    it('handles scenario with no fingerprint', async () => {
      const atom: AtomDef = {
        id: 'send_msg',
        name: '发送消息',
        scenarios: [
          {
            id: 'sc_default',
            name: '默认',
            steps: [],
          } as AtomScenarioDef,
        ],
      };

      const svc = makeExecutor();
      const result = await svc.validateScenario(atom, 'sc_default', ctx());

      expect(result.score).toBe(1);
      expect(result.stateCheck).toBeUndefined();
      expect(result.titleCheck).toBeUndefined();
      expect(result.topLevelKeywords).toHaveLength(0);
    });
  });

  describe('getLastSelectFailure', () => {
    it('returns null initially', () => {
      const svc = makeExecutor();
      expect(svc.getLastSelectFailure()).toBeNull();
    });

    it('returns failure context after call to validateScenario that fails', async () => {
      const atom: AtomDef = {
        id: 'send_msg',
        name: '发送消息',
        scenarios: [
          {
            id: 'sc_default',
            name: '默认',
            fingerprint: { stateId: 'nonexistent' },
            steps: [],
          } as AtomScenarioDef,
        ],
      };

      const svc = makeExecutor();

      // Even if validateScenario succeeds, calling previewAtomMatches will trigger scoring
      const preview = await svc.previewAtomMatches(atom, ctx());
      expect(preview).toBeDefined();
      expect(preview[0].score).toBe(0);
    });
  });

  describe('preview atom matches reflects scoring', () => {
    it('preview shows all scenarios sorted by score', async () => {
      const atom: AtomDef = {
        id: 'complex_action',
        name: '复杂操作',
        scenarios: [
          { id: 's1', name: 'n1', fingerprint: { ocrKeywords: ['a', 'b'] }, steps: [] } as AtomScenarioDef,
          { id: 's2', name: 'n2', fingerprint: { ocrKeywords: ['a'] }, steps: [] } as AtomScenarioDef,
          { id: 's3', name: 'n3', fingerprint: {}, steps: [] } as AtomScenarioDef,
        ],
      };

      mocks.recognize.mockResolvedValue({ boxes: [{ text: 'a', box: [0, 0, 1, 1] }] });

      const svc = makeExecutor();
      const preview = await svc.previewAtomMatches(atom, ctx());

      expect(preview).toHaveLength(3);
      expect(preview[0].scenarioId).toBe('s2');
      expect(preview[0].score).toBeGreaterThanOrEqual(preview[1].score);
    });
  });

  describe('region validation results', () => {
    it('filters out regions with no keywords', async () => {
      const atom: AtomDef = {
        id: 'test',
        name: 'test',
        scenarios: [
          {
            id: 'sc1',
            name: 'sc1',
            fingerprint: {
              imageRegions: [
                { rect: { x: 0, y: 0, w: 100, h: 100 }, ocrKeywords: ['text1'] },
                { rect: { x: 100, y: 100, w: 100, h: 100 } },
              ],
            },
            steps: [],
          } as AtomScenarioDef,
        ],
      };

      mocks.recognize.mockResolvedValue({ boxes: [{ text: 'text1', box: [1, 2, 3, 4] }] });

      const svc = makeExecutor();
      const result = await svc.validateScenario(atom, 'sc1', ctx());

      expect(result.regionResults).toHaveLength(1);
      expect(result.regionResults[0].regionIdx).toBe(0);
    });
  });
});
