import { useEffect, useMemo, useRef, useState } from "react";
import type * as React from "react";
import { api, mediaUrl } from "@/lib/api";
import type {
  AvatarState,
  DanmakuEvent,
  HardwareProfile,
  HardwareTelemetry,
  KnowledgeEntry,
  LiveEngineStatusData,
  Mode,
  MonitorStatusData,
  Product,
  ProductSelectData,
  SessionHistoryData,
  StageClipPayload,
  StageClipPreviewRequest,
  StageLayout,
  Story,
  SubtitleDelta,
  TalentClip,
  VoiceInputPcm,
} from "@/types/contract";

export interface LiveCockpitProps {
  products: Product[];
  activeProductId: string | null;
  currentSlotIndex: number;
  events: DanmakuEvent[];
  subtitle: SubtitleDelta | null;
  avatar: AvatarState | null;
  stageClip: StageClipPayload | null;
  hardware: HardwareProfile | null;
  hardwareLoading: boolean;
  hardwareError: string;
  hardwareTelemetry: HardwareTelemetry | null;
  stories: Story[];
  history: SessionHistoryData | null;
  historyBusy: boolean;
  historyError: string;
  chatText: string;
  chatInterrupt: boolean;
  chatBusy: boolean;
  chatError: string;
  chatFeedRef: React.RefObject<HTMLDivElement>;
  voiceMicActive: boolean;
  voiceMicBusy: boolean;
  voiceMicLevel: number;
  voiceMicMode: VoiceInputPcm["source"] | null;
  previewIframeRef: React.RefObject<HTMLIFrameElement>;
  previewSrc: string;
  stageLayout: StageLayout;
  previewMuted: boolean;
  previewVisible: boolean;
  onStageLayoutChange: (layout: StageLayout) => void;
  onPreviewMutedChange: (muted: boolean) => void;
  onPreviewVisibleChange: (visible: boolean) => void;
  onCopyStage: () => Promise<void>;
  onOpenStage: () => Promise<void>;
  onNavigate: (
    section: "avatar" | "products" | "talents" | "danmaku" | "operator" | "review" | "config",
  ) => void;
  onProductSelected: (data: ProductSelectData) => void;
  statusLabel: string;
  sessionActive: boolean;
  mode: Mode;
  connected: boolean;
  compatible: boolean;
  working: boolean;
  latencyMs: number | null;
  elapsedSeconds: number;
  llmReadiness: string;
  ttsReadiness: string;
  llmReady: boolean | null;
  ttsReady: boolean | null;
  healthError: string;
  onModeChange: (mode: Mode) => Promise<void> | void;
  onToggleSession: () => Promise<void> | void;
  onEmergencyInterrupt: () => Promise<void> | void;
  onHistoryRefresh: () => void;
  onHistoryClear: () => void;
  onChatTextChange: (value: string) => void;
  onChatInterruptChange: (value: boolean) => void;
  onChatSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  onVoiceMicToggle: () => void;
}

type MonitorData = Awaited<ReturnType<typeof api.getMonitorStatus>>;
type DanmakuStats = Awaited<ReturnType<typeof api.getDanmakuStats>>["stats"];
type Handoff = Awaited<ReturnType<typeof api.listHandoffs>>["items"][number];
type ViewerData = Awaited<ReturnType<typeof api.getViewers>>;
type SafeConfig = {
  rule_count: number;
  enabled_rule_count: number;
  welcome_enabled: boolean;
  gift_thanks_enabled: boolean;
  danmaku_ai_budget: number;
  compliance_enabled: boolean;
  live_engine_enabled: boolean;
  live_engine_push_audio: boolean;
};

