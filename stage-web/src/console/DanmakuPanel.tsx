import { useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '@/lib/api';
import type { DanmakuEvent, DanmakuPlatform, DanmakuPriority } from '@/types/contract';

interface DanmakuPanelProps {
  events: DanmakuEvent[];
  connected: boolean;
  onChanged: () => void;
}

export function DanmakuPanel({ events, connected, onChanged }: DanmakuPanelProps) {
  const [platform, setPlatform] = useState<DanmakuPlatform>('mock');
  const [room, setRoom] = useState('mock');
  const [cookie, setCookie] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function toggle() {
    setBusy(true);
    setError('');
    try {
      if (connected) {
        await api.disconnectDanmaku(platform, room);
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
      <div className="pc-event-list">
        {events.slice(-12).reverse().map((event) => (
          <div className={`pc-event ${event.dropped ? 'is-dropped' : ''}`} key={event.id}>
            <div><strong>{event.user}</strong><span>{event.priority}</span></div>
            <p>{event.text}</p>
            {event.dropped && <small>{event.drop_reason}</small>}
          </div>
        ))}
      </div>
    </section>
  );
}
