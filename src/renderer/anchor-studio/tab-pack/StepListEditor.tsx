import React from 'react';
import {
  Button, Input, InputNumber, Select, Space, Switch, Tag, Tooltip,
} from 'antd';
import {
  ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined, EditOutlined, PlusOutlined,
} from '@ant-design/icons';
import type {
  PackStep,
  StepCondition,
  StepConditionExpect,
  StepRegion,
  StepType,
} from '../types';
import { COLOR } from '../../styles/theme';

const STEP_COLORS: Record<StepType, string> = {
  click: 'blue',
  input: 'green',
  scroll: 'gold',
  pressKey: 'orange',
  waitForState: 'purple',
  waitForAnchor: 'cyan',
  delay: 'default',
  if: 'magenta',
  callAtom: 'lime',
  wait: 'geekblue',
  assertState: 'purple',
  ocrSearch: 'volcano',
  ocrExtract: 'volcano',
  loop: 'processing',
  break: 'red',
  return: 'red',
  setVar: 'gold',
  findTemplate: 'volcano',
  clickAt: 'blue',
  extractContactCard: 'cyan',
  apiCall: 'geekblue',
  captureScreenshot: 'cyan',
};

const STEP_LABELS: Record<StepType, string> = {
  click: '点击',
  input: '输入',
  scroll: '滚动',
  pressKey: '按键',
  waitForState: '等待状态',
  waitForAnchor: '等待锚点',
  delay: '延时',
  if: '条件分支',
  callAtom: '调用原子',
  wait: '等待条件',
  assertState: '断言状态',
  ocrSearch: 'OCR 搜索',
  ocrExtract: 'OCR 提取',
  loop: '循环',
  break: '跳出循环',
  return: '返回',
  setVar: '设变量',
  findTemplate: '找模板',
  clickAt: '偏移点击',
  extractContactCard: '提取名片',
  apiCall: 'API 调用',
  captureScreenshot: '截图',
};

const STEP_TYPES: StepType[] = ['click', 'input', 'scroll', 'pressKey', 'waitForState', 'waitForAnchor', 'delay', 'if', 'callAtom', 'wait', 'assertState', 'ocrSearch', 'ocrExtract', 'loop', 'break', 'return', 'setVar', 'captureScreenshot'];
const DEBOUNCED_STEP_FIELDS: Array<keyof PackStep> = ['label', 'text', 'key', 'value', 'query', 'variable', 'atomId', 'scenarioId', 'condition'];
const CONDITION_LABELS: Record<StepConditionExpect, string> = {
  contains: 'OCR 包含',
  not_contains: 'OCR 不包含',
  equals: 'OCR 等于',
  state_is: '状态等于',
  var_equals: '变量等于',
  var_set: '变量已设置',
};

export interface StepOption {
  value: string;
  label: string;
}

export interface StepListEditorChangeOptions {
  debounce?: boolean;
}

interface StepListEditorProps {
  steps: PackStep[];
  anchorOptions: StepOption[];
  stateOptions: StepOption[];
  onChange: (steps: PackStep[], options?: StepListEditorChangeOptions) => void;
  addButtonText?: string;
  emptyText?: string;
  title?: string;
  nested?: boolean;
  showAddButton?: boolean;
  onOpenLegacy?: (step: PackStep) => void;
}

interface StepRowProps {
  step: PackStep;
  index: number;
  total: number;
  anchorOptions: StepOption[];
  stateOptions: StepOption[];
  onUpdate: (patch: Partial<PackStep>, options?: StepListEditorChangeOptions) => void;
  onDelete: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onOpenLegacy?: (step: PackStep) => void;
}

interface StepFieldsProps {
  step: PackStep;
  anchorOptions: StepOption[];
  stateOptions: StepOption[];
  onUpdate: (patch: Partial<PackStep>, options?: StepListEditorChangeOptions) => void;
  onOpenLegacy?: (step: PackStep) => void;
}

