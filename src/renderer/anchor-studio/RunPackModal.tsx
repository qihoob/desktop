import React, { useEffect } from 'react';
import { Button, Form, Input, Modal, Tooltip } from 'antd';
import { RobotOutlined } from '@ant-design/icons';

interface Props {
  open: boolean;
  packName: string;
  variables: string[];
  onRun: (vars: Record<string, string>) => void;
  onCancel: () => void;
}

export function RunPackModal({ open, packName, variables, onRun, onCancel }: Props): React.ReactElement {
  const [form] = Form.useForm<Record<string, string>>();

  const hasVars = variables.length > 0;

  useEffect(() => {
    if (open) form.resetFields();
  }, [open, form]);

  const handleOk = async () => {
    if (!hasVars) { onRun({}); return; }
    const values = await form.validateFields();
    onRun(values);
  };

  return (
    <Modal
      open={open}
      title={`运行「${packName}」`}
      onCancel={onCancel}
      destroyOnHidden
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Tooltip title="对接AI智能体后，变量值将由后台自动提供，无需手填。当前尚未对接。">
            <span>
              <Button icon={<RobotOutlined />} disabled style={{ pointerEvents: 'none' }}>
                AI自动填充（待对接）
              </Button>
            </span>
          </Tooltip>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button onClick={onCancel}>取消</Button>
            <Button type="primary" onClick={() => { void handleOk(); }}>
              运行
            </Button>
          </div>
        </div>
      }
    >
      {hasVars ? (
        <>
          <div style={{ fontSize: 13, color: '#666', marginBottom: 16 }}>
            此流程包含 <b>{variables.length}</b> 个变量，运行前请填写：
          </div>
          <Form form={form} layout="vertical" size="small">
            {variables.map((v, i) => (
              <Form.Item
                key={v}
                name={v}
                label={v}
                rules={[{ required: true, message: `请填写「${v}」` }]}
              >
                <Input placeholder={`{${v}}`} autoFocus={i === 0} />
              </Form.Item>
            ))}
          </Form>
        </>
      ) : (
        <div style={{ fontSize: 13, color: '#666', lineHeight: 1.7 }}>
          此流程没有定义变量。<br />
          如需运行时填入参数（例如联系人名字、消息内容），请在「查看步骤」抽屉里给输入步骤的文字写上 <b style={{ color: '#1677ff' }}>{'{变量名}'}</b>，例如 <b>{'{联系人}'}</b>。<br /><br />
          确认直接运行「{packName}」？
        </div>
      )}
    </Modal>
  );
}
