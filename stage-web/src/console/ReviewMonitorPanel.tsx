import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import type {
  AlertItem,
  ComplianceAuditData,
  MonitorStatusData,
  Mode,
  ReviewReport,
} from '@/types/contract';

interface ReviewMonitorPanelProps {
  onStatusUpdate?: (status: MonitorStatusData) => void;
}

type ReviewTab = 'monitor' | 'reports';

const MODE_NAMES: Record<Mode, string> = {
  ECOMMERCE: '电商带货',
  GAMING: '游戏陪玩',
  STORY: '深夜故事',
  VOICE_CHAT: '语音连麦',
};

const ALERT_NAMES: Record<AlertItem['level'], string> = {
  info: '提示',
  warning: '警告',
  critical: '严重',
};

function formatDuration(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return hours > 0
    ? `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`
    : `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function formatDateTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function formatAuditTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function formatRange(report: ReviewReport): string {
  return `${formatDateTime(report.started_at_ms)} — ${formatTime(report.ended_at_ms)}`;
}

function AlertTimeline({ alerts }: { alerts: AlertItem[] }) {
  if (alerts.length === 0) {
    return <p className="pc-monitor-empty">当前没有告警，链路状态平稳。</p>;
  }

  return <div className="pc-alert-timeline">
    {alerts.map((alert) => <article className={`pc-alert-row pc-alert-row--${alert.level}`} key={alert.id}>
      <span className={`pc-alert-level pc-alert-level--${alert.level}`}>{ALERT_NAMES[alert.level]}</span>
      <time className="pc-mono" dateTime={new Date(alert.ts_ms).toISOString()}>{formatTime(alert.ts_ms)}</time>
      <span className="pc-alert-source">{alert.source}</span>
      <p>{alert.message}</p>
    </article>)}
  </div>;
}

function ComplianceAudit({ audit, error }: { audit: ComplianceAuditData | null; error: string }) {
  return <section className="pc-monitor-card pc-compliance-audit" aria-labelledby="pc-audit-title">
    <div className="pc-heading">
      <div>
        <h3 id="pc-audit-title">合规扫描审计记录</h3>
        <p className="pc-muted">展示最近的敏感内容替换与拦截记录。</p>
      </div>
      <span className={`pc-audit-state${audit?.enabled ? ' is-enabled' : ''}`}>
        {audit ? audit.enabled ? '过滤已启用' : '过滤已关闭' : '读取中'}
      </span>
    </div>
    {error && <p className="pc-error" role="alert">{error}</p>}
    {audit && audit.records.length === 0 && <p className="pc-monitor-empty">暂无合规命中记录。</p>}
    {audit && audit.records.length > 0 && <div className="pc-audit-scroll">
      <table className="pc-audit-table">
        <thead><tr><th>时间</th><th>命中原文</th><th>替换内容</th><th>命中数</th></tr></thead>
        <tbody>
          {audit.records.map((record, index) => <tr key={`${record.ts_ms}-${index}`}>
            <td><time className="pc-mono" dateTime={new Date(record.ts_ms).toISOString()}>{formatAuditTime(record.ts_ms)}</time></td>
            <td><code>{record.original_masked}</code></td>
            <td>{record.replaced}</td>
            <td><span className="pc-audit-hit-count">{record.matched_count}</span></td>
          </tr>)}
        </tbody>
      </table>
    </div>}
  </section>;
}

function ReviewMetrics({ report }: { report: ReviewReport }) {
  const metrics = [
    { label: '弹幕总量', value: report.total_danmaku, detail: '条互动' },
    { label: '本机秒回', value: report.local_rule_hits, detail: '本地规则命中' },
    { label: 'AI 回复', value: report.ai_reply_count, detail: '轮' },
    { label: '转人工 / 拦截', value: report.handoff_count + report.compliance_hits, detail: `${report.handoff_count} 转人工 · ${report.compliance_hits} 拦截` },
  ];

  return <div className="pc-review-metrics">
    {metrics.map((metric) => <article className="pc-review-metric" key={metric.label}>
      <span>{metric.label}</span>
      <strong className="pc-mono">{metric.value}</strong>
      <small>{metric.detail}</small>
    </article>)}
  </div>;
}

export function ReviewMonitorPanel({ onStatusUpdate }: ReviewMonitorPanelProps) {
  const [tab, setTab] = useState<ReviewTab>('monitor');
  const [status, setStatus] = useState<MonitorStatusData | null>(null);
  const [audit, setAudit] = useState<ComplianceAuditData | null>(null);
  const [monitorError, setMonitorError] = useState('');
  const [auditError, setAuditError] = useState('');
  const [monitorLoading, setMonitorLoading] = useState(true);
  const [monitorBusy, setMonitorBusy] = useState(false);
  const [monitorNotice, setMonitorNotice] = useState('');
  const [reports, setReports] = useState<ReviewReport[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState('');
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewAction, setReviewAction] = useState<'generate' | 'export' | 'delete' | null>(null);
  const aliveRef = useRef(false);
  const monitorRequestRef = useRef(false);
  const monitorRequestIdRef = useRef(0);
  const monitorMutationRef = useRef(false);
  const hasLoadedMonitorRef = useRef(false);
  const reviewRequestRef = useRef(0);

  const refreshMonitor = useCallback(async (manual = true) => {
    if (monitorRequestRef.current || monitorMutationRef.current) return;
    monitorRequestRef.current = true;
    const requestId = ++monitorRequestIdRef.current;
    if (manual) setMonitorBusy(true);
    if (!hasLoadedMonitorRef.current) setMonitorLoading(true);

    const [statusResult, auditResult] = await Promise.allSettled([
      api.getMonitorStatus(),
      api.getComplianceAudit(),
    ]);

    if (aliveRef.current && requestId === monitorRequestIdRef.current) {
      if (statusResult.status === 'fulfilled') {
        hasLoadedMonitorRef.current = true;
        setStatus(statusResult.value);
        setMonitorError('');
        onStatusUpdate?.(statusResult.value);
      } else {
        setMonitorError(statusResult.reason instanceof Error ? statusResult.reason.message : String(statusResult.reason));
      }

      if (auditResult.status === 'fulfilled') {
        setAudit(auditResult.value);
        setAuditError('');
      } else {
        setAuditError(auditResult.reason instanceof Error ? auditResult.reason.message : String(auditResult.reason));
      }

      setMonitorLoading(false);
      if (manual) setMonitorNotice('监控数据已刷新。');
    }

    monitorRequestRef.current = false;
    if (manual && aliveRef.current && requestId === monitorRequestIdRef.current) setMonitorBusy(false);
  }, [onStatusUpdate]);

  const refreshReviews = useCallback(async () => {
    const requestId = reviewRequestRef.current + 1;
    reviewRequestRef.current = requestId;
    setReviewLoading(true);
    setReviewError('');
    try {
      const result = await api.listReviews();
      if (!aliveRef.current || requestId !== reviewRequestRef.current) return;
      setReports(result.reports);
      setSelectedId((current) => current && result.reports.some((report) => report.id === current)
        ? current
        : result.reports[0]?.id ?? null);
    } catch (cause) {
      if (aliveRef.current && requestId === reviewRequestRef.current) {
        setReviewError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      if (aliveRef.current && requestId === reviewRequestRef.current) setReviewLoading(false);
    }
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    void refreshMonitor(false);
    const timer = window.setInterval(() => void refreshMonitor(false), 8000);
    return () => {
      aliveRef.current = false;
      monitorRequestIdRef.current += 1;
      reviewRequestRef.current += 1;
      window.clearInterval(timer);
    };
  }, [refreshMonitor]);

  useEffect(() => {
    if (tab === 'reports') void refreshReviews();
  }, [refreshReviews, tab]);

  const selected = reports.find((report) => report.id === selectedId) ?? null;

  async function clearAlerts() {
    if (!status || status.alerts.length === 0 || monitorBusy) return;
    const alertCount = status.alerts.length;
    if (!window.confirm(`确定清空当前 ${alertCount} 条告警吗？`)) return;
    monitorMutationRef.current = true;
    monitorRequestIdRef.current += 1;
    setMonitorBusy(true);
    setMonitorError('');
    setMonitorNotice('');
    try {
      const result = await api.clearMonitorAlerts();
      setStatus((current) => current ? { ...current, alerts: [] } : current);
      setMonitorNotice(`已清空 ${result.cleared} 条告警。`);
    } catch (cause) {
      setMonitorError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      monitorMutationRef.current = false;
      if (aliveRef.current) setMonitorBusy(false);
    }
  }

  async function generateReport() {
    setReviewBusy(true);
    setReviewAction('generate');
    setReviewError('');
    try {
      const { report } = await api.generateReviewReport();
      setReports((current) => [report, ...current.filter((item) => item.id !== report.id)]);
      setSelectedId(report.id);
      setTab('reports');
    } catch (cause) {
      setReviewError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setReviewBusy(false);
      setReviewAction(null);
    }
  }

  async function exportReport(report: ReviewReport) {
    setReviewBusy(true);
    setReviewAction('export');
    setReviewError('');
    try {
      const result = await api.exportReviewMarkdown(report.id);
      const blob = new Blob([result.markdown], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = result.filename;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (cause) {
      setReviewError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setReviewBusy(false);
      setReviewAction(null);
    }
  }

  async function deleteReport(report: ReviewReport) {
    if (!window.confirm(`删除「${formatDateTime(report.started_at_ms)} · ${MODE_NAMES[report.mode]}」复盘报告？`)) return;
    setReviewBusy(true);
    setReviewAction('delete');
    setReviewError('');
    try {
      await api.deleteReview(report.id);
      const remaining = reports.filter((item) => item.id !== report.id);
      setReports(remaining);
      if (selectedId === report.id) setSelectedId(remaining[0]?.id ?? null);
    } catch (cause) {
      setReviewError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setReviewBusy(false);
      setReviewAction(null);
    }
  }

  return <section className="pc-review-monitor" aria-label="直播监控与场次复盘">
    <div className="pc-subtabs" role="tablist" aria-label="监控与复盘">
      <button type="button" role="tab" aria-selected={tab === 'monitor'} className={`pc-subtab${tab === 'monitor' ? ' is-active' : ''}`} onClick={() => setTab('monitor')}>状态监控与告警</button>
      <button type="button" role="tab" aria-selected={tab === 'reports'} className={`pc-subtab${tab === 'reports' ? ' is-active' : ''}`} onClick={() => setTab('reports')}>场次复盘报告</button>
    </div>

    {tab === 'monitor' && <div className="pc-review-page pc-monitor-page">
      <header className="pc-review-toolbar">
        <div>
          <h2>直播链路状态</h2>
          <p className="pc-muted">连接、延迟与合规风险的实时观测。</p>
        </div>
        <div className="pc-actions">
          <button type="button" className="pc-compact" aria-busy={monitorBusy} disabled={monitorBusy} onClick={() => void refreshMonitor()}>{monitorBusy ? '刷新中…' : '刷新监控'}</button>
          <button type="button" className="pc-compact pc-danger" aria-busy={monitorBusy} disabled={monitorBusy || !status || status.alerts.length === 0} onClick={() => void clearAlerts()}>清空告警</button>
        </div>
      </header>
      {monitorError && <p className="pc-error" role="alert">监控状态读取失败：{monitorError}</p>}
      {monitorNotice && <p className="pc-good" role="status">{monitorNotice}</p>}
      {monitorLoading && !status && <p className="pc-monitor-empty">正在连接实时监控…</p>}
      {status && <>
        <section className="pc-monitor-summary" aria-labelledby="pc-monitor-summary-title">
          <div className="pc-review-section-heading"><h3 id="pc-monitor-summary-title">链路概览</h3><span>{status.alerts.length} 条告警</span></div>
          <div className="pc-monitor-kpis">
            <article className="pc-monitor-kpi pc-monitor-kpi--connection">
              <div><span>舞台 / 控制台连接</span><span className={`pc-live-badge${status.session_active ? ' is-live' : ''}`}><i />{status.session_active ? '场次进行中' : '待机'}</span></div>
              <strong className="pc-mono">{status.stage_clients}<small> / </small>{status.console_clients}</strong>
              <small>舞台 / 控制台 · 运行 {formatDuration(status.uptime_sec)}</small>
            </article>
            <article className="pc-monitor-kpi">
              <div><span>弹幕通道</span><span className={`pc-state-pill${status.danmaku_connected ? ' is-ok' : ' is-muted'}`}>{status.danmaku_connected ? '已连接' : '未连接'}</span></div>
              <strong>{status.danmaku_connected ? '在线接收' : '等待接入'}</strong>
              <small>当前模式 · {MODE_NAMES[status.mode]}</small>
            </article>
            <article className="pc-monitor-kpi pc-monitor-kpi--gpu">
              <div><span>GPU 实时引擎</span><span className={`pc-state-pill${status.live_engine_connected ? ' is-gpu' : ' is-muted'}`}>{status.live_engine_connected ? '运行中' : status.live_engine_enabled ? '等待握手' : '未启用'}</span></div>
              <strong>{status.live_engine_enabled ? status.live_engine_connected ? 'LiveTalking 在线' : '已启用' : '本地形象驱动'}</strong>
              <small>{status.live_engine_connected ? '外接 GPU 会话已连接' : '直播链路保持可用'}</small>
            </article>
            <article className="pc-monitor-kpi">
              <div><span>LLM / TTS 延迟</span><span className="pc-kpi-unit">首包遥测</span></div>
              <strong className="pc-mono">{status.llm_ttft_ms ?? '—'}<small> / </small>{status.tts_ttfb_ms ?? '—'}<small> ms</small></strong>
              <small>LLM TTFT / TTS TTFB</small>
            </article>
            <article className={`pc-monitor-kpi${status.pending_handoffs > 0 ? ' is-warn' : ''}`}>
              <div><span>待人工接管</span><span className={`pc-state-pill${status.pending_handoffs > 0 ? ' is-warning' : ' is-muted'}`}>{status.pending_handoffs > 0 ? '需跟进' : '队列清空'}</span></div>
              <strong className="pc-mono">{status.pending_handoffs}</strong>
              <small>等待运营处理</small>
            </article>
            <article className={`pc-monitor-kpi${status.compliance_hits > 0 ? ' is-danger' : ''}`}>
              <div><span>合规拦截次数</span><span className={`pc-state-pill${status.compliance_hits > 0 ? ' is-critical' : ' is-muted'}`}>{status.compliance_hits > 0 ? '已拦截' : '无命中'}</span></div>
              <strong className="pc-mono">{status.compliance_hits}</strong>
              <small>当前场次累计</small>
            </article>
          </div>
        </section>

        <section className="pc-monitor-details" aria-label="告警与合规明细">
          <section className="pc-monitor-card pc-alert-card" aria-labelledby="pc-alert-title">
            <div className="pc-heading">
              <div><h3 id="pc-alert-title">告警时间线</h3><p className="pc-muted">按发生时间倒序排列 · {status.alerts.length} 条</p></div>
              <span className="pc-alert-total">{status.alerts.length}</span>
            </div>
            <AlertTimeline alerts={status.alerts} />
          </section>
          <ComplianceAudit audit={audit} error={auditError} />
        </section>
      </>}
    </div>}

    {tab === 'reports' && <div className="pc-review-page pc-reports-page">
      <header className="pc-review-toolbar">
        <div>
          <h2>场次复盘报告</h2>
          <p className="pc-muted">把弹幕、自动答疑与运营接管沉淀为下一场的行动依据。</p>
        </div>
        <div className="pc-actions">
          <button type="button" className="pc-primary pc-compact" aria-busy={reviewAction === 'generate'} disabled={reviewBusy} onClick={() => void generateReport()}>{reviewAction === 'generate' ? '生成中…' : '立即生成当前场次复盘'}</button>
          <button type="button" className="pc-compact" aria-busy={reviewLoading} disabled={reviewLoading} onClick={() => void refreshReviews()}>{reviewLoading ? '刷新中…' : '刷新列表'}</button>
        </div>
      </header>
      {reviewError && <p className="pc-error" role="alert">{reviewError}</p>}
      <div className="pc-review-layout">
        <aside className="pc-review-master" aria-label="历史复盘报告">
          <div className="pc-review-master-heading"><strong>历史场次</strong><span>{reports.length}</span></div>
          {reviewLoading && reports.length === 0 && <p className="pc-monitor-empty">正在读取复盘记录…</p>}
          {!reviewLoading && reports.length === 0 && <p className="pc-monitor-empty">还没有复盘报告。</p>}
          <div className="pc-review-list">
            {reports.map((report) => <button type="button" className={`pc-review-row${report.id === selectedId ? ' is-active' : ''}`} key={report.id} aria-pressed={report.id === selectedId} onClick={() => setSelectedId(report.id)}>
              <span className="pc-review-row-top"><span className="pc-mode-badge">{MODE_NAMES[report.mode]}</span><time>{formatDateTime(report.started_at_ms)}</time></span>
              <span className="pc-review-row-meta"><span>{formatDuration(report.duration_sec)}</span><span>弹幕 {report.total_danmaku}</span><span>告警 {report.alerts_summary.length}</span></span>
            </button>)}
          </div>
        </aside>

        <article className="pc-review-detail">
          {!selected && <div className="pc-review-empty-detail"><span aria-hidden="true">↗</span><strong>选择一场复盘记录</strong><p>生成或选择历史场次，查看互动数据与下一场迭代清单。</p></div>}
          {selected && <>
            <header className="pc-review-detail-header">
              <div>
                <span className="pc-mode-badge">{MODE_NAMES[selected.mode]}</span>
                <h3>场次复盘</h3>
                <p className="pc-mono">{formatRange(selected)}</p>
              </div>
              <div className="pc-review-session-id"><span>SESSION ID</span><code>{selected.session_id ?? '—'}</code></div>
            </header>
            <section className="pc-review-summary" aria-label="场次关键指标">
              <ReviewMetrics report={selected} />
              <div className="pc-review-secondary">
                <span>入场人次 <strong className="pc-mono">{selected.total_joins}</strong></span>
                <span>已欢迎 <strong className="pc-mono">{selected.welcomed_count}</strong></span>
                <span>告警数 <strong className="pc-mono">{selected.alerts_summary.length}</strong></span>
                {selected.top_products.length > 0 && <span className="pc-review-products">热门商品 {selected.top_products.map((product) => <em key={product}>{product}</em>)}</span>}
              </div>
            </section>
            <section className="pc-review-section pc-review-actions-list">
              <div className="pc-review-section-heading"><h4>下一场迭代清单</h4><span>{selected.next_actions.length} 项</span></div>
              {selected.next_actions.length === 0
                ? <p className="pc-monitor-empty">当前没有待跟进事项。</p>
                : <ul>{selected.next_actions.map((action, index) => <li key={`${selected.id}-action-${index}`}><i aria-hidden="true" /><span>{action}</span></li>)}</ul>}
            </section>
            <section className="pc-review-section pc-review-alert-summary">
              <div className="pc-review-section-heading"><h4>告警摘要</h4><span>{selected.alerts_summary.length} 条</span></div>
              {selected.alerts_summary.length === 0
                ? <p className="pc-monitor-empty">本场没有告警记录。</p>
                : <AlertTimeline alerts={selected.alerts_summary} />}
            </section>
            <footer className="pc-review-footer">
              <button type="button" className="pc-compact" aria-busy={reviewAction === 'export'} disabled={reviewBusy} onClick={() => void exportReport(selected)}>{reviewAction === 'export' ? '导出中…' : '导出 Markdown 报告'}</button>
              <button type="button" className="pc-compact pc-danger" aria-busy={reviewAction === 'delete'} disabled={reviewBusy} onClick={() => void deleteReport(selected)}>{reviewAction === 'delete' ? '删除中…' : '删除报告'}</button>
            </footer>
          </>}
        </article>
      </div>
    </div>}
  </section>;
}
