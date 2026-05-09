import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { DoubleOcrService } from '../../toolkit/ocr/double-ocr.service';
import type { CoordinateMapService } from '../../toolkit/coordinate-map/coordinate-map.service';
import type { WebContentsAdapterService } from '../../toolkit/web-contents-adapter/web-contents-adapter.service';
import type { LockService } from '../window-bind/lock.service';
import type { StateDetectorService } from '../state/state-detector.service';
import type { PackResolverService } from '../resolver/pack-resolver.service';
import type { CheckpointService } from './checkpoint.service';
import type { AtomDef } from '@shared/anchor-studio-schema';

const mocks = vi.hoisted(() => ({
  getAnchor: vi.fn(),
  domClick: vi.fn(),
  evalJs: vi.fn(),
  domInput: vi.fn(),
  click: vi.fn(),
  rightClick: vi.fn(),
  scroll: vi.fn(),
  input: vi.fn(),
  pressKey: vi.fn(),
  captureWindow: vi.fn(),
  recognize: vi.fn(),
  detect: vi.fn(),
  resolveAtom: vi.fn(),
  getSession: vi.fn(),
}));

import { StepExecutorService } from './step-executor.service';

function makeExecutor(): StepExecutorService {
  return new StepExecutorService(
    { recognize: mocks.recognize } as unknown as DoubleOcrService,
    { getAnchor: mocks.getAnchor } as unknown as CoordinateMapService,
    { domClick: mocks.domClick, evalJs: mocks.evalJs, domInput: mocks.domInput } as unknown as WebContentsAdapterService,
    {
      click: mocks.click,
      rightClick: mocks.rightClick,
      scroll: mocks.scroll,
      input: mocks.input,
      pressKey: mocks.pressKey,
      captureWindow: mocks.captureWindow,
      getSession: mocks.getSession,
    } as unknown as LockService,
    { detect: mocks.detect } as unknown as StateDetectorService,
    { resolveAtom: mocks.resolveAtom } as unknown as PackResolverService,
    { isDone: vi.fn().mockReturnValue(false), markDone: vi.fn(), clearRun: vi.fn() } as unknown as CheckpointService,
  );
}

function ctx(overrides = {}) {
  return {
    sessionId: 's1',
    groupId: 'xhs-web',
    currentState: 'feed',
    variables: {},
    abortSignal: new AbortController().signal,
    ...overrides,
  };
}

