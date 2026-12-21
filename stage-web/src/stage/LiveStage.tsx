import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { api, CONTRACT_MAJOR, mediaUrl } from '@/lib/api';
import { useAudioQueue } from '@/hooks/useAudioQueue';
import { useStageSocket } from '@/hooks/useStageSocket';
import type {
  AudioChunk,
  Chapter,
  Config,
  CtrlEvent,
  Emotion,
  HighlightPriceUIData,
  Motion,
  Product,
  PlatformLayout,
  RealFrame,
  ServerMessage,
  Story,
  StoryState,
  StateSnapshot,
  StageClipPayload,
  SubtitleDelta,
} from '@/types/contract';
import { AvatarCanvas, type StagePerformance } from './AvatarCanvas';
import { CouponBadge } from './CouponBadge';
import { ProductCard } from './ProductCard';
import { SubtitleOverlay } from './SubtitleOverlay';
import { VoteOverlay } from './VoteOverlay';
import { StageParticles } from './StageParticles';

const stageParams = new URLSearchParams(window.location.search);
const transparent = stageParams.get('transparent') === '1';
const preview = stageParams.get('preview') === '1';
const STAGE_CLIP_LABELS = {
  dance: '才艺演出',
  showcase: '展示商品',
  usage: '实测使用',
  gesture: '互动手势',
  idle: '待机循环',
  talk: '口播动作',
} as const;

function stageClipTitle(clip: StageClipPayload): string {
  const prefix = clip.category ? STAGE_CLIP_LABELS[clip.category] : '舞台实演';
  const title = clip.title.trim();
  if (!title || title.startsWith(prefix)) return title || prefix;
  return `${prefix} · ${title}`;
}

