import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '@/lib/api';
import type { DanmakuEvent, DanmakuPlatform, DanmakuPriority, DanmakuWebhookEventInput, ViewerProfile } from '@/types/contract';

const WEBHOOK_ENDPOINT = 'http://127.0.0.1:8765/api/danmaku/webhook/douyin';
const WEBHOOK_SAMPLE_EVENTS: DanmakuWebhookEventInput[] = [
  {
    user: '夜航星',
    text: '主播，这件外套适合春天通勤穿吗？',
    event_type: 'chat',
    room_id: 'douyin-room-1234567890',
    priority: 'P1',
  },
  {
    user: '橘子汽水',
    text: '送出小心心',
    event_type: 'gift',
    room_id: 'douyin-room-1234567890',
    priority: 'P0',
    gift_name: '小心心',
    gift_value: 1,
  },
];

interface DanmakuPanelProps {
  events: DanmakuEvent[];
  connected: boolean;
  sessionActive: boolean;
  onChanged: () => void;
}

type EventFilter = 'ALL' | DanmakuPriority | 'DROPPED';

export function DanmakuPanel({ events, connected, sessionActive, onChanged }: DanmakuPanelProps) {
  const [platform, setPlatform] = useState<DanmakuPlatform>('mock');
  const [room, setRoom] = useState('mock');
  const [cookie, setCookie] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [viewers, setViewers] = useState<ViewerProfile[]>([]);
  const [viewerTotal, setViewerTotal] = useState(0);
  const [viewerBusy, setViewerBusy] = useState(false);
  const [viewerError, setViewerError] = useState('');
  const [webhookFeedback, setWebhookFeedback] = useState('');
  const [webhookResult, setWebhookResult] = useState<{ accepted: number; dropped: number } | null>(null);
  const [eventFilter, setEventFilter] = useState<EventFilter>('ALL');
  const [eventSearch, setEventSearch] = useState('');
  const [replyingId, setReplyingId] = useState<string | null>(null);

  const refreshViewers = useCallback(async () => {
    setViewerBusy(true);
    setViewerError('');
    try {
      const result = await api.getViewers();
      setViewers(result.viewers);
      setViewerTotal(result.total);
    } catch (cause) {
      setViewerError(String(cause));
    } finally {
      setViewerBusy(false);
    }
  }, []);

  useEffect(() => {
    void refreshViewers();
  }, [refreshViewers]);

  async function removeViewer(user: string) {
    setViewerBusy(true);
    setViewerError('');
    try {
      await api.deleteViewer(user);
      await refreshViewers();
    } catch (cause) {
      setViewerError(String(cause));
      setViewerBusy(false);
    }
  }

  async function toggle() {
    setBusy(true);
    setError('');
    try {
      if (connected) {
        await api.disconnectDanmaku({ platform, room_id: room });
      } else {
        await api.connectDanmaku({ platform, room_id: room, cookie: cookie || null });
      }
      setCookie('');
      onChanged();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  }

  async function inject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setBusy(true);
    setError('');
    try {
      await api.injectDanmaku({
        user: String(values.get('user') ?? ''),
        text: String(values.get('text') ?? ''),
        event_type: 'chat',
        priority: String(values.get('priority')) as DanmakuPriority,
        gift_name: null,
        gift_value: null,
      });
      form.reset();
      onChanged();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  }

  async function copyWebhookEndpoint() {
    setWebhookFeedback('');
    try {
      if (!navigator.clipboard?.writeText) throw new Error('当前环境不支持剪贴板访问。');
      await navigator.clipboard.writeText(WEBHOOK_ENDPOINT);
      setWebhookFeedback('接入地址已复制。');
    } catch (cause) {
      setWebhookFeedback(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function testWebhook() {
    setBusy(true);
    setError('');
    setWebhookResult(null);
    try {
      const result = await api.sendDanmakuWebhook('douyin', WEBHOOK_SAMPLE_EVENTS);
      setWebhookResult({ accepted: result.accepted, dropped: result.dropped });
      onChanged();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  }

  async function replyToEvent(event: DanmakuEvent) {
    setReplyingId(event.id);
    setError('');
    try {
      await api.chatSession({ user: event.user, text: event.text, interrupt: true });
      onChanged();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setReplyingId(null);
    }
  }

  const matchingEvents = [...events]
    .sort((left, right) => right.created_at_ms - left.created_at_ms)
    .filter((event) => {
      if (eventFilter === 'DROPPED' && !event.dropped) return false;
      if (eventFilter !== 'ALL' && eventFilter !== 'DROPPED' && event.priority !== eventFilter) return false;
      const query = eventSearch.trim().toLocaleLowerCase();
      return query === '' || `${event.user} ${event.text}`.toLocaleLowerCase().includes(query);
    })
    .slice(0, 60);
  const eventFilterCounts: Record<EventFilter, number> = {
    ALL: events.length,
    P0: events.filter((event) => event.priority === 'P0').length,
    P1: events.filter((event) => event.priority === 'P1').length,
    P2: events.filter((event) => event.priority === 'P2').length,
    DROPPED: events.filter((event) => event.dropped).length,
  };

  return (
    <section className="pc-panel">
      <div className="pc-heading">
        <h2>弹幕</h2>
        <span className={connected ? 'pc-status pc-status-live' : 'pc-status'}>
          {connected ? '已连接' : '未连接'}
        </span>
      </div>
      <div className="pc-fields">
        <label>
          平台
          <select value={platform} onChange={(event) => setPlatform(event.target.value as DanmakuPlatform)}>
            <option value="mock">Mock</option>
            <option value="bilibili">哔哩哔哩</option>
            <option value="douyin">抖音</option>
          </select>
        </label>
        <label>
          房间号
          <input value={room} onChange={(event) => setRoom(event.target.value)} />
        </label>
        {platform !== 'mock' && (
          <label className="pc-wide">
            Cookie
            <input type="password" value={cookie} onChange={(event) => setCookie(event.target.value)} placeholder="仅本次连接使用" />
          </label>
        )}
      </div>
      <button type="button" disabled={busy} onClick={() => void toggle()}>
        {connected ? '断开连接' : '连接弹幕'}
      </button>
      <section className="pc-webhook">
        <div className="pc-heading"><h3>外部弹幕 Webhook 接入（抖音 / 第三方转发器）</h3><button type="button" disabled={busy} onClick={() => void copyWebhookEndpoint()}>复制地址</button></div>
        <code className="pc-webhook-endpoint">{WEBHOOK_ENDPOINT}</code>
        {webhookFeedback && <p className="pc-muted" role="status">{webhookFeedback}</p>}
        <details>
          <summary>查看抖音批量请求示例</summary>
          <pre>{JSON.stringify({ events: WEBHOOK_SAMPLE_EVENTS }, null, 2)}</pre>
        </details>
        <button type="button" disabled={busy} onClick={() => void testWebhook()}>{busy ? '测试中…' : '发送模拟抖音 Webhook'}</button>
        {webhookResult && <p role="status">已接收 {webhookResult.accepted} 条，已丢弃 {webhookResult.dropped} 条。</p>}
      </section>
      <form className="pc-inject" onSubmit={(event) => void inject(event)}>
        <h3>注入一条弹幕</h3>
        <div className="pc-fields">
          <label>用户<input name="user" required maxLength={64} /></label>
          <label>优先级<select name="priority" defaultValue="P1"><option>P0</option><option>P1</option><option>P2</option></select></label>
          <label className="pc-wide">内容<input name="text" required maxLength={500} /></label>
        </div>
        <button type="submit" disabled={busy}>发送到队列</button>
      </form>
      {error && <p className="pc-error" role="alert">{error}</p>}
      <div className="pc-danmaku-toolbar">
        <div className="pc-filter-tabs" role="group" aria-label="弹幕优先级与状态筛选">
          {(['ALL', 'P0', 'P1', 'P2', 'DROPPED'] as const).map((filter) => <button
            type="button"
            className={eventFilter === filter ? 'is-active' : ''}
            aria-pressed={eventFilter === filter}
            key={filter}
            onClick={() => setEventFilter(filter)}
          ><span>{filter === 'ALL' ? '全部' : filter === 'DROPPED' ? '已过滤' : filter}</span><small>{eventFilterCounts[filter]}</small></button>)}
        </div>
        <input type="search" value={eventSearch} onChange={(event) => setEventSearch(event.target.value)} placeholder="搜索观众昵称或弹幕内容…" aria-label="搜索弹幕" />
      </div>
      <div className="pc-event-list">
        {matchingEvents.length === 0 && <p className="pc-muted">没有符合条件的弹幕。</p>}
        {matchingEvents.map((event) => (
          <article className={`pc-event ${event.dropped ? 'is-dropped' : ''}`} key={event.id}>
            <div className="pc-event-head"><strong>{event.user}</strong><span>{event.priority}</span><time>{new Date(event.created_at_ms).toLocaleTimeString()}</time></div>
            <p>{event.text}</p>
            {event.dropped ? <small>{event.drop_reason}</small> : <button className="pc-event-reply" type="button" disabled={!sessionActive || replyingId !== null} onClick={() => void replyToEvent(event)}>{replyingId === event.id ? '回复中…' : '让主播回复'}</button>}
          </article>
        ))}
      </div>
      <section className="pc-viewer-memory">
        <div className="pc-heading">
          <div><h3>老粉记忆</h3><p className="pc-muted">已记住 {viewerTotal} 位观众</p></div>
          <button type="button" disabled={viewerBusy} onClick={() => void refreshViewers()}>{viewerBusy ? '读取中…' : '刷新'}</button>
        </div>
        {viewerError && <p className="pc-error" role="alert">{viewerError}</p>}
        {viewers.length === 0 && !viewerBusy && !viewerError && <p className="pc-muted">还没有观众记忆。</p>}
        <div className="pc-viewer-list">
          {viewers.map((viewer) => <article className="pc-viewer-row" key={`${viewer.platform}-${viewer.user}`}>
            <div><strong>{viewer.user}</strong><small>{viewer.platform} · 互动 {viewer.interactions} 次 · 礼物 {viewer.gift_count} 次 / {viewer.total_gift_value}</small></div>
            <button type="button" disabled={viewerBusy} onClick={() => void removeViewer(viewer.user)}>删除</button>
            {viewer.tags.length > 0 && <div className="pc-viewer-tags">{viewer.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>}
            <p>{viewer.recent_messages[viewer.recent_messages.length - 1] ?? '暂无近期消息'}</p>
          </article>)}
        </div>
      </section>
    </section>
  );
}
