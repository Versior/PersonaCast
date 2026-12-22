export const MODES = [
  "ECOMMERCE",
  "GAMING",
  "STORY",
  "VOICE_CHAT",
] as const;

export type Mode = (typeof MODES)[number];

export const BROADCAST_APP_IDS = [
  "douyin_companion",
  "obs_studio",
  "kuaishou_companion",
  "wechat_channels",
  "taobao_live",
  "bilibili_livehime",
] as const;

export type BroadcastAppId = (typeof BROADCAST_APP_IDS)[number];
export type StageLayout = "landscape" | "portrait";

export const EMOTIONS = [
  "neutral",
  "happy",
  "excited",
  "surprised",
  "sad",
  "angry",
  "thinking",
  "whisper",
] as const;

export type Emotion = (typeof EMOTIONS)[number];

export const MOTIONS = [
  "idle",
  "talk",
  "wave",
  "point_card",
  "nod",
  "cheer",
  "shocked",
  "listen",
] as const;

export type Motion = (typeof MOTIONS)[number];

export const UIS = [
  "none",
  "highlight_price",
  "show_coupon",
  "flash_alert",
  "vote_start",
  "vote_end",
] as const;

export type UI = (typeof UIS)[number];

export type Viseme = "sil" | "aa" | "ee" | "ih" | "oh" | "ou";

export const AVATAR_TYPES = ["vrm", "live2d", "real_human"] as const;

export type AvatarType = (typeof AVATAR_TYPES)[number];

export const REAL_DRIVERS = [
  "realtime-video-canvas",
  "musetalk-mlx",
  "onnx-coreml",
  "musetalk-cuda",
  "ditto-cuda",
  "onnx-directml",
] as const;

export type RealDriver = (typeof REAL_DRIVERS)[number];

export interface VideoStates {
  idle: string | null;
  talk: string | null;
  wave: string | null;
  point_card: string | null;
  nod: string | null;
  cheer: string | null;
  shocked: string | null;
  listen: string | null;
}

export interface AvatarState {
  avatar_type: AvatarType;
  asset_id: string | null;
  model_url: string | null;
  real_driver: RealDriver | null;
  video_states: VideoStates;
  scale: number;
  offset_x: number;
  offset_y: number;
}

export type HardwarePlatform = "macos" | "windows" | "linux" | "unknown";
export type HardwareArch = "arm64" | "x64" | "other";
export type GpuVendor = "apple" | "nvidia" | "amd" | "intel" | "none";
export type Accelerator =
  | "metal"
  | "mlx"
  | "coreml"
  | "cuda"
  | "directml"
  | "webgl2";

export interface ModelsDetected {
  "musetalk-mlx": boolean;
  "onnx-coreml": boolean;
  "musetalk-cuda": boolean;
  "ditto-cuda": boolean;
  "onnx-directml": boolean;
}

export interface HardwareProfile {
  platform: HardwarePlatform;
  arch: HardwareArch;
  cpu_cores: number;
  ram_gb: number;
  gpu_vendor: GpuVendor;
  gpu_name: string;
  vram_gb: number;
  accelerators: Accelerator[];
  recommended_driver: RealDriver;
  available_drivers: RealDriver[];
  models_detected: ModelsDetected;
}

export interface HardwareTelemetry {
  cpu_percent: number;
  ram_percent: number;
  gpu_util_percent?: number;
  vram_used_mb?: number;
  active_real_driver: RealDriver;
  tts_latency_ms?: number;
  llm_ttft_ms?: number;
  stage_fps?: number;
}

export type ScreenCaptureSource = "electron_desktop" | "backend_mss";

export const STAGE_BACKGROUND_PRESETS = [
  "none",
  "studio_warm",
  "moonlight_sea",
  "cyber_neon",
  "cozy_radio",
  "custom",
] as const;

export type StageBackgroundPreset = (typeof STAGE_BACKGROUND_PRESETS)[number];

export const STAGE_PARTICLE_EFFECTS = ["none", "starlight", "warm_dust"] as const;

export type StageParticleEffect = (typeof STAGE_PARTICLE_EFFECTS)[number];

export interface StageDecorConfig {
  background_preset: StageBackgroundPreset;
  background_url: string;
  particle_effect: StageParticleEffect;
  banner_enabled: boolean;
  banner_title: string;
  banner_subtitle: string;
  vignette_glow: boolean;
}

export type StageDecorConfigPatch = {
  [K in keyof StageDecorConfig]?: StageDecorConfig[K] | null;
};

export interface LiveEngineConfig {
  enabled: boolean;
  provider: "livetalking";
  base_url: string;
  push_audio: boolean;
}

export type LiveEngineConfigPatch = {
  [K in keyof LiveEngineConfig]?: LiveEngineConfig[K] | null;
};