function createStep(type: StepType = 'click'): PackStep {
  return { id: `step_${String(Date.now())}_${Math.random().toString(36).slice(2, 8)}`, type };
}

function createDefaultCondition(): StepCondition {
  return { expect: 'contains', value: '' };
}

function createDefaultRegion(): StepRegion {
  return { x: 0, y: 0, w: 100, h: 100 };
}

function shouldDebounceStepPatch(patch: Partial<PackStep>): boolean {
  return DEBOUNCED_STEP_FIELDS.some((field) => field in patch);
}

function applyStepType(step: PackStep, type: StepType): PackStep {
  const next: PackStep = { ...step, type };
  if (type === 'if') {
    return {
      ...next,
      condition: next.condition ?? createDefaultCondition(),
      then: next.then ?? [],
      else: next.else ?? [],
    };
  }
  if (type === 'loop') {
    return {
      ...next,
      steps: next.steps ?? [],
      times: next.times ?? 1,
    };
  }
  if (type === 'wait') {
    return {
      ...next,
      timeoutMs: next.timeoutMs ?? 5000,
      pollMs: next.pollMs ?? 300,
    };
  }
  if (type === 'ocrSearch') {
    return {
      ...next,
      matchIndex: next.matchIndex ?? 0,
    };
  }
  return next;
}

function buildCondition(expect: StepConditionExpect, current?: StepCondition): StepCondition {
  if (expect === 'var_set') {
    return { expect, variable: current?.variable };
  }
  if (expect === 'var_equals') {
    return { expect, variable: current?.variable, value: current?.value };
  }
  return { expect, value: current?.value };
}

function editableWithLegacy(stepType: StepType): boolean {
  return stepType === 'click' || stepType === 'input' || stepType === 'scroll' || stepType === 'waitForAnchor';
}

export function StepListEditor({
  steps,
  anchorOptions,
  stateOptions,
  onChange,
  addButtonText = '添加步骤',
  emptyText = '暂无步骤',
  title,
  nested = false,
  showAddButton = true,
  onOpenLegacy,
}: StepListEditorProps): React.ReactElement {
  const handleAddStep = () => {
    onChange([...steps, createStep()]);
  };

  const containerStyle = nested
    ? {
      borderLeft: `2px solid ${COLOR.borderDefault}`,
      marginLeft: 8,
      paddingLeft: 12,
    }
    : undefined;

  return (
    <div style={containerStyle}>
      {(title || showAddButton) && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          marginBottom: 8,
        }}>
          {title ? <span style={{ fontSize: 12, fontWeight: 600, color: COLOR.textSecondary }}>{title}</span> : <span />}
          {showAddButton && (
            <Button size="small" type="primary" icon={<PlusOutlined />} onClick={handleAddStep}>
              {addButtonText}
            </Button>
          )}
        </div>
      )}

      {steps.length === 0 ? (
        <div style={{
          fontSize: 12,
          color: COLOR.textTertiary,
          padding: nested ? '8px 0 12px' : '24px 0',
          textAlign: nested ? 'left' : 'center',
        }}>
          {emptyText}
        </div>
      ) : (
        steps.map((step, index) => (
          <StepRow
            key={step.id}
            step={step}
            index={index}
            total={steps.length}
            anchorOptions={anchorOptions}
            stateOptions={stateOptions}
            onUpdate={(patch, options) => {
              const nextSteps = steps.map((candidate, candidateIndex) => (
                candidateIndex === index ? { ...candidate, ...patch } : candidate
              ));
              onChange(nextSteps, options ?? (shouldDebounceStepPatch(patch) ? { debounce: true } : undefined));
            }}
            onDelete={() => {
              onChange(steps.filter((_, candidateIndex) => candidateIndex !== index));
            }}
            onMoveUp={() => {
              const nextSteps = [...steps];
              const [moved] = nextSteps.splice(index, 1);
              nextSteps.splice(index - 1, 0, moved);
              onChange(nextSteps);
            }}
            onMoveDown={() => {
              const nextSteps = [...steps];
              const [moved] = nextSteps.splice(index, 1);
              nextSteps.splice(index + 1, 0, moved);
              onChange(nextSteps);
            }}
            onOpenLegacy={onOpenLegacy}
          />
        ))
      )}
    </div>
  );
}

