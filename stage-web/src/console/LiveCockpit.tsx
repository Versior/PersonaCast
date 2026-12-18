import { useEffect, useMemo, useState } from "react";
import type * as React from "react";
import { api, mediaUrl } from "@/lib/api";
import type {
  AvatarState,
  DanmakuEvent,
  Product,
  ProductSelectData,
  StageLayout,
  TalentClip,
} from "@/types/contract";

export interface LiveCockpitProps {
  products: Product[];
  activeProductId: string | null;
  currentSlotIndex: number;
  events: DanmakuEvent[];
  avatar: AvatarState | null;
  previewIframeRef: React.RefObject<HTMLIFrameElement | null>;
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
    section: "avatar" | "products" | "talents" | "danmaku" | "operator" | "review",
  ) => void;
  onProductSelected: (data: ProductSelectData) => void;
  statusLabel: string;
  sessionActive: boolean;
}

type MaterialTab = "products" | "talents";
type StageAction = "copy" | "open";
type EngineStatus = Awaited<ReturnType<typeof api.getLiveEngineStatus>>;
type DanmakuStats = Awaited<ReturnType<typeof api.getDanmakuStats>>["stats"];
type HandoffItem = Awaited<ReturnType<typeof api.listHandoffs>>["items"][number];

const EVENT_TYPE_LABELS: Record<DanmakuEvent["event_type"], string> = {
  chat: "聊天",
  gift: "礼物",
  superchat: "醒目留言",
  join: "进场",
  order: "下单",
  like: "点赞",
};

const AVATAR_TYPE_LABELS: Record<AvatarState["avatar_type"], string> = {
  vrm: "VRM 数字人",
  live2d: "Live2D 数字人",
  real_human: "真人视频",
};

const DRIVER_LABELS: Record<string, string> = {
  "realtime-video-canvas": "实时视频画布",
  "musetalk-mlx": "MuseTalk MLX",
  "onnx-coreml": "ONNX Core ML",
  "musetalk-cuda": "MuseTalk CUDA",
  "ditto-cuda": "Ditto CUDA",
  "onnx-directml": "ONNX DirectML",
};