export interface LiveModeratorConfig {
  welcome_enabled: boolean;
  welcome_cooldown_sec: number;
  welcome_templates: string[];
  gift_thanks_enabled: boolean;
  gift_min_value: number;
  gift_templates: string[];
  blocked_keywords: string[];
  blocked_users: string[];
}

export type LiveModeratorConfigPatch = Partial<LiveModeratorConfig>;

export interface DanmakuQuickRule {
  id: string;
  enabled: boolean;
  keywords: string[];
  reply_text: string;
  talent_id: string | null;
}

export interface DanmakuStatsData {
  total_danmaku: number;
  total_joins: number;
  welcomed_count: number;
  replied_count: number;
  local_rule_hits: number;
  ai_reply_count: number;
  ai_budget: number;
}

export interface LiveEngineProbeRequest {
  base_url?: string | null;
}

export interface LiveEngineProbeData {
  reachable: boolean;
  message: string;
  base_url: string;
  latency_ms: number | null;
}

export interface DanmakuStatsResponseData {
  stats: DanmakuStatsData;
}

export interface LiveEngineOfferRequest {
  sdp: string;
  type?: "offer";
  base_url?: string | null;
}

export interface LiveEngineOfferData {
  sdp: string;
  type: string;
  sessionid: number;
}

export interface LiveEngineStatusData {
  enabled: boolean;
  base_url: string;
  push_audio: boolean;
  active_sessionid: number | null;
  current_audiotype: number;
  speaking: boolean;
}

export interface LiveEngineActionRequest {
  audiotype: number;
  reinit?: boolean;
}

export interface LiveEngineActionData {
  applied: boolean;
  audiotype: number;
  sessionid: number | null;
  message: string;
}

export interface ScreenCaptureConfig {
  enabled: boolean;
  fps: number;
  diff_threshold: number;
  monitor_index: number;
  capture_source: ScreenCaptureSource;
  max_width: number;
}

export interface LLMConfig {
  base_url: string;
  model: string;
  api_key: string;
  temperature: number;
  max_tokens: number;
  timeout_sec: number;
}

export interface TTSConfig {
  app_id: string;
  access_token: string;
  resource_id: string;
  voice_type: string;
  cluster: string;
  sample_rate: 24000;
  speed_ratio: number;
  loudness_ratio: number;
}

export interface PersonaConfig {
  name: string;
  system_prompt: string;
  welcome_text: string;
  language: "zh-CN";
}

export interface OBSConfig {
  stage_url: string;
  transparent: boolean;
  width: number;
  height: number;
  fps: 30 | 60;
}

export interface AudioConfig {
  output_device: string;
  input_device: string;
  monitor_gain_db: number;
  bgm_gain_db: number;
}

export interface Config {
  llm: LLMConfig;
  tts: TTSConfig;
  persona: PersonaConfig;
  compliance_filter_enabled: boolean;
  custom_banned_words: string[];
  obs: OBSConfig;
  audio: AudioConfig;
  stage_decor: StageDecorConfig;
  live_engine: LiveEngineConfig;
  danmaku_rules: DanmakuQuickRule[];
  danmaku_ai_budget: number;
  live_moderator: LiveModeratorConfig;
}

export type LLMConfigPatch = Omit<Partial<LLMConfig>, "api_key"> & {
  api_key?: string | null;
};

export type TTSConfigPatch = Omit<Partial<TTSConfig>, "access_token"> & {
  access_token?: string | null;
};

export type PersonaConfigPatch = Partial<PersonaConfig>;
export type OBSConfigPatch = Partial<OBSConfig>;
export type AudioConfigPatch = Partial<AudioConfig>;

export interface ConfigPatch {
  llm?: LLMConfigPatch;
  tts?: TTSConfigPatch;
  persona?: PersonaConfigPatch;
  compliance_filter_enabled?: boolean;
  custom_banned_words?: string[];
  obs?: OBSConfigPatch;
  audio?: AudioConfigPatch;
  stage_decor?: StageDecorConfigPatch | null;
  live_engine?: LiveEngineConfigPatch | null;
  danmaku_rules?: DanmakuQuickRule[] | null;
  danmaku_ai_budget?: number | null;
  live_moderator?: LiveModeratorConfigPatch;
}

export interface Product {
  id: string;
  name: string;
  price: number;
  stock?: number | null;
  original_price: number;
  coupon_text: string;
  selling_points: string[];
  image_url: string;
  showcase_video_url?: string;
  usage_video_url?: string;
  is_active: boolean;
  slot_index: number;
}

export type ProductInput = Omit<Product, "id">;

export const TALENT_CATEGORIES = [
  "dance",
  "showcase",
  "usage",
  "gesture",
  "idle",
  "talk",
] as const;

export type TalentCategory = (typeof TALENT_CATEGORIES)[number];

