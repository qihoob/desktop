import React, { useState, useEffect, useRef } from 'react';
import { Modal, List, Input, Button, Spin, Tag } from 'antd';
import { SearchOutlined, ReloadOutlined } from '@ant-design/icons';
import { GROUP_COLOR, GROUP_LABEL, guessGroupFromTitle } from '../shared/platform-constants';

interface WindowEntryRaw {
  hwnd: string;
  title: string;
  className: string;
  pid: number;
}

interface WindowEntry extends WindowEntryRaw {
  group: string;
  className: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  onLocked: () => void;
}

export function AddSessionModal({ open, onClose, onLocked }: Props): React.ReactElement {
  const [windows, setWindows] = useState<WindowEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [locking, setLocking] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  async function loadWindows(): Promise<void> {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    try {
      const list = await window.electronAPI.invoke('session:list-windows') as WindowEntryRaw[];
      if (!ctrl.signal.aborted) {
        setWindows(list.map((w) => ({ ...w, group: guessGroupFromTitle(w.title) })));
      }
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    void loadWindows();
    return () => { abortRef.current?.abort(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function handleLock(entry: WindowEntry): Promise<void> {
    setLocking(entry.hwnd);
    try {
      await window.electronAPI.invoke('session:lock-hwnd', entry.hwnd, entry.title, entry.group);
      onLocked();
    } finally {
      setLocking(null);
    }
  }

  const filtered = windows.filter((w) =>
    w.title.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <Modal
      title="选择要锁定的窗口"
      open={open}
      onCancel={onClose}
      footer={null}
      width={580}
    >
      <div style={{ marginBottom: 12, display: 'flex', gap: 8 }}>
        <Input
          prefix={<SearchOutlined />}
          placeholder="搜索窗口标题"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ flex: 1 }}
        />
        <Button icon={<ReloadOutlined />} onClick={() => { void loadWindows(); }} loading={loading}>
          刷新
        </Button>
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: 32 }}><Spin /></div>
      ) : (
        <List
          dataSource={filtered}
          style={{ maxHeight: 400, overflowY: 'auto' }}
          renderItem={(item) => (
            <List.Item
              actions={[
                <Button
                  key="lock"
                  type="primary"
                  size="small"
                  loading={locking === item.hwnd}
                  onClick={() => void handleLock(item)}
                >
                  锁定
                </Button>,
              ]}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                  <Tag color={GROUP_COLOR[item.group]}>{GROUP_LABEL[item.group]}</Tag>
                  <span style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {item.title}
                  </span>
                </div>
                <span style={{ fontSize: 11, color: '#5C6478' }}>PID: {item.pid} · {item.className}</span>
              </div>
            </List.Item>
          )}
          locale={{ emptyText: '未找到窗口，请先打开目标客服软件' }}
        />
      )}
    </Modal>
  );
}
