import type {
  ApiErrorCode,
  AssetCategory,
  AssetUploadData,
  AssetUploadRequest,
  ComplianceAuditData,
  ConfigPatch,
  ConfigResponseData,
  ConfigTestData,
  CreateProductRequest,
  CreateStoryRequest,
  DanmakuConnectData,
  DanmakuConnectRequest,
  DanmakuDisconnectData,
  DanmakuDisconnectRequest,
  DanmakuPlatform,
  DanmakuInjectData,
  DanmakuInjectRequest,
  DeletedProductData,
  DeletedStoryData,
  HardwareProfile,
  HardwareResponseData,
  HealthData,
  OperatorInterruptData,
  OperatorInterruptRequest,
  OperatorTakeoverData,
  OperatorTakeoverRequest,
  ProductData,
  ProductInput,
  ProductsData,
  ScreenCaptureConfigData,
  ScreenCaptureConfigUpdateRequest,
  SessionStartData,
  SessionStartRequest,
  SessionStopData,
  StoriesData,
  StoryData,
  Story,
  StoryInput,
  StoryVoteData,
  StoryVoteRequest,
  TemplateSeedData,
  UpdateAvatarData,
  UpdateAvatarRequest,
  UpdateModeData,
  UpdateModeRequest,
  ViewerDeleteData,
  ViewersData,
} from "@/types/contract";

type TransportErrorCode = "NETWORK_ERROR" | "INVALID_RESPONSE";

export const CONTRACT_MAJOR = 1;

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
  getHardware(refresh?: boolean): Promise<HardwareProfile>;
  getConfig(): Promise<ConfigResponseData>;
  updateConfig(patch: ConfigPatch): Promise<ConfigResponseData>;
  testConfig(payload: {
    target: "llm" | "tts" | "all";
    sample_text?: string;
  }): Promise<ConfigTestData>;
  getComplianceAudit(): Promise<ComplianceAuditData>;
  seedTemplates(kind: "ecommerce" | "story" | "all"): Promise<TemplateSeedData>;
  getViewers(): Promise<ViewersData>;
  deleteViewer(user: string): Promise<ViewerDeleteData>;
  startSession(request?: SessionStartRequest): Promise<SessionStartData>;
  stopSession(): Promise<SessionStopData>;
  updateMode(request: UpdateModeRequest): Promise<UpdateModeData>;
  updateAvatar(request: UpdateAvatarRequest): Promise<UpdateAvatarData>;
  getProducts(): Promise<ProductsData>;
  createProduct(request: CreateProductRequest): Promise<ProductData>;
  updateProduct(
    productId: string,
    request: ProductInput,
  ): Promise<ProductData>;
  deleteProduct(productId: string): Promise<DeletedProductData>;
  getStories(): Promise<StoriesData>;
  createStory(request: CreateStoryRequest): Promise<StoryData>;
  createStory(story: Story): Promise<StoryData>;
  updateStory(storyId: string, request: StoryInput): Promise<StoryData>;
  updateStory(storyId: string, story: Story): Promise<StoryData>;
  deleteStory(storyId: string): Promise<DeletedStoryData>;
  voteStory(request: StoryVoteRequest): Promise<StoryVoteData>;
  castVote(request: StoryVoteRequest): Promise<StoryVoteData>;
  injectDanmaku(request: DanmakuInjectRequest): Promise<DanmakuInjectData>;
  operatorTakeover(
    request: OperatorTakeoverRequest,
  ): Promise<OperatorTakeoverData>;
  operatorInterrupt(
    request: OperatorInterruptRequest,
  ): Promise<OperatorInterruptData>;
  connectDanmaku(
    request: DanmakuConnectRequest,
  ): Promise<DanmakuConnectData>;
  disconnectDanmaku(
    request: DanmakuDisconnectRequest,
  ): Promise<DanmakuDisconnectData>;
  disconnectDanmaku(
    platform: DanmakuDisconnectRequest["platform"],
    roomId?: string,
  ): Promise<DanmakuDisconnectData>;
  updateScreenCaptureConfig(
    request: ScreenCaptureConfigUpdateRequest,
  ): Promise<ScreenCaptureConfigData>;
  uploadAsset(request: AssetUploadRequest): Promise<AssetUploadData>;
  uploadAsset(file: File, category: AssetCategory): Promise<AssetUploadData>;
  stageUrl(options?: StageUrlOptions): string;
}

const PRODUCTION_SIDECAR_HOST = "127.0.0.1:8765";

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
}