export interface TalentClip {
  id: string;
  name: string;
  category: TalentCategory;
  video_url: string;
  bgm_url: string;
  duration_sec: number | null;
  trigger_keywords: string[];
  trigger_on_gift: boolean;
  min_gift_value: number;
  enabled: boolean;
  livetalking_audiotype?: number | null;
  created_at_ms: number;
  updated_at_ms: number;
}

export type TalentCreateRequest = Pick<
  TalentClip,
  "name" | "category"
> & Partial<
  Pick<
    TalentClip,
    | "video_url"
    | "bgm_url"
    | "duration_sec"
    | "trigger_keywords"
    | "trigger_on_gift"
    | "min_gift_value"
    | "enabled"
    | "livetalking_audiotype"
  >
>;
export type TalentUpdateRequest = Partial<{
  [TKey in keyof TalentCreateRequest]: TalentCreateRequest[TKey] | null;
}>;

export const KNOWLEDGE_CATEGORIES = [
  "product",
  "shipping",
  "aftersale",
  "promo",
  "general",
] as const;

export type KnowledgeCategory = (typeof KNOWLEDGE_CATEGORIES)[number];

export interface KnowledgeEntry {
  id: string;
  title: string;
  category: KnowledgeCategory;
  keywords: string[];
  content: string;
  enabled: boolean;
  created_at_ms: number;
  updated_at_ms: number;
}

export interface KnowledgeCreateRequest {
  title: string;
  category?: KnowledgeCategory;
  keywords?: string[];
  content: string;
  enabled?: boolean;
}

export interface KnowledgeUpdateRequest {
  title?: string;
  category?: KnowledgeCategory;
  keywords?: string[];
  content?: string;
  enabled?: boolean;
}

export interface KnowledgeListData {
  entries: KnowledgeEntry[];
}

export interface KnowledgeEntryData {
  entry: KnowledgeEntry;
}

export interface KnowledgeDeleteData {
  deleted_id: string;
}

export interface KnowledgeSeedData {
  added: number;
  entries: KnowledgeEntry[];
}

export interface TalentPerformRequest {
  video_url?: string | null;
  bgm_url?: string;
  title?: string;
  category?: TalentCategory;
  loop?: boolean;
  duration_sec?: number | null;
}

export interface StageClipPayload {
  clip_id: string | null;
  active: boolean;
  title: string;
  category: TalentCategory | null;
  video_url: string | null;
  bgm_url: string;
  loop: boolean;
  duration_sec: number | null;
}

export type StageClipPreviewRequest = TalentPerformRequest;

export interface TalentsData {
  talents: TalentClip[];
}

export interface TalentData {
  talent: TalentClip;
}

export interface DeletedTalentData {
  deleted_id: string;
}

export interface TalentPerformData {
  clip: StageClipPayload;
}

export interface StageClipData {
  clip: StageClipPayload;
}

export type CreateProductRequest = Omit<
  ProductInput,
  "slot_index" | "is_active" | "stock"
> & {
  slot_index?: number;
  is_active?: boolean;
  stock?: number | null;
};

export type UpdateProductRequest = Omit<
  ProductInput,
  "showcase_video_url" | "usage_video_url"
> & {
  showcase_video_url?: string | null;
  usage_video_url?: string | null;
};

export interface VoteOption {
  option_id: string;
  label: string;
  next_chapter_id: string;
}

export interface VoteConfig {
  enabled: boolean;
  timer_sec: number;
  prompt: string;
  options: VoteOption[];
}

export interface Beat {
  beat_id: string;
  text: string;
  emotion: Emotion;
  motion: Motion;
  ui: UI;
  pause_ms: number;
}

export interface Chapter {
  chapter_id: string;
  title: string;
  script: string;
  beats: Beat[];
  bgm_url: string;
  bgm_ducking_db: number;
  vote: VoteConfig;
}

export interface Story {
  id: string;
  title: string;
  synopsis: string;
  is_active: boolean;
  entry_chapter_id: string;
  chapters: Chapter[];
  created_at_ms: number;
  updated_at_ms: number;
}

export type StoryInput = Omit<
  Story,
  "id" | "created_at_ms" | "updated_at_ms"
>;

export type CreateStoryRequest = Omit<StoryInput, "is_active"> & {
  is_active?: boolean;
};

export interface StoryStateOption {
  id: string;
  label: string;
  votes: number;
}

export interface StoryState {
  story_id: string;
  chapter_id: string;
  voting_active: boolean;
  remaining_sec: number;
  options: StoryStateOption[];
  winner_option_id: string | null;
}

export type OperatorTakeoverAction =
  | "none"
  | "speak_text"
  | "mic";

export interface OperatorTakeover {
  active: boolean;
  action: OperatorTakeoverAction;
  since_ms: number | null;
}

