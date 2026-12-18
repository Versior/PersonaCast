import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { api, CONTRACT_MAJOR, stageUrl } from '@/lib/api';
import { startMicCapture, type MicCaptureSession } from '@/lib/micCapture';
import { MODES } from '@/types/contract';
import type { ComplianceAuditData, DanmakuEvent, HardwareTelemetry, HealthData, Mode, MonitorStatusData, Product, ProductSelectData, ServerMessage, SessionHistoryData, StageClipPayload, StageLayout, Story, StoryState, SubtitleDelta, VoiceInputPcm } from '@/types/contract';
import { useStageSocket, type StageSocketStatus } from '@/hooks/useStageSocket';
import { useHardware } from '@/hooks/useHardware';
import { ConfigPanel } from './ConfigPanel';
import type { ConfigTab } from './ConfigPanel';
import { AvatarPanel, avatarDisplayName } from './AvatarPanel';
import { ProductPanel } from './ProductPanel';
import { TalentPanel } from './TalentPanel';
import { StoryPanel } from './StoryPanel';
import { DanmakuPanel } from './DanmakuPanel';
import { OperatorPanel } from './OperatorPanel';
import { ScreenCapturePanel } from './ScreenCapturePanel';
import { BroadcastLauncher } from './BroadcastLauncher';
import { LiveCockpit } from './LiveCockpit';
import { ReviewMonitorPanel } from './ReviewMonitorPanel';

type NavSection =
  | 'overview'
  | 'avatar'
  | 'danmaku'
  | 'operator'
  | 'products'
  | 'talents'
  | 'review'
  | 'config';

type TalentAssetTab = 'talents' | 'story' | 'screen';

const talentAssetTabs: readonly (readonly [TalentAssetTab, string])[] = [
  ['talents', '才艺动作库'],
  ['story', '互动剧本'],
  ['screen', '游戏采集'],
];

interface NavigationGroup {
  label: string;
  items: readonly { id: NavSection; label: string }[];
}

const navigationGroups: readonly NavigationGroup[] = [
  {
    label: '直播播控',
    items: [
      { id: 'overview', label: '总览' },
      { id: 'avatar', label: '形象与图层' },
      { id: 'danmaku', label: '弹幕与答疑' },
      { id: 'operator', label: '话术与接管' },
    ],
  },
  {
    label: '资产与复盘',
    items: [
      { id: 'products', label: '商品与知识库' },
      { id: 'talents', label: '才艺与素材' },
      { id: 'review', label: '监控与复盘' },
      { id: 'config', label: '系统设置' },
    ],
  },
];

const sections = navigationGroups.flatMap((group) => group.items);

const sectionDescriptions: Record<NavSection, string> = {
  overview: '准备直播、预览舞台并查看实时对话。',
  avatar: '选择数字人形象、驱动方式与舞台构图。',
  danmaku: '接入直播平台、管理弹幕、人工交接与自动答疑。',
  operator: '管理快捷话术、人工接管和定时暖场。',
  products: '维护商品货盘与直播间权威知识库。',
  talents: '管理才艺动作、互动剧本与游戏画面采集。',
  review: '查看实时监控告警、复盘报告与运行数据。',
  config: '配置模型、语音、主播人设、音频与舞台。',
};

function isNavSection(value: string): value is NavSection {
  return sections.some((item) => item.id === value);
}

function sectionFromHash(hash: string): NavSection {
  const value = hash.replace(/^#/, '');
  return isNavSection(value) ? value : 'overview';
}

const sectionIcons: Record<NavSection, ReactNode> = {
  overview: <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="2" width="5" height="5" rx="1" /><rect x="9" y="2" width="5" height="5" rx="1" /><rect x="2" y="9" width="5" height="5" rx="1" /><rect x="9" y="9" width="5" height="5" rx="1" /></svg>,
  avatar: <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="8" cy="5" r="2.5" /><path d="M3 14c.4-2.5 2.1-4 5-4s4.6 1.5 5 4" /></svg>,
  products: <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 5h10l-.8 9H3.8L3 5Z" /><path d="M5.5 6V4a2.5 2.5 0 0 1 5 0v2" /></svg>,
  talents: <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M8 2v4.5M8 6.5l3-2M8 6.5l-3-2M8 6.5v4M8 8.5l-3 2M8 8.5l3 2M5 14l3-3.5 3 3.5" /><circle cx="8" cy="2" r="1" /></svg>,
  review: <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="1.75" y="2.5" width="12.5" height="8.5" rx="1.5" /><path d="M4 6.75h2l1-1.75 1.75 3.5 1-1.75H12M5.5 13.5h5" /></svg>,
  danmaku: <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M2 3.5h12v8H7l-3.5 2v-2H2v-8Z" /><path d="M5 6.5h6M5 9h4" /></svg>,
  operator: <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8V7a5 5 0 0 1 10 0v1" /><path d="M3 8h2v4H4a1 1 0 0 1-1-1V8ZM13 8h-2v4h1a1 1 0 0 0 1-1V8ZM11 13c-.7.7-1.7 1-3 1" /></svg>,
  config: <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M2 4h4M9 4h5M2 8h1M6 8h8M2 12h6M11 12h3" /><circle cx="7.5" cy="4" r="1.5" /><circle cx="4.5" cy="8" r="1.5" /><circle cx="9.5" cy="12" r="1.5" /></svg>,
};

const modeNames: Record<Mode, string> = { ECOMMERCE: '电商带货', GAMING: '游戏陪玩', STORY: '深夜故事', VOICE_CHAT: '语音连麦' };
const stablePreviewUrl = stageUrl({ transparent: true, preview: true });

function formatElapsedTime(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600).toString().padStart(2, '0');
  const minutes = Math.floor((totalSeconds % 3600) / 60).toString().padStart(2, '0');
  const seconds = (totalSeconds % 60).toString().padStart(2, '0');
  return `${hours}:${minutes}:${seconds}`;
}