const COCKPIT_STYLES = `
.pc-cockpit {
  display: grid;
  min-width: 0;
  width: 100%;
  gap: 16px;
}
.pc-cockpit .pc-panel {
  min-width: 0;
  padding: 16px;
  overflow: hidden;
}
.pc-cockpit-top,
.pc-cockpit-bottom {
  display: grid;
  min-width: 0;
  gap: 16px;
}
.pc-cockpit-top {
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 1.35fr) minmax(0, .95fr);
}
.pc-cockpit-bottom {
  grid-template-columns: minmax(0, 1.05fr) minmax(0, .95fr);
}
.pc-cockpit-card,
.pc-cockpit-product-list,
.pc-cockpit-talent-list,
.pc-cockpit-event-list,
.pc-cockpit-handoff-list {
  min-width: 0;
}
.pc-cockpit-head,
.pc-cockpit-card-head,
.pc-cockpit-actions,
.pc-cockpit-queue-controls,
.pc-cockpit-shortcuts,
.pc-cockpit-tabs,
.pc-cockpit-session,
.pc-cockpit-layout-controls,
.pc-cockpit-preview-controls {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 8px;
}
.pc-cockpit-head,
.pc-cockpit-card-head {
  justify-content: space-between;
  gap: 12px;
}
.pc-cockpit-head {
  align-items: flex-end;
  padding: 2px 2px 0;
}
.pc-cockpit-eyebrow {
  margin: 0 0 3px;
  color: var(--accent);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: .12em;
  text-transform: uppercase;
}
.pc-cockpit-title,
.pc-cockpit-card-title {
  margin: 0;
}
.pc-cockpit-title {
  font-size: 22px;
}
.pc-cockpit-card-title {
  font-size: 16px;
}
.pc-cockpit-session {
  flex-wrap: wrap;
  justify-content: flex-end;
  color: var(--text-secondary);
  font-size: 12px;
}
.pc-cockpit-status {
  display: inline-flex;
  align-items: center;
  min-height: 24px;
  padding: 0 9px;
  border: 1px solid var(--border-default);
  border-radius: 999px;
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}
.pc-cockpit-status-live,
.pc-cockpit-status-ready {
  border-color: var(--accent-border);
  color: var(--accent);
  background: var(--accent-soft);
}
.pc-cockpit-status-muted {
  color: var(--text-muted);
}
.pc-cockpit-status-error {
  border-color: rgba(244, 63, 94, .42);
  color: #fda4af;
  background: var(--danger-soft);
}
.pc-cockpit-tabs {
  margin: 14px 0 12px;
  padding: 3px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-inset);
}
.pc-cockpit-tab {
  flex: 1 1 0;
  min-height: 32px;
  border-color: transparent;
  background: transparent;
  color: var(--text-secondary);
}
.pc-cockpit-tab-active {
  border-color: var(--border-default);
  background: var(--bg-elevated);
  color: var(--text-primary);
}
.pc-cockpit-product-list,
.pc-cockpit-talent-list,
.pc-cockpit-event-list,
.pc-cockpit-handoff-list {
  display: grid;
  gap: 8px;
  max-height: 360px;
  overflow: auto;
}
.pc-cockpit-product,
.pc-cockpit-talent,
.pc-cockpit-event,
.pc-cockpit-handoff,
.pc-cockpit-queue-item {
  display: flex;
  min-width: 0;
  gap: 10px;
  padding: 10px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-inset);
}
.pc-cockpit-product-active,
.pc-cockpit-queue-item-active {
  border-color: var(--accent-border);
  background: var(--accent-soft);
}
.pc-cockpit-product-image {
  flex: 0 0 54px;
  width: 54px;
  height: 54px;
  overflow: hidden;
  border-radius: 7px;
  background: var(--bg-elevated);
}
.pc-cockpit-product-image img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.pc-cockpit-product-placeholder,
.pc-cockpit-preview-placeholder,
.pc-cockpit-avatar-visual {
  display: grid;
  place-items: center;
  color: var(--text-muted);
  font-size: 11px;
}
.pc-cockpit-product-body,
.pc-cockpit-talent-body,
.pc-cockpit-event-body,
.pc-cockpit-handoff-body,
.pc-cockpit-queue-body {
  min-width: 0;
  flex: 1 1 auto;
}
.pc-cockpit-product-top,
.pc-cockpit-talent-top,
.pc-cockpit-event-top,
.pc-cockpit-handoff-top,
.pc-cockpit-queue-item-top {
  display: flex;
  min-width: 0;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.pc-cockpit-product-name,
.pc-cockpit-talent-name,
.pc-cockpit-event-user,
.pc-cockpit-handoff-user,
.pc-cockpit-queue-item-name {
  min-width: 0;
  overflow: hidden;
  color: var(--text-primary);
  font-size: 13px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pc-cockpit-product-price {
  margin-top: 4px;
  color: #fbbf24;
  font-size: 13px;
  font-weight: 700;
}
.pc-cockpit-product-meta,
.pc-cockpit-talent-meta,
.pc-cockpit-event-meta,
.pc-cockpit-handoff-meta,
.pc-cockpit-queue-meta,
.pc-cockpit-help,
.pc-cockpit-muted {
  color: var(--text-muted);
  font-size: 11px;
}
.pc-cockpit-product-action,
.pc-cockpit-talent-action {
  flex: 0 0 auto;
  align-self: center;
  min-height: 32px;
  padding: 0 10px;
  font-size: 11px;
}
.pc-cockpit-product-active .pc-cockpit-product-action {
  color: var(--accent);
}
.pc-cockpit-feedback,
.pc-cockpit-error,
.pc-cockpit-empty,
.pc-cockpit-loading {
  margin: 12px 0 0;
  font-size: 12px;
}
.pc-cockpit-feedback {
  color: var(--accent);
}
.pc-cockpit-error {
  color: #fda4af;
}
.pc-cockpit-empty,
.pc-cockpit-loading {
  color: var(--text-muted);
}
.pc-cockpit-talent {
  align-items: center;
}
.pc-cockpit-talent-icon {
  display: grid;
  flex: 0 0 34px;
  width: 34px;
  height: 34px;
  place-items: center;
  border-radius: 9px;
  color: var(--info);
  background: var(--info-soft);
  font-size: 13px;
  font-weight: 800;
}
.pc-cockpit-preview-wrap {
  position: relative;
  min-width: 0;
  margin-top: 14px;
}
.pc-cockpit-preview {
  position: relative;
  width: 100%;
  min-width: 0;
  overflow: hidden;
  aspect-ratio: 16 / 9;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  background: #050608;
}
.pc-cockpit-preview-portrait {
  width: min(100%, 280px);
  margin: 0 auto;
  aspect-ratio: 9 / 16;
}
.pc-cockpit-frame,
.pc-cockpit-preview-placeholder {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
}
.pc-cockpit-frame-hidden {
  opacity: 0;
  pointer-events: none;
}
.pc-cockpit-preview-placeholder {
  position: absolute;
  inset: 0;
  background: rgba(5, 6, 8, .92);
}
.pc-cockpit-layout-controls,
.pc-cockpit-preview-controls {
  flex-wrap: wrap;
  margin-top: 12px;
}
.pc-cockpit-control-label {
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 700;
}
.pc-cockpit-control-button {
  min-height: 32px;
  padding: 0 10px;
  font-size: 11px;
}
.pc-cockpit-control-active {
  border-color: var(--accent-border);
  color: var(--accent);
  background: var(--accent-soft);
}
.pc-cockpit-avatar-summary {
  display: grid;
  grid-template-columns: 88px minmax(0, 1fr);
  gap: 12px;
  align-items: center;
  margin-top: 16px;
}
.pc-cockpit-avatar-visual {
  width: 88px;
  height: 88px;
  border: 1px solid var(--border-default);
  border-radius: 14px;
  background: linear-gradient(145deg, var(--bg-elevated), var(--bg-inset));
  color: var(--gpu);
  text-align: center;
}
.pc-cockpit-avatar-details {
  display: grid;
  min-width: 0;
  gap: 6px;
}
.pc-cockpit-avatar-detail {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  color: var(--text-secondary);
  font-size: 12px;
}
.pc-cockpit-avatar-detail strong {
  min-width: 0;
  overflow: hidden;
  color: var(--text-primary);
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pc-cockpit-avatar-status {
  margin-top: 14px;
  padding: 10px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-inset);
}
.pc-cockpit-avatar-status p {
  margin: 0;
}
.pc-cockpit-full-button {
  width: 100%;
  margin-top: 14px;
}
.pc-cockpit-queue {
  min-width: 0;
}
.pc-cockpit-queue-list {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  min-width: 0;
  gap: 8px;
  margin-top: 14px;
}
.pc-cockpit-queue-item {
  align-items: center;
  padding: 9px;
}
.pc-cockpit-queue-item-index {
  flex: 0 0 24px;
  color: var(--text-muted);
  font-size: 11px;
  text-align: center;
}
.pc-cockpit-queue-main {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr);
  gap: 18px;
  align-items: center;
  margin-top: 16px;
}
.pc-cockpit-queue-selected {
  min-width: 0;
}
.pc-cockpit-queue-selected-label {
  margin: 0 0 4px;
  color: var(--text-muted);
  font-size: 11px;
}
.pc-cockpit-queue-selected-name {
  display: block;
  overflow: hidden;
  color: var(--text-primary);
  font-size: 16px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pc-cockpit-progress {
  min-width: 0;
}
.pc-cockpit-progress-head {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  color: var(--text-secondary);
  font-size: 11px;
}
.pc-cockpit-progress-track {
  height: 7px;
  margin: 8px 0;
  overflow: hidden;
  border-radius: 999px;
  background: var(--bg-inset);
}
.pc-cockpit-progress-value {
  height: 100%;
  border-radius: inherit;
  background: var(--accent);
  transition: width .2s ease;
}
.pc-cockpit-point {
  margin: 0;
  overflow: hidden;
  color: var(--text-secondary);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pc-cockpit-queue-controls {
  justify-content: flex-end;
  margin-top: 14px;
}
.pc-cockpit-event,
.pc-cockpit-handoff {
  align-items: flex-start;
}
.pc-cockpit-event-type,
.pc-cockpit-handoff-reason {
  flex: 0 0 auto;
  color: var(--info);
  font-size: 11px;
  font-weight: 700;
}
.pc-cockpit-event-text,
.pc-cockpit-handoff-text {
  margin: 4px 0 0;
  overflow: hidden;
  color: var(--text-secondary);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pc-cockpit-event-time,
.pc-cockpit-handoff-time {
  flex: 0 0 auto;
  color: var(--text-muted);
  font-size: 10px;
}
.pc-cockpit-stat-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin-top: 14px;
}
.pc-cockpit-stat {
  min-width: 0;
  padding: 10px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-inset);
}
.pc-cockpit-stat-label {
  display: block;
  color: var(--text-muted);
  font-size: 11px;
}
.pc-cockpit-stat-value {
  display: block;
  margin-top: 2px;
  color: var(--text-primary);
  font-size: 18px;
  font-weight: 700;
}
.pc-cockpit-subheading {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin: 16px 0 8px;
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 700;
}
.pc-cockpit-shortcuts {
  flex-wrap: wrap;
  margin-top: 14px;
}
.pc-cockpit-shortcut {
  min-height: 32px;
  padding: 0 10px;
  font-size: 11px;
}
.pc-cockpit button {
  max-width: min(400px, 100%);
}
@media (max-width: 1099px) {
  .pc-cockpit-top,
  .pc-cockpit-bottom {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 640px) {
  .pc-cockpit-head,
  .pc-cockpit-card-head {
    align-items: flex-start;
    flex-direction: column;
  }
  .pc-cockpit-session {
    justify-content: flex-start;
  }
  .pc-cockpit-queue-main {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }
  .pc-cockpit-queue-controls {
    justify-content: flex-start;
  }
}
`;

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function formatPrice(price: number): string {
  return new Intl.NumberFormat("zh-CN", {
    style: "currency",
    currency: "CNY",
  }).format(price);
}