export type DanmakuPriority = "P0" | "P1" | "P2";
export const DANMAKU_PLATFORMS = [
  "taobao",
  "douyin",
  "kuaishou",
  "wechat_channels",
  "jd",
  "xiaohongshu",
  "pinduoduo",
  "bilibili",
  "mock",
] as const;

export type DanmakuPlatform = (typeof DANMAKU_PLATFORMS)[number];
export type DanmakuEventType = "chat" | "gift" | "superchat" | "join" | "order" | "like";
export type PlatformCategory = "ecommerce" | "live" | "debug";
export type PlatformLayout = StageLayout;
export type PlatformComplianceLevel = "friendly" | "moderate" | "strict" | "restricted";
export type DanmakuAdapterMode =
  | "native_ws"
  | "bridge_ws"
  | "external_webhook"
  | "mock";
export type DanmakuDropReason =
  | "ttl_expired"
  | "p2_aggregated"
  | "p2_queue_full"
  | "queue_full"
  | "duplicate"
  | "blocked";

export interface DanmakuEvent {
  id: string;
  platform: DanmakuPlatform;
  user: string;
  text: string;
  event_type: DanmakuEventType;
  product_name?: string | null;
  gift_name?: string | null;
  gift_value?: number | null;
  priority: DanmakuPriority;
  dropped: boolean;
  drop_reason: DanmakuDropReason | null;
  created_at_ms: number;
}

export interface BroadcastAppInfo {
  id: BroadcastAppId;
  name: string;
  platform: DanmakuPlatform;
  installed: boolean;
  executable_path: string | null;
  recommended_mode: Mode;
  recommended_layout: StageLayout;
  width: number;
  height: number;
  stage_url: string;
  download_url: string;
  capture_tip: string;
  supports_obs_scene_export: boolean;
}

export interface BroadcastAppsData {
  apps: BroadcastAppInfo[];
  virtual_audio_detected: boolean;
  virtual_audio_device: string | null;
  recommended_audio_tip: string;
}

export type BroadcastAppsResponse = ApiResponse<BroadcastAppsData>;

export interface BroadcastPrepareRequest {
  app_id: BroadcastAppId;
  layout?: StageLayout | null;
  mode?: Mode | null;
  start_session?: boolean;
  launch_app?: boolean;
}

export interface BroadcastPrepareData {
  app: BroadcastAppInfo;
  layout: StageLayout;
  stage_url: string;
  session_started: boolean;
  session_active: boolean;
  app_launched: boolean;
  launch_note: string;
  audio_tip: string;
  first_time_steps: string[];
}

export type BroadcastPrepareResponse = ApiResponse<BroadcastPrepareData>;

export interface BroadcastObsConnectRequest {
  layout: StageLayout;
  port?: number;
  password?: string | null;
}

export interface BroadcastObsConnectData {
  layout: StageLayout;
  stage_url: string;
  scene_name: string;
  source_name: string;
  program_scene_selected: boolean;
}

export type BroadcastObsConnectResponse = ApiResponse<BroadcastObsConnectData>;

export interface StateSnapshot {
  session_active: boolean;
  started_at_ms: number | null;
  mode: Mode;
  avatar: AvatarState;
  active_product: Product | null;
  current_slot_index: number;
  active_stage_clip: StageClipPayload | null;
  story_state: StoryState | null;
  danmaku_connected: boolean;
  screen_capture_config: ScreenCaptureConfig;
  hardware: HardwareProfile;
  operator_takeover: OperatorTakeover;
}

export interface HighlightPriceUIData {
  product_id: string;
  price: number;
  original_price: number;
  coupon_text: string;
}

export interface ShowCouponUIData {
  coupon_text: string;
}

export interface FlashAlertUIData {
  text: string;
  level: "info" | "warning" | "critical";
}

export interface VoteStartUIDataOption {
  id: string;
  label: string;
}

export interface VoteStartUIData {
  story_id: string;
  chapter_id: string;
  timer_sec: number;
  options: VoteStartUIDataOption[];
}

export interface VoteEndUIDataVote {
  id: string;
  votes: number;
}

export interface VoteEndUIData {
  story_id: string;
  chapter_id: string;
  winner_option_id: string;
  votes: VoteEndUIDataVote[];
}

interface CtrlEventBase<TUi extends UI> {
  utterance_id: string;
  emotion: Emotion;
  motion: Motion;
  ui: TUi;
}

export type CtrlEvent =
  | (CtrlEventBase<"none"> & { ui_data?: never })
  | (CtrlEventBase<"highlight_price"> & {
      ui_data: HighlightPriceUIData;
    })
  | (CtrlEventBase<"show_coupon"> & { ui_data: ShowCouponUIData })
  | (CtrlEventBase<"flash_alert"> & { ui_data: FlashAlertUIData })
  | (CtrlEventBase<"vote_start"> & { ui_data: VoteStartUIData })
  | (CtrlEventBase<"vote_end"> & { ui_data: VoteEndUIData });

