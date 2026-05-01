import React, { useEffect, useMemo, useState } from 'react';
import { useIpcOn } from '../shared/use-ipc-on';
import { Alert, Button, Form, Input, List, Modal, Popconfirm, Select, Space, Tag, Typography, message } from 'antd';
import { CaretRightOutlined, DeleteOutlined, PauseOutlined, PlusOutlined, StopOutlined } from '@ant-design/icons';
import {
  deleteStudioAtom,
  getNextSelectedSessionId,
  listStudioSessions,
  loadStudioAtoms,
  matchStudioAtom,
  runStudioAtom,
  saveStudioAtom,
  stopStudioPack,
  toggleStudioPackPause,
  type AtomMatchResult,
  type StudioSession,
} from './api';
import { useStudioStore } from './store';
import { useDebouncedPersist, useStudioAnchorOptions, useStudioStateOptions } from './hooks';
import type { AtomDef, AtomScenarioDef, AtomSubtype, PackStep } from './types';
import { ID_VALIDATION_RULE } from './constants';
import { COLOR } from '../styles/theme';
import { StepListEditor } from './tab-pack/StepListEditor';

const ATOM_SUBTYPE_OPTIONS: Array<{ value: AtomSubtype; label: string }> = [
  { value: 'linear', label: '线性 Atom' },
  { value: 'multi_scenario', label: '多场景 Atom' },
  { value: 'programmatic', label: '程序化 Atom' },
];

function normalizeFingerprint(
  patch: Partial<Pick<AtomScenarioDef, 'fingerprint'>> & { fingerprint?: AtomScenarioDef['fingerprint'] },
): Partial<Pick<AtomScenarioDef, 'fingerprint'>> {
  if (!('fingerprint' in patch)) return patch;
  const fingerprint = patch.fingerprint;
  if (!fingerprint) return { fingerprint: undefined };
  const next = {
    stateId: fingerprint.stateId || undefined,
    windowTitleIncludes: fingerprint.windowTitleIncludes || undefined,
    ocrKeywords: fingerprint.ocrKeywords?.length ? fingerprint.ocrKeywords : undefined,
  };
  return {
    fingerprint: next.stateId || next.windowTitleIncludes || next.ocrKeywords?.length ? next : undefined,
  };
}

