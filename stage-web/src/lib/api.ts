import type {
  ApiErrorCode,
  AlertsClearedData,
  AssetUploadData,
  AssetUploadRequest,
  BroadcastAppsData,
  BroadcastObsConnectData,
  BroadcastObsConnectRequest,
  BroadcastPrepareData,
  BroadcastPrepareRequest,
  ComplianceAuditData,
  ConfigModelsData,
  ConfigModelsRequest,
  ConfigPatch,
  ConfigResponseData,
  ConfigTestData,
  ConfigTestRequest,
  ConfigTTSProbeData,
  ConfigTTSProbeRequest,
  CreateProductRequest,
  CreateStoryRequest,
  DanmakuConnectData,
  DanmakuConnectRequest,
  DanmakuBridgeScriptData,
  DanmakuDisconnectData,
  DanmakuDisconnectRequest,
  DanmakuInjectData,
  DanmakuInjectRequest,
  DanmakuStatsResponseData,
  DanmakuWebhookData,
  DanmakuWebhookEventInput,
  DanmakuPlatform,
  DanmakuPlatformsData,
  DeletedProductData,
  DeletedItemData,
  DeletedStoryData,
  DeletedTalentData,
  HardwareProfile,
  HardwareResponseData,
  HandoffListData,
  HealthData,
  KnowledgeCreateRequest,
  KnowledgeDeleteData,
  KnowledgeEntryData,
  KnowledgeListData,
  KnowledgeSeedData,
  KnowledgeUpdateRequest,
  LiveEngineOfferData,
  LiveEngineOfferRequest,
  LiveEngineProbeData,
  LiveEngineProbeRequest,
  Mode,
  MonitorStatusData,
  OperatorInterruptData,
  OperatorInterruptRequest,
  OperatorTakeoverData,
  OperatorTakeoverRequest,
  ProductData,
  ProductSelectData,
  ReviewListData,
  ReviewMarkdownData,
  ReviewReportData,
  PlatformLayout,
  ProductsData,
  StageClipData,
  StageClipPreviewRequest,
  ScreenCaptureConfigData,
  ScreenCaptureConfigUpdateRequest,
  SessionChatData,
  SessionChatRequest,
  SessionHistoryClearData,
  SessionHistoryData,
  SessionStartData,
  SessionStartRequest,
  SessionStopData,
  StageLayout,
  StoriesData,
  StoryData,
  StoryInput,
  StoryVoteData,
  StoryVoteRequest,
  TalentCreateRequest,
  TalentData,
  TalentPerformData,
  TalentUpdateRequest,
  TalentsData,
  TemplateSeedData,
  UpdateAvatarData,
  UpdateAvatarRequest,
  UpdateModeData,
  UpdateModeRequest,
  UpdateProductRequest,
  ViewerDeleteData,
  ViewersData,
} from "@/types/contract";
import type {
  LiveEngineActionData,
  LiveEngineActionRequest,
  LiveEngineStatusData,
} from "../types/contract";

type TransportErrorCode = "NETWORK_ERROR" | "INVALID_RESPONSE";

export const CONTRACT_MAJOR = 2;

export class ApiRequestError extends Error {
  readonly code: ApiErrorCode | TransportErrorCode;
  readonly status: number | null;