export type SubtitleSpeaker = "avatar" | "operator" | "user";

export interface SubtitleDelta {
  utterance_id: string;
  seq: number;
  text_delta: string;
  full_text: string;
  is_final: boolean;
  speaker: SubtitleSpeaker;
}

export interface AudioTimestamp {
  word: string;
  start_ms: number;
  end_ms: number;
}

export interface AudioChunk {
  utterance_id: string;
  seq: number;
  pcm_b64: string;
  sample_rate: 24000;
  channels: 1;
  timestamps: AudioTimestamp[];
  rms: number;
  viseme: Viseme;
  is_final: boolean;
}

export type InterruptReason =
  | "user_barge_in"
  | "operator_takeover"
  | "operator_manual"
  | "mode_switch"
  | "avatar_switch"
  | "session_stop"
  | "danmaku_p0"
  | "driver_fallback"
  | "llm_error"
  | "tts_error";

export interface Interrupt {
  utterance_id: string | null;
  reason: InterruptReason;
  clear_audio_queue: true;
  filler_motion: "shocked" | "listen" | "nod";
}

export interface ProductUpdate {
  products: Product[];
  active_product_id: string | null;
  current_slot_index: number;
  highlight_price: boolean;
  show_coupon: boolean;
}

export type StoryVoteUpdate = StoryState;

export type FrameMime = "image/jpeg" | "image/webp";

export interface RealFrame {
  utterance_id: string;
  frame_seq: number;
  mime: FrameMime;
  frame_b64: string;
  width: number;
  height: number;
  pts_ms: number;
}

export interface PongPayload {
  client_ts: number;
  server_ts: number;
}

export type SocketRole = "stage" | "console";

export interface RendererCapabilities {
  webgl2: boolean;
  audio_context: boolean;
}

export interface PingPayload {
  client_ts: number;
}

export interface ClientReadyPayload {
  role: SocketRole;
  transparent: boolean;
  renderer_capabilities: RendererCapabilities;
}

export interface VoiceInputPcm {
  pcm_b64: string;
  sample_rate: 16000;
  is_speech_end: boolean;
  source: "viewer_mic" | "operator_mic";
}

export interface ManualInterruptPayload {
  reason: string;
  play_filler: boolean;
}

export interface ScreenFrame {
  mime: FrameMime;
  frame_b64: string;
  width: number;
  height: number;
  diff_score: number;
  captured_at_ms: number;
}

export interface ServerPayloads {
  state_snapshot: StateSnapshot;
  ctrl_event: CtrlEvent;
  subtitle_delta: SubtitleDelta;
  audio_chunk: AudioChunk;
  interrupt: Interrupt;
  danmaku_event: DanmakuEvent;
  product_update: ProductUpdate;
  story_vote_update: StoryVoteUpdate;
  hardware_telemetry: HardwareTelemetry;
  real_frame: RealFrame;
  pong: PongPayload;
  stage_clip: StageClipPayload;
}

export interface ClientPayloads {
  ping: PingPayload;
  client_ready: ClientReadyPayload;
  voice_input_pcm: VoiceInputPcm;
  manual_interrupt: ManualInterruptPayload;
  screen_frame: ScreenFrame;
}

export interface MessageEnvelope<TType extends string, TPayload> {
  type: TType;
  ts: number;
  payload: TPayload;
}

export type ServerMessageType = keyof ServerPayloads;
export type ClientMessageType = keyof ClientPayloads;

export type ServerMessage = {
  [TType in ServerMessageType]: MessageEnvelope<
    TType,
    ServerPayloads[TType]
  >;
}[ServerMessageType];

export type ClientMessage = {
  [TType in ClientMessageType]: MessageEnvelope<
    TType,
    ClientPayloads[TType]
  >;
}[ClientMessageType];

export type ApiErrorCode =
  | "INVALID_ARGUMENT"
  | "SCREEN_PERMISSION_DENIED"
  | "NOT_FOUND"
  | "METHOD_NOT_ALLOWED"
  | "SESSION_ALREADY_ACTIVE"
  | "SESSION_NOT_ACTIVE"
  | "CONFIG_INCOMPLETE"
  | "AVATAR_DRIVER_UNAVAILABLE"
  | "DANMAKU_ALREADY_CONNECTED"
  | "SLOT_CONFLICT"
  | "DUPLICATE_ID"
  | "VOTE_CLOSED"
  | "DUPLICATE_VOTE"
  | "STORY_NOT_ACTIVE"
  | "PAYLOAD_TOO_LARGE"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "INTERNAL_ERROR"
  | "UPSTREAM_AUTH_FAILED"
  | "UPSTREAM_UNAVAILABLE"
  | "PLATFORM_CONNECT_FAILED"
  | "OBS_AUTH_FAILED"
  | "OBS_CONNECT_FAILED"
  | "OBS_SCENE_CONFLICT"
  | "SERVICE_UNAVAILABLE";