function StepRow({
  step,
  index,
  total,
  anchorOptions,
  stateOptions,
  onUpdate,
  onDelete,
  onMoveUp,
  onMoveDown,
  onOpenLegacy,
}: StepRowProps): React.ReactElement {
  const nextTypePatch = (type: StepType): Partial<PackStep> => {
    const nextStep = applyStepType(step, type);
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { id: _id, ...patch } = nextStep;
    return patch;
  };

  return (
    <div style={{
      display: 'flex',
      alignItems: 'flex-start',
      gap: 8,
      padding: '10px 12px',
      marginBottom: 8,
      background: COLOR.bgSurface,
      border: `1px solid ${COLOR.borderDefault}`,
      borderRadius: 6,
    }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flexShrink: 0 }}>
        <span style={{ fontSize: 11, color: COLOR.textTertiary, textAlign: 'center', width: 24 }}>{index + 1}</span>
        <Tooltip title="上移"><Button size="small" type="text" icon={<ArrowUpOutlined />} disabled={index === 0} onClick={onMoveUp} /></Tooltip>
        <Tooltip title="下移"><Button size="small" type="text" icon={<ArrowDownOutlined />} disabled={index === total - 1} onClick={onMoveDown} /></Tooltip>
      </div>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Tag color={STEP_COLORS[step.type]} style={{ marginRight: 0 }}>{STEP_LABELS[step.type]}</Tag>
          <Select
            size="small"
            value={step.type}
            onChange={(value) => { onUpdate(nextTypePatch(value)); }}
            options={STEP_TYPES.map((type) => ({ value: type, label: STEP_LABELS[type] }))}
            style={{ width: 130 }}
          />
          <Input
            size="small"
            value={step.label ?? ''}
            onChange={(event) => { onUpdate({ label: event.target.value || undefined }); }}
            placeholder="步骤备注（可选）"
            style={{ flex: 1 }}
          />
          {onOpenLegacy && editableWithLegacy(step.type) && (
            <Tooltip title={step.anchorId ? '跳到坐标校准精调当前锚点' : '当前步骤还没有锚点可精调'}>
              <Button
                size="small"
                type="text"
                icon={<EditOutlined />}
                disabled={!step.anchorId || !onOpenLegacy}
                onClick={() => { onOpenLegacy(step); }}
              />
            </Tooltip>
          )}
        </div>

        <StepFields
          step={step}
          anchorOptions={anchorOptions}
          stateOptions={stateOptions}
          onUpdate={onUpdate}
          onOpenLegacy={onOpenLegacy}
        />
      </div>

      <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={onDelete} />
    </div>
  );
}