  constructor(
    message: string,
    code: ApiErrorCode | TransportErrorCode,
    status: number | null,
  ) {
    super(message);
    this.name = "ApiRequestError";
    this.code = code;
    this.status = status;
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  formData?: FormData;
  signal?: AbortSignal;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function request<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  let body: BodyInit | undefined;

  if (options.formData !== undefined) {
    body = options.formData;
  } else if (options.body !== undefined) {
    headers["Content-Type"] = "application/json; charset=utf-8";
    body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? "GET",
      headers,
      body,
      credentials: "same-origin",
      signal: options.signal,
    });
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : "网络请求失败";
    throw new ApiRequestError(detail, "NETWORK_ERROR", null);
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    throw new ApiRequestError(
      "Sidecar 返回了无法解析的响应",
      "INVALID_RESPONSE",
      response.status,
    );
  }

  if (isRecord(parsed) && parsed.ok === false && isRecord(parsed.error) &&
    typeof parsed.error.code === "string" && typeof parsed.error.message === "string") {
    throw new ApiRequestError(
      parsed.error.message,
      parsed.error.code as ApiErrorCode,
      response.status,
    );
  }

  if (!response.ok || !isRecord(parsed) || parsed.ok !== true || !isRecord(parsed.data)) {
    throw new ApiRequestError(
      `Sidecar 响应不符合统一信封（HTTP ${response.status}）`,
      "INVALID_RESPONSE",
      response.status,
    );
  }

  return parsed.data as T;
}

export interface PersonaCastApi {
  getHealth(): Promise<HealthData>;
  getBroadcastApps(): Promise<BroadcastAppsData>;
  prepareBroadcastApp(
    payload: BroadcastPrepareRequest,
  ): Promise<BroadcastPrepareData>;
  connectBroadcastObs(
    payload: BroadcastObsConnectRequest,
  ): Promise<BroadcastObsConnectData>;
  getHardware(refresh?: boolean): Promise<HardwareProfile>;
  getConfig(signal?: AbortSignal): Promise<ConfigResponseData>;
  updateConfig(patch: ConfigPatch): Promise<ConfigResponseData>;
  testConfig(payload: ConfigTestRequest): Promise<ConfigTestData>;
  probeTtsConfig(
    payload?: ConfigTTSProbeRequest,
  ): Promise<ConfigTTSProbeData>;
  fetchConfigModels(payload?: ConfigModelsRequest): Promise<ConfigModelsData>;
  getComplianceAudit(): Promise<ComplianceAuditData>;
  getMonitorStatus(): Promise<MonitorStatusData>;
  clearMonitorAlerts(): Promise<AlertsClearedData>;
  listHandoffs(signal?: AbortSignal): Promise<HandoffListData>;
  dismissHandoff(id: string): Promise<DeletedItemData>;
  listReviews(): Promise<ReviewListData>;
  generateReviewReport(): Promise<ReviewReportData>;
  exportReviewMarkdown(id: string): Promise<ReviewMarkdownData>;
  deleteReview(id: string): Promise<DeletedItemData>;
  seedTemplates(kind: "ecommerce" | "story" | "all"): Promise<TemplateSeedData>;
  getViewers(): Promise<ViewersData>;
  deleteViewer(user: string): Promise<ViewerDeleteData>;
  startSession(request?: SessionStartRequest): Promise<SessionStartData>;
  stopSession(): Promise<SessionStopData>;
  updateMode(request: UpdateModeRequest): Promise<UpdateModeData>;
  chatSession(request: SessionChatRequest): Promise<SessionChatData>;
  getSessionHistory(mode?: Mode): Promise<SessionHistoryData>;
  clearSessionHistory(options?: { mode?: Mode; all?: boolean }): Promise<SessionHistoryClearData>;
  updateAvatar(request: UpdateAvatarRequest): Promise<UpdateAvatarData>;
  getProducts(signal?: AbortSignal): Promise<ProductsData>;
  selectProduct(productId: string): Promise<ProductSelectData>;
  createProduct(request: CreateProductRequest): Promise<ProductData>;
  updateProduct(
    productId: string,
    request: UpdateProductRequest,
  ): Promise<ProductData>;
  deleteProduct(productId: string): Promise<DeletedProductData>;
  listTalents(signal?: AbortSignal): Promise<TalentsData>;
  createTalent(payload: TalentCreateRequest): Promise<TalentData>;
  updateTalent(id: string, payload: TalentUpdateRequest): Promise<TalentData>;
  deleteTalent(id: string): Promise<DeletedTalentData>;
  performTalent(id: string): Promise<TalentPerformData>;
  previewStageClip(payload: StageClipPreviewRequest): Promise<StageClipData>;
  stopStageClip(): Promise<StageClipData>;
  getStories(): Promise<StoriesData>;
  createStory(request: CreateStoryRequest): Promise<StoryData>;
  updateStory(storyId: string, request: StoryInput): Promise<StoryData>;
  deleteStory(storyId: string): Promise<DeletedStoryData>;
  voteStory(request: StoryVoteRequest): Promise<StoryVoteData>;
  listKnowledge(): Promise<KnowledgeListData>;
  createKnowledge(request: KnowledgeCreateRequest): Promise<KnowledgeEntryData>;
  updateKnowledge(
    entryId: string,
    request: KnowledgeUpdateRequest,
  ): Promise<KnowledgeEntryData>;
  deleteKnowledge(entryId: string): Promise<KnowledgeDeleteData>;
  seedKnowledge(): Promise<KnowledgeSeedData>;
  injectDanmaku(request: DanmakuInjectRequest): Promise<DanmakuInjectData>;
  sendDanmakuWebhook(
    platform: DanmakuPlatform,
    events: DanmakuWebhookEventInput[],
  ): Promise<DanmakuWebhookData>;
  operatorTakeover(
    request: OperatorTakeoverRequest,
  ): Promise<OperatorTakeoverData>;
  operatorInterrupt(
    request: OperatorInterruptRequest,
  ): Promise<OperatorInterruptData>;
  connectDanmaku(
    request: DanmakuConnectRequest,
  ): Promise<DanmakuConnectData>;
  getDanmakuPlatforms(): Promise<DanmakuPlatformsData>;
  getDanmakuBridgeScript(
    platform: DanmakuPlatform,
  ): Promise<DanmakuBridgeScriptData>;
  disconnectDanmaku(
    request: DanmakuDisconnectRequest,
  ): Promise<DanmakuDisconnectData>;
  probeLiveEngine(payload?: LiveEngineProbeRequest): Promise<LiveEngineProbeData>;
  offerLiveEngine(payload: LiveEngineOfferRequest): Promise<LiveEngineOfferData>;
  getLiveEngineStatus(signal?: AbortSignal): Promise<LiveEngineStatusData>;
  triggerLiveEngineAction(payload: LiveEngineActionRequest): Promise<LiveEngineActionData>;
  interruptLiveEngine(): Promise<Record<string, unknown>>;
  getDanmakuStats(signal?: AbortSignal): Promise<DanmakuStatsResponseData>;
  resetDanmakuStats(): Promise<DanmakuStatsResponseData>;
  updateScreenCaptureConfig(
    request: ScreenCaptureConfigUpdateRequest,
  ): Promise<ScreenCaptureConfigData>;
  uploadAsset(request: AssetUploadRequest): Promise<AssetUploadData>;
  stageUrl(options?: StageUrlOptions): string;
}

