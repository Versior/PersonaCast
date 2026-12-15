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
  RealFrame,
  ServerMessage,
  Story,
  StoryState,
  SubtitleDelta,
} from '@/types/contract';
import { AvatarCanvas, type StagePerformance } from './AvatarCanvas';
import { CouponBadge } from './CouponBadge';
import { ProductCard } from './ProductCard';
import { SubtitleOverlay } from './SubtitleOverlay';
import { VoteOverlay } from './VoteOverlay';

function useTransparentMode() {
  return new URLSearchParams(window.location.search).get('transparent') === '1';
}

export function LiveStage() {
  const transparent = useTransparentMode();
  const preview = new URLSearchParams(window.location.search).get('preview') === '1';
  const [viewport, setViewport] = useState({
    width: window.innerWidth,
    height: window.innerHeight,
  });
  const [webgl2] = useState(
    () => document.createElement('canvas').getContext('webgl2') !== null,
  );
  const [health, setHealth] = useState<'checking' | 'ready' | 'blocked'>('checking');
  const [healthError, setHealthError] = useState('');
  const [subtitle, setSubtitle] = useState<SubtitleDelta | null>(null);
  const [product, setProduct] = useState<Product | null>(null);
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
  const [fps, setFps] = useState(0);
  const [audioError, setAudioError] = useState('');
  const [audioContextState, setAudioContextState] = useState<string>('uninitialized');
  const [motion, setMotion] = useState<Motion>('idle');
  const [emotion, setEmotion] = useState<Emotion>('neutral');
  const [motionAt, setMotionAt] = useState(0);
  const latestFrame = useRef<RealFrame | null>(null);
  const gaze = useRef({ x: 0, y: 0 });
  const previewSilent = preview;
  const audio = useAudioQueue({ muted: previewSilent });
  const socket = useStageSocket({
    role: 'stage',
    transparent,
    enabled: health === 'ready',
    onMessage: handleServerMessage,
  });
  const snapshot = socket.last_snapshot;

  const setMotionState = useCallback((nextEmotion: Emotion, nextMotion: Motion) => {
    setEmotion(nextEmotion);
    setMotion(nextMotion);
    setMotionAt(performance.now());
  }, []);

  const updateProduct = useCallback(
    (next: Product | null, visible: boolean, coupon: boolean) => {
      setProduct(next);
      setProductVisible(visible);
      setCouponVisible(coupon);
    },
    [],
  );

  const onServerMessage = useCallback((message: ServerMessage) => {
    switch (message.type) {
      case 'ctrl_event': {
        const ctrl = message.payload as CtrlEvent;
        setMotionState(ctrl.emotion, ctrl.motion);
        if (ctrl.ui === 'highlight_price') {
          setHighlightPrice(ctrl.ui_data);
          updateProduct(
            snapshot ? snapshot.active_product : product,
            true,
            false,
          );
          window.setTimeout(() => setProductVisible(false), 6000);
        } else if (ctrl.ui === 'show_coupon') {
          setCouponText(ctrl.ui_data.coupon_text);
          setCouponVisible(true);
          window.setTimeout(() => setCouponVisible(false), 6000);
        } else if (ctrl.ui === 'flash_alert') {
          setAlert({ text: ctrl.ui_data.text, level: ctrl.ui_data.level });
          window.setTimeout(() => setAlert(null), 6000);
        } else if (ctrl.ui === 'vote_start') {
          setVotePrompt('');
        }
        break;
      }
      case 'subtitle_delta':
        setSubtitle(message.payload);
        break;
      case 'audio_chunk':
        audio.enqueueAudioChunk(message.payload as AudioChunk);
        setAudioContextState(audio.context_state);
        break;
      case 'interrupt':
        audio.clearAudioQueue();
        latestFrame.current = null;
        setMotionState('surprised', message.payload.filler_motion);
        break;
      case 'real_frame':
        latestFrame.current = message.payload;
        break;
      case 'product_update': {
        const update = message.payload;
        const active = update.products.find((item) => item.id === update.active_product_id) ?? null;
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
          window.setTimeout(() => setDanmaku(''), 5000);
        }
        break;
      case 'state_snapshot':
        setProduct(message.payload.active_product);
        setProductVisible(
          message.payload.mode === 'ECOMMERCE' &&
            message.payload.active_product !== null,
        );
        setCouponVisible(false);
        setHighlightPrice(null);
        setCouponText(message.payload.active_product?.coupon_text ?? '');
        setVoteState(message.payload.story_state);
        if (
          snapshot &&
          (snapshot.avatar.avatar_type !== message.payload.avatar.avatar_type ||
            snapshot.avatar.asset_id !== message.payload.avatar.asset_id ||
            snapshot.avatar.model_url !== message.payload.avatar.model_url ||
            snapshot.avatar.real_driver !== message.payload.avatar.real_driver)
        ) {
          latestFrame.current = null;
        }
        break;
      default:
        break;
    }
  }, [audio, product, setMotionState, snapshot, updateProduct]);

  function handleServerMessage(message: ServerMessage) {
    onServerMessage(message);
  }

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
    const resize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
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
    setAudioContextState(audio.context_state);
  }, [audio.context_state]);

  useEffect(() => {
    if (!preview || window.parent === window) return;
    const receiveMotion = (event: MessageEvent<unknown>) => {
      if (
        event.source !== window.parent ||
        event.origin !== window.location.origin ||
        !event.data ||
        typeof event.data !== 'object'
      ) {
        return;
      }
      const data = event.data as {
        type?: string;
        emotion?: unknown;
        motion?: unknown;
      };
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
  }, [preview, setMotionState]);

  useEffect(() => {
    if (!preview || window.parent === window) return;
    window.parent.postMessage({ type: 'personacast_preview_fps', fps }, window.location.origin);
  }, [fps, preview]);

  useEffect(() => {
    if (!snapshot || snapshot.mode !== 'STORY' || !snapshot.story_state) {
      if (snapshot && (snapshot.mode !== 'STORY' || !snapshot.story_state)) {
        void audio.setBgm('', -12, config?.audio.bgm_gain_db ?? -12);
        setVotePrompt('');
      }
      return;
    }
    const { story_id, chapter_id } = snapshot.story_state;
    let active = true;
    void Promise.all([api.getStories(), api.getConfig()])
      .then(([storyResponse, configResponse]) => {
        if (!active) return;
        const current =
          storyResponse.stories.find((item) => item.id === story_id) ?? null;
        setStories(storyResponse.stories);
        setConfig(configResponse.config);
        const chapter =
          current?.chapters.find((item) => item.chapter_id === chapter_id) ?? null;
        setVotePrompt(chapter?.vote.prompt ?? '');
        const url = chapter?.bgm_url ? mediaUrl(chapter.bgm_url) : '';
        void audio.setBgm(
          url,
          chapter?.bgm_ducking_db ?? -12,
          configResponse.config.audio.bgm_gain_db,
        );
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
    audio.setBgm,
  ]);

  const scale = Math.min(viewport.width / 1920, viewport.height / 1080);
  const shifted = productVisible || couponVisible || voteState?.voting_active === true;
  const avatar = snapshot?.avatar;
  const activeChapter: Chapter | null = snapshot?.story_state
    ? stories
        .find((story) => story.id === snapshot.story_state?.story_id)
        ?.chapters.find(
          (chapter) => chapter.chapter_id === snapshot.story_state?.chapter_id,
        ) ?? null
    : null;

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
    <main className={`stage-root${transparent ? ' stage-root--transparent' : ''}`}>
      <div
        className="stage-world"
        onPointerMove={followPointer}
        style={{ transform: `translate(-50%, -50%) scale(${scale})` }}
      >
        <div className="stage-grain" aria-hidden="true" />
        <div className="stage-halo" aria-hidden="true" />
        {avatar && (
          <AvatarCanvas
            avatar={avatar}
            webgl2={webgl2}
            shifted={shifted}
            transparent={transparent}
            sample={performanceSample}
            latestFrame={latestFrame}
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
        {audioError && !transparent && (
          <div className="stage-error" role="status">
            {audioError}
          </div>
        )}
        {audioContextState === 'suspended' && !preview && (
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
