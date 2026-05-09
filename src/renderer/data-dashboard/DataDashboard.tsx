import React, { useEffect, useState } from 'react';
import { Spin, Empty, Tag } from 'antd';
import { ArrowUpOutlined, ArrowDownOutlined } from '@ant-design/icons';

interface WorkbenchStats {
  today_revenue: number;
  today_revenue_change: number;
  today_appointments: number;
  pending_opportunities: number;
  at_risk_customers: number;
  total_tasks_today: number;
  completed_tasks_today: number;
  month_revenue: number;
  month_revenue_change: number;
  active_customers: number;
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

const LIFECYCLE_LABEL: Record<string, string> = {
  lead: '线索',
  opportunity: '商机',
  following: '跟进中',
  converted: '已成交',
  at_risk: '流失预警',
  dormant: '休眠',
};

const LIFECYCLE_COLOR: Record<string, string> = {
  lead: 'blue',
  opportunity: 'green',
  following: 'cyan',
  converted: 'gold',
  at_risk: 'red',
  dormant: 'default',
};

export function DataDashboard(): React.ReactElement {
  const [stats, setStats] = useState<WorkbenchStats | null>(null);
  const [customers, setCustomers] = useState<BackendCustomer[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      // eslint-disable-next-line no-console
      window.electronAPI.invoke('backend:workbench-stats').catch((err: unknown) => { console.error('[DataDashboard] stats error:', err); return null; }),
      // eslint-disable-next-line no-console
      window.electronAPI.invoke('backend:customers-list').catch((err: unknown) => { console.error('[DataDashboard] customers error:', err); return []; }),
    ]).then(([s, c]) => {
      if (!cancelled) {
        setStats(s as WorkbenchStats | null);
        setCustomers(c as BackendCustomer[]);
        setLoading(false);
        setLoadError(s === null && (c as BackendCustomer[]).length === 0);
      }
    });
    return () => { cancelled = true; };
  }, []);

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: 8 }}>
        <Spin />
        <span style={{ color: 'rgba(0,0,0,0.45)', fontSize: 14 }}>加载数据中…</span>
      </div>
    );
  }

  if (loadError) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
        <Empty description="尚未连接后端，请在「系统设置 → 连接配置」中配置后端地址" />
      </div>
    );
  }

  const lifecycleCounts = customers.reduce<Record<string, number>>((acc, c) => {
    acc[c.lifecycle] = (acc[c.lifecycle] ?? 0) + 1;
    return acc;
  }, {});

  const topCustomers = [...customers].sort((a, b) => b.total_spent - a.total_spent).slice(0, 10);

  return (
    <div className="data-dashboard">
      {/* Today stats */}
      {stats && (
        <section className="dd-section">
          <div className="dd-section-title">今日概况</div>
          <div className="dd-stat-grid">
            <StatCard
              label="今日营收"
              value={`¥${stats.today_revenue.toLocaleString()}`}
              change={stats.today_revenue_change}
            />
            <StatCard label="待办预约" value={String(stats.today_appointments)} />
            <StatCard label="待跟进商机" value={String(stats.pending_opportunities)} />
            <StatCard label="流失预警" value={String(stats.at_risk_customers)} accent="warning" />
            <StatCard
              label="AI 任务"
              value={`${String(stats.completed_tasks_today)}/${String(stats.total_tasks_today)}`}
            />
            <StatCard
              label="本月营收"
              value={`¥${stats.month_revenue.toLocaleString()}`}
              change={stats.month_revenue_change}
            />
          </div>
        </section>
      )}

      {/* Customer lifecycle distribution */}
      {customers.length > 0 && (
        <section className="dd-section">
          <div className="dd-section-title">客户生命周期分布（共 {customers.length} 位）</div>
          <div className="dd-lifecycle-row">
            {Object.entries(LIFECYCLE_LABEL).map(([key, label]) => {
              const count = lifecycleCounts[key] ?? 0;
              return (
                <div key={key} className="dd-lifecycle-chip">
                  <Tag color={LIFECYCLE_COLOR[key]}>{label}</Tag>
                  <span className="dd-lifecycle-count">{count}</span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Top customers by GMV */}
      {topCustomers.length > 0 && (
        <section className="dd-section">
          <div className="dd-section-title">GMV 排行 Top10</div>
          <div className="dd-customer-list">
            {topCustomers.map((c, i) => (
              <div key={c.id} className="dd-customer-row">
                <span className="dd-rank">{i + 1}</span>
                <span className="dd-avatar">{c.name.slice(0, 1)}</span>
                <div className="dd-customer-info">
                  <span className="dd-customer-name">{c.name}</span>
                  {c.wechat_name && c.wechat_name !== c.name && (
                    <span className="dd-customer-alias">微信：{c.wechat_name}</span>
                  )}
                </div>
                <Tag color={LIFECYCLE_COLOR[c.lifecycle] ?? 'default'} style={{ flexShrink: 0 }}>
                  {LIFECYCLE_LABEL[c.lifecycle] ?? c.lifecycle}
                </Tag>
                <span className="dd-gmv">{c.total_spent > 0 ? `¥${c.total_spent.toLocaleString()}` : '—'}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function StatCard({
  label, value, change, accent,
}: {
  label: string;
  value: string;
  change?: number;
  accent?: 'warning';
}): React.ReactElement {
  const changeColor = change !== undefined ? (change >= 0 ? '#52c41a' : '#ff4d4f') : undefined;
  return (
    <div className={`dd-stat-card${accent === 'warning' ? ' dd-stat-card--warning' : ''}`}>
      <div className="dd-stat-label">{label}</div>
      <div className="dd-stat-value">{value}</div>
      {change !== undefined && (
        <div className="dd-stat-change" style={{ color: changeColor }}>
          {change >= 0 ? <ArrowUpOutlined /> : <ArrowDownOutlined />}
          {Math.abs(change).toFixed(1)}%
        </div>
      )}
    </div>
  );
}
