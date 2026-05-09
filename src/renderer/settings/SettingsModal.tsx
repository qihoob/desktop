import React, { useState, useEffect } from 'react';
import { APP_VERSION } from '../shared/version';
import { Modal, Form, Input, Button, Space, message, Divider, Alert, Tabs } from 'antd';
import { CheckCircleOutlined, CloseCircleOutlined } from '@ant-design/icons';
import { App as AnchorStudioApp } from '../anchor-studio/App';

interface AppSettings {
  backendWsUrl: string;
  backendToken: string;
  backendHttpUrl: string;
  backendAccessToken: string;
}

interface LoginForm {
  restBaseUrl: string;
  email: string;
  password: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  initialTab?: 'connection' | 'studio';
}

type TestResult = 'idle' | 'testing' | 'ok' | 'fail' | 'partial';

export function SettingsModal({ open, onClose, initialTab = 'connection' }: Props): React.ReactElement {
  const [form] = Form.useForm<AppSettings>();
  const [loginForm] = Form.useForm<LoginForm>();
  const [saving, setSaving] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [testResult, setTestResult] = useState<TestResult>('idle');
  const [testDetail, setTestDetail] = useState('');
  const [activeTab, setActiveTab] = useState<'connection' | 'studio'>(initialTab);

  useEffect(() => {
    if (open) setActiveTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    void (async () => {
      const s = await window.electronAPI.invoke('settings:get') as AppSettings;
      form.setFieldsValue(s);
      if (s.backendHttpUrl) loginForm.setFieldValue('restBaseUrl', s.backendHttpUrl);
      else loginForm.setFieldValue('restBaseUrl', 'http://localhost:8000');
    })();
  }, [open, form, loginForm]);

  async function handleTestConnection(): Promise<void> {
    const values = form.getFieldsValue();
    if (!values.backendHttpUrl) {
      void message.warning('请先填写后端 HTTP 地址');
      return;
    }
    setTestResult('testing');
    setTestDetail('');
    try {
      const restRes = await fetch(`${values.backendHttpUrl}/health`, { signal: AbortSignal.timeout(5000) });
      const restOk = restRes.ok;
      const wsOk = values.backendWsUrl.startsWith('ws://') || values.backendWsUrl.startsWith('wss://');

      if (restOk && wsOk) {
        setTestResult('ok');
        setTestDetail('HTTP 和 WS 地址格式正确');
      } else if (restOk) {
        setTestResult('partial');
        setTestDetail(`HTTP 正常，WS 地址格式异常: ${values.backendWsUrl}`);
      } else {
        setTestResult('fail');
        setTestDetail(`HTTP 连接失败 (${String(restRes.status)})，请检查后端是否启动`);
      }
    } catch (e) {
      setTestResult('fail');
      setTestDetail(`连接超时或网络错误: ${String(e)}`);
    }
  }

  async function handleSave(): Promise<void> {
    const values = await form.validateFields();
    setSaving(true);
    try {
      await window.electronAPI.invoke('settings:save', values);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  async function handleFetchToken(): Promise<void> {
    const { restBaseUrl, email, password } = await loginForm.validateFields();
    setFetching(true);
    setTestResult('idle');
    try {
      let loginRes: Response;
      try {
        loginRes = await fetch(`${restBaseUrl}/api/v1/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        });
      } catch (e) {
        void message.error(`网络错误(登录): ${String(e)}`);
        return;
      }
      if (!loginRes.ok) {
        const body = await loginRes.text().catch(() => '');
        void message.error(`登录失败 ${String(loginRes.status)}: ${body.slice(0, 120)}`);
        return;
      }
      const { access_token } = await loginRes.json() as { access_token: string };

      let handshakeRes: Response;
      try {
        handshakeRes = await fetch(`${restBaseUrl}/api/v1/desktop/handshake`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${access_token}` },
          body: JSON.stringify({ device_fingerprint: hostname(), version: APP_VERSION }),
        });
      } catch (e) {
        void message.error(`网络错误(握手): ${String(e)}`);
        return;
      }
      if (!handshakeRes.ok) {
        const body = await handshakeRes.text().catch(() => '');
        void message.error(`握手失败 ${String(handshakeRes.status)}: ${body.slice(0, 120)}`);
        return;
      }
      const { desktop_token, wss_url } = await handshakeRes.json() as { desktop_token: string; wss_url: string };

      const proto = restBaseUrl.startsWith('https') ? 'wss' : 'ws';
      const wsBase = restBaseUrl.replace(/^https?/, proto);
      const rawWsUrl = wss_url.startsWith('ws') ? wss_url : `${wsBase}${wss_url}`;
      // Validate that the WS host matches the REST host to prevent open-redirect via backend response.
      const wsUrl = rawWsUrl;
      try {
        const restHost = new URL(restBaseUrl).host;
        const wsHost = new URL(rawWsUrl).host;
        if (wsHost !== restHost) {
          void message.error(`握手返回的 WSS 地址主机 (${wsHost}) 与后端地址 (${restHost}) 不一致，已拒绝`);
          return;
        }
      } catch {
        void message.error('WSS 地址格式无效');
        return;
      }
      form.setFieldsValue({
        backendWsUrl: wsUrl,
        backendToken: desktop_token,
        backendHttpUrl: restBaseUrl,
        backendAccessToken: access_token,
      });
      setTestResult('ok');
      setTestDetail('连接成功！请点"保存"使配置生效');
      void message.success('Token 获取成功，请点保存');
    } catch (e) {
      void message.error(`未知错误: ${String(e)}`);
    } finally {
      setFetching(false);
    }
  }

  const isStudio = activeTab === 'studio';

  const connectionContent = (
    <>
      {testResult !== 'idle' && (
        <Alert
          type={testResult === 'ok' ? 'success' : testResult === 'fail' ? 'error' : 'warning'}
          icon={testResult === 'ok' ? <CheckCircleOutlined /> : testResult === 'fail' ? <CloseCircleOutlined /> : undefined}
          title={
            testResult === 'ok' ? '连接正常' :
            testResult === 'testing' ? '测试中…' :
            testResult === 'fail' ? '连接失败' : '部分异常'
          }
          description={testDetail}
          showIcon
          style={{ marginBottom: 12 }}
        />
      )}

      <Form form={loginForm} layout="vertical" style={{ marginTop: 16, marginBottom: 8 }}>
        <Form.Item label="后端 HTTP 地址" name="restBaseUrl" extra="例：http://127.0.0.1:8000">
          <Input placeholder="http://127.0.0.1:8000" />
        </Form.Item>
        <Form.Item label="邮箱" name="email">
          <Input />
        </Form.Item>
        <Form.Item label="密码" name="password">
          <Input.Password />
        </Form.Item>
        <Space>
          <Button loading={fetching} onClick={() => void handleFetchToken()}>获取桌面 Token</Button>
          <Button onClick={() => void handleTestConnection()} disabled={testResult === 'testing'}>
            {testResult === 'testing' ? '测试中…' : '测试连接'}
          </Button>
        </Space>
      </Form>

      <Divider style={{ margin: '12px 0' }} />

      <Form form={form} layout="vertical">
        <Form.Item label="后端 WebSocket 地址" name="backendWsUrl" extra="例：ws://127.0.0.1:8000/ws/desktop">
          <Input />
        </Form.Item>
        <Form.Item label="桌面 WS Token" name="backendToken">
          <Input.Password />
        </Form.Item>
        <Form.Item label="REST 访问 Token" name="backendAccessToken">
          <Input.Password />
        </Form.Item>
      </Form>
    </>
  );

  return (
    <Modal
      title="系统设置"
      open={open}
      onCancel={onClose}
      footer={isStudio ? null : (
        <Space>
          <Button onClick={onClose}>取消</Button>
          <Button type="primary" loading={saving} onClick={() => void handleSave()}>保存</Button>
        </Space>
      )}
      width={isStudio ? '92vw' : 520}
      style={isStudio ? { top: 16 } : undefined}
      styles={{ body: isStudio ? { padding: 0, overflow: 'hidden' } : {} }}
    >
      <Tabs
        activeKey={activeTab}
        onChange={(k) => { setActiveTab(k as 'connection' | 'studio'); }}
        tabBarStyle={{ marginBottom: isStudio ? 0 : undefined }}
        items={[
          {
            key: 'connection',
            label: '🔗 连接配置',
            children: connectionContent,
          },
          {
            key: 'studio',
            label: '🎯 Anchor Studio',
            children: (
              <div style={{ height: 'calc(90vh - 110px)', overflow: 'hidden' }}>
                <AnchorStudioApp onClose={() => { setActiveTab('connection'); }} onRecordingStart={onClose} />
              </div>
            ),
            forceRender: false,
          },
        ]}
      />
    </Modal>
  );
}

function hostname(): string {
  return navigator.userAgent.replace(/[^a-zA-Z0-9]/g, '').slice(0, 32);
}
