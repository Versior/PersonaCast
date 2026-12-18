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
  StageClipPayload,
  StageClipPreviewRequest,
  StageLayout,
  Story,
  SubtitleDelta,
  TalentClip,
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
  onNavigate: (section: "avatar" | "products" | "talents" | "danmaku" | "operator" | "review") => void;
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
  const sortedProducts = [...products].sort((a, b) => a.slot_index - b.slot_index);
  const slot = Math.max(
    0,
    Math.min(
      currentSlotIndex,
      Math.max(0, (activeProduct?.selling_points.length ?? 0) - 1),
    ),
  );
  const orderedEvents = [...events].sort((a, b) => b.created_at_ms - a.created_at_ms).slice(0, 12);

  async function select(product: Product) {
    if (busy || product.id === activeProductId || !product.is_active) return;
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
    if (!talent.enabled || busy) return;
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
    ? "AI 读取中…"
    : engine.error
      ? "AI 状态失败"
      : engine.value
        ? engine.value.speaking
          ? "AI 播报中"
          : "AI 空闲"
        : "AI —";

  return (
    <div className="pc-desk nd-desk">
      <header className="pc-desk-topbar nd-command-rail">
        <div className="pc-desk-brand">
          <b>PersonaCast</b>
          <strong>直播驾驶舱</strong>
          <span className={`pc-desk-pill ${sessionActive ? "is-live" : ""}`}>
            {sessionActive ? "直播进行中" : "未开播"}
          </span>
        </div>
        <div className="pc-desk-health">
          <span title={statusLabel}>
            {connected ? "●" : "○"} {statusLabel}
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
          <b>{sessionActive ? elapsed(elapsedSeconds) : "--:--:--"}</b>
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
            className="is-primary"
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
            onClick={() => void onEmergencyInterrupt()}
          >
            急停打断
          </button>
        </div>
      </header>

      <div className="pc-desk-grid nd-main-grid">
        <section className="pc-desk-panel pc-desk-assets nd-asset-rail">
          <div className="pc-desk-heading">
            <h2>素材 / 货盘</h2>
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
                ["knowledge", "知识库", knowledge.value?.length ?? "—"],
              ] as const
            ).map(([id, label, count]) => (
              <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>
                {label}
                <small>{count}</small>
              </button>
            ))}
          </div>
          <div className="pc-desk-scroll">
            {tab === "products" &&
              (products.length === 0 ? (
                <p className="pc-desk-state">暂无商品，请前往商品与知识库添加。</p>
              ) : (
                products.map((p) => {
                  const showcaseUrl = p.showcase_video_url?.trim() ?? "";
                  const usageUrl = p.usage_video_url?.trim() ?? "";
                  return (
                    <article className="pc-desk-item" key={p.id}>
                      <div className="pc-desk-product-img">
                        {p.image_url ? <img src={mediaUrl(p.image_url)} alt="" /> : "商品"}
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
                        <small>
                          {!p.is_active ? "已停用" : p.id === activeProductId ? "当前主讲" : "候选"}
                        </small>
                        <div className="pc-desk-item-actions">
                          <button
                            disabled={p.id === activeProductId || !p.is_active || !!busy}
                            onClick={() => void select(p)}
                          >
                            {p.id === activeProductId
                              ? "当前主讲"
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
                return (
                  <article className="pc-desk-item" key={t.id}>
                    <div className="pc-desk-item-body">
                      <b>{t.name}</b>
                      <span>
                        {categoryNames[t.category] ?? t.category} · {t.duration_sec ?? "—"} 秒
                      </span>
                      <small>{t.enabled ? "已启用" : "已停用"}</small>
                      <div className="pc-desk-item-actions">
                        <button
                          disabled={!t.enabled || !!busy}
                          onClick={() => void perform(t)}
                        >
                          {busy === t.id
                            ? "下发中…"
                            : !t.enabled
                              ? "已停用"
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

        <section className="pc-desk-panel pc-desk-stage nd-stage-hero">
          <div className="pc-desk-heading">
            <h2>节目画面</h2>
            <span>{modeNames[mode]}</span>
          </div>
          <div className={`pc-desk-preview ${stageLayout}`}>
            <iframe
              ref={previewIframeRef}
              src={previewSrc}
              title="节目画面预览"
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
                  <b>{stageClip.active ? "舞台片段" : "动作片段"}</b>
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
          <div className="pc-desk-subtitle pc-desk-footer-button nd-stage-subtitle">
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

        <div className="pc-desk-side nd-inspector">
          <section className="pc-desk-panel pc-desk-avatar nd-inspector-card">
            <div className="pc-desk-heading">
              <h2>当前商品</h2>
              <button onClick={() => onNavigate("products")}>商品管理</button>
            </div>
            {activeProduct ? (
              <div className="pc-desk-facts">
                <span>商品</span>
                <b>{activeProduct.name}</b>
                <span>价格</span>
                <b>{price(activeProduct.price)}</b>
                <span>库存</span>
                <b>{activeProduct.stock == null ? "库存不限" : activeProduct.stock}</b>
                <span>讲解进度</span>
                <b>
                  卖点 {slot + 1} / {activeProduct.selling_points.length}
                </b>
              </div>
            ) : (
              <p className="pc-desk-state">尚未指定当前主讲商品</p>
            )}
            <hr />
            <div className="pc-desk-heading">
              <h2>数字人</h2>
              <button onClick={() => onNavigate("avatar")}>形象与图层</button>
            </div>
            {avatar ? (
              <div className="pc-desk-facts">
                <span>形象类型</span>
                <b>{avatarNames[avatar.avatar_type]}</b>
                <span>驱动方式</span>
                <b>
                  {driverNames[avatar.real_driver ?? "未配置"] ??
                    avatar.real_driver ??
                    "未配置"}
                </b>
                <span>素材 ID</span>
                <b>{avatar.asset_id || "未配置"}</b>
              </div>
            ) : (
              <p className="pc-desk-state">尚未收到形象状态</p>
            )}
            <hr />
            <div className="pc-desk-heading">
              <h3>硬件与遥测</h3>
            </div>
            {hardwareLoading ? (
              <p>硬件读取中…</p>
            ) : hardwareError ? (
              <p className="is-error">{hardwareError}</p>
            ) : hardware ? (
              <div className="pc-desk-facts">
                <span>设备</span>
                <b>
                  {hardware.gpu_name || hardware.platform} · {hardware.arch}
                </b>
                <span>内存</span>
                <b>{hardware.ram_gb} GB</b>
                <span>加速器</span>
                <b>{hardware.accelerators.join(", ") || "—"}</b>
                <span>推荐驱动</span>
                <b>{driverNames[hardware.recommended_driver] ?? hardware.recommended_driver}</b>
              </div>
            ) : (
              <p>硬件资料不可用</p>
            )}
            <div className="pc-desk-telemetry">
              {hardwareTelemetry
                ? `CPU ${hardwareTelemetry.cpu_percent}% · RAM ${hardwareTelemetry.ram_percent}% · GPU ${hardwareTelemetry.gpu_util_percent ?? "—"}% · 舞台 ${hardwareTelemetry.stage_fps ?? "—"} FPS · LLM ${hardwareTelemetry.llm_ttft_ms ?? "—"} ms · TTS ${hardwareTelemetry.tts_latency_ms ?? "—"} ms`
                : "暂无遥测"}
            </div>
          </section>

          <section className="pc-desk-panel pc-desk-ai nd-inspector-card">
            <div className="pc-desk-heading">
              <h2>AI 监控</h2>
              <button onClick={() => onNavigate("operator")}>规则与场控</button>
            </div>
            <div className="pc-desk-engine">
              {engine.loading
                ? "引擎状态读取中…"
                : engine.error
                  ? `引擎状态失败 · ${engine.error}`
                  : engine.value
                    ? `引擎 ${engine.value.enabled ? "启用" : "关闭"} · ${engine.value.speaking ? "播报中" : "空闲"} · 会话 ${engine.value.active_sessionid ?? "—"} · 音频类型 ${engine.value.current_audiotype}`
                    : "暂无引擎状态"}
            </div>
            <div className="pc-desk-monitor">
              {monitor.loading
                ? "监控状态读取中…"
                : monitor.error
                  ? `监控状态失败 · ${monitor.error}`
                  : monitor.value
                    ? `弹幕 ${monitor.value.danmaku_connected ? "已连接" : "未连接"} · 引擎 ${monitor.value.live_engine_enabled ? "启用" : "关闭"}/${monitor.value.live_engine_connected ? "已连接" : "未连接"} · 舞台 ${monitor.value.stage_clients} / 控制台 ${monitor.value.console_clients} · 待接管 ${monitor.value.pending_handoffs} · 合规 ${monitor.value.compliance_hits} · 告警 ${monitor.value.alerts.length}${monitor.value.alerts[0] ? ` · ${monitor.value.alerts[0].message}` : ""}`
                    : "暂无监控状态"}
            </div>
            <div className="pc-desk-config">
              {config.loading
                ? "规则配置读取中…"
                : config.error
                  ? `配置读取失败 · ${config.error}`
                  : configSummary
                    ? `规则 ${configSummary.rule_count} / 启用 ${configSummary.enabled_rule_count} · 欢迎 ${configSummary.welcome_enabled ? "开" : "关"} · 答谢 ${configSummary.gift_thanks_enabled ? "开" : "关"} · AI预算 ${configSummary.danmaku_ai_budget} · 合规过滤 ${configSummary.compliance_enabled ? "开" : "关"}`
                    : "暂无规则配置"}
            </div>
          </section>
        </div>
      </div>

      <div className="pc-desk-lower nd-bottom-deck">
        <section className="pc-desk-panel pc-desk-queue nd-bottom-queue">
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

        <section className="pc-desk-panel pc-desk-danmaku nd-event-flow">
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

        <section className="pc-desk-panel pc-desk-handoff nd-event-flow">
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

        <section className="pc-desk-panel pc-desk-metrics nd-bottom-metrics">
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
                ["total_danmaku", stats.value?.total_danmaku],
                ["local_rule_hits", stats.value?.local_rule_hits],
                ["ai_reply_count", stats.value?.ai_reply_count],
                ["pending_handoffs", monitor.value?.pending_handoffs],
                ["compliance_hits", monitor.value?.compliance_hits],
                ["alerts", monitor.value?.alerts.length],
                [
                  "llm_ttft",
                  monitor.value?.llm_ttft_ms == null
                    ? undefined
                    : `${monitor.value.llm_ttft_ms} ms`,
                ],
                [
                  "tts_ttfb",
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

      <details className="pc-desk-sim nd-sim-drawer">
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

      <details className="pc-desk-rules nd-drawer-summary">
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