export interface ApiSuccess<T> {
  ok: true;
  data: T;
}

export interface ApiError {
  ok: false;
  error: {
    code: ApiErrorCode;
    message: string;
  };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiError;

export type HealthStatus = "ok" | "degraded";

export interface HealthData {
  status: HealthStatus;
  version: string;
  contract_version: string;
  uptime_sec: number;
  session_active: boolean;
  ws_clients: number;
  tts_connected: boolean;
  llm_configured: boolean;
}

export type HealthResponse = ApiResponse<HealthData>;

export interface HardwareResponseData {
  hardware: HardwareProfile;
}

export type HardwareResponse = ApiResponse<HardwareResponseData>;

export interface ConfigResponseData {
  config: Config;
}

export type ConfigTestTarget = "llm" | "tts" | "all";

export interface ConfigTestRequest {
  target: ConfigTestTarget;
  sample_text?: string;
  llm?: ConfigPatch["llm"];
  tts?: ConfigPatch["tts"];
}

export interface ConfigTestData {
  llm: {
    tested: boolean;
    ok: boolean;
    ttft_ms: number | null;
    preview: string | null;
    error: string | null;
  };
  tts: {
    tested: boolean;
    ok: boolean;
    ttfb_ms: number | null;
    sample_pcm_b64: string | null;
    sample_rate: number;
    duration_ms: number | null;
    error: string | null;
  };
}

export type ConfigTestResponse = ApiResponse<ConfigTestData>;

export interface TTSVoiceOption {
  label: string;
  voice_type: string;
}

export interface TTSResourceProbeItem {
  resource_id: string;
  label: string;
  granted: boolean;
  reason: string | null;
  recommended_voices: TTSVoiceOption[];
}

export interface ConfigTTSProbeRequest {
  app_id?: string | null;
  access_token?: string | null;
}

export interface ConfigTTSProbeData {
  granted: TTSResourceProbeItem[];
  denied: TTSResourceProbeItem[];
  suggested_resource_id: string | null;
  suggested_voice_type: string | null;
}

export type ConfigTTSProbeResponse = ApiResponse<ConfigTTSProbeData>;

export interface ConfigModelsRequest {
  base_url?: string | null;
  api_key?: string | null;
}

export interface ConfigModelsData {
  base_url: string;
  models: string[];
  count: number;
}

export interface ComplianceAuditRecord {
  ts_ms: number;
  original_masked: string;
  replaced: string;
  matched_count: number;
}

export interface ComplianceAuditData {
  enabled: boolean;
  total_records: number;
  records: ComplianceAuditRecord[];
  metrics: {
    last_llm_ttft_ms: number | null;
    last_tts_ttfb_ms: number | null;
    viewer_count: number;
  };
}

export type AlertLevel = "info" | "warning" | "critical";

export interface AlertItem {
  id: string;
  level: AlertLevel;
  source: string;
  message: string;
  ts_ms: number;
}

export interface ManualHandoffItem {
  id: string;
  user: string;
  platform: string;
  text: string;
  reason: string;
  created_at_ms: number;
}

export interface MonitorStatusData {
  session_active: boolean;
  mode: Mode;
  uptime_sec: number;
  stage_clients: number;
  console_clients: number;
  danmaku_connected: boolean;
  live_engine_enabled: boolean;
  live_engine_connected: boolean;
  llm_ttft_ms: number | null;
  tts_ttfb_ms: number | null;
  pending_handoffs: number;
  compliance_hits: number;
  alerts: AlertItem[];
}

export interface ReviewReport {
  id: string;
  session_id: string | null;
  mode: Mode;
  started_at_ms: number;
  ended_at_ms: number;
  duration_sec: number;
  total_danmaku: number;
  total_joins: number;
  welcomed_count: number;
  replied_count: number;
  local_rule_hits: number;
  ai_reply_count: number;
  handoff_count: number;
  compliance_hits: number;
  top_products: string[];
  alerts_summary: AlertItem[];
  next_actions: string[];
}

export interface ReviewListData {
  reports: ReviewReport[];
}

export interface ReviewReportData {
  report: ReviewReport;
}

export interface ReviewMarkdownData {
  report_id: string;
  filename: string;
  markdown: string;
}

export interface HandoffListData {
  items: ManualHandoffItem[];
}

export interface DeletedItemData {
  deleted_id: string;
}

export interface AlertsClearedData {
  cleared: number;
}

export type GetConfigResponse = ApiResponse<ConfigResponseData>;
export type UpdateConfigResponse = ApiResponse<ConfigResponseData>;
export type ConfigModelsResponse = ApiResponse<ConfigModelsData>;

export interface SessionStartRequest {
  mode?: Mode;
}

export interface SessionStartData {
  session_id: string;
  mode: Mode;
  started_at_ms: number;
  tts_connected: boolean;
  llm_configured: boolean;
}

export type SessionStartResponse = ApiResponse<SessionStartData>;

export type SessionStopRequest = Record<string, never>;

export interface SessionStopData {
  session_id: string | null;
  stopped: boolean;
  stopped_at_ms: number | null;
}

export type SessionStopResponse = ApiResponse<SessionStopData>;

export interface SessionChatRequest {
  text: string;
  user?: string;
  interrupt?: boolean;
}

export interface SessionChatData {
  mode: Mode;
  user_text: string;
  spoken_text: string;
  history_turns: number;
}

export type SessionChatResponse = ApiResponse<SessionChatData>;

export interface SessionHistoryMessage {
  role: "user" | "assistant";
  content: string;
}

export interface SessionHistoryData {
  mode: Mode;
  max_turns: number;
  messages: SessionHistoryMessage[];
}

export type SessionHistoryResponse = ApiResponse<SessionHistoryData>;

export interface SessionHistoryClearData {
  mode: Mode | null;
  cleared_count: number;
}

export type SessionHistoryClearResponse = ApiResponse<SessionHistoryClearData>;

export interface UpdateModeRequest {
  mode: Mode;
}

export interface UpdateModeData {
  mode: Mode;
}

export type UpdateModeResponse = ApiResponse<UpdateModeData>;

export type UpdateAvatarRequest = AvatarState;

export interface UpdateAvatarData {
  avatar: AvatarState;
}

export type UpdateAvatarResponse = ApiResponse<UpdateAvatarData>;

export interface ProductsData {
  products: Product[];
}

export interface TemplateSeedData {
  products_added: number;
  stories_added: number;
  products: Product[];
  stories: Story[];
}

export interface ViewerProfile {
  user: string;
  platform: string;
  interactions: number;
  gift_count: number;
  total_gift_value: number;
  recent_messages: string[];
  tags: string[];
  first_seen_ms: number;
  last_seen_ms: number;
}

export interface ViewersData {
  viewers: ViewerProfile[];
  total: number;
}

export interface ViewerDeleteData {
  user: string;
  deleted: boolean;
}

export type GetProductsResponse = ApiResponse<ProductsData>;

export interface ProductData {
  product: Product;
}

export interface ProductSelectData {
  product: Product;
  active_product_id: string | null;
  current_slot_index: number;
}

export type CreateProductResponse = ApiResponse<ProductData>;

export type UpdateProductResponse = ApiResponse<ProductData>;

export type ProductSelectResponse = ApiResponse<ProductSelectData>;

export interface DeletedProductData {
  deleted_id: string;
}

export type DeleteProductResponse = ApiResponse<DeletedProductData>;

export interface StoriesData {
  stories: Story[];
}

export type GetStoriesResponse = ApiResponse<StoriesData>;

export interface StoryData {
  story: Story;
}

export type CreateStoryResponse = ApiResponse<StoryData>;

export type UpdateStoryResponse = ApiResponse<StoryData>;

export interface DeletedStoryData {
  deleted_id: string;
}

export type DeleteStoryResponse = ApiResponse<DeletedStoryData>;

export type StoryVoteSource = "danmaku" | "console" | "api";

export interface StoryVoteRequest {
  option_id: string;
  voter_id?: string | null;
  source?: StoryVoteSource;
}

export interface StoryVoteTally {
  option_id: string;
  votes: number;
}

export interface StoryVoteData {
  story_id: string;
  chapter_id: string;
  option_id: string;
  accepted: boolean;
  votes: StoryVoteTally[];
  remaining_sec: number;
}

export type StoryVoteResponse = ApiResponse<StoryVoteData>;

export interface DanmakuInjectRequest {
  user: string;
  text: string;
  event_type: DanmakuEventType;
  product_name?: string | null;
  priority?: DanmakuPriority;
  gift_name: string | null;
  gift_value: number | null;
}

export interface DanmakuInjectData {
  danmaku_id: string;
  priority: DanmakuPriority;
  queued: boolean;
  dropped: boolean;
  drop_reason: DanmakuDropReason | null;
}

export type DanmakuInjectResponse = ApiResponse<DanmakuInjectData>;

export interface DanmakuWebhookEventInput {
  user: string;
  text: string;
  event_type?: DanmakuEventType;
  product_name?: string | null;
  gift_name?: string;
  gift_value?: number;
  room_id?: string;
  priority?: DanmakuPriority;
}

export interface DanmakuWebhookRequest {
  events: DanmakuWebhookEventInput[];
}

export interface DanmakuWebhookData {
  platform: DanmakuPlatform;
  accepted: number;
  dropped: number;
  danmaku_ids: string[];
}

export interface PlatformMetadata {
  platform: DanmakuPlatform;
  display_name: string;
  category: PlatformCategory;
  recommended_layout: PlatformLayout;
  resolution: string;
  stream_method: string;
  compliance_level: PlatformComplianceLevel;
  compliance_note: string;
  ai_badge_recommended: boolean;
  supports_native_ws: boolean;
  supports_bridge_ws: boolean;
  supports_browser_bridge: boolean;
  console_url: string;
  webhook_url: string;
  connected: boolean;
  connection_state: string | null;
  room_id: string | null;
  adapter: string | null;
  bridge_ws_url: string | null;
  reconnect_count: number;
  last_error: string | null;
}

export interface DanmakuPlatformsData {
  platforms: PlatformMetadata[];
  active_count: number;
}

export interface DanmakuBridgeScriptData {
  platform: DanmakuPlatform;
  display_name: string;
  filename: string;
  console_url: string;
  webhook_url: string;
  script: string;
}

export type DanmakuPlatformsResponse = ApiResponse<DanmakuPlatformsData>;
export type DanmakuBridgeScriptResponse = ApiResponse<DanmakuBridgeScriptData>;

export type OperatorTakeoverRequest =
  | {
      action: "speak_text";
      text: string;
      emotion?: Emotion | null;
      motion?: Motion | null;
      ui?: UI | null;
      interrupt?: boolean;
    }
  | {
      action: "mic_start";
      text?: null;
      emotion?: null;
      motion?: null;
      ui?: null;
      interrupt?: boolean;
    }
  | {
      action: "mic_stop" | "release";
      text?: null;
      emotion?: null;
      motion?: null;
      ui?: null;
      interrupt?: never;
    };

export interface OperatorTakeoverData {
  operator_takeover: OperatorTakeover;
  utterance_id: string | null;
}

export type OperatorTakeoverResponse = ApiResponse<OperatorTakeoverData>;

export interface OperatorInterruptRequest {
  reason?: string;
  play_filler?: boolean;
}

export interface OperatorInterruptData {
  interrupted_utterance_id: string | null;
  clear_audio_queue: boolean;
}

export type OperatorInterruptResponse = ApiResponse<OperatorInterruptData>;

export interface DanmakuConnectRequest {
  platform: DanmakuPlatform;
  room_id: string;
  cookie?: string | null;
  bridge_ws_url?: string | null;
}

export interface DanmakuConnection {
  platform: DanmakuPlatform;
  room_id: string;
  connected: boolean;
  connected_at_ms: number;
}

export interface DanmakuConnectData {
  connection: DanmakuConnection;
}

export type DanmakuConnectResponse = ApiResponse<DanmakuConnectData>;

export interface DanmakuDisconnectRequest {
  platform: DanmakuPlatform;
  room_id?: string;
}

export interface DanmakuDisconnectData {
  platform: DanmakuPlatform;
  room_id: string | null;
  disconnected: boolean;
}

export type DanmakuDisconnectResponse = ApiResponse<DanmakuDisconnectData>;

export type ScreenCaptureConfigUpdateRequest = ScreenCaptureConfig;

export interface ScreenCaptureConfigData {
  screen_capture_config: ScreenCaptureConfig;
}

export type ScreenCaptureConfigUpdateResponse =
  ApiResponse<ScreenCaptureConfigData>;

export type AssetCategory =
  | "vrm"
  | "live2d"
  | "real_video"
  | "real_image"
  | "product_image"
  | "bgm"
  | "background";

export interface AssetUploadRequest {
  file: File;
  category: AssetCategory;
}

export interface AssetUploadData {
  asset_id: string;
  category: AssetCategory;
  filename: string;
  url: string;
  size_bytes: number;
}

export type AssetUploadResponse = ApiResponse<AssetUploadData>;

export interface PersonaCastSidecarInfo {
  base_url: string;
  data_dir: string;
  models_dir: string;
  log_dir: string;
  version: string;
}

export interface PersonaCastScreenCaptureSource {
  id: string;
  name: string;
  thumbnail_data_url: string;
}

export interface PersonaCastBridge {
  getSidecarInfo(): Promise<PersonaCastSidecarInfo>;
  openModelsFolder(): Promise<void>;
  openLogsFolder(): Promise<void>;
  openExternal(url: string): Promise<void>;
  restartSidecar(): Promise<void>;
  getScreenCaptureSources(): Promise<PersonaCastScreenCaptureSource[]>;
  startScreenCapture?(config: {
    source_id: string;
    width?: number;
    height?: number;
    fps?: number;
    jpeg_quality?: number;
  }): Promise<void>;
  stopScreenCapture?(): Promise<void>;
  openStageWindow?(options?: {
    layout?: StageLayout;
    aiBadge?: boolean;
  }): Promise<void>;
  openDesktopPetWindow?(): Promise<void>;
  copyObsUrl?(): Promise<string>;
  quit(): void;
}

declare global {
  interface Window {
    personacast?: PersonaCastBridge;
  }
}