describe('StepExecutorService — DomElement paths', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.captureWindow.mockResolvedValue({ pngBase64: 'img' });
    mocks.recognize.mockResolvedValue({ boxes: [] });
    mocks.getSession.mockReturnValue({ label: '微信聊天窗' });
  });

  it('execClick with DomElement calls domClick', async () => {
    mocks.getAnchor.mockReturnValue({ type: 'DomElement', selector: '.like-btn' });
    mocks.domClick.mockResolvedValue(undefined);

    const svc = makeExecutor();
    await svc.execute({ id: 'x', type: 'click', anchorId: 'like_btn' }, ctx());

    expect(mocks.domClick).toHaveBeenCalledWith('s1', '.like-btn');
    expect(mocks.click).not.toHaveBeenCalled();
  });

  it('execInput with DomElement calls webAdapter.domInput', async () => {
    mocks.getAnchor.mockReturnValue({ type: 'DomElement', selector: '.comment-input' });
    mocks.domInput.mockResolvedValue(undefined);

    const svc = makeExecutor();
    await svc.execute({ id: 'x', type: 'input', anchorId: 'comment_input', text: 'Hello' }, ctx());

    expect(mocks.domInput).toHaveBeenCalledWith('s1', '.comment-input', 'Hello', undefined);
    expect(mocks.input).not.toHaveBeenCalled();
  });

  it('execInput with DomElement and clearFirst passes clearFirst to domInput', async () => {
    mocks.getAnchor.mockReturnValue({ type: 'DomElement', selector: '.comment-input' });
    mocks.domInput.mockResolvedValue(undefined);

    const svc = makeExecutor();
    await svc.execute({ id: 'x', type: 'input', anchorId: 'comment_input', text: 'Hi', clearFirst: true }, ctx());

    expect(mocks.domInput).toHaveBeenCalledWith('s1', '.comment-input', 'Hi', true);
  });

  it('execScroll with DomElement calls evalJs scroll', async () => {
    mocks.getAnchor.mockReturnValue({ type: 'DomElement', selector: '.feed' });
    mocks.evalJs.mockResolvedValue(undefined);

    const svc = makeExecutor();
    await svc.execute({ id: 'x', type: 'scroll', anchorId: 'feed_list', direction: 'down', amount: 2 }, ctx());

    expect(mocks.evalJs).toHaveBeenCalledWith('s1', expect.stringContaining('scrollBy'));
    expect(mocks.scroll).not.toHaveBeenCalled();
  });

  it('execWaitForAnchor with DomElement polls DOM', async () => {
    mocks.getAnchor.mockReturnValue({ type: 'DomElement', selector: '.like-btn' });
    mocks.evalJs.mockResolvedValueOnce(false).mockResolvedValueOnce(true);

    const svc = makeExecutor();
    await svc.execute({ id: 'x', type: 'waitForAnchor', anchorId: 'like_btn', timeoutMs: 2000 }, ctx());

    expect(mocks.evalJs).toHaveBeenCalledTimes(2);
  });

  it('execClick with Point anchor calls mouse.click', async () => {
    mocks.getAnchor.mockReturnValue({ type: 'Point', x: 100, y: 200 });
    mocks.click.mockResolvedValue(undefined);

    const svc = makeExecutor();
    await svc.execute({ id: 'x', type: 'click', anchorId: 'btn' }, ctx());

    expect(mocks.click).toHaveBeenCalledWith('s1', { x: 100, y: 200 });
    expect(mocks.domClick).not.toHaveBeenCalled();
  });

  it('pressKey step calls lock.pressKey', async () => {
    const svc = makeExecutor();
    await svc.execute({ id: 'x', type: 'pressKey', key: 'Enter' }, ctx());
    expect(mocks.pressKey).toHaveBeenCalledWith('s1', 'Enter');
  });

  it('delay step sleeps', async () => {
    const start = Date.now();
    const svc = makeExecutor();
    await svc.execute({ id: 'x', type: 'delay', delayMs: 50 }, ctx());
    expect(Date.now() - start).toBeGreaterThanOrEqual(45);
  });

  it('throws on unknown step type', async () => {
    const svc = makeExecutor();
    await expect(svc.execute({ id: 'x', type: 'unknown' as unknown as 'delay' }, ctx())).rejects.toThrow('Unknown step type');
  });

  it('throws immediately if signal already aborted', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    const svc = makeExecutor();
    await expect(svc.execute({ id: 'x', type: 'delay', delayMs: 0 }, ctx({ abortSignal: ctrl.signal }))).rejects.toThrow('Aborted');
  });

  it('setVar interpolates existing variables', async () => {
    const svc = makeExecutor();
    const runtime = ctx({ variables: { name: 'Alice' } });
    await svc.execute({ id: 'x', type: 'setVar', variable: 'greeting', value: 'hi {name}' }, runtime);
    expect(runtime.variables.greeting).toBe('hi Alice');
  });

  it('return step sets returnValue', async () => {
    const svc = makeExecutor();
    const runtime = ctx();
    await svc.execute({ id: 'x', type: 'return', value: 'done' }, runtime);
    expect(runtime.returnValue).toBe('done');
  });

  it('assertState validates current detected state', async () => {
    mocks.detect.mockResolvedValue('chat');
    const svc = makeExecutor();
    const runtime = ctx({ currentState: 'feed' });
    await svc.execute({ id: 'x', type: 'assertState', stateId: 'chat' }, runtime);
    expect(runtime.currentState).toBe('chat');
  });

  it('wait returns immediately when condition is met', async () => {
    mocks.captureWindow.mockResolvedValue({ pngBase64: 'img' });
    mocks.recognize.mockResolvedValue({ boxes: [{ text: 'ready', confidence: 0.99, box: [0, 0, 10, 10] }] });
    const svc = makeExecutor();
    await expect(svc.execute({ id: 'x', type: 'wait', timeoutMs: 1000, pollMs: 10, condition: { expect: 'contains', value: 'ready' } }, ctx())).resolves.toBeUndefined();
  });

  it('ocrSearch stores matched text into variable', async () => {
    mocks.recognize.mockResolvedValue({
      boxes: [
        { text: '发送', confidence: 0.99, box: [0, 0, 10, 10] },
        { text: '发送给好友', confidence: 0.95, box: [0, 0, 20, 10] },
      ],
    });
    const svc = makeExecutor();
    const runtime = ctx();
    await svc.execute({ id: 'x', type: 'ocrSearch', query: '发送', variable: 'target', matchIndex: 1 }, runtime);
    expect(runtime.variables.target).toBe('发送给好友');
  });

  it('ocrExtract stores joined OCR text', async () => {
    mocks.recognize.mockResolvedValue({
      boxes: [
        { text: '你好', confidence: 0.99, box: [0, 0, 10, 10] },
        { text: '世界', confidence: 0.99, box: [20, 0, 30, 10] },
      ],
    });
    const svc = makeExecutor();
    const runtime = ctx();
    await svc.execute({ id: 'x', type: 'ocrExtract', variable: 'full_text' }, runtime);
    expect(runtime.variables.full_text).toBe('你好 世界');
  });

  it('loop exposes loop.index and stops on break', async () => {
    const svc = makeExecutor();
    const runtime = ctx();
    await svc.execute({
      id: 'loop1',
      type: 'loop',
      times: 3,
      steps: [
        { id: 'a', type: 'setVar', variable: 'lastIndex', value: '{loop.index}' },
        { id: 'b', type: 'break' },
        { id: 'c', type: 'setVar', variable: 'never', value: 'x' },
      ],
    }, runtime);
    expect(runtime.variables.lastIndex).toBe('0');
    expect(runtime.variables.never).toBeUndefined();
    expect(runtime.breakRequested).toBe(false);
  });

  it('callAtom selects matching scenario and executes child steps', async () => {
    mocks.resolveAtom.mockReturnValue({
      id: 'comment-reply',
      name: '评论回复',
      scenarios: [
        {
          id: 'chat',
          name: '聊天窗',
          fingerprint: { stateId: 'chat', ocrKeywords: ['发送'] },
          expectedEndState: 'done',
          steps: [{ id: 'child', type: 'setVar', variable: 'reply', value: 'ok' }],
        },
      ],
    });
    mocks.detect.mockResolvedValueOnce('chat').mockResolvedValueOnce('done');
    mocks.recognize.mockResolvedValue({ boxes: [{ text: '发送 消息', confidence: 0.99, box: [0, 0, 10, 10] }] });
    const svc = makeExecutor();
    const runtime = ctx({ currentState: 'chat' });
    await svc.execute({ id: 'x', type: 'callAtom', atomId: 'comment-reply' }, runtime);
    expect(runtime.variables.reply).toBe('ok');
    expect(runtime.currentState).toBe('done');
  });

  it('previewAtomMatches marks best scenario as selected', async () => {
    mocks.detect.mockResolvedValue('chat');
    mocks.recognize.mockResolvedValue({ boxes: [{ text: '发送 消息', confidence: 0.99, box: [0, 0, 10, 10] }] });
    const svc = makeExecutor();
    const matches = await svc.previewAtomMatches({
      id: 'comment-reply',
      name: '评论回复',
      scenarios: [
        { id: 'chat', name: '聊天窗', fingerprint: { stateId: 'chat', ocrKeywords: ['发送', '消息'] }, steps: [] },
        { id: 'feed', name: '动态页', fingerprint: { stateId: 'feed' }, steps: [] },
      ],
    }, { groupId: 'xhs-web', sessionId: 's1' });
    expect(matches[0]).toMatchObject({ scenarioId: 'chat', score: 5, selected: true });
    expect(matches[1]).toMatchObject({ scenarioId: 'feed', score: 0 });
  });

  it('runAtom supports programmatic subtype and emits trace', async () => {
    mocks.detect.mockResolvedValue('chat');
    mocks.recognize.mockResolvedValue({ boxes: [{ text: '发送', confidence: 0.99, box: [0, 0, 10, 10] }] });
    const svc = makeExecutor();
    const trace = vi.fn();
    const runtime = ctx({ currentState: 'chat', onTrace: trace });
    const result = await svc.runAtom({
      id: 'prog-1',
      name: '程序 Atom',
      subtype: 'programmatic',
      startFingerprint: { stateId: 'chat', ocrKeywords: ['发送'] },
      steps: [{ id: 'child', type: 'setVar', variable: 'result', value: 'ok' }],
      scenarios: [],
    } as unknown as AtomDef, undefined, runtime);
    expect(runtime.variables.result).toBe('ok');
    expect(result).toMatchObject({ scenarioName: '程序 Atom', selected: true, score: 4 });
    expect(trace).toHaveBeenCalledWith(expect.objectContaining({ type: 'atom_selected', atomId: 'prog-1' }));
  });
});