export function AtomLibraryTab(): React.ReactElement {
  const activeGroupId = useStudioStore((state) => state.activeGroupId);
  const atoms = useStudioStore((state) => state.atoms);
  const activeAtomId = useStudioStore((state) => state.activeAtomId);
  const setAtoms = useStudioStore((state) => state.setAtoms);
  const setActiveAtom = useStudioStore((state) => state.setActiveAtom);
  const addAtom = useStudioStore((state) => state.addAtom);
  const removeAtom = useStudioStore((state) => state.removeAtom);
  const updateAtom = useStudioStore((state) => state.updateAtom);
  const addAtomScenario = useStudioStore((state) => state.addAtomScenario);
  const [createOpen, setCreateOpen] = useState(false);
  const [scenarioOpen, setScenarioOpen] = useState(false);
  const [atomForm] = Form.useForm();
  const [scenarioForm] = Form.useForm();
  const [sessions, setSessions] = useState<StudioSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [matchResults, setMatchResults] = useState<Record<string, AtomMatchResult[]>>({});
  const [matchingAtomId, setMatchingAtomId] = useState<string | null>(null);
  const [runningAtomId, setRunningAtomId] = useState<string | null>(null);

  useEffect(() => {
    if (!activeGroupId) return;
    void loadStudioAtoms().then(setAtoms).catch(() => {
      void message.error('加载 Atom 列表失败');
    });
  }, [activeGroupId, setAtoms]);

  useEffect(() => {
    if (!activeGroupId) {
      setSessions([]);
      setSelectedSessionId(null);
      return;
    }
    void listStudioSessions().then((all) => {
      const next = all.filter((session) => session.groupId === activeGroupId);
      setSessions(next);
      setSelectedSessionId((prev) => getNextSelectedSessionId(next, prev));
    }).catch(() => {
      void message.error('加载会话列表失败');
    });
  }, [activeGroupId]);

  useIpcOn<StudioSession[]>('sessions:update', (updated) => {
    const next = updated.filter((session) => session.groupId === activeGroupId);
    setSessions(next);
    setSelectedSessionId((prev) => getNextSelectedSessionId(next, prev));
  });

  const activeAtom = useMemo(
    () => atoms.find((atom) => atom.id === activeAtomId) ?? null,
    [atoms, activeAtomId],
  );

  const selectedSession = useMemo(
    () => sessions.find((session) => session.sessionId === selectedSessionId) ?? null,
    [sessions, selectedSessionId],
  );

  const selectedStatus = selectedSession?.packStatus ?? 'idle';
  const stateOptions = useStudioStateOptions();
  const anchorOptions = useStudioAnchorOptions();

  const persistAtom = useDebouncedPersist((atom: AtomDef) => {
    updateAtom(atom.id, atom);
    void saveAtomWithFeedback(atom);
  });

  const saveAtomWithFeedback = async (atom: AtomDef) => {
    try {
      await saveStudioAtom(atom);
    } catch {
      void message.error('保存 Atom 失败');
    }
  };

  const updateScenario = (scenarioId: string, patch: Partial<AtomScenarioDef>, options?: { debounce?: boolean }) => {
    if (!activeAtom) return;
    const normalizedPatch = {
      ...patch,
      ...normalizeFingerprint(patch),
    };
    const nextAtom: AtomDef = {
      ...activeAtom,
      scenarios: activeAtom.scenarios.map((scenario) => (
        scenario.id === scenarioId ? { ...scenario, ...normalizedPatch } : scenario
      )),
    };
    persistAtom(nextAtom, options);
  };

  const updateAtomPatch = (patch: Partial<AtomDef>, options?: { debounce?: boolean }) => {
    if (!activeAtom) return;
    const nextAtom: AtomDef = { ...activeAtom, ...patch };
    persistAtom(nextAtom, options);
  };

  const handleCreateAtom = async () => {
    const values = await atomForm.validateFields() as { id: string; name: string; description?: string };
    const atom: AtomDef = {
      id: values.id,
      name: values.name,
      description: values.description,
      subtype: 'multi_scenario',
      scenarios: [],
    };
    addAtom(atom);
    await saveAtomWithFeedback(atom);
    atomForm.resetFields();
    setCreateOpen(false);
  };

  const handleCreateScenario = async () => {
    if (!activeAtom) return;
    const values = await scenarioForm.validateFields() as {
      id: string;
      name: string;
      stateId?: string;
      windowTitleIncludes?: string;
      ocrKeywords?: string;
      expectedEndState?: string;
    };
    const fingerprint = {
      stateId: values.stateId || undefined,
      windowTitleIncludes: values.windowTitleIncludes || undefined,
      ocrKeywords: values.ocrKeywords?.split(/\s+/).filter(Boolean),
    };
    const scenario: AtomScenarioDef = {
      id: values.id,
      name: values.name,
      expectedEndState: values.expectedEndState,
      ...normalizeFingerprint({ fingerprint }),
      steps: [],
    };
    addAtomScenario(activeAtom.id, scenario);
    const nextAtom: AtomDef = {
      ...activeAtom,
      scenarios: [...activeAtom.scenarios, scenario],
    };
    await saveAtomWithFeedback(nextAtom);
    scenarioForm.resetFields();
    setScenarioOpen(false);
  };

  const updateScenarioSteps = (scenario: AtomScenarioDef, steps: PackStep[], options?: { debounce?: boolean }) => {
    updateScenario(scenario.id, { steps }, options);
  };

  const handleMatch = async () => {
    if (!activeAtom || !selectedSessionId) {
      void message.warning('请先选择会话');
      return;
    }
    setMatchingAtomId(activeAtom.id);
    try {
      const matches = await matchStudioAtom(selectedSessionId, activeAtom.id);
      setMatchResults((prev) => ({ ...prev, [activeAtom.id]: matches }));
      void message.success('已刷新场景匹配分数');
    } catch (error) {
      void message.error(String(error));
    } finally {
      setMatchingAtomId(null);
    }
  };

  const handleRunAtom = async (scenarioId?: string) => {
    if (!activeAtom || !selectedSessionId) {
      void message.warning('请先选择会话');
      return;
    }
    setRunningAtomId(activeAtom.id);
    try {
      const result = await runStudioAtom(selectedSessionId, activeAtom.id, scenarioId, {});
      setMatchResults((prev) => ({
        ...prev,
        [activeAtom.id]: (prev[activeAtom.id] ?? []).map((item) => ({ ...item, selected: item.scenarioId === result.scenarioId })),
      }));
      void message.success(`Atom 执行完成：${result.scenarioName}`);
    } catch (error) {
      void message.error(String(error));
    } finally {
      setRunningAtomId(null);
    }
  };

  const handleStop = async () => {
    if (!selectedSessionId) return;
    await stopStudioPack(selectedSessionId);
  };

  const handleTogglePause = async () => {
    if (!selectedSessionId || !selectedSession) return;
    await toggleStudioPackPause(selectedSessionId, selectedSession.packStatus !== 'paused');
  };

  const scenarioMatches = activeAtom ? (matchResults[activeAtom.id] ?? []) : [];
  const isProgrammatic = activeAtom?.subtype === 'programmatic';

  return (
    <div style={{ display: 'flex', height: '100%', overflow: 'hidden' }}>
      <div style={{ width: 240, borderRight: `1px solid ${COLOR.borderDefault}`, display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
        <div style={{ padding: '8px 12px', borderBottom: `1px solid ${COLOR.borderDefault}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ color: COLOR.textSecondary, fontSize: 12 }}>原子 ({atoms.length})</span>
          <Button size="small" type="primary" icon={<PlusOutlined />} onClick={() => { setCreateOpen(true); }}>新建</Button>
        </div>
        <div style={{ flex: 1, overflowY: 'auto' }}>
          <List
            size="small"
            locale={{ emptyText: activeGroupId ? '当前 Group 还没有 Atom。' : '请先选择 Group。' }}
            dataSource={atoms}
            renderItem={(atom) => {
              return (
                <List.Item
                  style={{
                    padding: '8px 12px',
                    background: atom.id === activeAtomId ? COLOR.bgHover : 'transparent',
                    cursor: 'pointer',
                  }}
                  onClick={() => {
                    setActiveAtom(atom.id);
                  }}
                  actions={[
                    <Popconfirm
                      key="delete"
                      title="删除 Atom？"
                      onConfirm={() => {
                        void deleteStudioAtom(atom.id).then(() => {
                          removeAtom(atom.id);
                        });
                      }}
                    >
                      <Button
                        size="small"
                        type="text"
                        danger
                        icon={<DeleteOutlined />}
                        onClick={(e) => {
                          e.stopPropagation();
                        }}
                      />
                    </Popconfirm>,
                  ]}
                >
                  <Space orientation="vertical" size={2} style={{ width: '100%' }}>
                    <span style={{ fontSize: 12, fontWeight: 600, color: COLOR.textPrimary }}>{atom.name}</span>
                    <Space size={6} wrap>
                      <Tag>{atom.subtype ?? 'multi_scenario'}</Tag>
                      <span style={{ fontSize: 11, color: COLOR.textTertiary }}>{atom.scenarios.length} 个场景</span>
                    </Space>
                  </Space>
                </List.Item>
              );
            }}
          />
        </div>
      </div>

      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        {!activeAtom ? (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: COLOR.textTertiary }}>
            选择左侧 Atom 开始编辑
          </div>
        ) : (
          <>
            <div style={{ padding: '12px 16px', borderBottom: `1px solid ${COLOR.borderDefault}`, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <Input
                size="small"
                value={activeAtom.name}
                onChange={(e) => {
                  const name = e.target.value;
                  updateAtomPatch({ name }, { debounce: true });
                }}
                style={{ width: 220 }}
              />
              <Input
                size="small"
                value={activeAtom.description ?? ''}
                placeholder="描述（可选）"
                onChange={(e) => {
                  const description = e.target.value || undefined;
                  updateAtomPatch({ description }, { debounce: true });
                }}
                style={{ maxWidth: 280 }}
              />
              <Select
                size="small"
                value={activeAtom.subtype ?? 'multi_scenario'}
                options={ATOM_SUBTYPE_OPTIONS}
                style={{ width: 160 }}
                onChange={(subtype) => {
                  updateAtomPatch({ subtype });
                }}
              />
              <Input
                size="small"
                value={activeAtom.targetApp ?? ''}
                placeholder="目标应用（可选）"
                onChange={(e) => {
                  const targetApp = e.target.value || undefined;
                  updateAtomPatch({ targetApp }, { debounce: true });
                }}
                style={{ width: 160 }}
              />
              <Select
                size="small"
                value={activeAtom.expectedEndState}
                placeholder="Atom 终止状态"
                allowClear
                options={stateOptions}
                style={{ width: 160 }}
                onChange={(expectedEndState) => {
                  updateAtomPatch({ expectedEndState });
                }}
              />
              <div style={{ flex: 1 }} />
              {!isProgrammatic && (
                <Button size="small" type="primary" icon={<PlusOutlined />} onClick={() => { setScenarioOpen(true); }}>添加场景</Button>
              )}
            </div>

            <div style={{ padding: '12px 16px 0', flexShrink: 0 }}>
              <Alert
                type="info"
                showIcon
                title="Atom 测试与场景匹配"
                description="选择会话后可以先预览场景分数，再运行自动匹配或指定场景；programmatic Atom 直接执行顶层步骤。"
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 16px', flexShrink: 0, flexWrap: 'wrap' }}>
              <Select
                placeholder="选择会话"
                value={selectedSessionId}
                onChange={(value) => {
                  setSelectedSessionId(value);
                }}
                options={sessions.map((session) => ({ value: session.sessionId, label: `${session.label} (${session.groupId})` }))}
                style={{ width: 280 }}
                size="small"
              />
              <Tag color={selectedStatus === 'running' ? 'green' : selectedStatus === 'paused' ? 'gold' : selectedStatus === 'error' ? 'red' : 'default'}>
                {selectedStatus === 'running' ? '执行中' : selectedStatus === 'paused' ? '已暂停' : selectedStatus === 'error' ? '异常' : '空闲'}
              </Tag>
              {selectedSession?.currentPackage && <Typography.Text type="secondary">当前：{selectedSession.currentPackage}</Typography.Text>}
              <div style={{ flex: 1 }} />
              <Button size="small" onClick={() => void handleMatch()} loading={matchingAtomId === activeAtom.id} disabled={!selectedSession || selectedStatus === 'running'}>
                预览匹配
              </Button>
              <Button
                size="small"
                type="primary"
                icon={<CaretRightOutlined />}
                onClick={() => void handleRunAtom()}
                loading={runningAtomId === activeAtom.id}
                disabled={!selectedSession || selectedStatus === 'running'}
              >
                测试 Atom
              </Button>
              <Button
                size="small"
                icon={<PauseOutlined />}
                disabled={!selectedSession || (selectedStatus !== 'running' && selectedStatus !== 'paused')}
                onClick={() => {
                  void handleTogglePause();
                }}
              >
                {selectedStatus === 'paused' ? '恢复' : '暂停'}
              </Button>
              <Button
                size="small"
                danger
                icon={<StopOutlined />}
                disabled={!selectedSession || (selectedStatus !== 'running' && selectedStatus !== 'paused')}
                onClick={() => {
                  void handleStop();
                }}
              >
                停止
              </Button>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', padding: 16 }}>
              {isProgrammatic ? (
                <Space orientation="vertical" size={12} style={{ width: '100%' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Tag color="purple">programmatic</Tag>
                    {activeAtom.startFingerprint?.stateId && <Tag color="blue">起点 {activeAtom.startFingerprint.stateId}</Tag>}
                    {activeAtom.expectedEndState && <Tag color="cyan">终点 {activeAtom.expectedEndState}</Tag>}
                  </div>
                  <StepListEditor
                    title="程序步骤"
                    steps={activeAtom.steps ?? []}
                    anchorOptions={anchorOptions}
                    stateOptions={stateOptions}
                    addButtonText="添加程序步骤"
                    emptyText="当前 Atom 还没有程序步骤。"
                    onChange={(steps, options) => {
                      updateAtomPatch({ steps }, options);
                    }}
                  />
                </Space>
              ) : (
                <List
                  locale={{ emptyText: '当前 Atom 还没有场景。' }}
                  dataSource={activeAtom.scenarios}
                  renderItem={(scenario) => {
                    const match = scenarioMatches.find((item) => item.scenarioId === scenario.id);
                    return (
                      <List.Item
                        actions={[
                          <Button
                            key="run"
                            size="small"
                            type="link"
                            onClick={() => {
                              void handleRunAtom(scenario.id);
                            }}
                            disabled={!selectedSession || selectedStatus === 'running'}
                          >
                            测试该场景
                          </Button>,
                          <Popconfirm
                            key="delete"
                            title="删除场景？"
                            onConfirm={() => {
                              const nextAtom: AtomDef = {
                                ...activeAtom,
                                scenarios: activeAtom.scenarios.filter((item) => item.id !== scenario.id),
                              };
                              persistAtom(nextAtom);
                            }}
                          >
                            <Button size="small" type="text" danger icon={<DeleteOutlined />} />
                          </Popconfirm>,
                        ]}
                      >
                        <Space orientation="vertical" size={8} style={{ width: '100%' }}>
                          <Space size={8} wrap>
                            <Tag color="blue">{scenario.id}</Tag>
                            {match && <Tag color={match.selected ? 'green' : match.score > 0 ? 'gold' : 'default'}>score {match.score}</Tag>}
                            <Input
                              size="small"
                              value={scenario.name}
                              onChange={(e) => {
                                const name = e.target.value;
                                updateScenario(scenario.id, { name }, { debounce: true });
                              }}
                              style={{ width: 220 }}
                            />
                            <Select
                              size="small"
                              value={scenario.fingerprint?.stateId}
                              placeholder="起始状态"
                              allowClear
                              options={stateOptions}
                              style={{ width: 160 }}
                              onChange={(stateId) => {
                                updateScenario(scenario.id, { fingerprint: { ...scenario.fingerprint, stateId } });
                              }}
                            />
                            <Select
                              size="small"
                              value={scenario.expectedEndState}
                              placeholder="终止状态"
                              allowClear
                              options={stateOptions}
                              style={{ width: 160 }}
                              onChange={(expectedEndState) => {
                                updateScenario(scenario.id, { expectedEndState });
                              }}
                            />
                          </Space>
                          <Space size={8} wrap>
                            <Input
                              size="small"
                              value={scenario.fingerprint?.windowTitleIncludes ?? ''}
                              placeholder="窗口标题包含（可选）"
                              onChange={(e) => {
                                updateScenario(scenario.id, {
                                  fingerprint: {
                                    ...scenario.fingerprint,
                                    windowTitleIncludes: e.target.value || undefined,
                                  },
                                }, { debounce: true });
                              }}
                              style={{ width: 240 }}
                            />
                            <Input
                              size="small"
                              value={scenario.fingerprint?.ocrKeywords?.join(' ') ?? ''}
                              placeholder="OCR 关键词，空格分隔"
                              onChange={(e) => {
                                const ocrKeywords = e.target.value.split(/\s+/).filter(Boolean);
                                updateScenario(scenario.id, {
                                  fingerprint: {
                                    ...scenario.fingerprint,
                                    ocrKeywords: ocrKeywords.length ? ocrKeywords : undefined,
                                  },
                                }, { debounce: true });
                              }}
                            />
                          </Space>
                          <div style={{ fontSize: 12, color: COLOR.textTertiary }}>
                            {match
                              ? `当前匹配分数 ${String(match.score)}${match.selected ? '，将被自动命中。' : '。'}`
                              : `该场景当前有 ${String(scenario.steps.length)} 个步骤；会参与 Scenario Matcher 和 Atom Runtime。`}
                          </div>
                          <StepListEditor
                            nested
                            title="场景步骤"
                            steps={scenario.steps}
                            anchorOptions={anchorOptions}
                            stateOptions={stateOptions}
                            addButtonText="添加场景步骤"
                            emptyText="当前场景还没有步骤。"
                            onChange={(steps, options) => {
                              updateScenarioSteps(scenario, steps, options);
                            }}
                          />
                        </Space>
                      </List.Item>
                    );
                  }}
                />
              )}
            </div>
          </>
        )}
      </div>

      <Modal
        open={createOpen}
        onCancel={() => {
          setCreateOpen(false);
        }}
        onOk={() => {
          void handleCreateAtom();
        }}
        title="新建 Atom"
        okText="创建"
      >
        <Form form={atomForm} layout="vertical" size="small" style={{ marginTop: 12 }}>
          <Form.Item name="id" label="Atom 标识" rules={[{ required: true, ...ID_VALIDATION_RULE }]}>
            <Input placeholder="comment-reply / follow-user" />
          </Form.Item>
          <Form.Item name="name" label="名称" rules={[{ required: true }]}>
            <Input placeholder="评论回复 / 关注用户" />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input placeholder="可选描述" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        open={scenarioOpen}
        onCancel={() => {
          setScenarioOpen(false);
        }}
        onOk={() => {
          void handleCreateScenario();
        }}
        title="添加场景"
        okText="创建"
      >
        <Form form={scenarioForm} layout="vertical" size="small" style={{ marginTop: 12 }}>
          <Form.Item name="id" label="场景标识" rules={[{ required: true, ...ID_VALIDATION_RULE }]}>
            <Input placeholder="wechat-chat / xhs-comment" />
          </Form.Item>
          <Form.Item name="name" label="名称" rules={[{ required: true }]}>
            <Input placeholder="微信聊天窗 / 小红书评论区" />
          </Form.Item>
          <Form.Item name="stateId" label="起始状态">
            <Select options={stateOptions} allowClear />
          </Form.Item>
          <Form.Item name="windowTitleIncludes" label="窗口标题包含">
            <Input placeholder="例如 微信" />
          </Form.Item>
          <Form.Item name="ocrKeywords" label="OCR 关键词">
            <Input placeholder="空格分隔，例如 发送 消息" />
          </Form.Item>
          <Form.Item name="expectedEndState" label="终止状态">
            <Select options={stateOptions} allowClear />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
