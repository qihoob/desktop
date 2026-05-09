import React, { useEffect, useState } from 'react';
import type { RendererSession } from '../App';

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

interface Props {
  sessions: RendererSession[];
}

export function TodayStats({ sessions }: Props): React.ReactElement {
  const [stats, setStats] = useState<WorkbenchStats | null>(null);
  const activeSessions = sessions.filter((s) => s.state === 'active' || s.state === 'parked').length;
  const pendingTasks = sessions.reduce((sum, s) => sum + s.pendingTasks, 0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const data = await window.electronAPI.invoke('backend:workbench-stats') as WorkbenchStats | null;
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
        if (!cancelled && data) setStats(data);
      } catch { /* ignore — stats remain null, show fallback */ }
    })();
    return () => { cancelled = true; };
  }, []);

  const todayMessages = stats?.active_customers ?? null;
  const aiExecutions = stats ? `${String(stats.completed_tasks_today)}/${String(stats.total_tasks_today)}` : null;

  return (
    <div className="today-stats">
      <StatItem label="活跃会话" value={String(activeSessions)} />
      <StatItem label="待处理" value={String(pendingTasks)} />
      <StatItem label="今日消息" value={todayMessages !== null ? String(todayMessages) : '—'} />
      <StatItem label="AI 执行" value={aiExecutions ?? '—'} />
    </div>
  );
}

function StatItem({ label, value }: { label: string; value: string }): React.ReactElement {
  return (
    <div className="stat-item">
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}