export function ConsoleApp() {
  const [section, setSectionState] = useState<NavSection>(() => sectionFromHash(window.location.hash));
  const [configInitialTab, setConfigInitialTab] = useState<ConfigTab>('llm');
  const [talentTab, setTalentTab] = useState<TalentAssetTab>('talents');
  const [monitorBadgeCount, setMonitorBadgeCount] = useState(0);
  const [health, setHealth] = useState<HealthData | null>(null);
  const [healthError, setHealthError] = useState('');
  const [audit, setAudit] = useState<ComplianceAuditData | null>(null);
  const [auditError, setAuditError] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [activeProductId, setActiveProductId] = useState<string | null>(null);
  const [currentSlotIndex, setCurrentSlotIndex] = useState(0);
  const [stories, setStories] = useState<Story[]>([]);
  const [events, setEvents] = useState<DanmakuEvent[]>([]);
  const [vote, setVote] = useState<StoryState | null>(null);
  const [subtitle, setSubtitle] = useState<SubtitleDelta | null>(null);
  const [stageClip, setStageClip] = useState<StageClipPayload | null>(null);
  const [hardwareTelemetry, setHardwareTelemetry] = useState<HardwareTelemetry | null>(null);
  const [toast, setToast] = useState('');
  const [actionError, setActionError] = useState('');
  const [history, setHistory] = useState<SessionHistoryData | null>(null);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [chatText, setChatText] = useState('');
  const [chatInterrupt, setChatInterrupt] = useState(true);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState('');
  const [previewMuted, setPreviewMuted] = useState(true);
  const [voiceMicActive, setVoiceMicActive] = useState(false);
  const [voiceMicBusy, setVoiceMicBusy] = useState(false);
  const [voiceMicLevel, setVoiceMicLevel] = useState(0);
  const [voiceMicMode, setVoiceMicMode] = useState<VoiceInputPcm['source'] | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [working, setWorking] = useState(false);
  const [previewVisible, setPreviewVisible] = useState(true);
  const [stageLayout, setStageLayout] = useState<StageLayout>('landscape');
  const toastTimer = useRef<number | undefined>(undefined);
  const historyRequestRef = useRef(0);
  const monitorMountedRef = useRef(true);
  const monitorRequestRef = useRef(0);
  const finalUtteranceRef = useRef<string | null>(null);
  const chatFeedRef = useRef<HTMLDivElement>(null);
  const previewIframeRef = useRef<HTMLIFrameElement>(null);
  const voiceMicSessionRef = useRef<MicCaptureSession | null>(null);
  const voiceMicModeRef = useRef<VoiceInputPcm['source'] | null>(null);
  const voiceMicMountedRef = useRef(true);
  const activeRef = useRef(false);
  const socketStatusRef = useRef<StageSocketStatus>('connecting');

  const setSection = useCallback((next: NavSection) => {
    setSectionState(next);
    const nextHash = `#${next}`;
    if (window.location.hash !== nextHash) window.history.replaceState(null, '', nextHash);
  }, []);

  useEffect(() => {
    const onHashChange = () => setSectionState(sectionFromHash(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const handleSocketMessage = useCallback((message: ServerMessage) => {
    switch (message.type) {
      case 'state_snapshot':
        setActiveProductId(message.payload.active_product?.id ?? null);
        setVote(message.payload.story_state);
        if (!message.payload.session_active) { setSubtitle(null); setStageClip(null); setHardwareTelemetry(null); }
        break;
      case 'stage_clip': setStageClip(message.payload); break;
      case 'hardware_telemetry': setHardwareTelemetry(message.payload); break;
      case 'product_update':
        setProducts(message.payload.products);
        setActiveProductId(message.payload.active_product_id);
        setCurrentSlotIndex(message.payload.current_slot_index);
        break;
      case 'danmaku_event': {
        const event = message.payload;
        setEvents((current) => {
          const existing = current.some((item) => item.id === event.id);
          return existing ? current.map((item) => item.id === event.id ? event : item) : [...current, event].slice(-120);
        });
        break;
      }
      case 'story_vote_update': setVote(message.payload); break;
      case 'subtitle_delta': setSubtitle(message.payload); break;
      case 'interrupt': setSubtitle(null); break;
    }
  }, []);
  const { status, latency_ms: latencyMs, last_snapshot: snapshot, send } = useStageSocket({ role: 'console', onMessage: handleSocketMessage });
  const { hardware, loading: hardwareLoading, error: hardwareError } = useHardware({ snapshot });
  const refreshHealth = useCallback(async () => {
    try { setHealth(await api.getHealth()); setHealthError(''); }
    catch (cause) { setHealth(null); setHealthError(cause instanceof Error ? cause.message : String(cause)); }
  }, []);
  const refreshAudit = useCallback(async () => {
    try { setAudit(await api.getComplianceAudit()); setAuditError(''); }
    catch (cause) { setAuditError(cause instanceof Error ? cause.message : String(cause)); }
  }, []);
  const refreshProducts = useCallback(async () => {
    try { setProducts((await api.getProducts()).products); }
    catch (cause) { setActionError(cause instanceof Error ? cause.message : String(cause)); }
  }, []);
  const handleProductSelected = useCallback((data: ProductSelectData) => {
    setProducts((current) =>
      current.map((item) => (item.id === data.product.id ? data.product : item)),
    );
    setActiveProductId(data.active_product_id);
    setCurrentSlotIndex(data.current_slot_index);
  }, []);
  const refreshStories = useCallback(async () => {
    try { setStories((await api.getStories()).stories); }
    catch (cause) { setActionError(cause instanceof Error ? cause.message : String(cause)); }
  }, []);
  const refreshHistory = useCallback(async (mode?: Mode) => {
    const requestId = historyRequestRef.current + 1;
    historyRequestRef.current = requestId;
    setHistoryBusy(true);
    setHistoryError('');
    try {
      const result = await api.getSessionHistory(mode);
      if (requestId === historyRequestRef.current) setHistory(result);
    } catch (cause) {
      if (requestId === historyRequestRef.current) setHistoryError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (requestId === historyRequestRef.current) setHistoryBusy(false);
    }
  }, []);
  const handleMonitorStatusUpdate = useCallback((status: MonitorStatusData) => {
    if (!monitorMountedRef.current) return;
    monitorRequestRef.current += 1;
    setMonitorBadgeCount(status.pending_handoffs + status.alerts.length);
  }, []);
  const refreshMonitorBadge = useCallback(async () => {
    const requestId = monitorRequestRef.current + 1;
    monitorRequestRef.current = requestId;
    try {
      const status = await api.getMonitorStatus();
      if (monitorMountedRef.current && requestId === monitorRequestRef.current) {
        setMonitorBadgeCount(status.pending_handoffs + status.alerts.length);
      }
    } catch {
      // 导航徽标轮询保持静默，监控面板负责显式错误反馈。
    }
  }, []);
  useEffect(() => {
    monitorMountedRef.current = true;
    return () => {
      monitorMountedRef.current = false;
    };
  }, []);
  useEffect(() => {
    void refreshMonitorBadge();
  }, [refreshMonitorBadge, section]);
  useEffect(() => {
    const timer = window.setInterval(() => void refreshMonitorBadge(), 15000);
    return () => window.clearInterval(timer);
  }, [refreshMonitorBadge]);
  useEffect(() => {
    void refreshHealth();
    void refreshAudit();
    const timer = window.setInterval(() => { void refreshHealth(); void refreshAudit(); }, 15000);
    return () => window.clearInterval(timer);
  }, [refreshAudit, refreshHealth, status]);
  useEffect(() => { if (status === 'open') { void refreshProducts(); void refreshStories(); } }, [status, refreshProducts, refreshStories]);
  useEffect(() => { if (status === 'open') void refreshHistory(snapshot?.mode); }, [refreshHistory, snapshot?.mode, snapshot?.session_active, status]);
  useEffect(() => {
    if (status !== 'open' || !subtitle?.is_final || !subtitle.utterance_id || finalUtteranceRef.current === subtitle.utterance_id) return;
    finalUtteranceRef.current = subtitle.utterance_id;
    void refreshHistory(snapshot?.mode);
  }, [refreshHistory, snapshot?.mode, status, subtitle?.is_final, subtitle?.utterance_id]);
  useEffect(() => {
    const feed = chatFeedRef.current;
    if (feed) feed.scrollTop = feed.scrollHeight;
  }, [history?.messages, subtitle?.full_text]);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const active = snapshot?.session_active ?? health?.session_active ?? false;
  activeRef.current = active;
  socketStatusRef.current = status;
  const currentMode = snapshot?.mode ?? MODES[0];
  const compatible = health?.contract_version.split('.')[0] === String(CONTRACT_MAJOR);
  const llmReadiness = health ? health.llm_configured ? '就绪' : '未配置' : healthError ? '不可用' : '检测中';
  const ttsReadiness = health ? health.tts_connected ? '就绪' : '未连接' : healthError ? '不可用' : '检测中';
  const statusLabel =
    status === 'open'
      ? health
        ? `本地服务已连接 · ${health.status === 'ok' ? '服务正常' : '服务降级'}`
        : '本地服务已连接'
      : status === 'connecting'
        ? '正在连接本地服务'
        : '等待服务连接';
  const obsUrl = stageUrl({ transparent: true, layout: stageLayout, aiBadge: stageLayout === 'portrait' ? true : undefined });
  const stopVoiceMic = useCallback(async (finish: boolean, notifyOperator: boolean) => {
    const session = voiceMicSessionRef.current;
    const source = voiceMicModeRef.current;
    if (session === null && source === null) return;

    voiceMicSessionRef.current = null;
    voiceMicModeRef.current = null;
    setVoiceMicActive(false);
    setVoiceMicMode(null);
    setVoiceMicLevel(0);
    if (session !== null) {
      if (finish) session.finish();
      session.close();
    }

    if (notifyOperator && source === 'operator_mic' && activeRef.current) {
      setVoiceMicBusy(true);
      try {
        await api.operatorTakeover({ action: 'mic_stop' });
      } catch (cause) {
        if (voiceMicMountedRef.current) {
          setChatError(cause instanceof Error ? cause.message : String(cause));
        }
      } finally {
        if (voiceMicMountedRef.current) setVoiceMicBusy(false);
      }
    }
  }, []);

  async function startVoiceMic() {
    if (!active || status !== 'open' || voiceMicBusy || voiceMicActive) return;
    setVoiceMicBusy(true);
    setChatError('');
    try {
      const deviceId = await api
        .getConfig()
        .then(({ config }) => config.audio.input_device)
        .catch(() => undefined);
      const source: VoiceInputPcm['source'] =
        snapshot?.mode === 'VOICE_CHAT' ? 'viewer_mic' : 'operator_mic';
      const session = await startMicCapture({
        deviceId,
        source,
        send,
        beforeStart: source === 'operator_mic'
          ? async () => {
            await api.operatorTakeover({
              action: 'mic_start',
              interrupt: chatInterrupt,
            });
          }
          : undefined,
        onLevel: (level) => {
          if (voiceMicMountedRef.current) setVoiceMicLevel(level);
        },
        onSendFailure: () => {
          if (voiceMicMountedRef.current) {
            setChatError('麦克风连接已中断，采集已停止。');
          }
          void stopVoiceMic(false, true);
        },
        onError: (message) => {
          if (voiceMicMountedRef.current) setChatError(message);
        },
      });

      if (
        !voiceMicMountedRef.current ||
        !activeRef.current ||
        socketStatusRef.current !== 'open'
      ) {
        session.close();
        if (source === 'operator_mic' && activeRef.current) {
          await api.operatorTakeover({ action: 'mic_stop' });
        }
        return;
      }

      voiceMicSessionRef.current = session;
      voiceMicModeRef.current = source;
      setVoiceMicMode(source);
      setVoiceMicActive(true);
    } catch (cause) {
      if (voiceMicMountedRef.current) {
        setChatError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      if (voiceMicMountedRef.current) setVoiceMicBusy(false);
    }
  }

  const postPreviewLayout = useCallback(() => {
    const previewWindow = previewIframeRef.current?.contentWindow;
    if (!previewWindow) return;
    previewWindow.postMessage(
      {
        type: 'personacast_preview_layout',
        layout: stageLayout,
        ai_badge: stageLayout === 'portrait',
      },
      window.location.origin,
    );
  }, [stageLayout]);

  const postPreviewMute = useCallback(() => {
    const previewWindow = previewIframeRef.current?.contentWindow;
    if (!previewWindow) return;
    previewWindow.postMessage(
      { type: 'personacast_preview_mute', muted: previewMuted },
      window.location.origin,
    );
  }, [previewMuted]);

  const postPreviewConfigUpdated = useCallback(() => {
    const previewWindow = previewIframeRef.current?.contentWindow;
    previewWindow?.postMessage(
      { type: 'personacast_config_updated' },
      window.location.origin,
    );
  }, []);

  const syncPreview = useCallback(() => {
    postPreviewLayout();
    postPreviewMute();
  }, [postPreviewLayout, postPreviewMute]);

  useEffect(() => {
    syncPreview();
  }, [previewMuted, stageLayout, syncPreview]);

  useEffect(() => {
    if (section === 'overview') syncPreview();
  }, [section, syncPreview]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [section]);

  useEffect(() => {
    const label = sections.find((item) => item.id === section)?.label ?? '总览';
    document.title = `${label} · PersonaCast`;
    let description = document.head.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (!description) {
      description = document.createElement('meta');
      description.name = 'description';
      document.head.append(description);
    }
    description.content = `PersonaCast ${label}：${sectionDescriptions[section]}`;
  }, [section]);

  useEffect(() => {
    const receivePreviewMounted = (event: MessageEvent<unknown>) => {
      const previewWindow = previewIframeRef.current?.contentWindow;
      if (
        !previewWindow ||
        event.origin !== window.location.origin ||
        event.source !== previewWindow ||
        !event.data ||
        typeof event.data !== 'object' ||
        (event.data as { type?: unknown }).type !== 'personacast_preview_mounted'
      ) {
        return;
      }
      syncPreview();
    };
    window.addEventListener('message', receivePreviewMounted);
    return () => window.removeEventListener('message', receivePreviewMounted);
  }, [syncPreview]);

  useEffect(() => {
    voiceMicMountedRef.current = true;
    return () => {
      voiceMicMountedRef.current = false;
      const session = voiceMicSessionRef.current;
      const source = voiceMicModeRef.current;
      voiceMicSessionRef.current = null;
      voiceMicModeRef.current = null;
      session?.close();
      if (source === 'operator_mic' && activeRef.current) {
        void api.operatorTakeover({ action: 'mic_stop' }).catch(() => undefined);
      }
    };
  }, []);

  useEffect(() => {
    if (voiceMicActive && (!active || status !== 'open')) {
      void stopVoiceMic(active && status === 'open', true);
    }
  }, [active, status, stopVoiceMic, voiceMicActive]);

  useEffect(() => {
    if (!active) {
      setElapsedSeconds(0);
      return;
    }
    const startedAt = Date.now();
    const updateElapsed = () => setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    updateElapsed();
    const timer = window.setInterval(updateElapsed, 1000);
    return () => window.clearInterval(timer);
  }, [active]);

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
    } catch (cause) { setActionError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setWorking(false); }
  }

  async function updateMode(mode: Mode) {
    setWorking(true); setActionError('');
    try { await api.updateMode({ mode }); }
    catch (cause) { setActionError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setWorking(false); }
  }

  async function emergencyInterrupt() {
    setWorking(true);
    setActionError('');
    try {
      await api.operatorInterrupt({ reason: 'operator_manual', play_filler: true });
      notify('已急停打断');
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setWorking(false);
    }
  }

  async function clearHistory() {
    setHistoryBusy(true);
    setHistoryError('');
    try {
      const result = await api.clearSessionHistory({ mode: snapshot?.mode });
      await refreshHistory(snapshot?.mode);
      notify(`已清空 ${result.cleared_count} 条上下文记录`);
    } catch (cause) {
      setHistoryError(cause instanceof Error ? cause.message : String(cause));
      setHistoryBusy(false);
    }
  }

  async function submitChat(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = chatText.trim();
    if (!active || chatBusy || !text) return;
    setChatBusy(true);
    setChatError('');
    try {
      await api.chatSession({ text, interrupt: chatInterrupt });
      setChatText('');
      await refreshHistory(snapshot?.mode);
    } catch (cause) {
      setChatError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setChatBusy(false);
    }
  }

  async function openStage() {
    try {
      if (window.personacast) await window.personacast.openExternal(obsUrl);
      else window.open(obsUrl, '_blank', 'noopener,noreferrer');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setActionError(message);
      throw cause instanceof Error ? cause : new Error(message);
    }
  }

  async function openDesktopStage(layout?: StageLayout) {
    const targetLayout = layout ?? stageLayout;
    try {
      if (window.personacast?.openStageWindow) {
        await window.personacast.openStageWindow({ layout: targetLayout, aiBadge: true });
      } else {
        window.open(
          stageUrl({ transparent: true, layout: targetLayout, aiBadge: true }),
          '_blank',
          'noopener,noreferrer',
        );
      }
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function copyStage(layout: StageLayout = stageLayout) {
    const url = stageUrl({ transparent: true, layout, aiBadge: layout === 'portrait' ? true : undefined });
    try { await navigator.clipboard.writeText(url); notify(`已复制 ${layout === 'portrait' ? '9:16 竖屏' : '16:9 横屏'} OBS 地址`); }
    catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setActionError(message);
      throw cause instanceof Error ? cause : new Error(message);
    }
  }

  async function copyDirectUrl(url: string) {
    await navigator.clipboard.writeText(url);
    notify('已复制舞台地址');
  }

  function openConfigTab(tab: ConfigTab) {
    setConfigInitialTab(tab);
    setSection('config');
  }

  function openTalentAsset(tab: TalentAssetTab) {
    setTalentTab(tab);
    setSection('talents');
  }

  return <div className={`pc-console${section === 'overview' ? ' pc-console-desk' : ''}`}>
    <aside className="pc-sidebar" hidden={section === 'overview'}>
      <button type="button" className="pc-brand" onClick={() => setSection('overview')} aria-label="PersonaCast 总览"><span className="pc-brand-mark">P</span><span>PersonaCast</span></button>
      <nav aria-label="控制台">
        {navigationGroups.map((group) => <div className="pc-nav-group" key={group.label}>
          <span className="pc-nav-group-label">{group.label}</span>
          <div className="pc-nav-group-items">
            {group.items.map(({ id, label }) => <button
              type="button"
              className={section === id ? 'is-active' : ''}
              aria-current={section === id ? 'page' : undefined}
              aria-label={id === 'review' && monitorBadgeCount > 0 ? `${label}，${monitorBadgeCount} 项动态` : label}
              title={label}
              key={id}
              onClick={() => setSection(id)}
            >
              <span className="pc-nav-svg" aria-hidden="true">{sectionIcons[id]}</span>
              <span className="pc-nav-label">{label}</span>
              {id === 'config' && !health?.llm_configured && <span className="pc-nav-dot pc-nav-dot-amber" title="LLM 未配置" />}
              {id === 'danmaku' && events.length > 0 && <span className="pc-nav-pill">{events.length > 99 ? '99+' : events.length}</span>}
              {id === 'operator' && snapshot?.operator_takeover.active && <span className="pc-nav-pill pc-nav-pill-danger">接管</span>}
              {id === 'review' && monitorBadgeCount > 0 && <span className="pc-nav-badge" aria-label={`${monitorBadgeCount} 项动态`} title={`${monitorBadgeCount} 项监控动态`}>{monitorBadgeCount > 99 ? '99+' : monitorBadgeCount}</span>}
            </button>)}
          </div>
        </div>)}
      </nav>
      <div className="pc-side-bottom">
        <span className={`pc-connection-dot ${status === 'open' ? 'is-live' : ''}`} />
        {status === 'open' ? '本地服务已连接' : '等待服务连接'}
        {latencyMs !== null && status === 'open' && <small>{latencyMs} ms</small>}
      </div>
    </aside>
    <main className={section === 'overview' ? "pc-desk-main" : "pc-main"}>
      <header className="pc-topbar" hidden={section === 'overview'}>
        <h1>{sections.find((item) => item.id === section)?.label ?? '总览'}</h1>
        <div className="pc-session-controls">
          <div className="pc-mode-segmented" role="group" aria-label="直播模式">
            {MODES.map((mode) => <button type="button" className={snapshot?.mode === mode ? 'is-active' : ''} aria-pressed={snapshot?.mode === mode} aria-busy={working} disabled={!snapshot || status !== 'open' || working} key={mode} onClick={() => void updateMode(mode)}>{modeNames[mode]}</button>)}
          </div>
          <button
            className={active ? 'pc-stop' : 'pc-go-live'}
            type="button"
            aria-busy={working}
            disabled={working || (!active && (!compatible || status !== 'open'))}
            onClick={() => void toggleSession()}
          >
            <span aria-hidden="true" />{active ? '结束直播' : '开始直播'}
          </button>
          {active && <span className="pc-live-timer" role="timer" aria-label={`直播时长 ${formatElapsedTime(elapsedSeconds)}`}>{formatElapsedTime(elapsedSeconds)}</span>}
          <button type="button" className="pc-danger pc-topbar-interrupt" aria-busy={working} title={active ? '立即打断当前播报' : '直播开始后可使用急停打断'} disabled={!active || working} onClick={() => void emergencyInterrupt()}>急停打断 <kbd>⌘⇧X</kbd></button>
        </div>
      </header>
      <div className={section === 'overview' ? "pc-desk-content" : "pc-content"}>
        {health && !compatible && <p className="pc-error" role="alert">服务协议 {health.contract_version} 与本控制台不兼容，开播已停用。</p>}
        {healthError && <p className="pc-error" role="alert">健康检查失败 · {healthError} <button type="button" onClick={() => void refreshHealth()}>重新检查</button></p>}
        {actionError && <div className="pc-error pc-action-error" role="alert"><span>{actionError}</span>{/(缺少配置|CONFIG_INCOMPLETE)/.test(actionError) && <button type="button" onClick={() => { setActionError(''); openConfigTab('llm'); }}>前往设置</button>}<button type="button" onClick={() => setActionError('')}>关闭</button></div>}
        {section === 'overview' && <div className="pc-desk-main-inner"><div className="pc-desk-content-inner">          <LiveCockpit
            products={products}
            activeProductId={activeProductId}
            currentSlotIndex={currentSlotIndex}
            events={events}
            subtitle={subtitle}
            avatar={snapshot?.avatar ?? null}
            stageClip={stageClip}
            hardware={hardware}
            hardwareLoading={hardwareLoading}
            hardwareError={hardwareError ?? ""}
            hardwareTelemetry={hardwareTelemetry}
            stories={stories}
            mode={currentMode}
            connected={status === 'open'}
            compatible={compatible}
            working={working}
            latencyMs={latencyMs}
            elapsedSeconds={elapsedSeconds}
            llmReadiness={llmReadiness}
            ttsReadiness={ttsReadiness}
            llmReady={health ? health.llm_configured : null}
            ttsReady={health ? health.tts_connected : null}
            healthError={healthError}
            onModeChange={updateMode}
            onToggleSession={toggleSession}
            onEmergencyInterrupt={emergencyInterrupt}
            previewIframeRef={previewIframeRef}
            previewSrc={stablePreviewUrl}
            stageLayout={stageLayout}
            previewMuted={previewMuted}
            previewVisible={previewVisible}
            onStageLayoutChange={setStageLayout}
            onPreviewMutedChange={setPreviewMuted}
            onPreviewVisibleChange={setPreviewVisible}
            onCopyStage={() => copyStage()}
            onOpenStage={openStage}
            onNavigate={setSection}
            onProductSelected={handleProductSelected}
            statusLabel={statusLabel}
            sessionActive={active}
          /><details className="pc-desk-advanced"><summary>高级设置 / 开播准备</summary><div className="pc-desk-advanced-body"><nav className="pc-desk-nav" aria-label="控制台导航">{sections.filter(({ id }) => id !== 'overview').map(({ id, label }) => <button type="button" key={id} onClick={() => setSection(id)}>{sectionIcons[id]} {label}</button>)}</nav><div className="pc-section-stack" hidden={section !== 'overview'}>
          <section className="pc-readiness-bar" aria-label="开播准备与延迟遥测">
            <div className="pc-readiness-status">
              <span className="pc-muted">API 就绪</span>
              <span className={`pc-ready-badge ${health?.llm_configured ? 'is-ready' : ''}`}><i />LLM {llmReadiness}</span>
              <span className={`pc-ready-badge ${health?.tts_connected ? 'is-ready' : ''}`}><i />TTS {ttsReadiness}</span>
            </div>
            <ol className="pc-readiness-steps" aria-label="开播就绪进度条">
              <li className={health?.llm_configured ? 'is-ready' : undefined}>
                {health?.llm_configured ? <span className="pc-readiness-step">✓</span> : <button type="button" className="pc-readiness-step" onClick={() => openConfigTab('llm')}>1</button>}
                <span><strong>大模型 API</strong><small>{health?.llm_configured ? '已连接' : '去设置'}</small></span>
              </li>
              <li className={health?.tts_connected ? 'is-ready' : undefined}>
                {health?.tts_connected ? <span className="pc-readiness-step">✓</span> : <button type="button" className="pc-readiness-step" onClick={() => openConfigTab('tts')}>2</button>}
                <span><strong>火山语音 TTS</strong><small>{health?.tts_connected ? '已连接' : '去设置'}</small></span>
              </li>
              <li>
                <button type="button" className="pc-readiness-step" onClick={() => setSection('avatar')}>3</button>
                <span><strong>选择形象开播</strong><small>{snapshot ? avatarDisplayName(snapshot.avatar) : '等待形象'}</small></span>
              </li>
            </ol>
            <div className="pc-readiness-metrics">
              <div><span>LLM TTFT</span><strong>{audit?.metrics.last_llm_ttft_ms === null || audit?.metrics.last_llm_ttft_ms === undefined ? '—' : `${audit.metrics.last_llm_ttft_ms} ms`}</strong></div>
              <div><span>TTS TTFB</span><strong>{audit?.metrics.last_tts_ttfb_ms === null || audit?.metrics.last_tts_ttfb_ms === undefined ? '—' : `${audit.metrics.last_tts_ttfb_ms} ms`}</strong></div>
              <div><span>老粉记忆</span><strong>{audit?.metrics.viewer_count ?? '—'}</strong></div>
            </div>
            <div className="pc-readiness-actions">
              {window.personacast?.openStageWindow && <button type="button" onClick={() => void openDesktopStage()}>弹出桌面舞台窗口</button>}
            </div>
            <details className="pc-audit-drawer">
              <summary><span>近期合规过滤命中 · {audit?.total_records ?? 0}</span><span>{audit ? audit.enabled ? '已启用' : '已关闭' : auditError ? '读取失败' : '读取中'}</span></summary>
              {auditError && <p className="pc-error" role="alert">{auditError}</p>}
              {audit && audit.records.length === 0 && <p className="pc-muted">当前没有合规过滤记录。</p>}
              {audit && audit.records.length > 0 && <div className="pc-audit-list">
                {audit.records.map((record, index) => <article key={`${record.ts_ms}-${index}`}>
                  <time dateTime={new Date(record.ts_ms).toISOString()}>{new Date(record.ts_ms).toLocaleString()}</time>
                  <p><span>原文</span>{record.original_masked}</p>
                  <p><span>替换</span>{record.replaced}</p>
                  <small>命中 {record.matched_count} 处</small>
                </article>)}
              </div>}
            </details>
          </section>
          <BroadcastLauncher
            active={active}
            compatible={compatible}
            connected={status === 'open'}
            stageLayout={stageLayout}
            onStageLayoutChange={setStageLayout}
            onPrepared={refreshHealth}
            onOpenConfig={openConfigTab}
            onOpenDanmaku={() => setSection('danmaku')}
            onOpenStageWindow={(layout) => openDesktopStage(layout)}
            onCopyUrl={copyDirectUrl}
          />

          <details className="pc-panel pc-advanced-drawer pc-chat-workbench">
            <summary className="pc-heading">
              <h2>实时对话与多轮记忆工作台</h2>
              <span className="pc-chat-mode">{modeNames[currentMode]}</span>
              <span className="pc-chat-memory">已记住 {Math.floor((history?.messages.length ?? 0) / 2)} / {history?.max_turns ?? 0} 轮</span>
            </summary>
            <div className="pc-advanced-content">
              <div className="pc-chat-history-actions">
                <button type="button" aria-busy={historyBusy} disabled={status !== 'open' || historyBusy} onClick={() => void refreshHistory(snapshot?.mode)}>{historyBusy ? '读取中…' : '刷新'}</button>
                <button type="button" aria-busy={historyBusy} disabled={status !== 'open' || historyBusy} onClick={() => void clearHistory()}>清空上下文</button>
              </div>
              {historyError && <p className="pc-error" role="alert">{historyError}</p>}
              <div className="pc-chat-feed" ref={chatFeedRef} aria-label="实时对话记录">
                {(history?.messages.length ?? 0) === 0 && !(subtitle?.full_text && !subtitle.is_final) && <p className="pc-chat-empty">开播后可直接输入消息，查看数字人的实时回复与多轮记忆。</p>}
                {history?.messages.map((message, index) => <article className={`pc-chat-message ${message.role === 'user' ? 'is-user' : 'is-assistant'}`} key={`${message.role}-${index}`}>
                  <span>{message.role === 'user' ? '你' : '数字人'}</span>
                  <p className="pc-chat-bubble">{message.content}</p>
                </article>)}
                {subtitle?.full_text && !subtitle.is_final && <article className="pc-chat-message is-assistant is-streaming">
                  <span>数字人 <i aria-hidden="true" />正在播报…</span>
                  <p className="pc-chat-bubble">{subtitle.full_text}</p>
                </article>}
              </div>
              <form className="pc-chat-composer" onSubmit={(event) => void submitChat(event)}>
                <input value={chatText} onChange={(event) => setChatText(event.target.value)} disabled={!active || chatBusy} placeholder="开播后直接和数字人聊天、测试多轮记忆或商品问答…" aria-label="发送给数字人的消息" />
                <label className="pc-chat-interrupt"><input type="checkbox" checked={chatInterrupt} onChange={(event) => setChatInterrupt(event.target.checked)} />打断当前播报</label>
                <button
                  type="button"
                  className={`pc-voice-mic-btn${voiceMicActive ? ' is-recording' : ''}`}
                  aria-pressed={voiceMicActive}
                  aria-busy={voiceMicBusy}
                  title={!active
                    ? '请先点击右上角「开始直播」'
                    : status !== 'open'
                      ? '等待本地服务连接'
                      : voiceMicActive
                        ? '点击结束语音对聊'
                        : currentMode === 'VOICE_CHAT'
                          ? '开启语音连麦（直接与数字人对话）'
                          : '开启语音对聊（将通过麦克风接管与数字人互动）'}
                  disabled={voiceMicBusy || (!voiceMicActive && (!active || status !== 'open'))}
                  onClick={() => {
                    if (voiceMicActive) void stopVoiceMic(true, true);
                    else void startVoiceMic();
                  }}
                >
                  {voiceMicActive ? '停止语音' : '语音对聊'}
                  {voiceMicActive && <span className="pc-mini-vu" aria-label={`麦克风电平 ${Math.round(voiceMicLevel * 100)}%`}>
                    {[0.55, 0.8, 1, 0.7].map((factor, index) => <i
                      key={index}
                      style={{ height: `${Math.max(3, Math.min(14, voiceMicLevel * factor * 28))}px` }}
                    />)}
                  </span>}
                </button>
                <button className="pc-primary" type="submit" aria-busy={chatBusy} title={active ? '向数字人发送测试对话' : '请先点击右上角「开始直播」'} disabled={!active || chatBusy || !chatText.trim()}>{chatBusy ? '发送中…' : '发送对话'}</button>
              </form>
              {voiceMicActive && <p className="pc-voice-hint" role="status">
                {voiceMicMode === 'operator_mic'
                  ? `当前为「${modeNames[currentMode]}」模式，正在通过麦克风接管语音互动；切换「语音连麦」模式可免接管直接对聊。`
                  : '语音连麦收音中…'}
              </p>}
              {chatError && <p className="pc-error" role="alert">{chatError}</p>}
            </div>
          </details>
        </div></div></details></div></div>}
        {section === 'config' && <ConfigPanel initialTab={configInitialTab} onSaved={() => { void refreshHealth(); postPreviewConfigUpdated(); }} />}
        {section === 'avatar' && (snapshot ? <AvatarPanel avatar={snapshot.avatar} hardware={hardware} sessionActive={active} onSaved={notify} /> : <p className="pc-muted">正在等待形象状态…</p>)}
        {section === 'products' && <ProductPanel products={products} activeProductId={activeProductId} onChanged={() => { void refreshProducts(); notify(); }} />}
        {section === 'talents' && <div className="pc-entertainment-page" aria-label="才艺与素材">
          <div className="pc-subtabs" role="tablist" aria-label="才艺与素材分类">
            {talentAssetTabs.map(([tab, label]) => <button
              type="button"
              role="tab"
              aria-selected={talentTab === tab}
              className={`pc-subtab${talentTab === tab ? ' is-active' : ''}`}
              key={tab}
              onClick={() => openTalentAsset(tab)}
            >
              {label}
            </button>)}
          </div>
          {talentTab === 'talents' && <TalentPanel />}
          {talentTab === 'story' && <StoryPanel stories={stories} activeVote={vote} onChanged={() => { void refreshStories(); notify(); }} />}
          {talentTab === 'screen' && (snapshot
            ? <ScreenCapturePanel config={snapshot.screen_capture_config} connected={status === 'open'} send={send} onChanged={notify} />
            : <p className="pc-muted">正在等待服务状态…</p>)}
        </div>}
        <div hidden={section !== 'danmaku'}><DanmakuPanel events={events} sessionActive={active} onChanged={notify} /></div>
        {section === 'review' && <ReviewMonitorPanel onStatusUpdate={handleMonitorStatusUpdate} />}
        {snapshot ? <>
          <div hidden={section !== 'operator'}><OperatorPanel takeover={snapshot.operator_takeover} sessionActive={active} connected={status === 'open'} send={send} onChanged={notify} /></div>
        </> : section === 'operator' && <p className="pc-muted">正在等待服务状态…</p>}
        {toast && <div className="pc-toast" role="status">{toast}</div>}
      </div>
    </main>
  </div>;
}