function StepFields({ step, anchorOptions, stateOptions, onUpdate, onOpenLegacy }: StepFieldsProps): React.ReactElement | null {
  if (step.type === 'click' || step.type === 'waitForAnchor') {
    return (
      <Space size={8} wrap>
        <span style={{ fontSize: 12, color: COLOR.textSecondary }}>锚点：</span>
        <Select
          size="small"
          value={step.anchorId}
          onChange={(value) => { onUpdate({ anchorId: value }); }}
          options={anchorOptions}
          style={{ width: 200 }}
          placeholder="选择锚点"
          allowClear
        />
        {step.type === 'waitForAnchor' && (
          <>
            <span style={{ fontSize: 12, color: COLOR.textSecondary }}>超时(ms)：</span>
            <InputNumber
              size="small"
              value={step.timeoutMs ?? 5000}
              min={500}
              step={500}
              onChange={(value) => { onUpdate({ timeoutMs: value ?? 5000 }); }}
              style={{ width: 100 }}
            />
          </>
        )}
      </Space>
    );
  }

  if (step.type === 'input') {
    return (
      <Space size={8} wrap>
        <span style={{ fontSize: 12, color: COLOR.textSecondary }}>锚点：</span>
        <Select
          size="small"
          value={step.anchorId}
          onChange={(value) => { onUpdate({ anchorId: value }); }}
          options={anchorOptions}
          style={{ width: 180 }}
          placeholder="选择输入锚点"
          allowClear
        />
        <span style={{ fontSize: 12, color: COLOR.textSecondary }}>文本：</span>
        <Input
          size="small"
          value={step.text ?? ''}
          onChange={(event) => { onUpdate({ text: event.target.value }); }}
          placeholder="输入内容（支持 {var} 变量）"
          style={{ width: 220 }}
        />
        <Switch size="small" checked={step.clearFirst ?? false} onChange={(value) => { onUpdate({ clearFirst: value }); }} />
        <span style={{ fontSize: 12, color: COLOR.textSecondary }}>先清空</span>
      </Space>
    );
  }

  if (step.type === 'scroll') {
    return (
      <Space size={8} wrap>
        <span style={{ fontSize: 12, color: COLOR.textSecondary }}>锚点：</span>
        <Select
          size="small"
          value={step.anchorId}
          onChange={(value) => { onUpdate({ anchorId: value }); }}
          options={anchorOptions}
          style={{ width: 180 }}
          placeholder="选择列表锚点"
          allowClear
        />
        <Select
          size="small"
          value={step.direction ?? 'down'}
          onChange={(value) => { onUpdate({ direction: value }); }}
          options={[{ value: 'down', label: '↓ 向下' }, { value: 'up', label: '↑ 向上' }]}
          style={{ width: 90 }}
        />
        <Space.Compact>
          <InputNumber
            size="small"
            value={step.amount ?? 3}
            min={1}
            max={20}
            onChange={(value) => { onUpdate({ amount: value ?? 3 }); }}
            style={{ width: 78 }}
          />
          <span className="ant-input-group-addon">行</span>
        </Space.Compact>
      </Space>
    );
  }

  if (step.type === 'pressKey') {
    return (
      <Space size={8} wrap>
        <span style={{ fontSize: 12, color: COLOR.textSecondary }}>按键：</span>
        <Input
          size="small"
          value={step.key ?? ''}
          onChange={(event) => { onUpdate({ key: event.target.value }); }}
          placeholder="Enter / Tab / Escape"
          style={{ width: 180 }}
        />
      </Space>
    );
  }

  if (step.type === 'waitForState' || step.type === 'assertState') {
    return (
      <Space size={8} wrap>
        <span style={{ fontSize: 12, color: COLOR.textSecondary }}>目标状态：</span>
        <Select
          size="small"
          value={step.stateId}
          onChange={(value) => { onUpdate({ stateId: value }); }}
          options={stateOptions}
          style={{ width: 180 }}
          placeholder="选择状态"
          allowClear
        />
        {step.type === 'waitForState' && (
          <>
            <span style={{ fontSize: 12, color: COLOR.textSecondary }}>超时(ms)：</span>
            <InputNumber
              size="small"
              value={step.timeoutMs ?? 10000}
              min={1000}
              step={1000}
              onChange={(value) => { onUpdate({ timeoutMs: value ?? 10000 }); }}
              style={{ width: 100 }}
            />
          </>
        )}
      </Space>
    );
  }

  if (step.type === 'delay') {
    return (
      <Space size={8} wrap>
        <span style={{ fontSize: 12, color: COLOR.textSecondary }}>延时：</span>
        <Space.Compact>
          <InputNumber
            size="small"
            value={step.delayMs ?? 1000}
            min={100}
            step={100}
            onChange={(value) => { onUpdate({ delayMs: value ?? 1000 }); }}
            style={{ width: 100 }}
          />
          <span className="ant-input-group-addon">ms</span>
        </Space.Compact>
      </Space>
    );
  }

  if (step.type === 'setVar') {
    return (
      <Space size={8} wrap>
        <span style={{ fontSize: 12, color: COLOR.textSecondary }}>变量名：</span>
        <Input
          size="small"
          value={step.variable ?? ''}
          onChange={(event) => { onUpdate({ variable: event.target.value || undefined }); }}
          placeholder="例如 回复文本"
          style={{ width: 160 }}
        />
        <span style={{ fontSize: 12, color: COLOR.textSecondary }}>值：</span>
        <Input
          size="small"
          value={step.value ?? ''}
          onChange={(event) => { onUpdate({ value: event.target.value }); }}
          placeholder="支持 {var} 插值"
          style={{ width: 240 }}
        />
      </Space>
    );
  }

  if (step.type === 'ocrSearch') {
    return (
      <Space orientation="vertical" size={8} style={{ width: '100%' }}>
        <Space size={8} wrap>
          <span style={{ fontSize: 12, color: COLOR.textSecondary }}>搜索词：</span>
          <Input
            size="small"
            value={step.query ?? ''}
            onChange={(event) => { onUpdate({ query: event.target.value }); }}
            placeholder="例如 发送"
            style={{ width: 180 }}
          />
          <span style={{ fontSize: 12, color: COLOR.textSecondary }}>写入变量：</span>
          <Input
            size="small"
            value={step.variable ?? ''}
            onChange={(event) => { onUpdate({ variable: event.target.value || undefined }); }}
            placeholder="可选"
            style={{ width: 140 }}
          />
          <span style={{ fontSize: 12, color: COLOR.textSecondary }}>匹配序号：</span>
          <InputNumber
            size="small"
            value={step.matchIndex ?? 0}
            min={0}
            step={1}
            onChange={(value) => { onUpdate({ matchIndex: value ?? 0 }); }}
            style={{ width: 90 }}
          />
        </Space>
        <RegionEditor region={step.region} onChange={(region) => { onUpdate({ region }); }} />
      </Space>
    );
  }

  if (step.type === 'ocrExtract') {
    return (
      <Space orientation="vertical" size={8} style={{ width: '100%' }}>
        <Space size={8} wrap>
          <span style={{ fontSize: 12, color: COLOR.textSecondary }}>写入变量：</span>
          <Input
            size="small"
            value={step.variable ?? ''}
            onChange={(event) => { onUpdate({ variable: event.target.value || undefined }); }}
            placeholder="例如 全文"
            style={{ width: 160 }}
          />
        </Space>
        <RegionEditor region={step.region} onChange={(region) => { onUpdate({ region }); }} />
      </Space>
    );
  }

  if (step.type === 'captureScreenshot') {
    return (
      <Space orientation="vertical" size={8} style={{ width: '100%' }}>
        <Space size={8} wrap>
          <span style={{ fontSize: 12, color: COLOR.textSecondary }}>写入变量：</span>
          <Input
            size="small"
            value={step.variable ?? ''}
            onChange={(event) => { onUpdate({ variable: event.target.value || undefined }); }}
            placeholder="例如 名片截图"
            style={{ width: 160 }}
          />
        </Space>
        <RegionEditor region={step.region} onChange={(region) => { onUpdate({ region }); }} />
      </Space>
    );
  }

  if (step.type === 'wait') {
    return (
      <Space orientation="vertical" size={8} style={{ width: '100%' }}>
        <Space size={8} wrap>
          <span style={{ fontSize: 12, color: COLOR.textSecondary }}>超时(ms)：</span>
          <InputNumber
            size="small"
            value={step.timeoutMs ?? 5000}
            min={200}
            step={100}
            onChange={(value) => { onUpdate({ timeoutMs: value ?? 5000 }); }}
            style={{ width: 100 }}
          />
          <span style={{ fontSize: 12, color: COLOR.textSecondary }}>轮询(ms)：</span>
          <InputNumber
            size="small"
            value={step.pollMs ?? 300}
            min={100}
            step={100}
            onChange={(value) => { onUpdate({ pollMs: value ?? 300 }); }}
            style={{ width: 100 }}
          />
        </Space>
        <ConditionEditor
          condition={step.condition}
          stateOptions={stateOptions}
          onChange={(condition) => { onUpdate({ condition }, { debounce: true }); }}
        />
      </Space>
    );
  }

  if (step.type === 'loop') {
    return (
      <Space orientation="vertical" size={8} style={{ width: '100%' }}>
        <Space size={8} wrap>
          <span style={{ fontSize: 12, color: COLOR.textSecondary }}>循环次数：</span>
          <InputNumber
            size="small"
            value={step.times ?? 1}
            min={1}
            step={1}
            onChange={(value) => { onUpdate({ times: value ?? 1 }); }}
            style={{ width: 100 }}
          />
        </Space>
        <StepListEditor
          nested
          title="循环体"
          steps={step.steps ?? []}
          anchorOptions={anchorOptions}
          stateOptions={stateOptions}
          addButtonText="添加循环步骤"
          emptyText="循环体为空"
          onChange={(steps, options) => { onUpdate({ steps }, options); }}
          onOpenLegacy={onOpenLegacy}
        />
      </Space>
    );
  }

  if (step.type === 'callAtom') {
    return (
      <Space size={8} wrap>
        <span style={{ fontSize: 12, color: COLOR.textSecondary }}>原子 ID：</span>
        <Input
          size="small"
          value={step.atomId ?? ''}
          onChange={(event) => { onUpdate({ atomId: event.target.value || undefined }); }}
          placeholder="例如 评论回复"
          style={{ width: 180 }}
        />
        <span style={{ fontSize: 12, color: COLOR.textSecondary }}>场景 ID：</span>
        <Input
          size="small"
          value={step.scenarioId ?? ''}
          onChange={(event) => { onUpdate({ scenarioId: event.target.value || undefined }); }}
          placeholder="可选，留空自动匹配"
          style={{ width: 180 }}
        />
      </Space>
    );
  }

  if (step.type === 'return') {
    return (
      <Space size={8} wrap>
        <span style={{ fontSize: 12, color: COLOR.textSecondary }}>返回值：</span>
        <Input
          size="small"
          value={step.value ?? ''}
          onChange={(event) => { onUpdate({ value: event.target.value }); }}
          placeholder="可选"
          style={{ width: 220 }}
        />
      </Space>
    );
  }

  if (step.type === 'if') {
    return (
      <Space orientation="vertical" size={8} style={{ width: '100%' }}>
        <ConditionEditor
          required
          condition={step.condition}
          stateOptions={stateOptions}
          onChange={(condition) => { onUpdate({ condition }, { debounce: true }); }}
        />
        <StepListEditor
          nested
          title="命中分支"
          steps={step.then ?? []}
          anchorOptions={anchorOptions}
          stateOptions={stateOptions}
          addButtonText="添加命中步骤"
          emptyText="命中分支为空"
          onChange={(thenSteps, options) => { onUpdate({ then: thenSteps }, options); }}
          onOpenLegacy={onOpenLegacy}
        />
        <StepListEditor
          nested
          title="未命中分支"
          steps={step.else ?? []}
          anchorOptions={anchorOptions}
          stateOptions={stateOptions}
          addButtonText="添加未命中步骤"
          emptyText="未命中分支为空"
          onChange={(elseSteps, options) => { onUpdate({ else: elseSteps }, options); }}
          onOpenLegacy={onOpenLegacy}
        />
      </Space>
    );
  }

  return (
    <span style={{ fontSize: 12, color: COLOR.textTertiary }}>
      在循环内命中时跳出当前循环。
    </span>
  );
}

