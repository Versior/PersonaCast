import { useEffect, useRef, useState } from 'react';
import { api, mediaUrl, stageUrl } from '@/lib/api';
import {
  AVATAR_TYPES,
  MOTIONS,
  REAL_DRIVERS,
  STAGE_BACKGROUND_PRESETS,
  STAGE_PARTICLE_EFFECTS,
} from '@/types/contract';
import type {
  AvatarState,
  Emotion,
  HardwareProfile,
  LiveEngineActionRequest,
  LiveEngineConfig,
  LiveEngineStatusData,
  Motion,
  RealDriver,
  StageBackgroundPreset,
  StageDecorConfig,
  StageParticleEffect,
} from '@/types/contract';

const slots = ['idle', 'talk', 'wave', 'point_card', 'nod', 'cheer', 'shocked', 'listen'] as const;
type Slot = (typeof slots)[number];

const QUICK_EMOTIONS = [
  'neutral',
  'happy',
  'excited',
  'surprised',
  'thinking',
  'whisper',
] as const satisfies readonly Emotion[];

const EMOTION_LABELS: Record<Emotion, string> = {
  neutral: '自然',
  happy: '开心',
  excited: '兴奋',
  surprised: '惊讶',
  sad: '难过',
  angry: '生气',
  thinking: '思考',
  whisper: '耳语',
};

const MOTION_LABELS: Record<Motion, string> = {
  idle: '待机',
  talk: '说话',
  wave: '挥手',
  point_card: '指商品卡',
  nod: '点头',
  cheer: '欢呼',
  shocked: '震惊',
  listen: '倾听',
};

interface AvatarPanelProps {
  avatar: AvatarState;
  hardware: HardwareProfile | null;
  sessionActive: boolean;
  onSaved: () => void;
}

type BuiltInAvatar = {
  id: 'vrm' | 'live2d' | 'real_human';
  title: string;
  subtitle: string;
  badge: string;
  modelPath: string | null;
  thumbnailUrl: string | null;
  group: 'real' | 'virtual';
};

const SIDECAR_ORIGIN = 'http://127.0.0.1:8765';
const CANONICAL_DEMO_MODEL_PATHS: Readonly<Record<string, string>> = {
  '/demo/portrait.webp': '/demo/real-ecommerce.webp',
};

const BUILT_INS: BuiltInAvatar[] = [
  {
    id: 'real_human',
    title: '林知夏 · 电商带货',
    subtitle: '棚拍透明抠图 · 开箱即用',
    badge: '内置真人',
    modelPath: '/demo/real-ecommerce.webp',
    thumbnailUrl: '/demo/real-ecommerce.webp',
    group: 'real',
  },
  {
    id: 'real_human',
    title: '苏晚晴 · 深夜电台',
    subtitle: '温暖陪伴 · 自然口型驱动',
    badge: '内置真人',
    modelPath: '/demo/real-story.webp',
    thumbnailUrl: '/demo/real-story.webp',
    group: 'real',
  },
  {
    id: 'real_human',
    title: '陆明远 · 科技游戏',
    subtitle: '清晰出镜 · 自然口型驱动',
    badge: '内置真人',
    modelPath: '/demo/real-male.webp',
    thumbnailUrl: '/demo/real-male.webp',
    group: 'real',
  },
  {
    id: 'live2d',
    title: '星野琉璃 · 2D 二次元',
    subtitle: '轻盈呼吸与表情联动',
    badge: '内置 Live2D',
    modelPath: null,
    thumbnailUrl: '/demo/anime-2d.webp',
    group: 'virtual',
  },
  {
    id: 'vrm',
    title: 'Seed-san · 3D VRM 精模',
    subtitle: '高精度 3D 形象 · 自然待机动作',
    badge: '内置 VRM',
    modelPath: '/demo/seed-san.vrm',
    thumbnailUrl: null,
    group: 'virtual',
  },
];

function findBuiltInAvatar({
  avatar_type,
  model_url,
  asset_id,
}: Pick<AvatarState, 'avatar_type' | 'model_url' | 'asset_id'>): BuiltInAvatar | undefined {
  if (asset_id) return undefined;

  if (!model_url) {
    return BUILT_INS.find((preset) => preset.group === 'virtual' && preset.id === avatar_type);
  }

  try {
    const url = new URL(mediaUrl(model_url), SIDECAR_ORIGIN);
    if (url.origin !== SIDECAR_ORIGIN) return undefined;
    const modelPath = CANONICAL_DEMO_MODEL_PATHS[url.pathname] ?? url.pathname;
    return BUILT_INS.find((preset) => preset.id === avatar_type && preset.modelPath === modelPath);
  } catch {
    return undefined;
  }
}

export function avatarDisplayName(avatar: AvatarState): string {
  const preset = findBuiltInAvatar(avatar);
  if (preset) return preset.title;
  if (avatar.avatar_type === 'vrm') return '自定义 VRM 形象';
  if (avatar.avatar_type === 'live2d') return '自定义 Live2D 形象';
  if (avatar.asset_id || avatar.model_url) return '自定义真人形象';
  return '真人形象';
}

function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function hasFileExtension(value: string, extensions: readonly string[]): boolean {
  try {
    const pathname = new URL(value, SIDECAR_ORIGIN).pathname.toLowerCase();
    return extensions.some((extension) => pathname.endsWith(extension));
  } catch {
    return false;
  }
}

function sameAvatarState(left: AvatarState, right: AvatarState): boolean {
  return (
    left.avatar_type === right.avatar_type &&
    left.asset_id === right.asset_id &&
    left.model_url === right.model_url &&
    left.real_driver === right.real_driver &&
    left.scale === right.scale &&
    left.offset_x === right.offset_x &&
    left.offset_y === right.offset_y &&
    slots.every((slot) => left.video_states[slot] === right.video_states[slot])
  );
}

const DEFAULT_STAGE_DECOR: StageDecorConfig = {
  background_preset: 'studio_warm',
  background_url: '',
  particle_effect: 'starlight',
  banner_enabled: false,
  banner_title: '',
  banner_subtitle: '',
  vignette_glow: true,
};

const DEFAULT_LIVE_ENGINE: LiveEngineConfig = {
  enabled: false,
  provider: 'livetalking',
  base_url: 'http://127.0.0.1:8010',
  push_audio: true,
};

