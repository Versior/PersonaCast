import { useCallback, useEffect, useRef, useState } from 'react';
import { api, CONTRACT_MAJOR, stageUrl } from '@/lib/api';
import { MODES } from '@/types/contract';
import type { DanmakuEvent, HardwareTelemetry, HealthData, Mode, Product, ServerMessage, Story, StoryState, SubtitleDelta } from '@/types/contract';
import { useStageSocket } from '@/hooks/useStageSocket';
import { useHardware } from '@/hooks/useHardware';
import { ConfigPanel } from './ConfigPanel';
import { HardwarePanel } from './HardwarePanel';
import { AvatarPanel } from './AvatarPanel';
import { ProductPanel } from './ProductPanel';
import { StoryPanel } from './StoryPanel';
import { DanmakuPanel } from './DanmakuPanel';
import { OperatorPanel } from './OperatorPanel';
import { ScreenCapturePanel } from './ScreenCapturePanel';

const sections = [
  ['overview', '总览'], ['avatar', '形象'], ['products', '商品'], ['story', '故事'],
  ['gaming', '游戏采集'], ['danmaku', '弹幕'], ['operator', '人工接管'], ['config', '设置'],
] as const;
type Section = (typeof sections)[number][0];

const modeNames: Record<Mode, string> = { ECOMMERCE: '电商带货', GAMING: '游戏陪玩', STORY: '深夜故事', VOICE_CHAT: '语音连麦' };
const avatarNames = { vrm: 'VRM', live2d: 'Live2D', real_human: '真人' };