export function stageUrl(options: StageUrlOptions = {}): string {
  const isHtmlEntry = /\/(?:stage|console)\.html$/.test(window.location.pathname);
  const path = import.meta.env.DEV || isHtmlEntry ? "/stage.html" : "/stage";
  const transparent = options.transparent ?? !options.preview;
  const params = new URLSearchParams();

  if (transparent) {
    params.set("transparent", "1");
  }
  if (options.preview) {
    params.set("preview", "1");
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

function storyInput(story: Story | StoryInput): StoryInput {
  return {
    title: story.title,
    synopsis: story.synopsis,
    is_active: story.is_active,
    entry_chapter_id: story.entry_chapter_id,
    chapters: story.chapters,
  };
}

function createStoryRequest(
  story: Story | CreateStoryRequest,
): CreateStoryRequest {
  return {
    title: story.title,
    synopsis: story.synopsis,
    is_active: story.is_active ?? false,
    entry_chapter_id: story.entry_chapter_id,
    chapters: story.chapters,
  };
}

export const api: PersonaCastApi = {
  getHealth(): Promise<HealthData> {
    return request<HealthData>("/api/health");
  },

  getHardware(refresh = false): Promise<HardwareProfile> {
    const suffix = refresh ? "?refresh=1" : "";
    return request<HardwareResponseData>(
      `/api/system/hardware${suffix}`,
    ).then(({ hardware }) => hardware);
  },

  getConfig(): Promise<ConfigResponseData> {
    return request<ConfigResponseData>("/api/config");
  },

  updateConfig(patch: ConfigPatch): Promise<ConfigResponseData> {
    return request<ConfigResponseData>("/api/config", {
      method: "PUT",
      body: patch,
    });
  },

  testConfig(payload: {
    target: "llm" | "tts" | "all";
    sample_text?: string;
  }): Promise<ConfigTestData> {
    return request<ConfigTestData>("/api/config/test", {
      method: "POST",
      body: payload,
    });
  },

  getComplianceAudit(): Promise<ComplianceAuditData> {
    return request<ComplianceAuditData>("/api/compliance/audit");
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

  getProducts(): Promise<ProductsData> {
    return request<ProductsData>("/api/products");
  },

  createProduct(product: CreateProductRequest): Promise<ProductData> {
    return request<ProductData>("/api/products", {
      method: "POST",
      body: product,
    });
  },

  updateProduct(
    productId: string,
    product: ProductInput,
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

  getStories(): Promise<StoriesData> {
    return request<StoriesData>("/api/story");
  },

  createStory(
    story: CreateStoryRequest | Story,
  ): Promise<StoryData> {
    return request<StoryData>("/api/story", {
      method: "POST",
      body: createStoryRequest(story),
    });
  },

  updateStory(
    storyId: string,
    story: StoryInput | Story,
  ): Promise<StoryData> {
    return request<StoryData>(`/api/story/${encodeURIComponent(storyId)}`, {
      method: "PUT",
      body: storyInput(story),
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

  castVote(vote: StoryVoteRequest): Promise<StoryVoteData> {
    return api.voteStory(vote);
  },

  injectDanmaku(danmaku: DanmakuInjectRequest): Promise<DanmakuInjectData> {
    return request<DanmakuInjectData>("/api/danmaku/inject", {
      method: "POST",
      body: danmaku,
    });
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

  disconnectDanmaku(
    connectionOrPlatform: DanmakuDisconnectRequest | DanmakuPlatform,
    roomId?: string,
  ): Promise<DanmakuDisconnectData> {
    const connection =
      typeof connectionOrPlatform === "string"
        ? { platform: connectionOrPlatform, room_id: roomId }
        : connectionOrPlatform;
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

  updateScreenCaptureConfig(
    config: ScreenCaptureConfigUpdateRequest,
  ): Promise<ScreenCaptureConfigData> {
    return request<ScreenCaptureConfigData>("/api/screen/capture-config", {
      method: "PUT",
      body: config,
    });
  },

  uploadAsset(
    upload: AssetUploadRequest | File,
    category?: AssetCategory,
  ): Promise<AssetUploadData> {
    let payload: AssetUploadRequest;
    if (upload instanceof File) {
      if (category === undefined) {
        throw new Error("上传资产时必须提供 category");
      }
      payload = { file: upload, category };
    } else {
      payload = upload;
    }
    const formData = new FormData();
    formData.set("file", payload.file);
    formData.set("category", payload.category);
    return request<AssetUploadData>("/api/assets/upload", {
      method: "POST",
      formData,
    });
  },

  stageUrl(options: StageUrlOptions = {}): string {
    return stageUrl(options);
  },
};