function ConditionEditor({
  condition,
  stateOptions,
  onChange,
  required = false,
}: {
  condition?: StepCondition;
  stateOptions: StepOption[];
  onChange: (condition?: StepCondition) => void;
  required?: boolean;
}): React.ReactElement {
  const enabled = required || Boolean(condition);
  const current = condition ?? createDefaultCondition();

  return (
    <Space orientation="vertical" size={6} style={{ width: '100%' }}>
      {!required && (
        <Space size={8} wrap>
          <Switch size="small" checked={enabled} onChange={(checked) => { onChange(checked ? createDefaultCondition() : undefined); }} />
          <span style={{ fontSize: 12, color: COLOR.textSecondary }}>启用条件</span>
          {!enabled && <span style={{ fontSize: 12, color: COLOR.textTertiary }}>关闭时按超时直接等待</span>}
        </Space>
      )}

      {enabled && (
        <Space size={8} wrap>
          <span style={{ fontSize: 12, color: COLOR.textSecondary }}>条件：</span>
          <Select
            size="small"
            value={current.expect}
            onChange={(expect) => { onChange(buildCondition(expect, current)); }}
            options={Object.entries(CONDITION_LABELS).map(([value, label]) => ({ value, label }))}
            style={{ width: 140 }}
          />
          {current.expect === 'state_is' ? (
            <Select
              size="small"
              value={current.value}
              onChange={(value) => { onChange({ ...current, value }); }}
              options={stateOptions}
              style={{ width: 180 }}
              placeholder="选择状态"
              allowClear
            />
          ) : current.expect === 'var_equals' ? (
            <>
              <Input
                size="small"
                value={current.variable ?? ''}
                onChange={(event) => { onChange({ ...current, variable: event.target.value || undefined }); }}
                placeholder="变量名"
                style={{ width: 160 }}
              />
              <Input
                size="small"
                value={current.value ?? ''}
                onChange={(event) => { onChange({ ...current, value: event.target.value }); }}
                placeholder="目标值"
                style={{ width: 180 }}
              />
            </>
          ) : current.expect === 'var_set' ? (
            <Input
              size="small"
              value={current.variable ?? ''}
              onChange={(event) => { onChange({ ...current, variable: event.target.value || undefined }); }}
              placeholder="变量名"
              style={{ width: 160 }}
            />
          ) : (
            <Input
              size="small"
              value={current.value ?? ''}
              onChange={(event) => { onChange({ ...current, value: event.target.value }); }}
              placeholder="匹配文本"
              style={{ width: 220 }}
            />
          )}
        </Space>
      )}
    </Space>
  );
}