export function LiveStage() {
  type OverlayTimerKey = 'highlight_price' | 'show_coupon' | 'flash_alert' | 'danmaku';

  const [layout, setLayout] = useState<PlatformLayout>(() =>
    stageParams.get('layout') === 'portrait' ? 'portrait' : 'landscape',
  );
  const [showAiBadge, setShowAiBadge] = useState<boolean>(() => {
    const initialLayout: PlatformLayout =
      stageParams.get('layout') === 'portrait' ? 'portrait' : 'landscape';
    const aiBadgeParam = stageParams.get('ai_badge');
    return aiBadgeParam === '1' || (aiBadgeParam === null && initialLayout === 'portrait');
  });
  const [viewport, setViewport] = useState({
    width: Math.max(window.innerWidth, 1),
    height: Math.max(window.innerHeight, 1),
  });
  const [webgl2] = useState(
    () => document.createElement('canvas').getContext('webgl2') !== null,
  );
  const [health, setHealth] = useState<'checking' | 'ready' | 'blocked'>('checking');
  const [healthError, setHealthError] = useState('');
  const [subtitle, setSubtitle] = useState<SubtitleDelta | null>(null);
  const [product, setProduct] = useState<Product | null>(null);
  const [activeStageClip, setActiveStageClip] = useState<StageClipPayload | null>(null);
  const [productVisible, setProductVisible] = useState(false);
  const [highlightPrice, setHighlightPrice] = useState<HighlightPriceUIData | null>(null);
  const [couponVisible, setCouponVisible] = useState(false);
  const [couponText, setCouponText] = useState('');
  const [alert, setAlert] = useState<{
    text: string;
    level: string;
  } | null>(null);
  const [danmaku, setDanmaku] = useState('');
  const [voteState, setVoteState] = useState<StoryState | null>(null);
  const [votePrompt, setVotePrompt] = useState('');
  const [stories, setStories] = useState<Story[]>([]);
  const [config, setConfig] = useState<Config | null>(null);
  const [previewMuted, setPreviewMuted] = useState<boolean>(() => preview);
  const [fps, setFps] = useState(0);
  const [audioError, setAudioError] = useState('');
  const [audioContextState, setAudioContextState] = useState<string>('uninitialized');
  const [engineStatus, setEngineStatus] = useState<'off' | 'connecting' | 'connected' | 'fallback'>('off');
  const [engineRetryNonce, setEngineRetryNonce] = useState(0);
  const [engineStream, setEngineStream] = useState<MediaStream | null>(null);
  const [motion, setMotion] = useState<Motion>('idle');
  const [emotion, setEmotion] = useState<Emotion>('neutral');
  const [motionAt, setMotionAt] = useState(0);
  const latestFrame = useRef<RealFrame | null>(null);
  const stageBgmRef = useRef<HTMLAudioElement | null>(null);
  const engineVideoRef = useRef<HTMLVideoElement | null>(null);
  const engineAudioActiveRef = useRef(false);
  const stageBgmClipRef = useRef<StageClipPayload | null>(null);
  const gaze = useRef({ x: 0, y: 0 });
  const timersRef = useRef<Record<OverlayTimerKey, number | null>>({
    highlight_price: null,
    show_coupon: null,
    flash_alert: null,
    danmaku: null,
  });
  const snapshotRef = useRef<StateSnapshot | null>(null);
  const productRef = useRef<Product | null>(null);
  const mountedRef = useRef(true);
  const configRequestRef = useRef(0);
  const engineOfferInFlightRef = useRef<boolean>(false);
  const audio = useAudioQueue({
    muted: previewMuted,
    sinkId: config?.audio.output_device,
    gainDb: config?.audio.monitor_gain_db,
  });
  const audioRef = useRef(audio);
  audioRef.current = audio;

  const loadConfig = useCallback(async (): Promise<Config | null> => {
    const requestId = configRequestRef.current + 1;
    configRequestRef.current = requestId;
    try {
      const response = await api.getConfig();
      if (mountedRef.current && configRequestRef.current === requestId) {
        setConfig(response.config);
      }
      return response.config;
    } catch (cause) {
      if (mountedRef.current && configRequestRef.current === requestId) {
        setAudioError(cause instanceof Error ? cause.message : '设置读取失败。');
      }
      return null;
    }
  }, []);

  const setMotionState = useCallback((nextEmotion: Emotion, nextMotion: Motion) => {
    setEmotion(nextEmotion);
    setMotion(nextMotion);
    setMotionAt(performance.now());
  }, []);

  const onStageClipEnded = useCallback(() => {
    setActiveStageClip(null);
  }, []);

  const updateProduct = useCallback(
    (next: Product | null, visible: boolean, coupon: boolean) => {
      productRef.current = next;
      setProduct(next);
      setProductVisible(visible);
      setCouponVisible(coupon);
    },
    [],
  );

  const clearOverlayTimer = useCallback((key: OverlayTimerKey) => {
    const timer = timersRef.current[key];
    if (timer !== null) {
      window.clearTimeout(timer);
      timersRef.current[key] = null;
    }
  }, []);

  const scheduleOverlayTimer = useCallback(
    (key: OverlayTimerKey, callback: () => void, delay: number) => {
      clearOverlayTimer(key);
      timersRef.current[key] = window.setTimeout(() => {
        timersRef.current[key] = null;
        callback();
      }, delay);
    },
    [clearOverlayTimer],
  );

  const onServerMessage = useCallback((message: ServerMessage) => {
    switch (message.type) {
      case 'ctrl_event': {
        const ctrl = message.payload as CtrlEvent;
        setMotionState(ctrl.emotion, ctrl.motion);
        if (ctrl.ui === 'highlight_price') {
          setHighlightPrice(ctrl.ui_data);
          updateProduct(productRef.current, true, false);
          scheduleOverlayTimer('highlight_price', () => setProductVisible(false), 6000);
        } else if (ctrl.ui === 'show_coupon') {
          setCouponText(ctrl.ui_data.coupon_text);
          setCouponVisible(true);
          scheduleOverlayTimer('show_coupon', () => setCouponVisible(false), 6000);
        } else if (ctrl.ui === 'flash_alert') {
          setAlert({ text: ctrl.ui_data.text, level: ctrl.ui_data.level });
          scheduleOverlayTimer('flash_alert', () => setAlert(null), 6000);
        } else if (ctrl.ui === 'vote_start') {
          setVotePrompt('');
        }
        break;
      }
      case 'subtitle_delta':
        setSubtitle(message.payload);
        break;
      case 'audio_chunk':
        if (!engineAudioActiveRef.current) {
          audioRef.current.enqueueAudioChunk(message.payload as AudioChunk);
          setAudioContextState(audioRef.current.context_state);
        }
        break;
      case 'interrupt':
        audioRef.current.clearAudioQueue();
        latestFrame.current = null;
        setMotionState('surprised', message.payload.filler_motion);
        break;
      case 'real_frame':
        latestFrame.current = message.payload;
        break;
      case 'stage_clip':
        setActiveStageClip(message.payload.active ? message.payload : null);
        break;
      case 'product_update': {
        const update = message.payload;
        const active = update.products.find((item) => item.id === update.active_product_id) ?? null;
        if (
          active !== null &&
          productRef.current?.id === active.id &&
          !update.highlight_price &&
          !update.show_coupon
        ) {
          productRef.current = active;
          setProduct(active);
          setCouponText(active.coupon_text);
          break;
        }
        clearOverlayTimer('highlight_price');
        clearOverlayTimer('show_coupon');
        updateProduct(active, update.highlight_price, update.show_coupon);
        setHighlightPrice(null);
        setCouponText(active?.coupon_text ?? '');
        break;
      }
      case 'story_vote_update':
        setVoteState(message.payload);
        break;
      case 'danmaku_event':
        if (!message.payload.dropped && message.payload.text) {
          setDanmaku(message.payload.text);
          scheduleOverlayTimer('danmaku', () => setDanmaku(''), 5000);
        }
        break;
      case 'state_snapshot': {
        void loadConfig();
        clearOverlayTimer('highlight_price');
        clearOverlayTimer('show_coupon');
        const previousSnapshot = snapshotRef.current;
        snapshotRef.current = message.payload;
        setActiveStageClip(message.payload.active_stage_clip);
        updateProduct(
          message.payload.active_product,
          message.payload.mode === 'ECOMMERCE' &&
            message.payload.active_product !== null,
          false,
        );
        setHighlightPrice(null);
        setCouponText(message.payload.active_product?.coupon_text ?? '');
        setVoteState(message.payload.story_state);
        if (
          previousSnapshot &&
          (previousSnapshot.avatar.avatar_type !== message.payload.avatar.avatar_type ||
            previousSnapshot.avatar.asset_id !== message.payload.avatar.asset_id ||
            previousSnapshot.avatar.model_url !== message.payload.avatar.model_url ||
            previousSnapshot.avatar.real_driver !== message.payload.avatar.real_driver)
        ) {
          latestFrame.current = null;
        }
        break;
      }
      default:
        break;
    }
  }, [clearOverlayTimer, loadConfig, scheduleOverlayTimer, setMotionState, updateProduct]);

  const socket = useStageSocket({
    role: 'stage',
    transparent,
    enabled: health === 'ready',
    onMessage: onServerMessage,
  });
  const snapshot = socket.last_snapshot;
  snapshotRef.current = snapshot;

  useEffect(() => {
    productRef.current = product;
  }, [product]);

  useEffect(() => () => {
    (Object.keys(timersRef.current) as OverlayTimerKey[]).forEach(clearOverlayTimer);
  }, [clearOverlayTimer]);

  const performanceSample = useCallback(
    (now: number): StagePerformance => {
      const sample = audio.sample(now);
      return {
        emotion,
        motion,
        rms: sample.rms,
        visemes: sample.visemes,
        speaking: sample.speaking,
        motionAt,
        gazeX: gaze.current.x,
        gazeY: gaze.current.y,
      };
    },
    [audio, emotion, motion, motionAt],
  );

  const followPointer = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const bounds = event.currentTarget.getBoundingClientRect();
      gaze.current = {
        x: Math.max(
          -1,
          Math.min(1, ((event.clientX - bounds.left) / bounds.width - 0.5) * 2),
        ),
        y: Math.max(
          -1,
          Math.min(1, ((event.clientY - bounds.top) / bounds.height - 0.5) * 2),
        ),
      };
    },
    [],
  );

  useEffect(() => {
    const root = document.documentElement;
    const updateViewport = (width: number, height: number) => {
      if (width <= 0 || height <= 0) return;
      setViewport((current) => {
        if (current.width === width && current.height === height) return current;
        return { width, height };
      });
    };
    const measureWindow = () => updateViewport(window.innerWidth, window.innerHeight);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        updateViewport(entry.contentRect.width, entry.contentRect.height);
      } else {
        measureWindow();
      }
    });
    observer.observe(root);
    window.addEventListener('resize', measureWindow);
    measureWindow();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measureWindow);
    };
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      configRequestRef.current += 1;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void api
      .getHealth()
      .then((result) => {
        if (!active) return;
        const major = Number(result.contract_version.split('.')[0]);
        if (
          (result.status === 'ok' || result.status === 'degraded') &&
          major === CONTRACT_MAJOR
        ) {
          setHealth('ready');
        } else {
          setHealthError(
            `后端契约版本不匹配，舞台 ${CONTRACT_MAJOR}.x，服务端 ${result.contract_version}。`,
          );
          setHealth('blocked');
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        setHealthError(
          error instanceof Error ? error.message : '无法连接 PersonaCast Sidecar。',
        );
        setHealth('blocked');
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (health !== 'ready') return;
    void loadConfig();
  }, [health, loadConfig]);

  useEffect(() => {
    const onConfigUpdated = (event: MessageEvent<unknown>) => {
      if (
        event.origin !== window.location.origin ||
        event.source !== window.parent ||
        !event.data ||
        typeof event.data !== 'object'
      ) {
        return;
      }
      if ('type' in event.data && event.data.type === 'personacast_config_updated') void loadConfig();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void loadConfig();
    };
    let configChannel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        configChannel = new BroadcastChannel('personacast_config');
        configChannel.onmessage = () => {
          void loadConfig();
        };
      }
    } catch {
      // BroadcastChannel is unavailable in this browsing context.
    }
    window.addEventListener('message', onConfigUpdated);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('message', onConfigUpdated);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (configChannel) {
        configChannel.onmessage = null;
        configChannel.close();
      }
    };
  }, [loadConfig]);

  useEffect(() => {
    const engineAudioActive = engineStatus === 'connected' && Boolean(config?.live_engine.push_audio);
    if (engineAudioActive) audioRef.current.clearAudioQueue();
    engineAudioActiveRef.current = engineAudioActive;
  }, [config?.live_engine.push_audio, engineStatus]);

  useEffect(() => {
    if (!config?.live_engine.enabled || engineStatus !== 'fallback' || health !== 'ready') return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        const latest = await loadConfig();
        if (cancelled) return;
        if (
          Boolean(latest?.live_engine.enabled) &&
          (latest?.live_engine.base_url.trim() ?? '') !== ''
        ) {
          setEngineRetryNonce((current) => current + 1);
        }
      })();
    }, 8000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    loadConfig,
    config?.live_engine.enabled,
    config?.live_engine.base_url,
    config?.live_engine.provider,
    config?.live_engine.push_audio,
    engineStatus,
    health,
  ]);

  useEffect(() => {
    const engine = config?.live_engine;
    const baseUrl = engine?.base_url.trim() ?? '';
    if (!engine?.enabled || baseUrl === '' || health !== 'ready') {
      if (engineVideoRef.current) engineVideoRef.current.srcObject = null;
      setEngineStatus('off');
      setEngineStream(null);
      return;
    }

    let active = true;
    let peer: RTCPeerConnection | null = null;
    let iceTimer: number | null = null;
    let resolveIce: (() => void) | null = null;
    setEngineStatus('connecting');
    setEngineStream(null);

    const fallback = () => {
      if (!active) return;
      if (engineVideoRef.current) engineVideoRef.current.srcObject = null;
      if (peer) {
        peer.ontrack = null;
        peer.onconnectionstatechange = null;
        peer.onicegatheringstatechange = null;
        peer.getReceivers().forEach((receiver) => {
          receiver.track.onended = null;
          receiver.track.stop();
        });
        peer.close();
        peer = null;
      }
      setEngineStream(null);
      setEngineStatus('fallback');
    };

    const connect = async () => {
      try {
        peer = new RTCPeerConnection();
        const connection = peer;
        connection.addTransceiver('video', { direction: 'recvonly' });
        connection.addTransceiver('audio', { direction: 'recvonly' });
        connection.ontrack = (event) => {
          if (!active) return;
          if (event.track.kind !== 'video') return;
          const stream = event.streams[0] ?? new MediaStream(
            connection.getReceivers().map((receiver) => receiver.track),
          );
          event.track.onended = fallback;
          setEngineStream(stream);
          setEngineStatus('connected');
        };
        connection.onconnectionstatechange = () => {
          if (
            connection.connectionState === 'failed' ||
            connection.connectionState === 'disconnected' ||
            connection.connectionState === 'closed'
          ) {
            fallback();
          }
        };
        const offer = await connection.createOffer();
        await connection.setLocalDescription(offer);
        if (connection.iceGatheringState !== 'complete') {
          await new Promise<void>((resolve) => {
            resolveIce = resolve;
            connection.onicegatheringstatechange = () => {
              if (connection.iceGatheringState === 'complete') resolve();
            };
            iceTimer = window.setTimeout(resolve, 2000);
          });
          if (iceTimer !== null) {
            window.clearTimeout(iceTimer);
            iceTimer = null;
          }
        }
        const sdp = connection.localDescription?.sdp;
        if (!active) return;
        if (!sdp) throw new Error('无法生成 LiveTalking WebRTC offer。');
        if (engineOfferInFlightRef.current) {
          fallback();
          return;
        }
        engineOfferInFlightRef.current = true;
        try {
          const answer = await api.offerLiveEngine({
            sdp,
            type: 'offer',
            base_url: baseUrl,
          });
          if (!active) return;
          if (answer.type !== 'answer') throw new Error('LiveTalking 返回了无效的 SDP answer。');
          await connection.setRemoteDescription({ type: answer.type, sdp: answer.sdp });
        } finally {
          engineOfferInFlightRef.current = false;
        }
      } catch {
        fallback();
      }
    };
    void connect();

    return () => {
      active = false;
      if (iceTimer !== null) window.clearTimeout(iceTimer);
      resolveIce?.();
      if (peer) {
        peer.ontrack = null;
        peer.onconnectionstatechange = null;
        peer.onicegatheringstatechange = null;
        peer.getReceivers().forEach((receiver) => {
          receiver.track.onended = null;
          receiver.track.stop();
        });
        peer.close();
        peer = null;
      }
      if (engineVideoRef.current) engineVideoRef.current.srcObject = null;
    };
  }, [config?.live_engine.base_url, config?.live_engine.enabled, engineRetryNonce, health]);

  useEffect(() => {
    const video = engineVideoRef.current;
    if (!video || video.srcObject === engineStream) return;
    video.srcObject = engineStream;
    if (engineStream) void video.play().catch(() => undefined);
  }, [engineStream]);

  useEffect(() => {
    if (engineVideoRef.current) engineVideoRef.current.muted = previewMuted;
  }, [previewMuted]);

  useEffect(() => {
    const player = new Audio();
    player.preload = 'auto';
    const reportError = () => {
      if (!player.getAttribute('src')) return;
      setAudioError('舞台实演 BGM 无法播放。');
    };
    player.addEventListener('error', reportError);
    stageBgmRef.current = player;
    return () => {
      player.removeEventListener('error', reportError);
      player.pause();
      player.removeAttribute('src');
      player.load();
      stageBgmRef.current = null;
    };
  }, []);

  useEffect(() => {
    const player = stageBgmRef.current;
    const currentClip = activeStageClip?.active ? activeStageClip : null;
    const clipChanged = stageBgmClipRef.current !== currentClip;
    stageBgmClipRef.current = currentClip;
    const bgmUrl = currentClip?.bgm_url ?? null;
    if (!player) return;
    if (!bgmUrl || previewMuted) {
      player.pause();
      player.currentTime = 0;
      player.removeAttribute('src');
      player.load();
      return;
    }

    if (clipChanged) {
      player.pause();
      player.currentTime = 0;
    }
    const source = new URL(mediaUrl(bgmUrl), window.location.href).toString();
    if (player.src !== source) {
      player.pause();
      player.src = source;
      player.currentTime = 0;
    }
    const gainDb = config?.audio.bgm_gain_db ?? -12;
    player.volume = Math.max(0, Math.min(1, 10 ** (gainDb / 20)));
    player.loop = true;
    void player.play().catch((cause: unknown) => {
      setAudioError(cause instanceof Error ? cause.message : '舞台实演 BGM 无法播放。');
    });
  }, [activeStageClip, config?.audio.bgm_gain_db, previewMuted]);

  useEffect(() => {
    setAudioContextState(audio.context_state);
  }, [audio.context_state]);

  useEffect(() => {
    if (!preview || window.parent === window) return;
    const receiveMotion = (event: MessageEvent<unknown>) => {
      if (
        event.origin !== window.location.origin ||
        event.source !== window.parent ||
        !event.data ||
        typeof event.data !== 'object'
      ) {
        return;
      }
      const data = event.data as {
        type?: string;
        emotion?: unknown;
        motion?: unknown;
        layout?: unknown;
        ai_badge?: unknown;
        muted?: unknown;
      };
      if (data.type === 'personacast_preview_mute') {
        if (typeof data.muted !== 'boolean') return;
        setPreviewMuted(data.muted);
        if (!data.muted) {
          void audioRef.current.resumeAudio().catch((cause: unknown) => {
            setAudioError(cause instanceof Error ? cause.message : '舞台音频恢复失败。');
          });
        }
        return;
      }
      if (data.type === 'personacast_preview_layout') {
        if (data.layout !== 'landscape' && data.layout !== 'portrait') return;
        const nextLayout = data.layout as PlatformLayout;
        setLayout(nextLayout);
        setShowAiBadge(
          typeof data.ai_badge === 'boolean' ? data.ai_badge : nextLayout === 'portrait',
        );
        return;
      }
      if (data.type !== 'personacast_preview_motion') return;
      const validEmotions = [
        'neutral',
        'happy',
        'excited',
        'surprised',
        'sad',
        'angry',
        'thinking',
        'whisper',
      ];
      const validMotions = [
        'idle',
        'talk',
        'wave',
        'point_card',
        'nod',
        'cheer',
        'shocked',
        'listen',
      ];
      if (
        typeof data.emotion === 'string' &&
        validEmotions.includes(data.emotion) &&
        typeof data.motion === 'string' &&
        validMotions.includes(data.motion)
      ) {
        setMotionState(data.emotion as Emotion, data.motion as Motion);
      }
    };
    window.addEventListener('message', receiveMotion);
    return () => window.removeEventListener('message', receiveMotion);
  }, [loadConfig, preview, setMotionState]);

  useEffect(() => {
    if (!preview || window.parent === window) return;
    window.parent.postMessage({ type: 'personacast_preview_mounted' }, window.location.origin);
  }, [preview]);

  useEffect(() => {
    if (!preview || window.parent === window) return;
    window.parent.postMessage({ type: 'personacast_preview_fps', fps }, window.location.origin);
  }, [fps, preview]);

  useEffect(() => {
    if (!snapshot || snapshot.mode !== 'STORY' || !snapshot.story_state) {
      setVotePrompt('');
      return;
    }
    const { story_id, chapter_id } = snapshot.story_state;
    let active = true;
    void api.getStories()
      .then((storyResponse) => {
        if (!active) return;
        const current =
          storyResponse.stories.find((item) => item.id === story_id) ?? null;
        setStories(storyResponse.stories);
        const chapter =
          current?.chapters.find((item) => item.chapter_id === chapter_id) ?? null;
        setVotePrompt(chapter?.vote.prompt ?? '');
      })
      .catch((error: unknown) => {
        if (active) {
          setAudioError(
            error instanceof Error ? error.message : '故事资源读取失败。',
          );
        }
      });
    return () => {
      active = false;
    };
  }, [
    snapshot?.mode,
    snapshot?.story_state?.story_id,
    snapshot?.story_state?.chapter_id,
  ]);

  const stageWidth = layout === 'portrait' ? 1080 : 1920;
  const stageHeight = layout === 'portrait' ? 1920 : 1080;
  const scale = Math.min(viewport.width / stageWidth, viewport.height / stageHeight);
  const shifted = productVisible || couponVisible || voteState?.voting_active === true;
  const avatar = snapshot?.avatar;
  const decor = config?.stage_decor;
  const customBackgroundUrl = decor?.background_preset === 'custom' && decor.background_url
    ? mediaUrl(decor.background_url)
    : '';
  const customBackgroundIsVideo = /\.(?:mp4|webm|mov)(?:[?#]|$)/i.test(customBackgroundUrl);
  const activeChapter: Chapter | null = snapshot?.story_state
    ? stories
        .find((story) => story.id === snapshot.story_state?.story_id)
        ?.chapters.find(
          (chapter) => chapter.chapter_id === snapshot.story_state?.chapter_id,
        ) ?? null
    : null;

  useEffect(() => {
    if (snapshot?.mode !== 'STORY' || !snapshot.story_state) {
      void audio.setBgm('', -12, config?.audio.bgm_gain_db ?? -12);
      return;
    }
    void audio.setBgm(
      activeChapter?.bgm_url ? mediaUrl(activeChapter.bgm_url) : '',
      activeChapter?.bgm_ducking_db ?? -12,
      config?.audio.bgm_gain_db ?? -12,
    ).catch((cause: unknown) => {
      setAudioError(cause instanceof Error ? cause.message : '故事背景音乐加载失败。');
    });
  }, [
    activeChapter?.bgm_ducking_db,
    activeChapter?.bgm_url,
    audio.setBgm,
    config?.audio.bgm_gain_db,
    snapshot?.mode,
    snapshot?.story_state,
  ]);

  const vote = useCallback(
    (optionId: string) => {
      void api
        .voteStory({ option_id: optionId, source: 'api' })
        .catch((error: unknown) => {
          if (!transparent) {
            setAudioError(error instanceof Error ? error.message : '投票提交失败。');
          }
        });
    },
    [transparent],
  );

  if (health === 'blocked') {
    return (
      <main className="stage-blocked" role="alert">
        <b>PersonaCast</b>
        <p>{healthError}</p>
      </main>
    );
  }

  return (
    <main className={`stage-root${transparent ? ' stage-root--transparent' : ''}${decor?.background_preset === 'none' ? ' stage-root--none' : ''}`}>
      <div
        className={`stage-world stage-world--${decor?.background_preset ?? 'none'}${layout === 'portrait' ? ' stage-world--portrait' : ''}`}
        onPointerMove={followPointer}
        style={{ transform: `translate(-50%, -50%) scale(${scale})` }}
      >
        {customBackgroundUrl && (customBackgroundIsVideo
          ? <video className="stage-custom-background" src={customBackgroundUrl} autoPlay muted loop playsInline aria-hidden="true" />
          : <img className="stage-custom-background" src={customBackgroundUrl} alt="" />)}
        <div className="stage-grain" aria-hidden="true" />
        <div className="stage-halo" aria-hidden="true" />
        <StageParticles effect={decor?.particle_effect ?? 'none'} width={stageWidth} height={stageHeight} className="stage-particles" />
        {decor?.vignette_glow && decor.background_preset !== 'none' && <div className="stage-vignette" aria-hidden="true" />}
        {engineStream && <video ref={engineVideoRef} className="stage-engine-video" autoPlay playsInline muted={previewMuted} aria-label="LiveTalking 实时数字人画面" />}
        {engineStatus !== 'connected' && avatar && (
          <AvatarCanvas
            avatar={avatar}
            webgl2={webgl2}
            shifted={shifted}
            transparent={transparent}
            sample={performanceSample}
            latestFrame={latestFrame}
            stageClip={activeStageClip}
            onStageClipEnded={onStageClipEnded}
            onFps={setFps}
          />
        )}
        <div className="stage-brand">
          <span className="stage-brand__mark">P</span>
          <span>PERSONACAST</span>
          <i>AI 数字人直播中</i>
        </div>
        <div className="stage-live">
          <span /> 直播中
        </div>
        {engineStatus !== 'off' && (
          <div className={`stage-engine-status stage-engine-status--${engineStatus}`} role="status">
            {engineStatus === 'connected'
              ? 'GPU 实时引擎已连接'
              : engineStatus === 'connecting'
                ? '正在连接 GPU 实时引擎…'
                : 'GPU 引擎离线 · 已自动回退本地形象'}
          </div>
        )}
        {showAiBadge && (
          <div className="stage-ai-badge" role="note" aria-label="AI 虚拟主播实时互动标识">
            <span className="stage-ai-badge__dot" aria-hidden="true" />
            AI 虚拟主播实时互动
          </div>
        )}
        {activeStageClip?.active && activeStageClip.title && (
          <div className="stage-clip-pill" role="status">
            <span aria-hidden="true">●</span>
            {stageClipTitle(activeStageClip)}
          </div>
        )}
        {decor?.banner_enabled && (decor.banner_title.trim() || decor.banner_subtitle.trim()) && (
          <aside className="stage-banner" aria-label="演播室主题">
            {decor.banner_title.trim() && <strong>{decor.banner_title}</strong>}
            {decor.banner_subtitle.trim() && <span>{decor.banner_subtitle}</span>}
          </aside>
        )}
        <SubtitleOverlay subtitle={subtitle} />
        <ProductCard product={product} visible={productVisible} highlight={highlightPrice} />
        <CouponBadge text={couponText} visible={couponVisible} />
        <VoteOverlay
          state={voteState}
          prompt={votePrompt || activeChapter?.vote.prompt || ''}
          onVote={vote}
        />
        {alert && (
          <aside className={`stage-alert stage-alert--${alert.level}`} role="alert">
            {alert.text}
          </aside>
        )}
        {danmaku && <aside className="stage-danmaku">{danmaku}</aside>}
        {!transparent && (
          <div className="stage-preview-status">
            {socket.status === 'open' ? 'LIVE' : socket.status.toUpperCase()} · {fps}{' '}
            FPS · {snapshot?.mode ?? 'CONNECTING'}
          </div>
        )}
        {(audioError || audio.sink_error) && !transparent && (
          <div className="stage-error" role="status">
            {audioError || audio.sink_error}
          </div>
        )}
        {audioContextState === 'suspended' && !previewMuted && (
          <button
            className="stage-enable-audio"
            type="button"
            onClick={() => void audio.resumeAudio()}
          >
            启用舞台音频
          </button>
        )}
        {health === 'checking' && (
          <div className="stage-boot">正在连接 PersonaCast…</div>
        )}
      </div>
    </main>
  );
}

export default LiveStage;
