import React, { useEffect, useState } from 'react';
import { CopyOutlined, SearchOutlined } from '@ant-design/icons';
import type { RendererSession } from '../App';
import { findSessionForPlatform } from '../shared/session-utils';

interface RankEntry {
  name: string;
  metric: string;
  sessionId: string | null;
  groupId: string;
}

interface BackendCustomer {
  id: string;
  name: string;
  wechat_name?: string;
  lifecycle: string;
  total_spent: number;
  last_visit_at: string | null;
  tags: string[];
  source: string;
}

interface Props {
  sessions: RendererSession[];
  onSelectSession: (id: string) => void;
}

export function CustomerRanking({ sessions, onSelectSession }: Props): React.ReactElement {
  const [customers, setCustomers] = useState<BackendCustomer[]>([]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const list = await window.electronAPI.invoke('backend:customers-list') as BackendCustomer[];
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
        if (!cancelled) setCustomers(list);
        // eslint-disable-next-line no-console
      } catch (err) { console.error('[CustomerRanking] load failed:', err); }
    })();
    return () => { cancelled = true; };
  }, []);

  const opportunityCustomers = customers
    .filter((c) => c.lifecycle === 'opportunity' || c.lifecycle === 'following')
    .sort((a, b) => b.total_spent - a.total_spent)
    .slice(0, 3)
    .map((c): RankEntry => ({
      name: c.name,
      metric: c.total_spent > 0 ? `¥${c.total_spent.toLocaleString()}` : '商机',
      sessionId: null,
      groupId: 'wechat',
    }));

  const riskCustomers = customers
    .filter((c) => c.lifecycle === 'at_risk' || c.lifecycle === 'dormant')
    .slice(0, 3)
    .map((c): RankEntry => ({
      name: c.name,
      metric: c.lifecycle === 'at_risk' ? '流失预警' : '休眠客户',
      sessionId: null,
      groupId: 'wechat',
    }));

  const showEmpty = customers.length === 0;

  return (
    <div className="ranking-container">
      {showEmpty && (
        <div style={{ fontSize: 11, color: '#5C6478', padding: '4px 0', textAlign: 'center' }}>
          连接后端后可查看商机/风险客户排名
        </div>
      )}
      {!showEmpty && (
        <>
          <RankList
            title="🟢 商机 Top3"
            entries={opportunityCustomers.length > 0 ? opportunityCustomers : [{ name: '—', metric: '暂无数据', sessionId: null, groupId: 'wechat' }]}
            sessions={sessions}
            onSelectSession={onSelectSession}
          />
          <RankList
            title="🔴 风险 Top3"
            entries={riskCustomers.length > 0 ? riskCustomers : [{ name: '—', metric: '暂无数据', sessionId: null, groupId: 'wechat' }]}
            sessions={sessions}
            onSelectSession={onSelectSession}
          />
        </>
      )}
    </div>
  );
}

function RankList({
  title, entries, sessions, onSelectSession,
}: {
  title: string;
  entries: RankEntry[];
  sessions: RendererSession[];
  onSelectSession: (id: string) => void;
}): React.ReactElement {
  return (
    <div className="rank-list">
      <div className="rank-list-title">{title}</div>
      {entries.map((entry, i) => (
        <RankRow
          key={`${entry.name}-${String(i)}`}
          entry={entry}
          sessions={sessions}
          onSelectSession={onSelectSession}
        />
      ))}
    </div>
  );
}

function RankRow({
  entry, sessions, onSelectSession,
}: {
  entry: RankEntry;
  sessions: RendererSession[];
  onSelectSession: (id: string) => void;
}): React.ReactElement {
  async function handleCopy(): Promise<void> {
    await navigator.clipboard.writeText(entry.name);
  }

  function handleSearch(): void {
    const matched = findSessionForPlatform(sessions, entry.groupId, true);
    if (matched) onSelectSession(matched.sessionId);
  }

  return (
    <div className="rank-row">
      <span className="rank-avatar">{entry.name.slice(0, 1)}</span>
      <div className="rank-info">
        <span className="rank-name">{entry.name}</span>
        <span className="rank-metric">{entry.metric}</span>
      </div>
      <div className="rank-actions">
        <button className="rank-action-btn" onClick={() => void handleCopy()} title="复制名称">
          <CopyOutlined />
        </button>
        <button className="rank-action-btn" onClick={handleSearch} title="在会话中搜索">
          <SearchOutlined />
        </button>
      </div>
    </div>
  );
}