function formatTime(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "--:--:--";
  return new Date(timestamp).toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function engineLabel(
  status: EngineStatus | null,
  loading: boolean,
  error: string,
): string {
  if (loading) return "检查中";
  if (error) return "状态异常";
  if (!status?.enabled) return "未启用";
  if (status.speaking) return "演播中";
  if (status.active_sessionid !== null) return "已连接";
  return "待连接";
}

function engineStatusTone(
  status: EngineStatus | null,
  loading: boolean,
  error: string,
): string {
  if (error) return "pc-cockpit-status-error";
  if (loading || !status) return "pc-cockpit-status-muted";
  if (status.speaking) return "pc-cockpit-status-live";
  if (status.enabled) return "pc-cockpit-status-ready";
  return "pc-cockpit-status-muted";
}

export function LiveCockpit({
  products,
  activeProductId,
  currentSlotIndex,
  events,
  avatar,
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
}: LiveCockpitProps) {
  const [materialTab, setMaterialTab] = useState<MaterialTab>("products");
  const [talents, setTalents] = useState<TalentClip[]>([]);
  const [talentLoading, setTalentLoading] = useState(true);
  const [talentError, setTalentError] = useState("");
  const [talentBusyId, setTalentBusyId] = useState<string | null>(null);
  const [talentFeedback, setTalentFeedback] = useState("");
  const [productBusyId, setProductBusyId] = useState<string | null>(null);
  const [productError, setProductError] = useState("");
  const [productFeedback, setProductFeedback] = useState("");
  const [stageBusy, setStageBusy] = useState<StageAction | null>(null);
  const [stageError, setStageError] = useState("");
  const [stageFeedback, setStageFeedback] = useState("");
  const [engineStatus, setEngineStatus] = useState<EngineStatus | null>(null);
  const [engineLoading, setEngineLoading] = useState(true);
  const [engineError, setEngineError] = useState("");
  const [danmakuStats, setDanmakuStats] = useState<DanmakuStats | null>(null);
  const [handoffs, setHandoffs] = useState<HandoffItem[]>([]);
  const [insightsLoading, setInsightsLoading] = useState(true);
  const [statsError, setStatsError] = useState("");
  const [handoffError, setHandoffError] = useState("");

  const sortedProducts = useMemo(
    () => [...products].sort((left, right) => left.slot_index - right.slot_index),
    [products],
  );
  const selectedProduct = activeProductId
    ? sortedProducts.find((product) => product.id === activeProductId) ?? null
    : null;
  const selectedProductIndex = selectedProduct
    ? sortedProducts.findIndex((product) => product.id === selectedProduct.id)
    : -1;
  const previousProduct = selectedProductIndex > 0
    ? sortedProducts[selectedProductIndex - 1]
    : null;
  const nextProduct = selectedProductIndex >= 0 && selectedProductIndex < sortedProducts.length - 1
    ? sortedProducts[selectedProductIndex + 1]
    : null;
  const sellingPointCount = selectedProduct?.selling_points.length ?? 0;
  const safeSlotIndex = Number.isFinite(currentSlotIndex)
    ? Math.trunc(currentSlotIndex)
    : 0;
  const clampedSlotIndex = sellingPointCount > 0
    ? Math.max(0, Math.min(safeSlotIndex, sellingPointCount - 1))
    : 0;
  const sellingPointProgress = sellingPointCount > 0
    ? ((clampedSlotIndex + 1) / sellingPointCount) * 100
    : 0;
  const recentEvents = useMemo(
    () => [...events]
      .sort((left, right) => right.created_at_ms - left.created_at_ms)
      .slice(0, 5),
    [events],
  );
  const avatarType = avatar ? AVATAR_TYPE_LABELS[avatar.avatar_type] : "未配置";
  const avatarDriver = avatar?.real_driver
    ? DRIVER_LABELS[avatar.real_driver] ?? avatar.real_driver
    : "未指定";
  const currentEngineLabel = engineLabel(engineStatus, engineLoading, engineError);
  const currentEngineTone = engineStatusTone(engineStatus, engineLoading, engineError);

  useEffect(() => {
    const controller = new AbortController();
    let mounted = true;
    let firstLoad = true;

    async function loadTalents() {
      try {
        const result = await api.listTalents(controller.signal);
        if (!mounted) return;
        setTalents(result.talents);
        setTalentError("");
      } catch (cause: unknown) {
        if (mounted && !controller.signal.aborted) {
          setTalentError(errorMessage(cause));
        }
      } finally {
        if (mounted && firstLoad) {
          firstLoad = false;
          setTalentLoading(false);
        }
      }
    }

    void loadTalents();
    return () => {
      mounted = false;
      controller.abort();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let mounted = true;
    let firstLoad = true;

    async function loadEngineStatus() {
      try {
        const result = await api.getLiveEngineStatus(controller.signal);
        if (!mounted) return;
        setEngineStatus(result);
        setEngineError("");
      } catch (cause: unknown) {
        if (mounted && !controller.signal.aborted) {
          setEngineError(errorMessage(cause));
        }
      } finally {
        if (mounted && firstLoad) {
          firstLoad = false;
          setEngineLoading(false);
        }
      }
    }

    void loadEngineStatus();
    const interval = window.setInterval(() => {
      void loadEngineStatus();
    }, 6000);
    return () => {
      mounted = false;
      controller.abort();
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let mounted = true;
    let firstLoad = true;

    async function loadInsights() {
      const [statsResult, handoffResult] = await Promise.allSettled([
        api.getDanmakuStats(controller.signal),
        api.listHandoffs(controller.signal),
      ]);
      if (!mounted) return;

      if (statsResult.status === "fulfilled") {
        setDanmakuStats(statsResult.value.stats);
        setStatsError("");
      } else if (!controller.signal.aborted) {
        setStatsError(errorMessage(statsResult.reason));
      }
      if (handoffResult.status === "fulfilled") {
        setHandoffs(handoffResult.value.items);
        setHandoffError("");
      } else if (!controller.signal.aborted) {
        setHandoffError(errorMessage(handoffResult.reason));
      }
      if (firstLoad) {
        firstLoad = false;
        setInsightsLoading(false);
      }
    }

    void loadInsights();
    const interval = window.setInterval(() => {
      void loadInsights();
    }, 6000);
    return () => {
      mounted = false;
      controller.abort();
      window.clearInterval(interval);
    };
  }, []);

  async function selectProduct(product: Product) {
    setProductBusyId(product.id);
    setProductError("");
    setProductFeedback("");
    try {
      const result = await api.selectProduct(product.id);
      onProductSelected(result);
      setProductFeedback(`服务端已确认「${product.name}」的主讲切换。`);
    } catch (cause: unknown) {
      setProductError(errorMessage(cause));
    } finally {
      setProductBusyId(null);
    }
  }

  async function performTalent(talent: TalentClip) {
    setTalentBusyId(talent.id);
    setTalentError("");
    setTalentFeedback("");
    try {
      await api.performTalent(talent.id);
      setTalentFeedback(`服务端已接受「${talent.name}」的演播请求。`);
    } catch (cause: unknown) {
      setTalentError(errorMessage(cause));
    } finally {
      setTalentBusyId(null);
    }
  }

  async function runStageAction(action: StageAction) {
    setStageBusy(action);
    setStageError("");
    setStageFeedback("");
    try {
      if (action === "copy") {
        await onCopyStage();
        setStageFeedback("舞台链接已复制。");
      } else {
        await onOpenStage();
        setStageFeedback("已打开舞台窗口。");
      }
    } catch (cause: unknown) {
      setStageError(errorMessage(cause));
    } finally {
      setStageBusy(null);
    }
  }

  return (
    <div className="pc-cockpit">
      <style>{COCKPIT_STYLES}</style>
      <header className="pc-cockpit-head">
        <div>
          <p className="pc-cockpit-eyebrow">V17 LIVE COCKPIT</p>
          <h1 className="pc-cockpit-title">直播驾驶舱</h1>
        </div>
        <div className="pc-cockpit-session">
          <span className={`pc-cockpit-status ${sessionActive ? "pc-cockpit-status-live" : "pc-cockpit-status-muted"}`}>
            {sessionActive ? "直播进行中" : "会话未启动"}
          </span>
          <span>{statusLabel}</span>
        </div>
      </header>

      <section className="pc-cockpit-top">
        <article className="pc-panel pc-cockpit-card">
          <div className="pc-cockpit-card-head">
            <h2 className="pc-cockpit-card-title">素材库</h2>
            <span className="pc-cockpit-muted">{materialTab === "products" ? `${sortedProducts.length} 件商品` : `${talents.length} 个才艺`}</span>
          </div>
          <div className="pc-cockpit-tabs" role="tablist" aria-label="素材类型">
            <button
              type="button"
              className={`pc-cockpit-tab ${materialTab === "products" ? "pc-cockpit-tab-active" : ""}`}
              aria-selected={materialTab === "products"}
              role="tab"
              onClick={() => setMaterialTab("products")}
            >商品</button>
            <button
              type="button"
              className={`pc-cockpit-tab ${materialTab === "talents" ? "pc-cockpit-tab-active" : ""}`}
              aria-selected={materialTab === "talents"}
              role="tab"
              onClick={() => setMaterialTab("talents")}
            >才艺</button>
          </div>

          {materialTab === "products" ? (
            <>
              {sortedProducts.length === 0 ? (
                <p className="pc-cockpit-empty">暂无商品数据。</p>
              ) : (
                <div className="pc-cockpit-product-list">
                  {sortedProducts.map((product) => {
                    const active = product.id === activeProductId;
                    const busy = productBusyId === product.id;
                    return (
                      <div key={product.id} className={`pc-cockpit-product ${active ? "pc-cockpit-product-active" : ""}`}>
                        <div className="pc-cockpit-product-image">
                          {product.image_url ? (
                            <img src={mediaUrl(product.image_url)} alt={product.name} loading="lazy" />
                          ) : (
                            <div className="pc-cockpit-product-placeholder">无图片</div>
                          )}
                        </div>
                        <div className="pc-cockpit-product-body">
                          <div className="pc-cockpit-product-top">
                            <span className="pc-cockpit-product-name" title={product.name}>{product.name}</span>
                            {active && <span className="pc-cockpit-status pc-cockpit-status-live">当前</span>}
                          </div>
                          <div className="pc-cockpit-product-price">{formatPrice(product.price)}</div>
                          <div className="pc-cockpit-product-meta">第 {product.slot_index + 1} 位 · {product.selling_points.length} 个卖点</div>
                        </div>
                        <button
                          type="button"
                          className="pc-cockpit-product-action"
                          disabled={active || productBusyId !== null}
                          aria-busy={busy}
                          onClick={() => void selectProduct(product)}
                        >{busy ? "切换中…" : active ? "当前主讲" : "设为主讲"}</button>
                      </div>
                    );
                  })}
                </div>
              )}
              {productError && <p className="pc-cockpit-error" role="alert">{productError}</p>}
              {productFeedback && <p className="pc-cockpit-feedback">{productFeedback}</p>}
            </>
          ) : (
            <>
              {talentLoading ? (
                <p className="pc-cockpit-loading">正在加载才艺素材…</p>
              ) : talentError ? (
                <p className="pc-cockpit-error" role="alert">{talentError}</p>
              ) : talents.length === 0 ? (
                <p className="pc-cockpit-empty">暂无才艺素材。</p>
              ) : (
                <div className="pc-cockpit-talent-list">
                  {talents.map((talent) => {
                    const busy = talentBusyId === talent.id;
                    return (
                      <div key={talent.id} className="pc-cockpit-talent">
                        <div className="pc-cockpit-talent-icon" aria-hidden="true">♪</div>
                        <div className="pc-cockpit-talent-body">
                          <div className="pc-cockpit-talent-top">
                            <span className="pc-cockpit-talent-name" title={talent.name}>{talent.name}</span>
                            <span className="pc-cockpit-status pc-cockpit-status-muted">{talent.enabled ? "启用" : "停用"}</span>
                          </div>
                          <div className="pc-cockpit-talent-meta">{talent.category} · {talent.duration_sec === null ? "时长未知" : `${talent.duration_sec}s`}</div>
                        </div>
                        <button
                          type="button"
                          className="pc-cockpit-talent-action"
                          disabled={!talent.enabled || talentBusyId !== null}
                          aria-busy={busy}
                          onClick={() => void performTalent(talent)}
                        >{busy ? "演播中…" : "登台演播"}</button>
                      </div>
                    );
                  })}
                </div>
              )}
              {talentError && !talentLoading && talents.length > 0 && <p className="pc-cockpit-error" role="alert">{talentError}</p>}
              {talentFeedback && <p className="pc-cockpit-feedback">{talentFeedback}</p>}
            </>
          )}
          <button type="button" className="pc-cockpit-full-button" onClick={() => onNavigate(materialTab)}>
            打开{materialTab === "products" ? "商品" : "才艺"}管理
          </button>
        </article>

        <article className="pc-panel pc-cockpit-card">
          <div className="pc-cockpit-card-head">
            <h2 className="pc-cockpit-card-title">节目画面</h2>
            <span className={`pc-cockpit-status ${previewVisible ? "pc-cockpit-status-live" : "pc-cockpit-status-muted"}`}>
              {previewVisible ? "预览显示" : "预览隐藏"}
            </span>
          </div>
          <div className="pc-cockpit-preview-wrap">
            <div className={`pc-cockpit-preview ${stageLayout === "portrait" ? "pc-cockpit-preview-portrait" : ""}`}>
              <iframe
                ref={previewIframeRef}
                src={previewSrc}
                className={`pc-cockpit-frame ${previewVisible ? "" : "pc-cockpit-frame-hidden"}`}
                title="PersonaCast 节目画面"
                aria-hidden={!previewVisible}
                allow="autoplay"
              />
              {!previewVisible && <div className="pc-cockpit-preview-placeholder">节目画面已隐藏</div>}
            </div>
          </div>
          <div className="pc-cockpit-layout-controls">
            <span className="pc-cockpit-control-label">画面比例</span>
            <button
              type="button"
              className={`pc-cockpit-control-button ${stageLayout === "landscape" ? "pc-cockpit-control-active" : ""}`}
              aria-pressed={stageLayout === "landscape"}
              onClick={() => onStageLayoutChange("landscape")}
            >横屏 16:9</button>
            <button
              type="button"
              className={`pc-cockpit-control-button ${stageLayout === "portrait" ? "pc-cockpit-control-active" : ""}`}
              aria-pressed={stageLayout === "portrait"}
              onClick={() => onStageLayoutChange("portrait")}
            >竖屏 9:16</button>
          </div>
          <div className="pc-cockpit-preview-controls">
            <button
              type="button"
              className="pc-cockpit-control-button"
              aria-pressed={previewVisible}
              onClick={() => onPreviewVisibleChange(!previewVisible)}
            >{previewVisible ? "隐藏预览" : "显示预览"}</button>
            <button
              type="button"
              className="pc-cockpit-control-button"
              aria-pressed={previewMuted}
              onClick={() => onPreviewMutedChange(!previewMuted)}
            >{previewMuted ? "已静音" : "声音开启"}</button>
            <button
              type="button"
              className="pc-cockpit-control-button"
              disabled={stageBusy !== null}
              aria-busy={stageBusy === "copy"}
              onClick={() => void runStageAction("copy")}
            >{stageBusy === "copy" ? "复制中…" : "复制舞台链接"}</button>
            <button
              type="button"
              className="pc-cockpit-control-button"
              disabled={stageBusy !== null}
              aria-busy={stageBusy === "open"}
              onClick={() => void runStageAction("open")}
            >{stageBusy === "open" ? "打开中…" : "打开舞台"}</button>
          </div>
          {stageError && <p className="pc-cockpit-error" role="alert">{stageError}</p>}
          {stageFeedback && <p className="pc-cockpit-feedback">{stageFeedback}</p>}
        </article>

        <article className="pc-panel pc-cockpit-card">
          <div className="pc-cockpit-card-head">
            <h2 className="pc-cockpit-card-title">数字人形象</h2>
            <span className={`pc-cockpit-status ${currentEngineTone}`}>{currentEngineLabel}</span>
          </div>
          <div className="pc-cockpit-avatar-summary">
            <div className="pc-cockpit-avatar-visual">{avatar ? avatar.avatar_type.toUpperCase() : "未配置"}</div>
            <div className="pc-cockpit-avatar-details">
              <div className="pc-cockpit-avatar-detail"><span>形象类型</span><strong title={avatarType}>{avatarType}</strong></div>
              <div className="pc-cockpit-avatar-detail"><span>驱动</span><strong title={avatarDriver}>{avatarDriver}</strong></div>
              <div className="pc-cockpit-avatar-detail"><span>资源</span><strong title={avatar?.asset_id ?? "未绑定"}>{avatar?.asset_id ?? "未绑定"}</strong></div>
            </div>
          </div>
          <div className="pc-cockpit-avatar-status">
            {engineError ? (
              <p className="pc-cockpit-error" role="alert">{engineError}</p>
            ) : engineLoading ? (
              <p className="pc-cockpit-loading">正在读取本地引擎状态…</p>
            ) : engineStatus ? (
              <>
                <p className="pc-cockpit-muted">{engineStatus.speaking ? "当前正在输出语音。" : engineStatus.enabled ? "本地引擎已启用。" : "本地引擎未启用。"}</p>
                <p className="pc-cockpit-help">会话 {engineStatus.active_sessionid === null ? "未连接" : `#${engineStatus.active_sessionid}`} · 音频动作 {engineStatus.current_audiotype}</p>
              </>
            ) : (
              <p className="pc-cockpit-empty">暂无引擎状态。</p>
            )}
          </div>
          <button type="button" className="pc-cockpit-full-button" onClick={() => onNavigate("avatar")}>配置数字人形象</button>
        </article>
      </section>

      <section className="pc-panel pc-cockpit-queue">
        <div className="pc-cockpit-card-head">
          <h2 className="pc-cockpit-card-title">播放队列</h2>
          <span className="pc-cockpit-muted">按 slot_index 排序 · {sortedProducts.length} 个 SKU</span>
        </div>
        {sortedProducts.length === 0 ? (
          <p className="pc-cockpit-empty">暂无可播放商品。</p>
        ) : (
          <>
            <div className="pc-cockpit-queue-list">
              {sortedProducts.map((product, index) => (
                <div key={product.id} className={`pc-cockpit-queue-item ${product.id === activeProductId ? "pc-cockpit-queue-item-active" : ""}`}>
                  <span className="pc-cockpit-queue-item-index">{index + 1}</span>
                  <div className="pc-cockpit-queue-body">
                    <div className="pc-cockpit-queue-item-top">
                      <span className="pc-cockpit-queue-item-name" title={product.name}>{product.name}</span>
                      {product.id === activeProductId && <span className="pc-cockpit-status pc-cockpit-status-live">当前</span>}
                    </div>
                    <div className="pc-cockpit-queue-meta">{formatPrice(product.price)} · {product.selling_points.length} 个卖点</div>
                  </div>
                </div>
              ))}
            </div>
            {selectedProduct ? (
              <>
                <div className="pc-cockpit-queue-main">
                  <div className="pc-cockpit-queue-selected">
                    <p className="pc-cockpit-queue-selected-label">当前 SKU</p>
                    <strong className="pc-cockpit-queue-selected-name" title={selectedProduct.name}>{selectedProduct.name}</strong>
                    <span className="pc-cockpit-queue-meta">队列第 {selectedProductIndex + 1} / {sortedProducts.length} 位</span>
                  </div>
                  <div className="pc-cockpit-progress">
                    <div className="pc-cockpit-progress-head">
                      <span>卖点进度</span>
                      <span>{sellingPointCount > 0 ? `${clampedSlotIndex + 1} / ${sellingPointCount}` : "0 / 0"}</span>
                    </div>
                    <div className="pc-cockpit-progress-track" aria-hidden="true">
                      <div className="pc-cockpit-progress-value" style={{ width: `${sellingPointProgress}%` }} />
                    </div>
                    <p className="pc-cockpit-point">{sellingPointCount > 0 ? selectedProduct.selling_points[clampedSlotIndex] : "当前商品没有卖点。"}</p>
                  </div>
                </div>
                <div className="pc-cockpit-queue-controls">
                  <button
                    type="button"
                    disabled={previousProduct === null || productBusyId !== null}
                    onClick={() => previousProduct && void selectProduct(previousProduct)}
                  >上一个商品</button>
                  <button
                    type="button"
                    disabled={nextProduct === null || productBusyId !== null}
                    onClick={() => nextProduct && void selectProduct(nextProduct)}
                  >下一个商品</button>
                </div>
              </>
            ) : (
              <p className="pc-cockpit-empty">当前没有服务端返回的主讲 SKU。</p>
            )}
            {productError && <p className="pc-cockpit-error" role="alert">{productError}</p>}
            {productFeedback && <p className="pc-cockpit-feedback">{productFeedback}</p>}
          </>
        )}
      </section>

      <section className="pc-cockpit-bottom">
        <article className="pc-panel pc-cockpit-card">
          <div className="pc-cockpit-card-head">
            <h2 className="pc-cockpit-card-title">实时弹幕</h2>
            <span className="pc-cockpit-muted">最近 5 条</span>
          </div>
          {recentEvents.length === 0 ? (
            <p className="pc-cockpit-empty">暂无弹幕事件。</p>
          ) : (
            <div className="pc-cockpit-event-list">
              {recentEvents.map((event) => (
                <div key={event.id} className="pc-cockpit-event">
                  <span className="pc-cockpit-event-type">{EVENT_TYPE_LABELS[event.event_type]}</span>
                  <div className="pc-cockpit-event-body">
                    <div className="pc-cockpit-event-top">
                      <span className="pc-cockpit-event-user" title={event.user}>{event.user}</span>
                      <span className="pc-cockpit-event-time">{formatTime(event.created_at_ms)}</span>
                    </div>
                    <p className="pc-cockpit-event-text" title={event.text}>{event.text || event.product_name || event.gift_name || "（无文本）"}</p>
                    {event.dropped && <div className="pc-cockpit-event-meta">已丢弃 · {event.drop_reason ?? "未知原因"}</div>}
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="pc-cockpit-shortcuts">
            <button type="button" className="pc-cockpit-shortcut" onClick={() => onNavigate("danmaku")}>弹幕设置</button>
            <button type="button" className="pc-cockpit-shortcut" onClick={() => onNavigate("operator")}>人工接管</button>
            <button type="button" className="pc-cockpit-shortcut" onClick={() => onNavigate("review")}>复盘报告</button>
          </div>
        </article>

        <article className="pc-panel pc-cockpit-card">
          <div className="pc-cockpit-card-head">
            <h2 className="pc-cockpit-card-title">本地计数与接管</h2>
            <span className="pc-cockpit-muted">每 6 秒刷新</span>
          </div>
          {insightsLoading ? (
            <p className="pc-cockpit-loading">正在读取本地统计…</p>
          ) : (
            <>
              {statsError ? (
                <p className="pc-cockpit-error" role="alert">{statsError}</p>
              ) : danmakuStats ? (
                <div className="pc-cockpit-stat-grid">
                  <div className="pc-cockpit-stat"><span className="pc-cockpit-stat-label">本地弹幕</span><strong className="pc-cockpit-stat-value">{danmakuStats.total_danmaku}</strong></div>
                  <div className="pc-cockpit-stat"><span className="pc-cockpit-stat-label">已欢迎</span><strong className="pc-cockpit-stat-value">{danmakuStats.welcomed_count}</strong></div>
                  <div className="pc-cockpit-stat"><span className="pc-cockpit-stat-label">本地规则命中</span><strong className="pc-cockpit-stat-value">{danmakuStats.local_rule_hits}</strong></div>
                  <div className="pc-cockpit-stat"><span className="pc-cockpit-stat-label">AI 回复</span><strong className="pc-cockpit-stat-value">{danmakuStats.ai_reply_count}</strong></div>
                </div>
              ) : (
                <p className="pc-cockpit-empty">暂无本地统计。</p>
              )}
              <div className="pc-cockpit-subheading">
                <span>待处理接管</span>
                <span>{handoffs.length} 条</span>
              </div>
              {handoffError ? (
                <p className="pc-cockpit-error" role="alert">{handoffError}</p>
              ) : handoffs.length === 0 ? (
                <p className="pc-cockpit-empty">暂无待接管事项。</p>
              ) : (
                <div className="pc-cockpit-handoff-list">
                  {handoffs.slice(0, 3).map((handoff) => (
                    <div key={handoff.id} className="pc-cockpit-handoff">
                      <div className="pc-cockpit-handoff-body">
                        <div className="pc-cockpit-handoff-top">
                          <span className="pc-cockpit-handoff-user" title={handoff.user}>{handoff.user}</span>
                          <span className="pc-cockpit-handoff-time">{formatTime(handoff.created_at_ms)}</span>
                        </div>
                        <p className="pc-cockpit-handoff-text" title={handoff.text}>{handoff.text}</p>
                      </div>
                      <span className="pc-cockpit-handoff-reason">{handoff.reason}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
          <div className="pc-cockpit-shortcuts">
            <button type="button" className="pc-cockpit-shortcut" onClick={() => onNavigate("avatar")}>数字人</button>
            <button type="button" className="pc-cockpit-shortcut" onClick={() => onNavigate("products")}>商品</button>
            <button type="button" className="pc-cockpit-shortcut" onClick={() => onNavigate("talents")}>才艺</button>
            <button type="button" className="pc-cockpit-shortcut" onClick={() => onNavigate("operator")}>接管台</button>
          </div>
        </article>
      </section>
    </div>
  );
}