function useFeed<T>(loader: (signal: AbortSignal) => Promise<T>, intervalMs: number) {
  const [value, setValue] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const loaderRef = useRef(loader);
  const loadRef = useRef<(() => Promise<void>) | null>(null);
  loaderRef.current = loader;
  useEffect(() => {
    let mounted = true;
    let activeController: AbortController | null = null;
    const load = async () => {
      const controller = new AbortController();
      activeController?.abort();
      activeController = controller;
      try {
        const next = await loaderRef.current(controller.signal);
        if (mounted && !controller.signal.aborted) {
          setValue(next);
          setError("");
        }
      } catch (cause) {
        if (mounted && !controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      } finally {
        if (mounted && !controller.signal.aborted) setLoading(false);
      }
    };
    loadRef.current = load;
    void load();
    const timer = window.setInterval(() => void load(), intervalMs);
    return () => {
      mounted = false;
      window.clearInterval(timer);
      activeController?.abort();
      loadRef.current = null;
    };
  }, [intervalMs]);
  return {
    value,
    loading,
    error,
    refresh: () => {
      void loadRef.current?.();
    },
  };
}

const modeNames: Record<Mode, string> = {
  ECOMMERCE: "电商带货",
  GAMING: "游戏陪玩",
  STORY: "深夜故事",
  VOICE_CHAT: "语音连麦",
};
const eventNames: Record<DanmakuEvent["event_type"], string> = {
  chat: "聊天",
  gift: "礼物",
  superchat: "醒目留言",
  join: "进场",
  order: "下单",
  like: "点赞",
};
const avatarNames: Record<AvatarState["avatar_type"], string> = {
  vrm: "VRM",
  live2d: "Live2D",
  real_human: "真人视频",
};
const driverNames: Record<string, string> = {
  "realtime-video-canvas": "实时视频画布",
  "musetalk-mlx": "MuseTalk MLX",
  "onnx-coreml": "ONNX Core ML",
  "musetalk-cuda": "MuseTalk CUDA",
  "ditto-cuda": "Ditto CUDA",
  "onnx-directml": "ONNX DirectML",
};
const categoryNames: Record<string, string> = {
  dance: "舞蹈",
  showcase: "展示",
  singing: "演唱",
  greeting: "问候",
  story: "剧本",
  product: "商品",
  faq: "问答",
  general: "通用",
  usage: "实测",
  gesture: "手势",
  idle: "待机",
  talk: "口播",
  shipping: "发货物流",
  aftersale: "售后保障",
  promo: "活动优惠",
};
const speakerNames: Record<SubtitleDelta["speaker"], string> = {
  avatar: "数字人",
  operator: "人工接管",
  user: "观众",
};
const modeList: Mode[] = ["ECOMMERCE", "GAMING", "STORY", "VOICE_CHAT"];
const cockpitNavigation = [
  ["avatar", "形象"],
  ["products", "商品"],
  ["talents", "才艺"],
  ["danmaku", "弹幕"],
  ["operator", "场控"],
  ["review", "复盘"],
  ["config", "设置"],
] as const;

function elapsed(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), seconds % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
function price(value: number) {
  return `¥${value.toFixed(2)}`;
}
function time(value: number) {
  return new Date(value).toLocaleTimeString("zh-CN", { hour12: false });
}
function state<T>(loading: boolean, error: string, empty: boolean) {
  return loading ? "读取中…" : error ? `读取失败 · ${error}` : empty ? "暂无数据" : "";
}
function isVideoSource(url: string) {
  return /\.(?:mp4|webm|mov)(?:[?#].*)?$/i.test(url);
}
function isAvatarPreviewSource(url: string) {
  return /\.(?:png|jpe?g|webp|mp4|webm|mov)(?:[?#].*)?$/i.test(url);
}

export function LiveCockpit(props: LiveCockpitProps) {
  const {
    products,
    activeProductId,
    currentSlotIndex,
    events,
    subtitle,
    avatar,
    stageClip,
    hardware,
    hardwareLoading,
    hardwareError,
    hardwareTelemetry,
    stories,
    history,
    historyBusy,
    historyError,
    chatText,
    chatInterrupt,
    chatBusy,
    chatError,
    chatFeedRef,
    voiceMicActive,
    voiceMicBusy,
    voiceMicLevel,
    voiceMicMode,
    previewIframeRef,
    previewSrc,
    stageLayout,
    previewMuted,
    previewVisible,
    onStageLayoutChange,
    onPreviewMutedChange,
    onPreviewVisibleChange,
    onCopyStage,
    onOpenStage,
    onNavigate,
    onProductSelected,
    statusLabel,
    sessionActive,
    mode,
    connected,
    compatible,
    working,
    latencyMs,
    elapsedSeconds,
    llmReadiness,
    ttsReadiness,
    llmReady,
    ttsReady,
    healthError,
    onModeChange,
    onToggleSession,
    onEmergencyInterrupt,
    onHistoryRefresh,
    onHistoryClear,
    onChatTextChange,
    onChatInterruptChange,
    onChatSubmit,
    onVoiceMicToggle,
  } = props;

  const monitorLoader = useMemo(
    () => (signal: AbortSignal) => {
      void signal;
      return api.getMonitorStatus();
    },
    [],
  );
  const configLoader = useMemo(
    () =>
      async (signal: AbortSignal): Promise<SafeConfig> => {
        const { config } = await api.getConfig(signal);
        return {
          rule_count: config.danmaku_rules.length,
          enabled_rule_count: config.danmaku_rules.filter((rule) => rule.enabled).length,
          welcome_enabled: config.live_moderator.welcome_enabled,
          gift_thanks_enabled: config.live_moderator.gift_thanks_enabled,
          danmaku_ai_budget: config.danmaku_ai_budget,
          compliance_enabled: config.compliance_filter_enabled,
          live_engine_enabled: config.live_engine.enabled,
          live_engine_push_audio: config.live_engine.push_audio,
        };
      },
    [],
  );
  const knowledgeLoader = useMemo(() => async () => (await api.listKnowledge()).entries, []);
  const viewersLoader = useMemo(() => async () => api.getViewers(), []);
  const talentsLoader = useMemo(
    () => (signal: AbortSignal) => api.listTalents(signal).then((data) => data.talents),
    [],
  );
  const engineLoader = useMemo(
    () => (signal: AbortSignal) => api.getLiveEngineStatus(signal),
    [],
  );
  const statsLoader = useMemo(
    () => (signal: AbortSignal) => api.getDanmakuStats(signal).then((data) => data.stats),
    [],
  );
  const handoffsLoader = useMemo(
    () => (signal: AbortSignal) => api.listHandoffs(signal).then((data) => data.items),
    [],
  );

  const monitor = useFeed<MonitorData>(monitorLoader, 15000);
  const config = useFeed<SafeConfig>(configLoader, 30000);
  const knowledge = useFeed<KnowledgeEntry[]>(knowledgeLoader, 20000);
  const viewers = useFeed<ViewerData>(viewersLoader, 30000);
  const talents = useFeed<TalentClip[]>(talentsLoader, 30000);
  const engine = useFeed<LiveEngineStatusData>(engineLoader, 6000);
  const stats = useFeed<DanmakuStats>(statsLoader, 6000);
  const handoffs = useFeed<Handoff[]>(handoffsLoader, 6000);

  const [tab, setTab] = useState<"products" | "talents" | "knowledge">("products");
  const [busy, setBusy] = useState("");
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [stageBusy, setStageBusy] = useState("");
  const [monitorBusy, setMonitorBusy] = useState<"" | "alerts" | "review">("");
  const [handoffBusy, setHandoffBusy] = useState("");
  const [dismissedHandoffIds, setDismissedHandoffIds] = useState<string[]>([]);
  const [simUser, setSimUser] = useState("");
  const [simText, setSimText] = useState("");
  const [simBusy, setSimBusy] = useState(false);
  const [clipAnchor, setClipAnchor] = useState(0);
  const [tick, setTick] = useState(Date.now());

  useEffect(() => {
    setClipAnchor(Date.now());
  }, [stageClip?.clip_id, stageClip?.active, stageClip?.duration_sec]);
  useEffect(() => {
    const timer = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const activeProduct = products.find((p) => p.id === activeProductId) ?? null;
  const activeTalent = stageClip?.active
    ? talents.value?.find(
        (talent) =>
          talent.name === stageClip.title && talent.category === stageClip.category,
      ) ?? null
    : null;
  const sortedProducts = [...products].sort((a, b) => a.slot_index - b.slot_index);
  const slot = Math.max(
    0,
    Math.min(
      currentSlotIndex,
      Math.max(0, (activeProduct?.selling_points.length ?? 0) - 1),
    ),
  );
  const orderedEvents = [...events].sort((a, b) => b.created_at_ms - a.created_at_ms).slice(0, 12);
  const recentEvents = events.filter(
    (event) => tick - event.created_at_ms >= 0 && tick - event.created_at_ms <= 30 * 60 * 1000,
  );
  const recentAlerts = (monitor.value?.alerts ?? []).filter(
    (alert) => tick - alert.ts_ms >= 0 && tick - alert.ts_ms <= 30 * 60 * 1000,
  );
  const recentHandoffs = (handoffs.value ?? []).filter(
    (item) => tick - item.created_at_ms >= 0 && tick - item.created_at_ms <= 30 * 60 * 1000,
  );

  async function select(product: Product) {
    if (busy || product.id === activeProductId) return;
    if (sessionActive && !window.confirm(`正在直播，切换主讲商品为「${product.name}」？`)) return;
    setBusy(product.id);
    setError("");
    try {
      onProductSelected(await api.selectProduct(product.id));
      setFeedback(`已设为主讲：${product.name}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy("");
    }
  }

  async function perform(talent: TalentClip) {
    if (busy) return;
    if (sessionActive && !window.confirm(`正在直播，确认登台演播「${talent.name}」？`)) return;
    setBusy(talent.id);
    setError("");
    try {
      await api.performTalent(talent.id);
      setFeedback(`已下发才艺：${talent.name}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy("");
    }
  }

  async function stageAction(name: string, action: () => Promise<void>) {
    setStageBusy(name);
    setError("");
    try {
      await action();
      setFeedback(name === "copy" ? "已复制舞台地址" : "已打开舞台");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setStageBusy("");
    }
  }

  async function previewClip(busyKey: string, label: string, payload: StageClipPreviewRequest) {
    if (stageBusy) return;
    if (
      sessionActive &&
      !window.confirm(`正在直播，预览会切换当前舞台画面，确认预览「${label}」？`)
    ) {
      return;
    }
    setStageBusy(busyKey);
    setError("");
    try {
      await api.previewStageClip(payload);
      setFeedback(`已预览舞台片段：${label}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setStageBusy("");
    }
  }

  async function stopStageClip() {
    if (stageBusy || !stageClip) return;
    if (sessionActive && !window.confirm("正在直播，确认停止当前舞台片段？")) return;
    setStageBusy("stop-clip");
    setError("");
    try {
      await api.stopStageClip();
      setFeedback("已停止当前舞台片段");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setStageBusy("");
    }
  }

  async function dismissHandoffItem(item: Handoff) {
    if (handoffBusy) return;
    setHandoffBusy(item.id);
    setError("");
    try {
      await api.dismissHandoff(item.id);
      setDismissedHandoffIds((current) =>
        current.includes(item.id) ? current : [...current, item.id],
      );
      setFeedback(`已处理接管请求：${item.user}`);
      handoffs.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setHandoffBusy("");
    }
  }

  const alertsCount = monitor.value?.alerts.length ?? 0;

  async function clearAlerts() {
    if (!alertsCount || monitorBusy) return;
    if (!window.confirm(`确认清除当前 ${alertsCount} 条监控告警？`)) return;
    setMonitorBusy("alerts");
    setError("");
    try {
      const result = await api.clearMonitorAlerts();
      setFeedback(`已清除 ${result.cleared} 条监控告警`);
      monitor.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setMonitorBusy("");
    }
  }

  async function generateReport() {
    if (monitorBusy) return;
    setMonitorBusy("review");
    setError("");
    try {
      const { report } = await api.generateReviewReport();
      const stamp = new Date(report.ended_at_ms).toLocaleTimeString("zh-CN", { hour12: false });
      setFeedback(
        `已生成复盘报告 ${report.id} · ${stamp}（告警 ${report.alerts_summary.length} · 接管 ${report.handoff_count}）`,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setMonitorBusy("");
    }
  }

  async function injectSimDanmaku(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sessionActive || simBusy) return;
    const user = simUser.trim();
    const text = simText.trim();
    if (!user || !text) return;
    setSimBusy(true);
    setError("");
    try {
      const result = await api.injectDanmaku({
        user,
        text,
        event_type: "chat",
        gift_name: null,
        gift_value: null,
        priority: "P1",
      });
      setSimText("");
      const detail = result.dropped
        ? `已丢弃${result.drop_reason ? `（${result.drop_reason}）` : ""}`
        : result.queued
          ? "已入队"
          : "已接收";
      setFeedback(`已注入模拟弹幕 ${result.danmaku_id} · ${detail}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSimBusy(false);
    }
  }

  const statusText = (x: { loading: boolean; error: string }, empty: boolean) =>
    state(x.loading, x.error, empty);
  const clipRemaining =
    stageClip?.duration_sec == null
      ? null
      : Math.max(0, stageClip.duration_sec - Math.floor((tick - clipAnchor) / 1000));
  const configSummary = config.value;
  const avatarPreviewUrl = avatar
    ? [avatar.model_url, avatar.video_states.idle, avatar.video_states.talk].find(
        (url): url is string => !!url && isAvatarPreviewSource(url),
      ) ?? null
    : null;
  const visibleHandoffs = (handoffs.value ?? []).filter(
    (item) => !dismissedHandoffIds.includes(item.id),
  );
  const hasStageClip =
    stageClip !== null && (stageClip.active || !!stageClip.clip_id || !!stageClip.title);
  const subtitleText =
    subtitle && subtitle.full_text.trim()
      ? subtitle.full_text
      : "暂无实时台词，开播后由语音播报产生。";
  const subtitleMeta = subtitle
    ? `${speakerNames[subtitle.speaker]} · ${subtitle.is_final ? "已定稿" : "播报中"}`
    : "暂无台词";
  const aiStateText = engine.loading
    ? "引擎读取中…"
    : engine.error
      ? "引擎状态失败"
      : engine.value
        ? !engine.value.enabled
          ? "外接引擎关闭"
          : engine.value.speaking
            ? "外接引擎播报中"
            : "外接引擎空闲"
        : "外接引擎 —";
  const latestAlert = monitor.value?.alerts[0] ?? null;
  const alertCountState = monitor.loading
    ? ""
    : monitor.error
      ? "is-error"
      : alertsCount
        ? "is-warning"
        : "is-ready";
  const audioPushState = config.loading
    ? ""
    : config.error
      ? "is-error"
      : configSummary?.live_engine_enabled && configSummary.live_engine_push_audio
        ? "is-ready"
        : "is-muted";
  const complianceState = config.error || monitor.error
    ? "is-error"
    : configSummary?.compliance_enabled
      ? "is-ready"
      : config.loading
        ? ""
        : "is-muted";

  return (
    <div className="pc-desk nd-desk">
      <header className="pc-desk-topbar">
        <div className="pc-desk-brand">
          <span className="pc-desk-brand-mark" aria-hidden="true">P</span>
          <b>PersonaCast</b>
          <strong>现场导播</strong>
          <span className={`pc-desk-pill ${sessionActive ? "is-live" : ""}`} role="status">
            <i aria-hidden="true" />
            {sessionActive ? "会话运行中" : "未开会话"}
          </span>
        </div>
        <nav className="pc-desk-nav" aria-label="控制台工作区">
          {cockpitNavigation.map(([section, label]) => (
            <button
              key={section}
              type="button"
              onClick={() => onNavigate(section)}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="pc-desk-health">
          <span
            className={connected ? "is-ready" : "is-error"}
            title={statusLabel}
            role="status"
          >
            <i aria-hidden="true" />
            {connected ? "本地服务已连接" : "本地服务未连接"}
          </span>
          <span
            className={
              llmReady === false || !!healthError
                ? "is-error"
                : llmReady === true && !healthError
                  ? "is-ready"
                  : ""
            }
          >
            LLM {llmReadiness}
          </span>
          <span
            className={
              ttsReady === false || !!healthError
                ? "is-error"
                : ttsReady === true && !healthError
                  ? "is-ready"
                  : ""
            }
          >
            TTS {ttsReadiness}
          </span>
          <span>{latencyMs == null ? "—" : `${latencyMs} ms`}</span>
          <b
            className={sessionActive ? "is-live" : ""}
            role="timer"
            aria-label={
              sessionActive ? `会话时长 ${elapsed(elapsedSeconds)}` : "当前没有活动会话"
            }
          >
            {sessionActive ? elapsed(elapsedSeconds) : "--:--:--"}
          </b>
        </div>
        <div className="pc-desk-controls">
          <div className="pc-desk-modes">
            {modeList.map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={mode === item}
                disabled={!connected || working}
                onClick={() => {
                  if (sessionActive && !window.confirm(`确认切换为${modeNames[item]}？`)) return;
                  void onModeChange(item);
                }}
              >
                {modeNames[item]}
              </button>
            ))}
          </div>
          <button
            className={sessionActive ? "is-danger" : "is-primary"}
            disabled={working || (!sessionActive && (!compatible || !connected))}
            onClick={() => {
              if (sessionActive && !window.confirm("确认结束直播？")) return;
              void onToggleSession();
            }}
          >
            {sessionActive ? "结束直播" : "开始直播"}
          </button>
          <button
            className="is-danger"
            disabled={!sessionActive || working}
            title={sessionActive ? "立即打断当前播报" : "会话开始后可使用急停打断"}
            onClick={() => void onEmergencyInterrupt()}
          >
            急停打断 <kbd>⌘⇧X</kbd>
          </button>
        </div>
      </header>

      <div className="pc-desk-grid nd-main-grid">
        <section className="pc-desk-panel pc-desk-stage nd-stage-hero" aria-label="舞台预览与控制">
          <div className="pc-desk-heading">
            <div className="pc-desk-stage-title">
              <h2>直播预览</h2>
              <span>{modeNames[mode]}</span>
            </div>
            <span className={`pc-desk-stage-state ${sessionActive ? "is-live" : "is-preview"}`}>
              <i aria-hidden="true" />
              {sessionActive ? "会话运行中" : "本地预览"}
            </span>
          </div>
          <div
            className={`pc-desk-preview ${stageLayout}${previewVisible ? "" : " is-hidden"}`}
            role="region"
            aria-label={`${stageLayout === "portrait" ? "竖屏 9:16" : "横屏 16:9"}本地舞台画面`}
          >
            <iframe
              ref={previewIframeRef}
              src={previewSrc}
              title="PersonaCast 本地舞台画面预览"
              allow="autoplay"
              aria-hidden={!previewVisible}
              className={previewVisible ? "is-visible" : "is-hidden"}
            />
            {!previewVisible && <div className="pc-desk-hidden">节目画面已隐藏</div>}
          </div>
          <div className="pc-desk-transport">
            <div className="pc-desk-transport-info">
              {!stageClip ||
              (!stageClip.active && !stageClip.clip_id && !stageClip.title) ? (
                <span>当前无舞台片段</span>
              ) : (
                <>
                  <b className={stageClip.active ? "is-live" : ""}>
                    {stageClip.active ? "舞台片段" : "动作片段"}
                  </b>
                  <strong>{stageClip.title || "未命名片段"}</strong>
                  <span>
                    {(stageClip.category && categoryNames[stageClip.category]) || "—"} ·{" "}
                    {stageClip.duration_sec == null
                      ? "时长未知"
                      : `${stageClip.duration_sec} 秒`}{" "}
                    ·{" "}
                    {stageClip.loop
                      ? "循环播放"
                      : !stageClip.active
                        ? "动作已下发"
                        : "单次播放"}
                  </span>
                  <small>
                    {stageClip.loop
                      ? "循环中"
                      : !stageClip.active
                        ? "动作已下发"
                        : stageClip.duration_sec == null
                          ? "时长未知"
                          : `预计剩余 ${clipRemaining ?? "—"} 秒（本地计时）`}
                  </small>
                </>
              )}
            </div>
            {hasStageClip && (
              <button
                className="pc-desk-stop-clip"
                type="button"
                disabled={!!stageBusy}
                onClick={() => void stopStageClip()}
              >
                {stageBusy === "stop-clip"
                  ? "停止中…"
                  : sessionActive
                    ? "停止片段 · 需确认"
                    : "停止片段"}
              </button>
            )}
          </div>
          <div className="pc-desk-subtitle nd-stage-subtitle" aria-live="polite">
            <div className="pc-desk-subtitle-head">
              <b>实时台词</b>
              <span>{subtitleMeta}</span>
            </div>
            <p>{subtitleText}</p>
          </div>
          <div className="pc-desk-stage-actions">
            <button
              aria-pressed={stageLayout === "landscape"}
              onClick={() => onStageLayoutChange("landscape")}
            >
              横屏 16:9
            </button>
            <button
              aria-pressed={stageLayout === "portrait"}
              onClick={() => onStageLayoutChange("portrait")}
            >
              竖屏 9:16
            </button>
            <button
              aria-pressed={previewVisible}
              onClick={() => onPreviewVisibleChange(!previewVisible)}
            >
              {previewVisible ? "隐藏预览" : "显示预览"}
            </button>
            <button
              aria-pressed={previewMuted}
              title="只切换本机预览监听，不改变舞台输出"
              onClick={() => onPreviewMutedChange(!previewMuted)}
            >
              {previewMuted ? "已静音" : "开启声音"}
            </button>
            <button
              disabled={!!stageBusy}
              onClick={() => void stageAction("copy", onCopyStage)}
            >
              {stageBusy === "copy" ? "复制中…" : "复制舞台地址"}
            </button>
            <button
              disabled={!!stageBusy}
              onClick={() => void stageAction("open", onOpenStage)}
            >
              {stageBusy === "open" ? "打开中…" : "打开舞台"}
            </button>
          </div>
        </section>

        <section className="pc-desk-panel pc-desk-assets nd-asset-rail" aria-label="主播形象与素材库">
          <div className="pc-desk-heading">
            <h2>主播形象</h2>
            <button type="button" onClick={() => onNavigate("avatar")}>形象库</button>
          </div>
          <div className="pc-desk-avatar-card">
            <div className="pc-desk-avatar-thumb">
              {avatarPreviewUrl && isVideoSource(avatarPreviewUrl) ? (
                <video src={mediaUrl(avatarPreviewUrl)} muted playsInline preload="metadata" aria-hidden="true" />
              ) : avatarPreviewUrl ? (
                <img src={mediaUrl(avatarPreviewUrl)} alt="当前主播形象" />
              ) : (
                <span>{avatar ? avatarNames[avatar.avatar_type] : "等待形象"}</span>
              )}
            </div>
            <div className="pc-desk-avatar-copy">
              <b>{avatar ? avatarNames[avatar.avatar_type] : "尚未收到形象状态"}</b>
              <span>
                {avatar
                  ? driverNames[avatar.real_driver ?? "未配置"] ?? avatar.real_driver ?? "内置渲染"
                  : "形象状态由舞台同步"}
              </span>
              <small>{avatar?.asset_id ? `素材 ${avatar.asset_id}` : "当前演播形象"}</small>
            </div>
          </div>

          <div className="pc-desk-heading pc-desk-library-heading">
            <h2>素材库</h2>
            <small>
              {tab === "products"
                ? products.length
                : tab === "talents"
                  ? (talents.value?.length ?? "—")
                  : (knowledge.value?.length ?? "—")}
            </small>
          </div>
          <div className="pc-desk-tabs">
            {(
              [
                ["products", "商品", products.length],
                ["talents", "才艺", talents.value?.length ?? "—"],
                ["knowledge", "答疑", knowledge.value?.length ?? "—"],
              ] as const
            ).map(([id, label, count]) => (
              <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>
                {label}
                <small>{count}</small>
              </button>
            ))}
          </div>
          <div className="pc-desk-library-items">
            {tab === "products" &&
              (products.length === 0 ? (
                <p className="pc-desk-state">暂无商品，请前往商品与知识库添加。</p>
              ) : (
                products.map((p) => {
                  const showcaseUrl = p.showcase_video_url?.trim() ?? "";
                  const usageUrl = p.usage_video_url?.trim() ?? "";
                  const isCurrentProduct = p.id === activeProductId;
                  return (
                    <article
                      className={`pc-desk-item${
                        isCurrentProduct ? " is-selected is-live" : ""
                      }${busy === p.id ? " is-busy" : ""}`}
                      key={p.id}
                      aria-current={isCurrentProduct ? "true" : undefined}
                      aria-busy={busy === p.id}
                    >
                      <div className="pc-desk-product-img">
                        {p.image_url ? <img src={mediaUrl(p.image_url)} alt="" /> : "无图片"}
                      </div>
                      <div className="pc-desk-item-body">
                        <b title={p.name}>{p.name}</b>
                        <span>
                          {price(p.price)} · {p.stock == null ? "库存不限" : `库存 ${p.stock}`}
                        </span>
                        <small>
                          {p.selling_points.length} 个卖点 ·{" "}
                          {p.selling_points.slice(0, 2).join(" / ") || "暂无卖点"}
                        </small>
                        <small
                          className={`pc-desk-item-status${
                            isCurrentProduct ? " is-live" : p.is_active ? "" : " is-muted"
                          }`}
                        >
                          {isCurrentProduct
                            ? "当前主讲"
                            : p.is_active
                              ? "自动轮播候选"
                              : "手动可选 · 自动轮播停用"}
                        </small>
                        <div className="pc-desk-item-actions">
                          <button
                            aria-pressed={isCurrentProduct}
                            disabled={isCurrentProduct || !!busy}
                            onClick={() => void select(p)}
                          >
                            {isCurrentProduct
                              ? "主讲中"
                              : busy === p.id
                                ? "设置中…"
                                : "设为主讲"}
                          </button>
                          {showcaseUrl && (
                            <button
                              disabled={!!stageBusy}
                              onClick={() =>
                                void previewClip(
                                  `preview-showcase:${p.id}`,
                                  `${p.name} · 展示预览`,
                                  { video_url: showcaseUrl, title: p.name, loop: true },
                                )
                              }
                            >
                              {stageBusy === `preview-showcase:${p.id}`
                                ? "预览中…"
                                : sessionActive
                                  ? "展示预览 · 需确认"
                                  : "展示预览"}
                            </button>
                          )}
                          {usageUrl && (
                            <button
                              disabled={!!stageBusy}
                              onClick={() =>
                                void previewClip(
                                  `preview-usage:${p.id}`,
                                  `${p.name} · 实测预览`,
                                  { video_url: usageUrl, title: p.name, loop: true },
                                )
                              }
                            >
                              {stageBusy === `preview-usage:${p.id}`
                                ? "预览中…"
                                : sessionActive
                                  ? "实测预览 · 需确认"
                                  : "实测预览"}
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })
              ))}
            {tab === "talents" &&
              statusText(talents, talents.value?.length === 0) && (
                <p className="pc-desk-state">{statusText(talents, !talents.value?.length)}</p>
              )}
            {tab === "talents" &&
              talents.value?.map((t) => {
                const canPreview = !!t.video_url.trim();
                const isCurrentTalent = activeTalent?.id === t.id;
                return (
                  <article
                    className={`pc-desk-item${
                      isCurrentTalent ? " is-selected is-live" : ""
                    }${busy === t.id ? " is-busy" : ""}`}
                    key={t.id}
                    aria-current={isCurrentTalent ? "true" : undefined}
                    aria-busy={busy === t.id}
                  >
                    <div className="pc-desk-product-img pc-desk-talent-thumb">
                      {canPreview ? (
                        <video src={mediaUrl(t.video_url)} muted playsInline preload="metadata" aria-hidden="true" />
                      ) : (
                        <span>{categoryNames[t.category] ?? t.category}</span>
                      )}
                    </div>
                    <div className="pc-desk-item-body">
                      <b>{t.name}</b>
                      <span>
                        {categoryNames[t.category] ?? t.category} · {t.duration_sec ?? "—"} 秒
                      </span>
                      <small>{t.enabled ? "可自动触发" : "自动触发停用"}</small>
                      <div className="pc-desk-item-actions">
                        <button
                          aria-pressed={isCurrentTalent}
                          disabled={!!busy}
                          onClick={() => void perform(t)}
                        >
                          {busy === t.id
                            ? "下发中…"
                            : sessionActive
                              ? "登台演播 · 需确认"
                              : "试播才艺"}
                        </button>
                        <button
                          disabled={!canPreview || !!stageBusy}
                          title={canPreview ? undefined : "该才艺尚未配置视频"}
                          onClick={() =>
                            void previewClip(`preview-talent:${t.id}`, t.name, {
                              video_url: t.video_url,
                              bgm_url: t.bgm_url,
                              title: t.name,
                              category: t.category,
                              loop: false,
                              duration_sec: t.duration_sec,
                            })
                          }
                        >
                          {stageBusy === `preview-talent:${t.id}`
                            ? "预览中…"
                            : sessionActive
                              ? "预览片段 · 需确认"
                              : "预览片段"}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            {tab === "knowledge" &&
              statusText(knowledge, knowledge.value?.length === 0) && (
                <p className="pc-desk-state">{statusText(knowledge, !knowledge.value?.length)}</p>
              )}
            {tab === "knowledge" &&
              knowledge.value?.map((k) => (
                <button
                  className="pc-desk-knowledge"
                  key={k.id}
                  onClick={() => onNavigate("products")}
                >
                  <b>{k.title}</b>
                  <span>
                    {categoryNames[k.category] ?? k.category} ·{" "}
                    {k.keywords.join("、") || "无关键词"}
                  </span>
                  <small>{k.enabled ? "已启用" : "已停用"}</small>
                </button>
              ))}
          </div>
          <button
            className="pc-desk-footer-button"
            onClick={() => onNavigate(tab === "talents" ? "talents" : "products")}
          >
            {tab === "talents" ? "才艺与素材" : tab === "knowledge" ? "商品知识管理" : "商品与知识库"}
          </button>
        </section>

        <div className="nd-inspector">
          <section className="pc-desk-panel pc-desk-output nd-inspector-card">
            <div className="pc-desk-heading">
              <h2>设备与输出</h2>
              <span>{hardwareTelemetry ? "已有遥测数据" : "等待遥测"}</span>
            </div>
            {hardwareLoading ? (
              <p className="pc-desk-state">硬件读取中…</p>
            ) : hardwareError ? (
              <p className="pc-desk-state is-error">{hardwareError}</p>
            ) : hardware ? (
              <div className="pc-desk-facts">
                <span>设备</span>
                <b title={hardware.gpu_name}>{hardware.gpu_name || hardware.platform}</b>
                <span>架构 / 内存</span>
                <b>{hardware.arch} · {hardware.ram_gb} GB</b>
                <span>图形加速</span>
                <b>{hardware.accelerators.join(", ") || "—"}</b>
              </div>
            ) : (
              <p className="pc-desk-state">硬件资料不可用</p>
            )}
            <div className="pc-desk-telemetry">
              {hardwareTelemetry
                ? `CPU ${hardwareTelemetry.cpu_percent}% · RAM ${hardwareTelemetry.ram_percent}% · GPU ${hardwareTelemetry.gpu_util_percent ?? "—"}% · 舞台 ${hardwareTelemetry.stage_fps ?? "—"} FPS`
                : "暂无硬件遥测"}
            </div>
            <div className="pc-desk-status-list">
              <div className="pc-desk-status-line">
                <span>形象渲染</span>
                <b className={avatar ? "is-ready" : "is-muted"}>
                  {avatar
                    ? `${avatarNames[avatar.avatar_type]} · 舞台 ${monitor.value?.stage_clients ?? "—"} 客户端`
                    : "等待形象状态"}
                </b>
              </div>
              <div className="pc-desk-status-line">
                <span>商品图层</span>
                <b className={activeProduct ? "is-live" : "is-muted"}>
                  {activeProduct?.name ?? "未选择主讲商品"}
                </b>
              </div>
              <div className="pc-desk-status-line">
                <span>TTS 会话</span>
                <b className={ttsReady === false || !!healthError ? "is-error" : ttsReady ? "is-ready" : ""}>
                  {ttsReadiness}
                </b>
              </div>
              <div className="pc-desk-status-line">
                <span>外接音频推送配置</span>
                <b className={audioPushState}>
                  {config.loading
                    ? "读取中…"
                    : config.error
                      ? "状态不可用"
                      : !configSummary?.live_engine_enabled
                        ? "未启用"
                        : configSummary.live_engine_push_audio
                          ? "推送配置开启"
                          : "推送配置关闭"}
                </b>
              </div>
            </div>
          </section>

          <section className="pc-desk-panel pc-desk-runtime nd-inspector-card">
            <div className="pc-desk-heading">
              <h2>运行状态</h2>
              <span className={`pc-desk-alert-count ${alertCountState}`}>
                {monitor.loading ? "监控读取中" : monitor.error ? "状态不可用" : alertsCount ? `${alertsCount} 项告警` : "链路正常"}
              </span>
            </div>
            <div className="pc-desk-status-list">
              <div className="pc-desk-status-line">
                <span>AI 回复</span>
                <b className={stats.error ? "is-error" : ""}>
                  {stats.loading ? "读取中…" : stats.error ? "统计不可用" : `${stats.value?.ai_reply_count ?? "—"} 次累计`}
                </b>
              </div>
              <div className="pc-desk-status-line">
                <span>弹幕接入</span>
                <b className={monitor.error ? "is-error" : monitor.value?.danmaku_connected ? "is-ready" : "is-muted"}>
                  {monitor.loading ? "读取中…" : monitor.error ? "状态不可用" : monitor.value?.danmaku_connected ? "已连接" : "未连接"}
                </b>
              </div>
              <div className="pc-desk-status-line">
                <span>合规监控</span>
                <b className={complianceState}>
                  {configSummary
                    ? `${configSummary.compliance_enabled ? "过滤开启" : "过滤关闭"} · ${monitor.error ? "状态不可用" : `${monitor.value?.compliance_hits ?? "—"} 次命中`}`
                    : config.loading
                      ? "读取中…"
                      : "状态不可用"}
                </b>
              </div>
              <div className="pc-desk-status-line">
                <span>外接引擎</span>
                <b className={engine.error ? "is-error" : engine.value?.speaking ? "is-live" : "is-muted"}>
                  {aiStateText}{engine.value?.active_sessionid != null ? ` · 会话 ${engine.value.active_sessionid}` : ""}
                </b>
              </div>
              <div className="pc-desk-status-line">
                <span>舞台 / 控制台</span>
                <b className={monitor.error ? "is-error" : monitor.value ? "is-ready" : ""}>
                  {monitor.loading ? "读取中…" : monitor.error ? "状态不可用" : `${monitor.value?.stage_clients ?? "—"} / ${monitor.value?.console_clients ?? "—"}`}
                </b>
              </div>
            </div>
            <div className={`pc-desk-monitor${latestAlert?.level === "critical" ? " is-critical" : latestAlert?.level === "warning" ? " is-warning" : ""}`} role="status">
              <b>最新告警</b>
              {monitor.loading
                ? <p>监控状态读取中…</p>
                : monitor.error
                  ? <p>{monitor.error}</p>
                  : latestAlert
                    ? <p>{latestAlert.message}</p>
                    : <p>当前没有监控告警</p>}
            </div>
          </section>

          <section className="pc-desk-panel pc-desk-recent nd-inspector-card">
            <div className="pc-desk-heading">
              <h2>近 30 分钟</h2>
              <span>当前缓存时间窗</span>
            </div>
            <div className="pc-desk-recent-grid">
              <div>
                <span>互动事件</span>
                <b>{recentEvents.length}</b>
              </div>
              <div>
                <span>待接管</span>
                <b>{handoffs.error ? "—" : recentHandoffs.length}</b>
              </div>
              <div>
                <span>监控告警</span>
                <b>{monitor.error || !monitor.value ? "—" : recentAlerts.length}</b>
              </div>
              <div>
                <span>最近互动</span>
                <b>{recentEvents[recentEvents.length - 1] ? time(recentEvents[recentEvents.length - 1].created_at_ms) : "—"}</b>
              </div>
            </div>
          </section>
        </div>
      </div>

      <div className="pc-desk-lower nd-bottom-deck">
        <section className="pc-desk-panel pc-desk-chat nd-chat-workbench">
          <div className="pc-desk-heading pc-desk-chat-heading">
            <div>
              <h2>AI 对话工作台</h2>
              <span>{modeNames[mode]}</span>
            </div>
            <span>
              已记忆 {Math.floor((history?.messages.length ?? 0) / 2)} / {history?.max_turns ?? 0} 轮
            </span>
          </div>
          <div className="pc-desk-chat-actions">
            <button
              type="button"
              aria-busy={historyBusy}
              disabled={!connected || historyBusy}
              onClick={onHistoryRefresh}
            >
              {historyBusy ? "读取中…" : "刷新会话"}
            </button>
            <button
              type="button"
              aria-busy={historyBusy}
              disabled={!connected || historyBusy}
              onClick={onHistoryClear}
            >
              清空上下文
            </button>
          </div>
          {historyError && <p className="pc-desk-chat-error" role="alert">{historyError}</p>}
          <div className="pc-chat-feed pc-desk-chat-feed" ref={chatFeedRef} aria-label="实时对话记录">
            {(history?.messages.length ?? 0) === 0 && !(subtitle?.full_text && !subtitle.is_final) && (
              <p className="pc-chat-empty">开播后可直接输入消息，查看数字人的实时回复与多轮记忆。</p>
            )}
            {history?.messages.map((message, index) => (
              <article
                className={`pc-chat-message ${message.role === "user" ? "is-user" : "is-assistant"}`}
                key={`${message.role}-${index}`}
              >
                <span>{message.role === "user" ? "你" : "数字人"}</span>
                <p className="pc-chat-bubble">{message.content}</p>
              </article>
            ))}
            {subtitle?.full_text && !subtitle.is_final && (
              <article className="pc-chat-message is-assistant is-streaming">
                <span>数字人 <i aria-hidden="true" />正在播报…</span>
                <p className="pc-chat-bubble">{subtitle.full_text}</p>
              </article>
            )}
          </div>
          <form className="pc-chat-composer pc-desk-chat-composer" onSubmit={onChatSubmit}>
            <input
              value={chatText}
              onChange={(event) => onChatTextChange(event.target.value)}
              disabled={!sessionActive || chatBusy}
              placeholder="开播后与数字人对话、测试商品问答或多轮记忆…"
              aria-label="发送给数字人的消息"
            />
            <label className="pc-chat-interrupt">
              <input
                type="checkbox"
                checked={chatInterrupt}
                onChange={(event) => onChatInterruptChange(event.target.checked)}
              />
              打断当前播报
            </label>
            <button
              type="button"
              className={`pc-voice-mic-btn${voiceMicActive ? " is-recording" : ""}`}
              aria-pressed={voiceMicActive}
              aria-busy={voiceMicBusy}
              title={!sessionActive
                ? "请先开始直播"
                : !connected
                  ? "等待本地服务连接"
                  : voiceMicActive
                    ? "点击结束语音对聊"
                    : mode === "VOICE_CHAT"
                      ? "开启语音连麦"
                      : "开启语音对聊并通过麦克风接管互动"}
              disabled={voiceMicBusy || (!voiceMicActive && (!sessionActive || !connected))}
              onClick={onVoiceMicToggle}
            >
              {voiceMicActive ? "停止语音" : "语音对聊"}
              {voiceMicActive && (
                <span className="pc-mini-vu" aria-label={`麦克风电平 ${Math.round(voiceMicLevel * 100)}%`}>
                  {[0.55, 0.8, 1, 0.7].map((factor, index) => (
                    <i
                      key={index}
                      style={{ height: `${Math.max(3, Math.min(14, voiceMicLevel * factor * 28))}px` }}
                    />
                  ))}
                </span>
              )}
            </button>
            <button
              className="is-primary"
              type="submit"
              aria-busy={chatBusy}
              title={sessionActive ? "向数字人发送对话" : "请先开始直播"}
              disabled={!sessionActive || chatBusy || !chatText.trim()}
            >
              {chatBusy ? "发送中…" : "发送对话"}
            </button>
          </form>
          {voiceMicActive && (
            <p className="pc-desk-voice-hint" role="status">
              {voiceMicMode === "operator_mic"
                ? `当前为「${modeNames[mode]}」模式，正在通过麦克风接管语音互动；切换「语音连麦」模式可免接管直接对聊。`
                : "语音连麦收音中…"}
            </p>
          )}
          {chatError && <p className="pc-desk-chat-error" role="alert">{chatError}</p>}
        </section>

        <section className="pc-desk-panel pc-desk-queue">
          <div className="pc-desk-heading">
            <h2>SKU 队列</h2>
            <span>
              {activeProduct ? `${activeProduct.slot_index + 1} / ${sortedProducts.length}` : "—"}
            </span>
          </div>
          {activeProduct ? (
            <>
              <b>{activeProduct.name}</b>
              <p>
                卖点 {slot + 1} / {activeProduct.selling_points.length}
              </p>
              <progress max={Math.max(1, activeProduct.selling_points.length)} value={slot + 1} />
              <p>{activeProduct.selling_points[slot] ?? "暂无卖点"}</p>
              <div className="pc-desk-row">
                <button
                  disabled={!!busy || sortedProducts.length < 2}
                  onClick={() => {
                    const i = sortedProducts.findIndex((p) => p.id === activeProductId);
                    void select(
                      sortedProducts[(i - 1 + sortedProducts.length) % sortedProducts.length],
                    );
                  }}
                >
                  上一商品
                </button>
                <button
                  disabled={!!busy || sortedProducts.length < 2}
                  onClick={() => {
                    const i = sortedProducts.findIndex((p) => p.id === activeProductId);
                    void select(sortedProducts[(i + 1) % sortedProducts.length]);
                  }}
                >
                  下一商品
                </button>
              </div>
            </>
          ) : (
            <p>{products.length ? "尚未指定当前商品" : "暂无商品队列"}</p>
          )}
          <div className="pc-desk-chips">
            {sortedProducts.map((p) => (
              <button
                key={p.id}
                aria-pressed={p.id === activeProductId}
                disabled={!!busy}
                onClick={() => void select(p)}
              >
                {p.name}
              </button>
            ))}
          </div>
        </section>

        <section className="pc-desk-panel pc-desk-danmaku">
          <div className="pc-desk-heading">
            <h2>实时弹幕</h2>
            <span>
              {aiStateText} · {events.length}
            </span>
          </div>
          {orderedEvents.length ? (
            orderedEvents.map((e) => (
              <article className="pc-desk-feed-item" key={e.id}>
                <b>{eventNames[e.event_type]}</b>
                <strong>{e.user}</strong>
                <time>{time(e.created_at_ms)}</time>
                <p>
                  {e.text || e.product_name || e.gift_name || "（无文本）"}
                  {e.dropped && <em>已丢弃</em>}
                </p>
              </article>
            ))
          ) : (
            <p>暂无实时弹幕</p>
          )}
        </section>

        <section className="pc-desk-panel pc-desk-handoff">
          <div className="pc-desk-heading">
            <h2>接管队列</h2>
            <span>{handoffs.value ? visibleHandoffs.length : "—"}</span>
          </div>
          {handoffs.loading || handoffs.error || visibleHandoffs.length === 0 ? (
            <p>{statusText(handoffs, visibleHandoffs.length === 0)}</p>
          ) : (
            visibleHandoffs.map((h) => (
              <article className="pc-desk-feed-item" key={h.id}>
                <b>{h.user}</b>
                <time>{time(h.created_at_ms)}</time>
                <span>{h.reason}</span>
                <p>{h.text}</p>
                <div className="pc-desk-handoff-actions">
                  <button
                    disabled={handoffBusy === h.id}
                    onClick={() => void dismissHandoffItem(h)}
                  >
                    {handoffBusy === h.id ? "处理中…" : "已处理"}
                  </button>
                </div>
              </article>
            ))
          )}
          <button onClick={() => onNavigate("operator")}>前往人工接管</button>
        </section>

        <section className="pc-desk-panel pc-desk-metrics">
          <div className="pc-desk-heading">
            <h2>监控指标</h2>
            <span>
              {monitor.loading || stats.loading
                ? "读取中"
                : monitor.error || stats.error
                  ? "读取失败"
                  : "实时"}
            </span>
          </div>
          <div className="pc-desk-metric-grid">
            {(
              [
                ["进场观众", stats.value?.total_joins],
                ["累计弹幕", stats.value?.total_danmaku],
                ["规则命中", stats.value?.local_rule_hits],
                ["AI 回复", stats.value?.ai_reply_count],
                ["待人工接管", monitor.value?.pending_handoffs],
                ["合规命中", monitor.value?.compliance_hits],
                ["当前告警", monitor.value?.alerts.length],
                [
                  "LLM 首字延迟",
                  monitor.value?.llm_ttft_ms == null
                    ? undefined
                    : `${monitor.value.llm_ttft_ms} ms`,
                ],
                [
                  "TTS 首包延迟",
                  monitor.value?.tts_ttfb_ms == null
                    ? undefined
                    : `${monitor.value.tts_ttfb_ms} ms`,
                ],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <span>{label}</span>
                <b>{value ?? "—"}</b>
              </div>
            ))}
          </div>
          <div className="pc-desk-metrics-actions">
            <span>告警 {monitor.value ? alertsCount : "—"} 条</span>
            {alertsCount > 0 && (
              <button
                className="is-danger"
                type="button"
                disabled={!!monitorBusy}
                onClick={() => void clearAlerts()}
              >
                {monitorBusy === "alerts" ? "清除中…" : "清除告警"}
              </button>
            )}
            <button
              type="button"
              disabled={!!monitorBusy}
              onClick={() => void generateReport()}
            >
              {monitorBusy === "review" ? "生成中…" : "生成复盘报告"}
            </button>
          </div>
          {(stats.error || monitor.error) && (
            <p className="is-error">{stats.error || monitor.error}</p>
          )}
        </section>
      </div>

      <details className="pc-desk-sim">
        <summary>
          离线模拟弹幕
          <span>{sessionActive ? "开播中已禁用" : "未开播可用"}</span>
        </summary>
        <div className="pc-desk-sim-body">
          <p className={`pc-desk-sim-hint${sessionActive ? " is-live" : ""}`}>
            {sessionActive
              ? "开播后会进入导演链路，已禁用"
              : "未开播时可注入一条 P1 聊天弹幕，用于验收实时弹幕流，不触发付费接口。"}
          </p>
          <form className="pc-desk-sim-form" onSubmit={(event) => void injectSimDanmaku(event)}>
            <label>
              观众
              <input
                value={simUser}
                onChange={(event) => setSimUser(event.target.value)}
                disabled={sessionActive || simBusy}
                placeholder="观众昵称"
                aria-label="模拟弹幕观众昵称"
              />
            </label>
            <label>
              弹幕内容
              <input
                value={simText}
                onChange={(event) => setSimText(event.target.value)}
                disabled={sessionActive || simBusy}
                placeholder="输入模拟弹幕内容"
                aria-label="模拟弹幕内容"
              />
            </label>
            <button
              type="submit"
              disabled={sessionActive || simBusy || !simUser.trim() || !simText.trim()}
            >
              {simBusy ? "注入中…" : "注入"}
            </button>
          </form>
        </div>
      </details>

      <details className="pc-desk-rules">
        <summary>
          AI 互动中控 · 话术与规则{" "}
          <span>
            规则 {config.loading ? "…" : config.error ? "错误" : (configSummary?.rule_count ?? "—")} ·
            知识 {knowledge.loading ? "…" : knowledge.error ? "错误" : (knowledge.value?.length ?? "—")}{" "}
            · 观众 {viewers.loading ? "…" : viewers.error ? "错误" : (viewers.value?.total ?? "—")} ·
            剧本 {stories.length}
          </span>
        </summary>
        <div className="pc-desk-rule-grid">
          <article>
            <b>规则</b>
            <p>
              {configSummary
                ? `规则 ${configSummary.rule_count} / 启用 ${configSummary.enabled_rule_count} · 欢迎 ${configSummary.welcome_enabled ? "开" : "关"} · 答谢 ${configSummary.gift_thanks_enabled ? "开" : "关"} · 预算 ${configSummary.danmaku_ai_budget} · 合规 ${configSummary.compliance_enabled ? "开" : "关"}`
                : config.error || "读取中…"}
            </p>
            <button onClick={() => onNavigate("danmaku")}>弹幕规则</button>
            <button onClick={() => onNavigate("operator")}>话术与接管</button>
          </article>
          <article>
            <b>知识库</b>
            <p>{knowledge.error || `${knowledge.value?.length ?? "—"} 条`}</p>
            <button onClick={() => onNavigate("products")}>商品知识管理</button>
          </article>
          <article>
            <b>观众与剧本</b>
            <p>
              观众 {viewers.value?.total ?? "—"} · 剧本 {stories.length} ·{" "}
              {stories.find((s) => s.is_active)?.title ?? "无启用剧本"}
            </p>
            <button onClick={() => onNavigate("danmaku")}>观众记忆</button>
            <button onClick={() => onNavigate("talents")}>互动剧本</button>
          </article>
          <article>
            <b>复盘</b>
            <button onClick={() => onNavigate("review")}>监控与复盘</button>
          </article>
        </div>
      </details>

      {(feedback || error || healthError) && (
        <div
          className={`pc-desk-toast ${error || healthError ? "is-error" : ""}`}
          role={error || healthError ? "alert" : "status"}
        >
          {error || healthError || feedback}
        </div>
      )}
    </div>
  );
}
