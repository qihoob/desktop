import React, { useState, useEffect, useMemo } from 'react';
import { Input, List, Tag, Button, Tooltip } from 'antd';
import { SearchOutlined, CopyOutlined, AimOutlined } from '@ant-design/icons';
import type { RendererSession } from '../App';
import { GROUP_COLOR, GROUP_ICON, GROUP_LABEL } from '../shared/platform-constants';
import { findSessionForPlatform } from '../shared/session-utils';

interface Contact {
  id: string;
  name: string;
  platform: string;
  tags: string[];
  lastMessage: string;
  gmv: number;
  stage: string;
  updatedAt?: number;
  fromBackend?: boolean;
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

const LIFECYCLE_TO_STAGE: Record<string, string> = {
  lead: '线索',
  opportunity: '商机',
  following: '跟进中',
  converted: '已成交',
  at_risk: '流失预警',
  dormant: '休眠',
};

function mergeContacts(local: Contact[], backend: BackendCustomer[]): Contact[] {
  // Build two separate indexes for precise matching:
  // byWechatName: local contact's name → backend entry via backend.wechat_name
  // byName:       local contact's name → backend entry via backend.name
  const byWechatName = new Map<string, BackendCustomer>();
  const byName = new Map<string, BackendCustomer>();
  for (const bc of backend) {
    if (bc.wechat_name) byWechatName.set(bc.wechat_name, bc);
    byName.set(bc.name, bc);
  }

  const matchedBackendIds = new Set<string>();
  const merged: Contact[] = local.map((lc) => {
    const bc = byWechatName.get(lc.name) ?? byName.get(lc.name);
    if (!bc) return lc;
    matchedBackendIds.add(bc.id);
    return {
      ...lc,
      gmv: bc.total_spent > 0 ? bc.total_spent : lc.gmv,
      stage: LIFECYCLE_TO_STAGE[bc.lifecycle] ?? lc.stage,
      tags: [...new Set([...lc.tags, ...bc.tags])],
      fromBackend: true,
    };
  });

  // Add backend-only customers not matched by any local contact
  for (const bc of backend) {
    if (matchedBackendIds.has(bc.id)) continue;
    merged.push({
      id: bc.id,
      name: bc.wechat_name ?? bc.name,
      platform: bc.source,
      tags: bc.tags,
      lastMessage: '',
      gmv: bc.total_spent,
      stage: LIFECYCLE_TO_STAGE[bc.lifecycle] ?? bc.lifecycle,
      updatedAt: bc.last_visit_at ? new Date(bc.last_visit_at).getTime() : undefined,
      fromBackend: true,
    });
  }

  return merged;
}


interface Props {
  sessions: RendererSession[];
  onNavigateToSession: (sessionId: string) => void;
}

export function ContactBookPage({ sessions, onNavigateToSession }: Props): React.ReactElement {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [search, setSearch] = useState('');
  const [selectedContact, setSelectedContact] = useState<Contact | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [localList, backendList] = await Promise.all([
        window.electronAPI.invoke('contacts:list').catch(() => []) as Promise<Contact[]>,
        window.electronAPI.invoke('backend:customers-list').catch(() => []) as Promise<BackendCustomer[]>,
      ]);
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      if (!cancelled) {
        setContacts(mergeContacts(localList, backendList));
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const filtered = useMemo(
    () => contacts.filter((c) => c.name.includes(search) || c.stage.includes(search)),
    [contacts, search],
  );
  const topByGmv = useMemo(
    () => [...contacts].sort((a, b) => b.gmv - a.gmv).slice(0, 3),
    [contacts],
  );
  const riskContacts = useMemo(
    () => contacts.filter((c) => c.tags.includes('风险') || c.tags.includes('流失') || c.stage === '流失预警'),
    [contacts],
  );
  const activeCount = useMemo(
    () => contacts.filter((c) => {
      if (!c.updatedAt) return false;
      const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
      return c.updatedAt > thirtyDaysAgo;
    }).length,
    [contacts],
  );
  const totalGmv = useMemo(
    () => contacts.reduce((sum, c) => sum + c.gmv, 0),
    [contacts],
  );

  return (
    <div className="contact-book-page">
      <div className="cb-dashboard">
        <DashboardSection title="今日概况">
          <StatRow label="活跃客户" value={String(activeCount || contacts.length)} />
          <StatRow label="消息数" value="—" />
          <StatRow label="成交额" value={totalGmv > 0 ? `¥${totalGmv.toLocaleString()}` : '—'} />
        </DashboardSection>

        <DashboardSection title="商机榜 Top5">
          {topByGmv.map((c) => (
            <ContactMiniRow key={c.id} contact={c} />
          ))}
        </DashboardSection>

        <DashboardSection title="风险榜">
          {riskContacts.map((c) => (
            <ContactMiniRow key={c.id} contact={c} />
          ))}
        </DashboardSection>
      </div>

      <div className="cb-main">
        {selectedContact ? (
          <BusinessCard
            contact={selectedContact}
            sessions={sessions}
            onBack={() => { setSelectedContact(null); }}
            onNavigateToSession={onNavigateToSession}
          />
        ) : (
          <ContactList
            contacts={filtered}
            search={search}
            onSearchChange={setSearch}
            onSelectContact={setSelectedContact}
            sessions={sessions}
            onNavigateToSession={onNavigateToSession}
          />
        )}
      </div>
    </div>
  );
}

function DashboardSection({ title, children }: { title: string; children: React.ReactNode }): React.ReactElement {
  return (
    <div className="cb-ds-section">
      <div className="cb-ds-title">{title}</div>
      {children}
    </div>
  );
}

function StatRow({ label, value }: { label: string; value: string }): React.ReactElement {
  return (
    <div className="cb-ds-stat-row">
      <span className="cb-ds-stat-label">{label}</span>
      <span className="cb-ds-stat-value">{value}</span>
    </div>
  );
}

function ContactMiniRow({ contact }: { contact: Contact }): React.ReactElement {
  return (
    <div className="cb-ds-mini-row">
      <span className="cb-ds-mini-avatar">{contact.name.slice(0, 1)}</span>
      <span className="cb-ds-mini-name">{contact.name}</span>
      <span className="cb-ds-mini-stage">{contact.stage}</span>
    </div>
  );
}

function ContactList({
  contacts, search, onSearchChange, onSelectContact, sessions, onNavigateToSession,
}: {
  contacts: Contact[];
  search: string;
  onSearchChange: (v: string) => void;
  onSelectContact: (c: Contact) => void;
  sessions: RendererSession[];
  onNavigateToSession: (id: string) => void;
}): React.ReactElement {
  return (
    <div className="cb-list">
      <div className="cb-list-header">
        <Input
          prefix={<SearchOutlined />}
          placeholder="搜索联系人"
          value={search}
          onChange={(e) => { onSearchChange(e.target.value); }}
          style={{ width: 280 }}
        />
      </div>
      <List
        dataSource={contacts}
        renderItem={(c) => (
          <List.Item
            className="cb-list-item"
            onClick={() => { onSelectContact(c); }}
            actions={[
              <Tooltip key="copy" title="复制名称">
                <Button
                  size="small"
                  icon={<CopyOutlined />}
                  onClick={(e) => { e.stopPropagation(); void navigator.clipboard.writeText(c.name); }}
                />
              </Tooltip>,
              <Tooltip key="jump" title="在会话中搜索">
                <Button
                  size="small"
                  icon={<AimOutlined />}
                  onClick={(e) => {
                    e.stopPropagation();
                    const matched = findSessionForPlatform(sessions, c.platform);
                    if (matched) onNavigateToSession(matched.sessionId);
                  }}
                />
              </Tooltip>,
            ]}
          >
            <div className="cb-list-item-content">
              <span className="cb-list-avatar">{c.name.slice(0, 1)}</span>
              <div className="cb-list-info">
                <div className="cb-list-name">
                  {c.name}
                  <Tag color={GROUP_COLOR[c.platform]} style={{ marginLeft: 6, fontSize: 10 }}>
                    {GROUP_ICON[c.platform]}{GROUP_LABEL[c.platform] ?? c.platform}
                  </Tag>
                  {c.tags.map((t) => <Tag key={t} style={{ fontSize: 10 }}>{t}</Tag>)}
                  {c.fromBackend && <Tag color="purple" style={{ fontSize: 10 }}>云端</Tag>}
                </div>
                <div className="cb-list-last-msg">{c.lastMessage}</div>
              </div>
              <div className="cb-list-gmv">
                {c.gmv > 0 ? `¥${c.gmv.toLocaleString()}` : '—'}
              </div>
            </div>
          </List.Item>
        )}
      />
    </div>
  );
}

function BusinessCard({
  contact, sessions, onBack, onNavigateToSession,
}: {
  contact: Contact;
  sessions: RendererSession[];
  onBack: () => void;
  onNavigateToSession: (id: string) => void;
}): React.ReactElement {
  return (
    <div className="cb-card">
      <Button size="small" onClick={onBack} style={{ marginBottom: 16 }}>← 返回列表</Button>

      <div className="cb-card-header">
        <div className="cb-card-avatar">{contact.name.slice(0, 1)}</div>
        <div className="cb-card-meta">
          <h2 className="cb-card-name">{contact.name}</h2>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Tag color={GROUP_COLOR[contact.platform]}>{GROUP_ICON[contact.platform]} {GROUP_LABEL[contact.platform] ?? contact.platform}</Tag>
            {contact.tags.map((t) => <Tag key={t}>{t}</Tag>)}
            {contact.fromBackend && <Tag color="purple">云端同步</Tag>}
          </div>
        </div>
        <div className="cb-card-actions">
          <Tooltip title="复制名称后在微信搜索">
            <Button
              icon={<AimOutlined />}
              onClick={() => {
                void navigator.clipboard.writeText(contact.name);
                const matched = findSessionForPlatform(sessions, contact.platform, true);
                if (matched) onNavigateToSession(matched.sessionId);
              }}
            >
              🔍 微信搜索
            </Button>
          </Tooltip>
        </div>
      </div>

      <div className="cb-card-body">
        <div className="cb-card-col">
          <div className="cb-card-section-title">经营分析</div>
          <StatRow label="累计成交" value={`¥${contact.gmv.toLocaleString()}`} />
          <StatRow label="阶段" value={contact.stage} />
          <StatRow label="AI 洞察" value={contact.gmv > 0 ? '高价值客户' : '待跟进'} />
        </div>
        <div className="cb-card-col">
          <div className="cb-card-section-title">沟通历史</div>
          <div className="cb-card-last-msg">{contact.lastMessage || '暂无记录'}</div>
        </div>
      </div>
    </div>
  );
}