function RegionEditor({
  region,
  onChange,
}: {
  region?: StepRegion;
  onChange: (region?: StepRegion) => void;
}): React.ReactElement {
  const enabled = Boolean(region);
  const current = region ?? createDefaultRegion();

  return (
    <Space orientation="vertical" size={6} style={{ width: '100%' }}>
      <Space size={8} wrap>
        <Switch size="small" checked={enabled} onChange={(checked) => { onChange(checked ? createDefaultRegion() : undefined); }} />
        <span style={{ fontSize: 12, color: COLOR.textSecondary }}>限定 OCR 区域</span>
      </Space>
      {enabled && (
        <Space size={8} wrap>
          <Space.Compact><span className="ant-input-group-addon">x</span><InputNumber size="small" value={current.x} min={0} onChange={(value) => { onChange({ ...current, x: value ?? 0 }); }} style={{ width: 90 }} /></Space.Compact>
          <Space.Compact><span className="ant-input-group-addon">y</span><InputNumber size="small" value={current.y} min={0} onChange={(value) => { onChange({ ...current, y: value ?? 0 }); }} style={{ width: 90 }} /></Space.Compact>
          <Space.Compact><span className="ant-input-group-addon">w</span><InputNumber size="small" value={current.w} min={1} onChange={(value) => { onChange({ ...current, w: value ?? 1 }); }} style={{ width: 100 }} /></Space.Compact>
          <Space.Compact><span className="ant-input-group-addon">h</span><InputNumber size="small" value={current.h} min={1} onChange={(value) => { onChange({ ...current, h: value ?? 1 }); }} style={{ width: 100 }} /></Space.Compact>
        </Space>
      )}
    </Space>
  );
}