const PRODUCTION_SIDECAR_HOST = "127.0.0.1:8765";

function apiBase(): string {
  return window.location.origin;
}

export function obsSceneDownloadUrl(layout: StageLayout): string {
  return `${apiBase()}/api/system/broadcast-apps/obs-scene?layout=${layout}`;
}

function devSidecarPath(value: string): string {
  if (!import.meta.env.DEV || value === "") {
    return value;
  }

  try {
    const url = new URL(value, window.location.origin);
    if (url.host !== PRODUCTION_SIDECAR_HOST) {
      return value;
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return value;
  }
}

export function mediaUrl(url: string): string {
  const mapped = devSidecarPath(url);
  if (
    mapped === "" ||
    mapped.startsWith("/") ||
    /^(?:https?:|data:|blob:)/i.test(mapped)
  ) {
    return mapped;
  }
  return `/${mapped}`;
}

export interface StageUrlOptions {
  transparent?: boolean;
  preview?: boolean;
  ws?: string;
  layout?: PlatformLayout;
  aiBadge?: boolean;
}

export function stageUrl(options: StageUrlOptions = {}): string {
  const path = import.meta.env.DEV ? "/stage.html" : "/stage";
  const transparent = options.transparent ?? !options.preview;
  const params = new URLSearchParams();

  if (transparent) {
    params.set("transparent", "1");
  }
  if (options.preview) {
    params.set("preview", "1");
  }
  if (options.layout === "portrait") {
    params.set("layout", "portrait");
  }
  if (options.aiBadge !== undefined) {
    params.set("ai_badge", options.aiBadge ? "1" : "0");
  }

  const pageWs = new URLSearchParams(window.location.search).get("ws");
  const wsOverride = options.ws ?? pageWs;
  if (wsOverride !== null && wsOverride !== "") {
    params.set("ws", wsOverride);
  }

  const query = params.toString();
  const suffix = query === "" ? "" : `?${query}`;
  return new URL(`${path}${suffix}`, window.location.origin).toString();
}

export const api: PersonaCastApi = {
  getHealth(): Promise<HealthData> {
    return request<HealthData>("/api/health");
  },

  getBroadcastApps(): Promise<BroadcastAppsData> {
    return request<BroadcastAppsData>("/api/system/broadcast-apps");
  },

  prepareBroadcastApp(
    payload: BroadcastPrepareRequest,
  ): Promise<BroadcastPrepareData> {
    return request<BroadcastPrepareData>("/api/system/broadcast-apps/prepare", {
      method: "POST",
      body: payload,
    });
  },

  connectBroadcastObs(
    payload: BroadcastObsConnectRequest,
  ): Promise<BroadcastObsConnectData> {
    return request<BroadcastObsConnectData>(
      "/api/system/broadcast-apps/obs/connect",
      { method: "POST", body: payload },
    );
  },

  getHardware(refresh = false): Promise<HardwareProfile> {
    const suffix = refresh ? "?refresh=1" : "";
    return request<HardwareResponseData>(
      `/api/system/hardware${suffix}`,
    ).then(({ hardware }) => hardware);
  },

  getConfig(signal?: AbortSignal): Promise<ConfigResponseData> {
    return request<ConfigResponseData>("/api/config", { signal });
  },

  updateConfig(patch: ConfigPatch): Promise<ConfigResponseData> {
    return request<ConfigResponseData>("/api/config", {
      method: "PUT",
      body: patch,
    });
  },

  testConfig(payload: ConfigTestRequest): Promise<ConfigTestData> {
    return request<ConfigTestData>("/api/config/test", {
      method: "POST",
      body: payload,
    });
  },

  probeTtsConfig(
    payload?: ConfigTTSProbeRequest,
  ): Promise<ConfigTTSProbeData> {
    return request<ConfigTTSProbeData>("/api/config/tts/probe", {
      method: "POST",
      body: payload ?? {},
    });
  },

  fetchConfigModels(
    payload: ConfigModelsRequest = {},
  ): Promise<ConfigModelsData> {
    return request<ConfigModelsData>("/api/config/models", {
      method: "POST",
      body: payload,
    });
  },

  getComplianceAudit(): Promise<ComplianceAuditData> {
    return request<ComplianceAuditData>("/api/compliance/audit");
  },

  getMonitorStatus(): Promise<MonitorStatusData> {
    return request<MonitorStatusData>("/api/monitor/status");
  },

  clearMonitorAlerts(): Promise<AlertsClearedData> {
    return request<AlertsClearedData>("/api/monitor/alerts/clear", {
      method: "POST",
      body: {},
    });
  },

  listHandoffs(signal?: AbortSignal): Promise<HandoffListData> {
    return request<HandoffListData>("/api/handoffs", { signal });
  },

  dismissHandoff(id: string): Promise<DeletedItemData> {
    return request<DeletedItemData>(`/api/handoffs/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },

  listReviews(): Promise<ReviewListData> {
    return request<ReviewListData>("/api/reviews");
  },

  generateReviewReport(): Promise<ReviewReportData> {
    return request<ReviewReportData>("/api/reviews/generate", {
      method: "POST",
      body: {},
    });
  },

  exportReviewMarkdown(id: string): Promise<ReviewMarkdownData> {
    return request<ReviewMarkdownData>(`/api/reviews/${encodeURIComponent(id)}/markdown`);
  },

  deleteReview(id: string): Promise<DeletedItemData> {
    return request<DeletedItemData>(`/api/reviews/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },

  seedTemplates(kind: "ecommerce" | "story" | "all"): Promise<TemplateSeedData> {
    return request<TemplateSeedData>("/api/templates/seed", {
      method: "POST",
      body: { kind },
    });
  },

  getViewers(): Promise<ViewersData> {
    return request<ViewersData>("/api/viewers");
  },

  deleteViewer(user: string): Promise<ViewerDeleteData> {
    return request<ViewerDeleteData>(`/api/viewers/${encodeURIComponent(user)}`, {
      method: "DELETE",
    });
  },

  startSession(
    sessionRequest: SessionStartRequest = {},
  ): Promise<SessionStartData> {
    return request<SessionStartData>("/api/session/start", {
      method: "POST",
      body: sessionRequest,
    });
  },

  stopSession(): Promise<SessionStopData> {
    return request<SessionStopData>("/api/session/stop", {
      method: "POST",
      body: {},
    });
  },

  chatSession(chat: SessionChatRequest): Promise<SessionChatData> {
    return request<SessionChatData>("/api/session/chat", {
      method: "POST",
      body: chat,
    });
  },

  getSessionHistory(mode?: Mode): Promise<SessionHistoryData> {
    const query = new URLSearchParams();
    if (mode !== undefined) {
      query.set("mode", mode);
    }
    const queryString = query.toString();
    const suffix = queryString === "" ? "" : `?${queryString}`;
    return request<SessionHistoryData>(`/api/session/history${suffix}`);
  },

  clearSessionHistory(options?: { mode?: Mode; all?: boolean }): Promise<SessionHistoryClearData> {
    const query = new URLSearchParams();
    if (options?.all) {
      query.set("all", "true");
    } else if (options?.mode !== undefined) {
      query.set("mode", options.mode);
    }
    const queryString = query.toString();
    const suffix = queryString === "" ? "" : `?${queryString}`;
    return request<SessionHistoryClearData>(`/api/session/history${suffix}`, {
      method: "DELETE",
    });
  },

  updateMode(modeRequest: UpdateModeRequest): Promise<UpdateModeData> {
    return request<UpdateModeData>("/api/mode", {
      method: "PUT",
      body: modeRequest,
    });
  },

  updateAvatar(avatar: UpdateAvatarRequest): Promise<UpdateAvatarData> {
    return request<UpdateAvatarData>("/api/avatar", {
      method: "PUT",
      body: avatar,
    });
  },

  getProducts(signal?: AbortSignal): Promise<ProductsData> {
    return request<ProductsData>("/api/products", { signal });
  },

  selectProduct(productId: string): Promise<ProductSelectData> {
    return request<ProductSelectData>(
      `/api/products/${encodeURIComponent(productId)}/select`,
      { method: "POST" },
    );
  },

  createProduct(product: CreateProductRequest): Promise<ProductData> {
    return request<ProductData>("/api/products", {
      method: "POST",
      body: product,
    });
  },

  updateProduct(
    productId: string,
    product: UpdateProductRequest,
  ): Promise<ProductData> {
    return request<ProductData>(
      `/api/products/${encodeURIComponent(productId)}`,
      {
        method: "PUT",
        body: product,
      },
    );
  },

  deleteProduct(productId: string): Promise<DeletedProductData> {
    return request<DeletedProductData>(
      `/api/products/${encodeURIComponent(productId)}`,
      {
        method: "DELETE",
      },
    );
  },

  listTalents(signal?: AbortSignal): Promise<TalentsData> {
    return request<TalentsData>("/api/talents", { signal });
  },

  createTalent(payload: TalentCreateRequest): Promise<TalentData> {
    return request<TalentData>("/api/talents", {
      method: "POST",
      body: payload,
    });
  },

  updateTalent(id: string, payload: TalentUpdateRequest): Promise<TalentData> {
    return request<TalentData>(`/api/talents/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: payload,
    });
  },

  deleteTalent(id: string): Promise<DeletedTalentData> {
    return request<DeletedTalentData>(`/api/talents/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },

  performTalent(id: string): Promise<TalentPerformData> {
    return request<TalentPerformData>(
      `/api/talents/${encodeURIComponent(id)}/perform`,
      {
        method: "POST",
      },
    );
  },

  previewStageClip(payload: StageClipPreviewRequest): Promise<StageClipData> {
    return request<StageClipData>("/api/talents/preview-clip", {
      method: "POST",
      body: payload,
    });
  },

  stopStageClip(): Promise<StageClipData> {
    return request<StageClipData>("/api/talents/stop", {
      method: "POST",
    });
  },

  getStories(): Promise<StoriesData> {
    return request<StoriesData>("/api/story");
  },

  createStory(story: CreateStoryRequest): Promise<StoryData> {
    return request<StoryData>("/api/story", {
      method: "POST",
      body: story,
    });
  },

  updateStory(storyId: string, story: StoryInput): Promise<StoryData> {
    return request<StoryData>(`/api/story/${encodeURIComponent(storyId)}`, {
      method: "PUT",
      body: story,
    });
  },

  deleteStory(storyId: string): Promise<DeletedStoryData> {
    return request<DeletedStoryData>(
      `/api/story/${encodeURIComponent(storyId)}`,
      {
        method: "DELETE",
      },
    );
  },

  voteStory(vote: StoryVoteRequest): Promise<StoryVoteData> {
    return request<StoryVoteData>("/api/story/vote", {
      method: "POST",
      body: vote,
    });
  },

  listKnowledge(): Promise<KnowledgeListData> {
    return request<KnowledgeListData>("/api/knowledge");
  },

  createKnowledge(
    knowledge: KnowledgeCreateRequest,
  ): Promise<KnowledgeEntryData> {
    return request<KnowledgeEntryData>("/api/knowledge", {
      method: "POST",
      body: knowledge,
    });
  },

  updateKnowledge(
    entryId: string,
    knowledge: KnowledgeUpdateRequest,
  ): Promise<KnowledgeEntryData> {
    return request<KnowledgeEntryData>(
      `/api/knowledge/${encodeURIComponent(entryId)}`,
      {
        method: "PUT",
        body: knowledge,
      },
    );
  },

  deleteKnowledge(entryId: string): Promise<KnowledgeDeleteData> {
    return request<KnowledgeDeleteData>(
      `/api/knowledge/${encodeURIComponent(entryId)}`,
      {
        method: "DELETE",
      },
    );
  },

  seedKnowledge(): Promise<KnowledgeSeedData> {
    return request<KnowledgeSeedData>("/api/knowledge/seed", {
      method: "POST",
    });
  },

  injectDanmaku(danmaku: DanmakuInjectRequest): Promise<DanmakuInjectData> {
    return request<DanmakuInjectData>("/api/danmaku/inject", {
      method: "POST",
      body: danmaku,
    });
  },

  sendDanmakuWebhook(
    platform: DanmakuPlatform,
    events: DanmakuWebhookEventInput[],
  ): Promise<DanmakuWebhookData> {
    return request<DanmakuWebhookData>(
      `/api/danmaku/webhook/${encodeURIComponent(platform)}`,
      { method: "POST", body: { events } },
    );
  },

  operatorTakeover(
    takeover: OperatorTakeoverRequest,
  ): Promise<OperatorTakeoverData> {
    return request<OperatorTakeoverData>("/api/operator/takeover", {
      method: "POST",
      body: takeover,
    });
  },

  operatorInterrupt(
    interrupt: OperatorInterruptRequest = {},
  ): Promise<OperatorInterruptData> {
    return request<OperatorInterruptData>("/api/operator/interrupt", {
      method: "POST",
      body: interrupt,
    });
  },

  connectDanmaku(
    connection: DanmakuConnectRequest,
  ): Promise<DanmakuConnectData> {
    return request<DanmakuConnectData>("/api/danmaku/connect", {
      method: "POST",
      body: connection,
    });
  },

  getDanmakuPlatforms(): Promise<DanmakuPlatformsData> {
    return request<DanmakuPlatformsData>("/api/danmaku/platforms");
  },

  getDanmakuBridgeScript(
    platform: DanmakuPlatform,
  ): Promise<DanmakuBridgeScriptData> {
    return request<DanmakuBridgeScriptData>(
      `/api/danmaku/bridge-script/${encodeURIComponent(platform)}`,
    );
  },

  disconnectDanmaku(
    connection: DanmakuDisconnectRequest,
  ): Promise<DanmakuDisconnectData> {
    const query = new URLSearchParams({
      platform: connection.platform,
    });
    if (connection.room_id !== undefined) {
      query.set("room_id", connection.room_id);
    }
    return request<DanmakuDisconnectData>(
      `/api/danmaku/connect?${query.toString()}`,
      {
        method: "DELETE",
      },
    );
  },

  probeLiveEngine(payload?: LiveEngineProbeRequest): Promise<LiveEngineProbeData> {
    return request<LiveEngineProbeData>("/api/live-engine/probe", {
      method: "POST",
      body: payload ?? {},
    });
  },

  offerLiveEngine(payload: LiveEngineOfferRequest): Promise<LiveEngineOfferData> {
    return request<LiveEngineOfferData>("/api/live-engine/offer", {
      method: "POST",
      body: payload,
    });
  },

  getLiveEngineStatus(signal?: AbortSignal): Promise<LiveEngineStatusData> {
    return request<LiveEngineStatusData>("/api/live-engine/status", { signal });
  },

  triggerLiveEngineAction(payload: LiveEngineActionRequest): Promise<LiveEngineActionData> {
    return request<LiveEngineActionData>("/api/live-engine/action", {
      method: "POST",
      body: payload,
    });
  },

  interruptLiveEngine(): Promise<Record<string, unknown>> {
    return request<Record<string, unknown>>("/api/live-engine/interrupt", {
      method: "POST",
      body: {},
    });
  },

  getDanmakuStats(signal?: AbortSignal): Promise<DanmakuStatsResponseData> {
    return request<DanmakuStatsResponseData>("/api/danmaku/stats", { signal });
  },

  resetDanmakuStats(): Promise<DanmakuStatsResponseData> {
    return request<DanmakuStatsResponseData>("/api/danmaku/stats/reset", {
      method: "POST",
      body: {},
    });
  },

  updateScreenCaptureConfig(
    config: ScreenCaptureConfigUpdateRequest,
  ): Promise<ScreenCaptureConfigData> {
    return request<ScreenCaptureConfigData>("/api/screen/capture-config", {
      method: "PUT",
      body: config,
    });
  },

  uploadAsset(upload: AssetUploadRequest): Promise<AssetUploadData> {
    const formData = new FormData();
    formData.set("file", upload.file);
    formData.set("category", upload.category);
    return request<AssetUploadData>("/api/assets/upload", {
      method: "POST",
      formData,
    });
  },

  stageUrl(options: StageUrlOptions = {}): string {
    return stageUrl(options);
  },
};