export function ConsoleApp() {
  const [section, setSection] = useState<Section>('overview');
  const [health, setHealth] = useState<HealthData | null>(null);
  const [healthError, setHealthError] = useState('');
  const [telemetry, setTelemetry] = useState<HardwareTelemetry | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [activeProductId, setActiveProductId] = useState<string | null>(null);
  const [stories, setStories] = useState<Story[]>([]);
  const [events, setEvents] = useState<DanmakuEvent[]>([]);
  const [vote, setVote] = useState<StoryState | null>(null);
  const [subtitle, setSubtitle] = useState<SubtitleDelta | null>(null);
  const [toast, setToast] = useState('');
  const [actionError, setActionError] = useState('');
  const [working, setWorking] = useState(false);
  const [previewVisible, setPreviewVisible] = useState(true);
  const toastTimer = useRef<number | undefined>(undefined);

  const handleSocketMessage = useCallback((message: ServerMessage) => {
    switch (message.type) {
      case 'state_snapshot':
        setActiveProductId(message.payload.active_product?.id ?? null);
        setVote(message.payload.story_state);
        if (!message.payload.session_active) { setTelemetry(null); setSubtitle(null); }
        break;
      case 'product_update':
        setProducts(message.payload.products);
        setActiveProductId(message.payload.active_product_id);
        break;
      case 'danmaku_event': {
        const event = message.payload;
        setEvents((current) => {
          const existing = current.some((item) => item.id === event.id);
          return existing ? current.map((item) => item.id === event.id ? event : item) : [...current, event].slice(-120);
        });
        break;
      }
      case 'hardware_telemetry': setTelemetry(message.payload); break;
      case 'story_vote_update': setVote(message.payload); break;
      case 'subtitle_delta': setSubtitle(message.payload); break;
      case 'interrupt': setSubtitle(null); break;
    }
  }, []);
  const { status, latency_ms: latencyMs, last_snapshot: snapshot, send } = useStageSocket({ role: 'console', onMessage: handleSocketMessage });
  const { hardware, error: hardwareError, loading: hardwareLoading, refresh: refreshHardware } = useHardware({ snapshot, telemetry });
  const refreshHealth = useCallback(async () => {
    try { setHealth(await api.getHealth()); setHealthError(''); }
    catch (cause) { setHealth(null); setHealthError(String(cause)); }
  }, []);
  const refreshProducts = useCallback(async () => {
    try { setProducts((await api.getProducts()).products); }
    catch (cause) { setActionError(String(cause)); }
  }, []);
  const refreshStories = useCallback(async () => {
    try { setStories((await api.getStories()).stories); }
    catch (cause) { setActionError(String(cause)); }
  }, []);
  useEffect(() => {
    void refreshHealth();
    const timer = window.setInterval(() => void refreshHealth(), 15000);
    return () => window.clearInterval(timer);
  }, [refreshHealth, status]);
  useEffect(() => { if (status === 'open') { void refreshProducts(); void refreshStories(); } }, [status, refreshProducts, refreshStories]);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const active = snapshot?.session_active ?? health?.session_active ?? false;
  const compatible = health?.contract_version.split('.')[0] === String(CONTRACT_MAJOR);
  const obsUrl = stageUrl({ transparent: true });
  const currentProduct = products.find((product) => product.id === activeProductId) ?? (snapshot?.active_product?.id === activeProductId ? snapshot?.active_product : null);

  function notify(text = '已同步') {
    setToast(text);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 2500);
  }

  async function toggleSession() {
    setWorking(true); setActionError('');
    try {
      if (active) await api.stopSession();
      else {
        const state = await api.getHealth();
        setHealth(state);
        if (state.contract_version.split('.')[0] !== String(CONTRACT_MAJOR)) throw new Error(`服务协议主版本不匹配（${state.contract_version}）`);
        await api.startSession(snapshot ? { mode: snapshot.mode } : {});
      }
      await refreshHealth();
    } catch (cause) { setActionError(String(cause)); }
    finally { setWorking(false); }
  }

  async function updateMode(mode: Mode) {
    setWorking(true); setActionError('');
    try { await api.updateMode({ mode }); }
    catch (cause) { setActionError(String(cause)); }
    finally { setWorking(false); }
  }

  async function openStage() {
    try {
      if (window.personacast) await window.personacast.openExternal(obsUrl);
      else window.open(obsUrl, '_blank', 'noopener,noreferrer');
    } catch (cause) { setActionError(String(cause)); }
  }

  async function copyStage() {
    try { await navigator.clipboard.writeText(obsUrl); notify('已复制 OBS 地址'); }
    catch (cause) { setActionError(String(cause)); }
  }

  return <div className="pc-console">
    <aside className="pc-sidebar">
      <button type="button" className="pc-brand" onClick={() => setSection('overview')} aria-label="PersonaCast 总览"><span className="pc-brand-mark">P</span><span>PersonaCast</span></button>
      <nav aria-label="控制台">
        {sections.map(([id, label]) => <button
          type="button"
          className={section === id ? 'is-active' : ''}
          aria-current={section === id ? 'page' : undefined}
          aria-label={label}
          title={label}
          key={id}
          onClick={() => setSection(id)}
        >
          <span className={`pc-nav-icon pc-icon-${id}`} aria-hidden="true" />
          <span>{label}</span>
        </button>)}
      </nav>
      <div className="pc-side-bottom">
        <span className={`pc-connection-dot ${status === 'open' ? 'is-live' : ''}`} />
        {status === 'open' ? '本地服务已连接' : '等待服务连接'}
        {latencyMs !== null && status === 'open' && <small>{latencyMs} ms</small>}
      </div>
    </aside>
    <main className="pc-main">
      <header className="pc-topbar">
        <h1>{sections.find(([id]) => id === section)?.[1]}</h1>
        <div className="pc-session-controls">
          <select aria-label="直播模式" value={snapshot?.mode ?? ''} disabled={!snapshot || status !== 'open' || working} onChange={(event) => void updateMode(event.target.value as Mode)}>
            {!snapshot && <option value="">直播模式</option>}{MODES.map((mode) => <option key={mode} value={mode}>{modeNames[mode]}</option>)}
          </select>
          <button
            className={active ? 'pc-stop' : 'pc-go-live'}
            type="button"
            disabled={working || (!active && (!compatible || status !== 'open'))}
            onClick={() => void toggleSession()}
          >
            <span aria-hidden="true" />{active ? '结束直播' : '开始直播'}
          </button>
        </div>
      </header>
      <div className="pc-content">
        {health && !compatible && <p className="pc-error" role="alert">服务协议 {health.contract_version} 与本控制台不兼容，开播已停用。</p>}
        {healthError && <p className="pc-error" role="alert">健康检查失败 · {healthError} <button type="button" onClick={() => void refreshHealth()}>重新检查</button></p>}
        {actionError && <div className="pc-error pc-heading" role="alert"><span>{actionError}</span><button type="button" onClick={() => setActionError('')}>关闭</button></div>}
        {section === 'overview' && <>
          <div className="pc-overview-grid">
            <article className="pc-panel pc-live-panel">
              <div className="pc-heading"><h2>舞台预览</h2><span className={`pc-status ${active ? 'pc-status-live' : ''}`}>{active ? '直播中' : '待机'}</span></div>
              {previewVisible && (
                <div className="pc-preview-frame">
                  <iframe title="静音舞台预览" src={stageUrl({ transparent: true, preview: true })} />
                </div>
              )}
              <div className="pc-actions pc-obs-actions">
                <button type="button" onClick={() => setPreviewVisible((visible) => !visible)}>
                  {previewVisible ? '隐藏预览' : '显示预览'}
                </button>
                <button type="button" onClick={() => void copyStage()}>复制 OBS 地址</button>
                <button type="button" onClick={() => void openStage()}>打开 OBS 舞台 ↗</button>
                <span>1920 × 1080 · 60 FPS</span>
              </div>
              {subtitle && <p className="pc-subtitle-line">{subtitle.full_text}</p>}
            </article>
            <article className="pc-panel pc-quick-panel">
              <div className="pc-heading"><h2>直播状态</h2>{health && <span className="pc-muted">v{health.version}</span>}</div>
              {snapshot && <div className="pc-avatar-summary">
                <span className="pc-avatar-orb" aria-hidden="true">{snapshot.avatar.avatar_type === 'real_human' ? 'R' : snapshot.avatar.avatar_type === 'live2d' ? '2D' : '3D'}</span>
                <div><strong>{avatarNames[snapshot.avatar.avatar_type]}</strong>{snapshot.avatar.real_driver && <small>{snapshot.avatar.real_driver}</small>}</div>
                <button type="button" onClick={() => setSection('avatar')}>形象设置</button>
              </div>}
              <div className="pc-quick-stats">
                <div><span>LLM</span><strong>{health ? health.llm_configured ? '已配置' : '待配置' : '—'}</strong></div>
                <div><span>TTS</span><strong>{health ? health.tts_connected ? '已连接' : '待连接' : '—'}</strong></div>
                <div><span>当前讲解</span><strong>{currentProduct?.name ?? '—'}</strong></div>
                <div><span>弹幕</span><strong>{snapshot ? snapshot.danmaku_connected ? '已连接' : '未连接' : '—'}</strong></div>
                <div><span>投票</span><strong>{vote?.voting_active ? '进行中' : '—'}</strong></div>
              </div>
            </article>
          </div>
          <HardwarePanel hardware={hardware} telemetry={telemetry} loading={hardwareLoading} error={hardwareError} refresh={refreshHardware} />
        </>}
        {section === 'config' && <ConfigPanel onSaved={() => void refreshHealth()} />}
        {section === 'avatar' && (snapshot ? <AvatarPanel avatar={snapshot.avatar} hardware={hardware} onSaved={notify} /> : <p className="pc-muted">正在等待形象状态…</p>)}
        {section === 'products' && <ProductPanel products={products} activeProductId={activeProductId} onChanged={() => { void refreshProducts(); notify(); }} />}
        {section === 'story' && <StoryPanel stories={stories} activeVote={vote} onChanged={() => { void refreshStories(); notify(); }} />}
        <div hidden={section !== 'danmaku'}><DanmakuPanel events={events} connected={snapshot?.danmaku_connected ?? false} onChanged={notify} /></div>
        {snapshot ? <>
          <div hidden={section !== 'gaming'}><ScreenCapturePanel config={snapshot.screen_capture_config} connected={status === 'open'} send={send} onChanged={notify} /></div>
          <div hidden={section !== 'operator'}><OperatorPanel takeover={snapshot.operator_takeover} sessionActive={active} connected={status === 'open'} send={send} onChanged={notify} /></div>
        </> : (section === 'gaming' || section === 'operator') && <p className="pc-muted">正在等待服务状态…</p>}
        {toast && <div className="pc-toast" role="status">{toast}</div>}
      </div>
    </main>
  </div>;
}