const STAGE_BACKGROUND_LABELS: Record<StageBackgroundPreset, string> = {
  none: '透明底',
  studio_warm: '暖调带货影棚',
  moonlight_sea: '月光海面',
  cyber_neon: '赛博电竞',
  cozy_radio: '深夜电台',
  custom: '自定义背景',
};

const STAGE_PARTICLE_LABELS: Record<StageParticleEffect, string> = {
  none: '无特效',
  starlight: '星光粒子',
  warm_dust: '暖光微尘',
};

const LIVE_TALKING_ACTIONS: LiveEngineActionRequest[] = [
  { audiotype: 0 },
  { audiotype: 2 },
  { audiotype: 3 },
  { audiotype: 4 },
  { audiotype: 5 },
];

const LIVE_TALKING_ACTION_LABELS: Record<number, string> = {
  0: '待机口播',
  2: '挥手欢迎',
  3: '拿品展示',
  4: '全身跳舞',
  5: '走动互动',
};

type GpuGuideTab = 'cloud' | 'windows';

export function AvatarPanel({ avatar, hardware, sessionActive, onSaved }: AvatarPanelProps) {
  const [appliedAvatar, setAppliedAvatar] = useState(avatar);
  const [type, setType] = useState<AvatarState['avatar_type']>(avatar.avatar_type);
  const [driver, setDriver] = useState<RealDriver>(
    avatar.real_driver ?? hardware?.recommended_driver ?? 'realtime-video-canvas',
  );
  const [modelUrl, setModelUrl] = useState(avatar.model_url ?? '');
  const [assetId, setAssetId] = useState(avatar.asset_id ?? '');
  const [videos, setVideos] = useState({ ...avatar.video_states });
  const [position, setPosition] = useState({
    scale: avatar.scale,
    offset_x: avatar.offset_x,
    offset_y: avatar.offset_y,
  });
  const [positionDraft, setPositionDraft] = useState({
    scale: String(avatar.scale),
    offset_x: String(avatar.offset_x),
    offset_y: String(avatar.offset_y),
  });
  const [emotion, setEmotion] = useState<Emotion>('neutral');
  const [motion, setMotion] = useState<Motion>('idle');
  const [videoSlot, setVideoSlot] = useState<Slot>('talk');
  const [fps, setFps] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [stageDecor, setStageDecor] = useState<StageDecorConfig>(DEFAULT_STAGE_DECOR);
  const [liveEngine, setLiveEngine] = useState<LiveEngineConfig>(DEFAULT_LIVE_ENGINE);
  const [decorBusy, setDecorBusy] = useState(false);
  const [engineBusy, setEngineBusy] = useState(false);
  const [engineProbe, setEngineProbe] = useState('');
  const [engineStatus, setEngineStatus] = useState<LiveEngineStatusData | null>(null);
  const [engineActionBusy, setEngineActionBusy] = useState(false);
  const [customAudiotype, setCustomAudiotype] = useState('');
  const [actionFeedback, setActionFeedback] = useState('');
  const [lastAppliedAudiotype, setLastAppliedAudiotype] = useState<number | null>(null);
  const [guideTab, setGuideTab] = useState<GpuGuideTab>('cloud');
  const [copiedCommand, setCopiedCommand] = useState('');
  const copyFeedbackTimer = useRef<number | null>(null);
  const decorInput = useRef<HTMLInputElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const vrmInput = useRef<HTMLInputElement>(null);
  const live2dInput = useRef<HTMLInputElement>(null);
  const realImageInput = useRef<HTMLInputElement>(null);
  const realVideoInput = useRef<HTMLInputElement>(null);
  const previousAvatarProp = useRef(avatar);
  const localAvatarWrite = useRef<AvatarState | null>(null);

  useEffect(() => {
    const previousAvatar = previousAvatarProp.current;
    previousAvatarProp.current = avatar;
    if (sameAvatarState(previousAvatar, avatar)) {
      if (localAvatarWrite.current !== null && sameAvatarState(localAvatarWrite.current, avatar)) {
        localAvatarWrite.current = null;
      }
      return;
    }

    if (localAvatarWrite.current !== null && sameAvatarState(localAvatarWrite.current, avatar)) {
      localAvatarWrite.current = null;
      return;
    }

    localAvatarWrite.current = null;
    setAppliedAvatar(avatar);
    setType(avatar.avatar_type);
    setDriver(avatar.real_driver ?? hardware?.recommended_driver ?? 'realtime-video-canvas');
    setModelUrl(avatar.model_url ?? '');
    setAssetId(avatar.asset_id ?? '');
    setVideos({ ...avatar.video_states });
    setPosition({
      scale: avatar.scale,
      offset_x: avatar.offset_x,
      offset_y: avatar.offset_y,
    });
    setPositionDraft({
      scale: String(avatar.scale),
      offset_x: String(avatar.offset_x),
      offset_y: String(avatar.offset_y),
    });
  }, [avatar, hardware?.recommended_driver]);

  useEffect(() => {
    let active = true;
    void api.getConfig().then(({ config }) => {
      if (!active) return;
      setStageDecor(config.stage_decor ?? DEFAULT_STAGE_DECOR);
      setLiveEngine(config.live_engine ?? DEFAULT_LIVE_ENGINE);
    }).catch((cause: unknown) => {
      if (active) setError(messageFrom(cause));
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const refreshStatus = () => {
      void api.getLiveEngineStatus()
        .then((status) => {
          if (active) setEngineStatus(status);
        })
        .catch((cause: unknown) => {
          if (active) setEngineProbe(messageFrom(cause));
        });
    };
    refreshStatus();
    const timer = window.setInterval(refreshStatus, 4000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => () => {
    if (copyFeedbackTimer.current !== null) window.clearTimeout(copyFeedbackTimer.current);
  }, []);

  function refreshLiveEngineStatus() {
    void api.getLiveEngineStatus()
      .then(setEngineStatus)
      .catch((cause: unknown) => setEngineProbe(messageFrom(cause)));
  }

  function notifyStageConfigUpdated() {
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel('personacast_config');
        channel.postMessage({ type: 'config_updated', ts: Date.now() });
        channel.close();
      }
    } catch {
      // BroadcastChannel is unavailable in this browsing context.
    }
    frame.current?.contentWindow?.postMessage({ type: 'personacast_config_updated' }, window.location.origin);
    onSaved();
  }

  async function saveStageDecor() {
    setDecorBusy(true);
    setError('');
    setFeedback('');
    try {
      const result = await api.updateConfig({ stage_decor: stageDecor });
      setStageDecor(result.config.stage_decor);
      setFeedback('演播室氛围已应用');
      notifyStageConfigUpdated();
    } catch (cause) {
      setError(messageFrom(cause));
    } finally {
      setDecorBusy(false);
    }
  }

  async function uploadStageBackground(file: File | undefined) {
    if (!file) return;
    setDecorBusy(true);
    setError('');
    try {
      const uploaded = await api.uploadAsset({ file, category: 'background' });
      setStageDecor((current) => ({ ...current, background_preset: 'custom', background_url: uploaded.url }));
      setFeedback('背景素材已上传，请应用氛围保存');
    } catch (cause) {
      setError(messageFrom(cause));
    } finally {
      setDecorBusy(false);
    }
  }

  async function probeLiveEngine() {
    setEngineBusy(true);
    setEngineProbe('');
    try {
      const result = await api.probeLiveEngine({ base_url: liveEngine.base_url.trim() });
      setEngineProbe(result.message);
    } catch (cause) {
      setEngineProbe(messageFrom(cause));
    } finally {
      refreshLiveEngineStatus();
      setEngineBusy(false);
    }
  }

  async function saveLiveEngine() {
    setEngineBusy(true);
    setEngineProbe('');
    try {
      const result = await api.updateConfig({ live_engine: liveEngine });
      setLiveEngine(result.config.live_engine);
      setEngineProbe('LiveTalking 设置已保存');
      notifyStageConfigUpdated();
    } catch (cause) {
      setEngineProbe(messageFrom(cause));
    } finally {
      refreshLiveEngineStatus();
      setEngineBusy(false);
    }
  }

  async function interruptLiveEngine() {
    setEngineActionBusy(true);
    setActionFeedback('');
    try {
      const result = await api.interruptLiveEngine();
      const interrupted = result.interrupted === true;
      const sessionid = typeof result.sessionid === 'number' ? result.sessionid : null;
      setActionFeedback(interrupted
        ? sessionid === null ? '已打断当前播报。' : `已打断 Session #${sessionid}。`
        : '当前没有活动播报。');
    } catch (cause) {
      setActionFeedback(messageFrom(cause));
    } finally {
      refreshLiveEngineStatus();
      setEngineActionBusy(false);
    }
  }

  async function applyLiveTalkingAction(audiotype: number) {
    setEngineActionBusy(true);
    setActionFeedback('');
    try {
      const result = await api.triggerLiveEngineAction({ audiotype, reinit: true });
      setActionFeedback(result.message);
      setLastAppliedAudiotype(result.applied ? result.audiotype : null);
    } catch (cause) {
      setActionFeedback(messageFrom(cause));
    } finally {
      refreshLiveEngineStatus();
      setEngineActionBusy(false);
    }
  }

  async function applyCustomAudiotype() {
    if (customAudiotype.trim() === '') {
      setActionFeedback('请输入 0–99 的动作编号。');
      return;
    }
    const audiotype = Number(customAudiotype);
    if (!Number.isInteger(audiotype) || audiotype < 0 || audiotype > 99) {
      setActionFeedback('动作编号须为 0–99 的整数。');
      return;
    }
    await applyLiveTalkingAction(audiotype);
  }

  async function copyGpuCommand(key: string, command: string) {
    try {
      await navigator.clipboard.writeText(command);
      setCopiedCommand(key);
      if (copyFeedbackTimer.current !== null) window.clearTimeout(copyFeedbackTimer.current);
      copyFeedbackTimer.current = window.setTimeout(() => {
        setCopiedCommand('');
        copyFeedbackTimer.current = null;
      }, 1800);
    } catch (cause) {
      setEngineProbe(messageFrom(cause));
    }
  }

  const engineStatusLabel = !engineStatus?.enabled
    ? '未启用'
    : engineStatus.speaking
      ? engineStatus.active_sessionid === null
        ? '正在播报'
        : `正在播报 · Session #${engineStatus.active_sessionid}`
      : engineStatus.active_sessionid !== null
        ? `GPU 在线 · Session #${engineStatus.active_sessionid}`
        : '等待舞台握手';
  const engineStatusTone = !engineStatus?.enabled
    ? 'is-off'
    : engineStatus.speaking
      ? 'is-speaking'
      : engineStatus.active_sessionid === null
        ? 'is-waiting'
        : 'is-online';
  useEffect(() => {
    const receive = (event: MessageEvent<unknown>) => {
      if (
        event.origin !== window.location.origin ||
        event.source !== frame.current?.contentWindow ||
        typeof event.data !== 'object' ||
        event.data === null
      ) {
        return;
      }
      const data = event.data as { type?: unknown; fps?: unknown };
      if (data.type === 'personacast_preview_fps' && typeof data.fps === 'number') {
        setFps(data.fps);
      }
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, []);

  function preview(nextEmotion: Emotion, nextMotion: Motion) {
    frame.current?.contentWindow?.postMessage(
      {
        type: 'personacast_preview_motion',
        emotion: nextEmotion,
        motion: nextMotion,
      },
      window.location.origin,
    );
  }

  function currentAvatar(overrides: Partial<AvatarState> = {}): AvatarState {
    const normalizedModelUrl = modelUrl.trim();
    const normalizedAssetId = assetId.trim();
    return {
      avatar_type: type,
      asset_id: normalizedModelUrl ? null : normalizedAssetId || null,
      model_url: normalizedModelUrl || null,
      real_driver: type === 'real_human' ? driver : null,
      video_states: videos,
      scale: appliedAvatar.scale,
      offset_x: appliedAvatar.offset_x,
      offset_y: appliedAvatar.offset_y,
      ...overrides,
    };
  }

  async function applyAvatar(
    next: AvatarState,
    label: string,
    sync: 'all' | 'selection' | 'framing' = 'all',
  ) {
    setBusy(true);
    setError('');
    setFeedback('');
    localAvatarWrite.current = next;
    try {
      const result = await api.updateAvatar(next);
      const acknowledged = result.avatar;
      localAvatarWrite.current = acknowledged;
      setAppliedAvatar(acknowledged);
      if (sync === 'all' || sync === 'selection') {
        setType(acknowledged.avatar_type);
        setDriver(acknowledged.real_driver ?? driver);
        setModelUrl(acknowledged.model_url ?? '');
        setAssetId(acknowledged.asset_id ?? '');
        setVideos({ ...acknowledged.video_states });
      }
      if (sync === 'all' || sync === 'framing') {
        setPosition({
          scale: acknowledged.scale,
          offset_x: acknowledged.offset_x,
          offset_y: acknowledged.offset_y,
        });
        setPositionDraft({
          scale: String(acknowledged.scale),
          offset_x: String(acknowledged.offset_x),
          offset_y: String(acknowledged.offset_y),
        });
      }
      setFeedback(label);
      onSaved();
    } catch (cause) {
      localAvatarWrite.current = null;
      setError(messageFrom(cause));
    } finally {
      setBusy(false);
    }
  }

  async function chooseBuiltIn(preset: (typeof BUILT_INS)[number]) {
    if (busy) return;
    const next: AvatarState = {
      ...appliedAvatar,
      avatar_type: preset.id,
      asset_id: null,
      model_url: preset.modelPath === null ? null : `${SIDECAR_ORIGIN}${preset.modelPath}`,
      real_driver: preset.id === 'real_human'
        ? hardware?.recommended_driver ?? 'realtime-video-canvas'
        : null,
    };
    await applyAvatar(next, `已应用 ${preset.title}`, 'selection');
  }

  async function upload(
    file: File | undefined,
    category: 'vrm' | 'live2d' | 'real_image' | 'real_video',
  ) {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      const uploaded = await api.uploadAsset({ file, category });
      if (category === 'real_video') {
        const nextVideos = { ...videos, [videoSlot]: uploaded.url };
        setVideos(nextVideos);
        const nextType = 'real_human';
        const media = appliedAvatar.avatar_type === 'real_human'
          ? { asset_id: appliedAvatar.asset_id, model_url: appliedAvatar.model_url }
          : { asset_id: null, model_url: 'http://127.0.0.1:8765/demo/portrait.webp' };
        const next: AvatarState = {
          ...appliedAvatar,
          ...media,
          avatar_type: nextType,
          real_driver: driver,
          video_states: nextVideos,
        };
        setType(nextType);
        setModelUrl(next.model_url ?? '');
        setAssetId('');
        await applyAvatar(next, `已上传并应用${MOTION_LABELS[videoSlot]}视频`, 'selection');
        return;
      }
      const nextType = category === 'real_image' ? 'real_human' : category;
      const next: AvatarState = {
        ...appliedAvatar,
        avatar_type: nextType,
        asset_id: null,
        model_url: uploaded.url,
        real_driver: nextType === 'real_human' ? driver : null,
      };
      setType(nextType);
      setModelUrl(uploaded.url);
      setAssetId('');
      await applyAvatar(next, `已上传并应用 ${uploaded.filename}`, 'selection');
    } catch (cause) {
      setError(messageFrom(cause));
      setBusy(false);
    }
  }

  function applyFraming() {
    if (
      positionDraft.scale.trim() === '' ||
      positionDraft.offset_x.trim() === '' ||
      positionDraft.offset_y.trim() === ''
    ) {
      setError('构图参数不能为空。');
      return;
    }
    const scale = Number(positionDraft.scale);
    const offsetX = Number(positionDraft.offset_x);
    const offsetY = Number(positionDraft.offset_y);
    if (
      !Number.isFinite(scale) ||
      scale < 0.1 ||
      scale > 4 ||
      !Number.isInteger(offsetX) ||
      offsetX < -1920 ||
      offsetX > 1920 ||
      !Number.isInteger(offsetY) ||
      offsetY < -1080 ||
      offsetY > 1080
    ) {
      setError('构图参数无效。缩放需为 0.1–4，水平偏移为 -1920–1920 的整数，垂直偏移为 -1080–1080 的整数。');
      return;
    }
    const nextPosition = { scale, offset_x: offsetX, offset_y: offsetY };
    setPosition(nextPosition);
    void applyAvatar({ ...appliedAvatar, ...nextPosition }, '构图已应用', 'framing');
  }

  function resetFraming() {
    if (busy) return;
    void applyAvatar(
      { ...appliedAvatar, scale: 1, offset_x: 0, offset_y: 0 },
      '构图已归位',
      'framing',
    );
  }

  async function applyAdvanced() {
    if (busy) return;
    const hasModelUrl = modelUrl.trim() !== '';
    const hasAssetId = assetId.trim() !== '';
    const retainedAssetMatchesType = hasAssetId &&
      assetId === appliedAvatar.asset_id &&
      type === appliedAvatar.avatar_type;

    if (hasModelUrl && hasAssetId) {
      setError('形象素材地址与素材 ID 只能保留一项。');
      setFeedback('');
      return;
    }
    if (hasAssetId && !retainedAssetMatchesType) {
      setError('已保存素材与所选形象类型不兼容，请选择匹配类型或上传对应素材。');
      setFeedback('');
      return;
    }
    if (type === 'vrm' && hasModelUrl && !hasFileExtension(modelUrl, ['.vrm'])) {
      setError('VRM 形象地址必须指向 .vrm 文件。');
      setFeedback('');
      return;
    }
    if (type === 'live2d' && hasModelUrl && !hasFileExtension(modelUrl, ['.model3.json'])) {
      setError('Live2D 形象地址必须指向 model3.json 文件。');
      setFeedback('');
      return;
    }
    if (type === 'real_human') {
      const isImage = hasModelUrl && hasFileExtension(modelUrl, ['.png', '.jpg', '.jpeg', '.webp']);
      const isVideoModel = hasModelUrl && hasFileExtension(modelUrl, ['.mp4', '.webm', '.mov']);
      const talkVideoUrl = videos.talk;
      const hasTalkVideo = Boolean(talkVideoUrl && hasFileExtension(talkVideoUrl, ['.mp4', '.webm', '.mov']));
      const hasInvalidVideoState = slots.some((slot) => {
        const url = videos[slot];
        return Boolean(url && !hasFileExtension(url, ['.mp4', '.webm', '.mov']));
      });
      const hasRealHumanAsset = retainedAssetMatchesType && appliedAvatar.avatar_type === 'real_human';

      if (hasModelUrl && !isImage && !(isVideoModel && hasTalkVideo)) {
        setError('真人形象地址必须是图片，或与有效 talk 状态视频匹配的真人视频。');
        setFeedback('');
        return;
      }
      if (hasInvalidVideoState) {
        setError('真人状态视频需使用 MP4、WebM 或 MOV 文件。');
        setFeedback('');
        return;
      }
      if (!hasModelUrl && !hasAssetId) {
        setError('真人形象需要保留图片地址或已保存的真人素材 ID。');
        setFeedback('');
        return;
      }
      if (!isImage && !hasRealHumanAsset && !(isVideoModel && hasTalkVideo)) {
        setError('真人形象需要图片、有效真人状态视频或已保存的真人素材。');
        setFeedback('');
        return;
      }
    }

    setError('');
    setFeedback('');
    await applyAvatar(currentAvatar(), '高级配置已应用');
  }

  async function takePreview(nextEmotion: Emotion, nextMotion: Motion) {
    setEmotion(nextEmotion);
    setMotion(nextMotion);
    preview(nextEmotion, nextMotion);
    if (!sessionActive || previewBusy) return;
    setPreviewBusy(true);
    setError('');
    setFeedback('已在本地预览，并请求当前舞台接管播报。');
    try {
      await api.operatorTakeover({
        action: 'speak_text',
        text: '你好，这是一段动作与表情现场联调预览。',
        emotion: nextEmotion,
        motion: nextMotion,
        ui: 'none',
        interrupt: true,
      });
    } catch (cause) {
      setError(messageFrom(cause));
    } finally {
      setPreviewBusy(false);
    }
  }

  const configuredVideos = slots.filter((slot) => Boolean(videos[slot])).length;
  const activePreset = findBuiltInAvatar({ avatar_type: type, model_url: modelUrl, asset_id: assetId });
  function renderPreset(preset: BuiltInAvatar) {
    const active = preset === activePreset;
    return (
      <button
        key={preset.title}
        type="button"
        className={`pc-avatar-preset${active ? ' is-active' : ''}`}
        aria-pressed={active}
        disabled={busy}
        onClick={() => void chooseBuiltIn(preset)}
      >
        {preset.thumbnailUrl ? (
          <img
            className="pc-avatar-thumbnail"
            src={mediaUrl(preset.thumbnailUrl)}
            alt=""
          />
        ) : (
          <span className="pc-avatar-thumbnail" aria-label="Seed-san 3D VRM 预览">
            <span style={{
              display: 'grid',
              gap: 3,
              justifyItems: 'center',
              padding: '7px 5px',
              border: '1px solid #a9c7ff88',
              borderRadius: 8,
              background: 'linear-gradient(145deg, #4b648f, #18253d 72%)',
              boxShadow: '0 5px 14px #080d18aa',
              color: '#edf4ff',
              fontFamily: 'DM Sans, sans-serif',
              lineHeight: 1.1,
            }}>
              <strong style={{ fontSize: 10, letterSpacing: '.04em' }}>Seed-san</strong>
              <small style={{ color: '#b8c9e5', fontSize: 8 }}>3D · VRM</small>
            </span>
          </span>
        )}
        <span className="pc-avatar-preset-copy">
          <strong>{preset.title}</strong>
          <small>{preset.subtitle}</small>
          <em className="pc-avatar-preset-badge">{preset.badge}</em>
        </span>
      </button>
    );
  }

  return (
    <section className="pc-avatar-studio">
      <div className="pc-avatar-studio-grid">
        <div className="pc-avatar-editor">
          <header className="pc-heading">
            <div>
              <p className="pc-eyebrow">AVATAR STUDIO</p>
              <h2>形象工作室</h2>
            </div>
            <span className="pc-muted">选择即应用</span>
          </header>

          <section className="pc-avatar-card pc-avatar-preset-card" aria-label="预设形象">
            <div className="pc-avatar-section-heading">
              <div>
                <h3>预设形象</h3>
                <p>选择内置主播形象，立即应用到预览舞台。</p>
              </div>
            </div>
            <div className="pc-avatar-preset-group">
              <h4>真人主播</h4>
              <div className="pc-avatar-presets pc-avatar-presets--3">
                {BUILT_INS.filter((preset) => preset.group === 'real').map(renderPreset)}
              </div>
            </div>
            <div className="pc-avatar-preset-group">
              <h4>虚拟主播 · 2D / 3D</h4>
              <div className="pc-avatar-presets pc-avatar-presets--2">
                {BUILT_INS.filter((preset) => preset.group === 'virtual').map(renderPreset)}
              </div>
            </div>
          </section>

          <section className="pc-avatar-card pc-avatar-upload-card" aria-label="上传自定义形象">
            <div className="pc-avatar-section-heading">
              <div>
                <h3>上传形象素材</h3>
                <p>可上传真人照片、VRM 模型或 Live2D 模型包。</p>
              </div>
            </div>
            <div className="pc-avatar-upload-bar">
              <button type="button" className="pc-compact" disabled={busy} onClick={() => realImageInput.current?.click()}>
                上传真人照片
              </button>
              <button type="button" className="pc-compact" disabled={busy} onClick={() => vrmInput.current?.click()}>
                上传 VRM 模型 (.vrm)
              </button>
              <button type="button" className="pc-compact" disabled={busy} onClick={() => live2dInput.current?.click()}>
                上传 Live2D (.zip)
              </button>
            </div>
          </section>

          <input
            ref={vrmInput}
            hidden
            type="file"
            accept=".vrm"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              void upload(file, 'vrm');
            }}
          />
          <input
            ref={live2dInput}
            hidden
            type="file"
            accept=".zip"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              void upload(file, 'live2d');
            }}
          />
          <input
            ref={realImageInput}
            hidden
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              void upload(file, 'real_image');
            }}
          />

          <section className="pc-avatar-card pc-avatar-framing">
            <div className="pc-heading">
              <h3>构图</h3>
              <span className="pc-muted">舞台像素偏移</span>
            </div>
            <div className="pc-slider-field">
              <label htmlFor="avatar-scale">缩放</label>
              <div className="pc-slider-control">
                <input
                  id="avatar-scale"
                  type="range"
                  min="0.5"
                  max="2"
                  step="0.01"
                  value={Math.min(2, Math.max(0.5, position.scale))}
                  onChange={(event) => {
                    const value = event.target.value;
                    setPositionDraft((current) => ({ ...current, scale: value }));
                    setPosition((current) => ({ ...current, scale: Number(value) }));
                  }}
                />
                <input
                  aria-label="缩放数值"
                  type="number"
                  min="0.1"
                  max="4"
                  step="0.01"
                  value={positionDraft.scale}
                  onChange={(event) => {
                    const value = event.target.value;
                    setPositionDraft((current) => ({ ...current, scale: value }));
                    const parsed = Number(value);
                    if (value.trim() !== '' && Number.isFinite(parsed)) {
                      setPosition((current) => ({ ...current, scale: parsed }));
                    }
                  }}
                />
              </div>
            </div>
            <div className="pc-slider-field">
              <label htmlFor="avatar-offset-x">水平偏移</label>
              <div className="pc-slider-control">
                <input
                  id="avatar-offset-x"
                  type="range"
                  min="-480"
                  max="480"
                  step="1"
                  value={Math.min(480, Math.max(-480, position.offset_x))}
                  onChange={(event) => {
                    const value = event.target.value;
                    setPositionDraft((current) => ({ ...current, offset_x: value }));
                    setPosition((current) => ({ ...current, offset_x: Number(value) }));
                  }}
                />
                <input
                  aria-label="水平偏移数值"
                  type="number"
                  min="-1920"
                  max="1920"
                  step="1"
                  value={positionDraft.offset_x}
                  onChange={(event) => {
                    const value = event.target.value;
                    setPositionDraft((current) => ({ ...current, offset_x: value }));
                    const parsed = Number(value);
                    if (value.trim() !== '' && Number.isFinite(parsed)) {
                      setPosition((current) => ({ ...current, offset_x: parsed }));
                    }
                  }}
                />
              </div>
            </div>
            <div className="pc-slider-field">
              <label htmlFor="avatar-offset-y">垂直偏移</label>
              <div className="pc-slider-control">
                <input
                  id="avatar-offset-y"
                  type="range"
                  min="-360"
                  max="360"
                  step="1"
                  value={Math.min(360, Math.max(-360, position.offset_y))}
                  onChange={(event) => {
                    const value = event.target.value;
                    setPositionDraft((current) => ({ ...current, offset_y: value }));
                    setPosition((current) => ({ ...current, offset_y: Number(value) }));
                  }}
                />
                <input
                  aria-label="垂直偏移数值"
                  type="number"
                  min="-1080"
                  max="1080"
                  step="1"
                  value={positionDraft.offset_y}
                  onChange={(event) => {
                    const value = event.target.value;
                    setPositionDraft((current) => ({ ...current, offset_y: value }));
                    const parsed = Number(value);
                    if (value.trim() !== '' && Number.isFinite(parsed)) {
                      setPosition((current) => ({ ...current, offset_y: parsed }));
                    }
                  }}
                />
              </div>
            </div>
            <div className="pc-avatar-actions">
              <button type="button" className="pc-compact" disabled={busy} onClick={resetFraming}>
                一键归位
              </button>
              <button type="button" className="pc-primary" disabled={busy} onClick={applyFraming}>
                应用构图
              </button>
            </div>
          </section>

          <section className="pc-avatar-card pc-decor-card pc-stage-decor" aria-label="演播室氛围包装">
            <div className="pc-avatar-section-heading">
              <div>
                <h3>舞台包装</h3>
                <p>组合背景、粒子、柔光与直播间标题。</p>
              </div>
            </div>
            <div className="pc-stage-decor-presets">
              {STAGE_BACKGROUND_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={stageDecor.background_preset === preset ? 'is-selected' : ''}
                  aria-pressed={stageDecor.background_preset === preset}
                  disabled={decorBusy}
                  onClick={() => setStageDecor((current) => ({ ...current, background_preset: preset }))}
                >
                  {STAGE_BACKGROUND_LABELS[preset]}
                </button>
              ))}
            </div>
            {stageDecor.background_preset === 'custom' && (
              <div className="pc-stage-decor-upload">
                <input
                  ref={decorInput}
                  hidden
                  type="file"
                  accept="image/png,image/jpeg,image/webp,video/mp4,video/webm"
                  disabled={decorBusy}
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    void uploadStageBackground(file);
                  }}
                />
                <button type="button" className="pc-compact" disabled={decorBusy} onClick={() => decorInput.current?.click()}>
                  上传图片 / 视频背景
                </button>
                <span>{stageDecor.background_url ? '已选择自定义素材' : '支持图片或视频'}</span>
              </div>
            )}
            <div className="pc-stage-decor-effects" role="group" aria-label="粒子特效">
              {STAGE_PARTICLE_EFFECTS.map((effect) => (
                <button
                  key={effect}
                  type="button"
                  className={stageDecor.particle_effect === effect ? 'is-selected' : ''}
                  aria-pressed={stageDecor.particle_effect === effect}
                  disabled={decorBusy}
                  onClick={() => setStageDecor((current) => ({ ...current, particle_effect: effect }))}
                >
                  {STAGE_PARTICLE_LABELS[effect]}
                </button>
              ))}
            </div>
            <label className="pc-stage-decor-toggle">
              <input
                type="checkbox"
                checked={stageDecor.vignette_glow}
                disabled={decorBusy}
                onChange={(event) => setStageDecor((current) => ({ ...current, vignette_glow: event.target.checked }))}
              />
              柔光暗角
            </label>
            <label className="pc-stage-decor-toggle">
              <input
                type="checkbox"
                checked={stageDecor.banner_enabled}
                disabled={decorBusy}
                onChange={(event) => setStageDecor((current) => ({ ...current, banner_enabled: event.target.checked }))}
              />
              直播间顶部氛围大字
            </label>
            <div className="pc-fields">
              <label>
                主标题
                <input maxLength={60} value={stageDecor.banner_title} disabled={decorBusy} onChange={(event) => setStageDecor((current) => ({ ...current, banner_title: event.target.value }))} />
              </label>
              <label>
                副标题
                <input maxLength={100} value={stageDecor.banner_subtitle} disabled={decorBusy} onChange={(event) => setStageDecor((current) => ({ ...current, banner_subtitle: event.target.value }))} />
              </label>
            </div>
            <button type="button" className="pc-primary pc-stage-decor-apply" disabled={decorBusy} onClick={() => void saveStageDecor()}>
              {decorBusy ? '保存中…' : '应用氛围'}
            </button>
          </section>

          <section className="pc-avatar-card pc-avatar-driver-settings" aria-label="驱动设置">
            <div className="pc-avatar-section-heading">
              <div>
                <h3>驱动设置</h3>
                <p>配置真人渲染、LiveTalking 服务与动作素材。</p>
              </div>
            </div>
            <section className="pc-gpu-workbench" aria-label="LiveTalking GPU 全身真人引擎">
              <header className="pc-gpu-workbench-header">
                <div>
                  <p className="pc-eyebrow">LIVETALKING · WEBRTC</p>
                  <h3>LiveTalking GPU 全身真人引擎（推荐正式开播）</h3>
                </div>
                <span className={`pc-gpu-status-pill ${engineStatusTone}`} role="status">
                  <i aria-hidden="true" />{engineStatusLabel}
                </span>
              </header>
              <div className="pc-gpu-settings-grid">
                <label className="pc-gpu-toggle">
                  <input type="checkbox" checked={liveEngine.enabled} disabled={engineBusy} onChange={(event) => setLiveEngine((current) => ({ ...current, enabled: event.target.checked }))} />
                  启用 GPU 全身真人引擎
                </label>
                <label className="pc-gpu-toggle">
                  <input type="checkbox" checked={liveEngine.push_audio} disabled={engineBusy} onChange={(event) => setLiveEngine((current) => ({ ...current, push_audio: event.target.checked }))} />
                  推送火山语音同步口型
                </label>
                <label className="pc-gpu-url">
                  LiveTalking 服务地址
                  <input value={liveEngine.base_url} disabled={engineBusy} onChange={(event) => setLiveEngine((current) => ({ ...current, base_url: event.target.value }))} placeholder="http://127.0.0.1:8010" />
                </label>
              </div>
              <div className="pc-gpu-button-row">
                <button type="button" className="pc-compact" disabled={engineBusy} onClick={() => void probeLiveEngine()}>{engineBusy ? '测试中…' : '测试连通'}</button>
                <button type="button" className="pc-primary pc-compact" disabled={engineBusy} onClick={() => void saveLiveEngine()}>{engineBusy ? '保存中…' : '保存引擎设置'}</button>
                <button type="button" className="pc-danger pc-compact" disabled={engineActionBusy} onClick={() => void interruptLiveEngine()}>{engineActionBusy ? '处理中…' : '紧急打断播报'}</button>
              </div>
              {(actionFeedback || engineProbe) && (
                <p className="pc-gpu-feedback" role="status">{actionFeedback || engineProbe}</p>
              )}

              <div className="pc-gpu-actions-bar">
                <h4>实时动作编排遥控（LiveTalking /set_audiotype）</h4>
                <div className="pc-gpu-action-presets">
                  {LIVE_TALKING_ACTIONS.map(({ audiotype }) => (
                    <button
                      key={audiotype}
                      type="button"
                      className={engineStatus?.current_audiotype === audiotype || lastAppliedAudiotype === audiotype ? 'is-active' : ''}
                      aria-pressed={engineStatus?.current_audiotype === audiotype || lastAppliedAudiotype === audiotype}
                      disabled={engineActionBusy || !engineStatus?.enabled}
                      onClick={() => void applyLiveTalkingAction(audiotype)}
                    >
                      {audiotype} · {LIVE_TALKING_ACTION_LABELS[audiotype]}
                    </button>
                  ))}
                </div>
                <div className="pc-gpu-custom-action">
                  <label htmlFor="livetalking-custom-audiotype">自定义编号</label>
                  <input
                    id="livetalking-custom-audiotype"
                    type="number"
                    min={0}
                    max={99}
                    step={1}
                    value={customAudiotype}
                    onChange={(event) => setCustomAudiotype(event.target.value)}
                    aria-label="自定义 LiveTalking 动作编号"
                  />
                  <button type="button" className="pc-compact" disabled={engineActionBusy || !engineStatus?.enabled} onClick={() => void applyCustomAudiotype()}>切换</button>
                </div>
              </div>
            </section>

            <details className="pc-advanced-drawer pc-gpu-guide">
              <summary>3 步一键启动 4090 / Windows 显卡引擎（AutoDL · 恒源云 · Win 独显）</summary>
              <div className="pc-advanced-content">
                <div className="pc-gpu-guide-tabs" role="tablist" aria-label="GPU 部署指南">
                  <button type="button" role="tab" aria-controls="pc-gpu-guide-cloud" aria-selected={guideTab === 'cloud'} className={guideTab === 'cloud' ? 'is-active' : ''} onClick={() => setGuideTab('cloud')}>云端 GPU（AutoDL / 恒源云）</button>
                  <button type="button" role="tab" aria-controls="pc-gpu-guide-windows" aria-selected={guideTab === 'windows'} className={guideTab === 'windows' ? 'is-active' : ''} onClick={() => setGuideTab('windows')}>本机 Windows N 卡</button>
                </div>
                {guideTab === 'cloud' ? (
                  <div id="pc-gpu-guide-cloud" className="pc-gpu-guide-steps" role="tabpanel">
                    <p><strong>1.</strong> 在仓库的 <code>deploy/gpu-worker/raw_videos/</code> 放入 <code>anchor.mp4</code>，并按需把动作视频放入 <code>raw_videos/actions/*.mp4</code>。</p>
                    <div className="pc-gpu-cmd-box"><pre><code>mkdir -p deploy/gpu-worker/raw_videos/actions</code></pre><button type="button" className="pc-compact" onClick={() => void copyGpuCommand('cloud-prepare', 'mkdir -p deploy/gpu-worker/raw_videos/actions')}>{copiedCommand === 'cloud-prepare' ? '已复制' : '复制'}</button></div>
                    <p><strong>2.</strong> 在 AutoDL / 恒源云 GPU 实例的仓库根目录运行一键部署。脚本会配置 Python 与模型、克隆 LiveTalking、调用素材预处理，再于 <code>8010</code> 端口启动服务。</p>
                    <div className="pc-gpu-cmd-box"><pre><code>bash deploy/gpu-worker/oneclick-autodl.sh</code></pre><button type="button" className="pc-compact" onClick={() => void copyGpuCommand('cloud-start', 'bash deploy/gpu-worker/oneclick-autodl.sh')}>{copiedCommand === 'cloud-start' ? '已复制' : '复制'}</button></div>
                    <p><strong>3.</strong> 用平台端口映射，或从本地建立 SSH 转发，然后把服务地址填为 <code>http://127.0.0.1:8010</code>。</p>
                    <div className="pc-gpu-cmd-box"><pre><code>ssh -CNg -L 8010:127.0.0.1:8010 -p &lt;ssh_port&gt; root@&lt;host&gt;</code></pre><button type="button" className="pc-compact" onClick={() => void copyGpuCommand('cloud-tunnel', 'ssh -CNg -L 8010:127.0.0.1:8010 -p <ssh_port> root@<host>')}>{copiedCommand === 'cloud-tunnel' ? '已复制' : '复制'}</button></div>
                  </div>
                ) : (
                  <div id="pc-gpu-guide-windows" className="pc-gpu-guide-steps" role="tabpanel">
                    <p><strong>1.</strong> 安装 NVIDIA 驱动、WSL2 与 Docker Desktop，并在仓库的 <code>deploy/gpu-worker/raw_videos/</code> 放入 <code>anchor.mp4</code> 和可选的 <code>raw_videos/actions/*.mp4</code>。</p>
                    <p><strong>2.</strong> 在 WSL2 GPU worker 环境先准备好 LiveTalking 代码仓库、模型权重和 Python 依赖，再从仓库根目录运行素材预处理。处理结果会生成供 Windows 一键启动脚本使用的头像与动作帧。</p>
                    <div className="pc-gpu-cmd-box"><pre><code>cd deploy/gpu-worker &amp;&amp; bash prepare-videos.sh</code></pre><button type="button" className="pc-compact" onClick={() => void copyGpuCommand('windows-prepare', 'cd deploy/gpu-worker && bash prepare-videos.sh')}>{copiedCommand === 'windows-prepare' ? '已复制' : '复制'}</button></div>
                    <p><strong>3.</strong> 回到 Windows PowerShell，在 PersonaCast 仓库根目录运行一键部署脚本，等待服务完成预热后连接 <code>http://127.0.0.1:8010</code>。</p>
                    <div className="pc-gpu-cmd-box"><pre><code>powershell -ExecutionPolicy Bypass -File deploy\gpu-worker\oneclick-windows.ps1</code></pre><button type="button" className="pc-compact" onClick={() => void copyGpuCommand('windows-start', 'powershell -ExecutionPolicy Bypass -File deploy\\gpu-worker\\oneclick-windows.ps1')}>{copiedCommand === 'windows-start' ? '已复制' : '复制'}</button></div>
                  </div>
                )}
              </div>
            </details>

            <details className="pc-advanced-drawer">
              <summary>高级：真人驱动与自定义多状态视频素材（已配 {configuredVideos}/8）</summary>
              <div className="pc-advanced-content">
                <div className="pc-fields">
                  <label>
                    形象类型
                    <select
                      value={type}
                      disabled={busy}
                      onChange={(event) => {
                        setType(event.target.value as AvatarState['avatar_type']);
                        setError('');
                        setFeedback('形象类型已更改，尚未应用。检查素材后点击“应用高级配置”生效。');
                      }}
                    >
                      {AVATAR_TYPES.map((item) => (
                        <option key={item} value={item}>
                          {item === 'vrm' ? 'VRM' : item === 'live2d' ? 'Live2D' : '真人'}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    真人驱动
                    <select
                      value={driver}
                      disabled={busy || type !== 'real_human'}
                      onChange={(event) => setDriver(event.target.value as RealDriver)}
                    >
                      {REAL_DRIVERS.map((item) => (
                        <option
                          key={item}
                          value={item}
                          disabled={Boolean(hardware && !hardware.available_drivers.includes(item))}
                        >
                          {item}{hardware?.recommended_driver === item ? ' · 推荐' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="pc-wide">
                  模型 / 图片地址
                  <input
                    value={modelUrl}
                    onChange={(event) => {
                      setModelUrl(event.target.value);
                      setAssetId('');
                    }}
                    placeholder="http://127.0.0.1:8765/media/..."
                  />
                </label>
                {hardware && (
                  <p className="pc-muted">
                    可用硬件驱动：{hardware.available_drivers.join('、') || '仅 realtime-video-canvas'}
                  </p>
                )}
                <div className="pc-video-grid">
                  {slots.map((slot) => (
                    <label key={slot}>
                      {MOTION_LABELS[slot]}
                      <input
                        value={videos[slot] ?? ''}
                        onChange={(event) => {
                          setVideos((current) => ({ ...current, [slot]: event.target.value || null }));
                        }}
                        placeholder="未配置"
                      />
                    </label>
                  ))}
                </div>
                <div className="pc-actions">
                  <select
                    className="pc-compact"
                    value={videoSlot}
                    disabled={busy}
                    onChange={(event) => setVideoSlot(event.target.value as Slot)}
                  >
                    {slots.map((slot) => (
                      <option key={slot} value={slot}>{MOTION_LABELS[slot]}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="pc-compact"
                    disabled={busy}
                    onClick={() => realVideoInput.current?.click()}
                  >
                    上传状态视频
                  </button>
                  <button
                    type="button"
                    className="pc-primary"
                    disabled={busy}
                    onClick={() => void applyAdvanced()}
                  >
                    应用高级配置
                  </button>
                </div>
                <input
                  ref={realVideoInput}
                  hidden
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime"
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    void upload(file, 'real_video');
                  }}
                />
              </div>
            </details>
          </section>
          {error && <p className="pc-error" role="alert">{error}</p>}
          {feedback && <p className="pc-success" role="status">{feedback}</p>}
        </div>

        <aside className="pc-avatar-preview">
          <div className="pc-avatar-preview-frame">
            <iframe ref={frame} title="形象实时预览" src={stageUrl({ preview: true })} />
            <span className="pc-avatar-fps">
              {fps === null ? 'FPS —' : `${fps} FPS`}
            </span>
          </div>
          <section className="pc-avatar-tester" aria-label="动作与表情现场联调">
            <div className="pc-heading">
              <h3>快速动作测试</h3>
              <span className="pc-muted">
                {sessionActive ? '点击将接管当前播报' : '本地预览'}
              </span>
            </div>
            <div className="pc-action-group">
              <strong>情绪</strong>
              <div>
                {QUICK_EMOTIONS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={emotion === value ? 'is-selected pc-compact' : 'pc-compact'}
                    disabled={previewBusy}
                    onClick={() => void takePreview(value, motion)}
                  >
                    {EMOTION_LABELS[value]}
                  </button>
                ))}
              </div>
            </div>
            <div className="pc-action-group">
              <strong>动作</strong>
              <div>
                {MOTIONS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={motion === value ? 'is-selected pc-compact' : 'pc-compact'}
                    disabled={previewBusy}
                    onClick={() => void takePreview(emotion, value)}
                  >
                    {MOTION_LABELS[value]}
                  </button>
                ))}
              </div>
            </div>
          </section>
        </aside>
      </div>
    </section>
  );
}
