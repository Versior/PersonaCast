import { useEffect, useRef, useState } from 'react';
import { api, mediaUrl, stageUrl } from '@/lib/api';
import { AVATAR_TYPES, MOTIONS, REAL_DRIVERS } from '@/types/contract';
import type { AvatarState, Emotion, HardwareProfile, Motion, RealDriver } from '@/types/contract';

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

const BUILT_INS: Array<{
  id: 'vrm' | 'live2d' | 'real_human';
  title: string;
  subtitle: string;
  badge: string;
  thumbnail: string;
}> = [
  {
    id: 'vrm',
    title: '3D 星光虚拟主播',
    subtitle: '明亮骨骼与自然待机动作',
    badge: '内置开箱即用 · 3D 骨骼',
    thumbnail: 'vrm',
  },
  {
    id: 'live2d',
    title: '2D 元气二次元主播',
    subtitle: '轻盈呼吸与表情联动',
    badge: '内置开箱即用 · Live2D',
    thumbnail: 'live2d',
  },
  {
    id: 'real_human',
    title: '真人带货示范主播',
    subtitle: '示范人像与口型驱动',
    badge: '内置示范人像 · 口型驱动',
    thumbnail: 'real',
  },
];

export function avatarDisplayName(avatar: AvatarState): string {
  if (avatar.avatar_type === 'vrm') {
    return avatar.asset_id || avatar.model_url ? '自定义 VRM 形象' : '3D 星光虚拟主播';
  }
  if (avatar.avatar_type === 'live2d') {
    return avatar.asset_id || avatar.model_url ? '自定义 Live2D 形象' : '2D 元气二次元主播';
  }
  if (avatar.model_url?.includes('/demo/portrait.webp')) return '真人带货示范主播';
  if (avatar.asset_id || avatar.model_url) return '自定义真人形象';
  return '真人形象';
}

function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function displayUrl(value: string | null): string {
  return value ? mediaUrl(value) : '';
}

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
  const frame = useRef<HTMLIFrameElement>(null);
  const vrmInput = useRef<HTMLInputElement>(null);
  const live2dInput = useRef<HTMLInputElement>(null);
  const realImageInput = useRef<HTMLInputElement>(null);
  const realVideoInput = useRef<HTMLInputElement>(null);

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
    return {
      avatar_type: type,
      asset_id: modelUrl ? null : assetId || null,
      model_url: modelUrl || null,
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
    try {
      const result = await api.updateAvatar(next);
      const acknowledged = result.avatar;
      setAppliedAvatar(acknowledged);
      if (sync === 'all' || sync === 'selection') {
        setType(acknowledged.avatar_type);
        setDriver(acknowledged.real_driver ?? driver);
        setModelUrl(acknowledged.model_url ?? '');
        setAssetId(acknowledged.asset_id ?? '');
      }
      if (sync === 'all') setVideos({ ...acknowledged.video_states });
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
      setError(messageFrom(cause));
    } finally {
      setBusy(false);
    }
  }

  async function chooseBuiltIn(preset: (typeof BUILT_INS)[number]) {
    if (busy) return;
    const next: AvatarState = preset.id === 'real_human'
      ? {
        ...appliedAvatar,
        avatar_type: 'real_human',
        asset_id: null,
        model_url: 'http://127.0.0.1:8765/demo/portrait.webp',
        real_driver: hardware?.recommended_driver ?? 'realtime-video-canvas',
      }
      : {
        ...appliedAvatar,
        avatar_type: preset.id,
        asset_id: null,
        model_url: null,
        real_driver: null,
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
    const next = { scale: 1, offset_x: 0, offset_y: 0 };
    setPosition(next);
    setPositionDraft({ scale: '1', offset_x: '0', offset_y: '0' });
  }

  async function applyAdvanced() {
    if (!modelUrl && !assetId && type === 'real_human') {
      setError('真人形象需要提供图片或视频地址。');
      return;
    }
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
  const thumbnailUrl = type === 'real_human' && modelUrl ? displayUrl(modelUrl) : '';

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

          <section className="pc-avatar-presets" aria-label="形象预设">
            {BUILT_INS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="pc-avatar-preset"
                aria-pressed={
                  type === preset.id && (
                    preset.id === 'real_human'
                      ? modelUrl.includes('/demo/portrait.webp')
                      : !modelUrl && !assetId
                  )
                }
                disabled={busy}
                onClick={() => void chooseBuiltIn(preset)}
              >
                <span
                  className={`pc-avatar-thumbnail pc-avatar-thumbnail--${preset.thumbnail}`}
                  aria-hidden="true"
                >
                  {preset.thumbnail === 'real' && thumbnailUrl
                    ? <img src={thumbnailUrl} alt="" />
                    : (
                      <span>
                        {preset.thumbnail === 'vrm'
                          ? '✦'
                          : preset.thumbnail === 'live2d'
                            ? '◉'
                            : 'R'}
                      </span>
                    )}
                </span>
                <span className="pc-avatar-preset-copy">
                  <strong>{preset.title}</strong>
                  <small>{preset.subtitle}</small>
                  <em className="pc-avatar-preset-badge">{preset.badge}</em>
                </span>
              </button>
            ))}

            <button
              type="button"
              className="pc-avatar-preset pc-avatar-preset--upload"
              disabled={busy}
              onClick={() => vrmInput.current?.click()}
            >
              <span className="pc-avatar-thumbnail pc-avatar-thumbnail--upload-vrm" aria-hidden="true">
                VRM
              </span>
              <span className="pc-avatar-preset-copy">
                <strong>上传自定义 VRM</strong>
                <small>选择 .vrm 文件后立即应用</small>
                <em className="pc-avatar-preset-badge">本地资产</em>
              </span>
            </button>

            <button
              type="button"
              className="pc-avatar-preset pc-avatar-preset--upload"
              disabled={busy}
              onClick={() => live2dInput.current?.click()}
            >
              <span className="pc-avatar-thumbnail pc-avatar-thumbnail--upload-live2d" aria-hidden="true">
                2D
              </span>
              <span className="pc-avatar-preset-copy">
                <strong>上传自定义 Live2D</strong>
                <small>选择 .zip 文件后立即应用</small>
                <em className="pc-avatar-preset-badge">本地资产</em>
              </span>
            </button>

            <div className="pc-avatar-real-upload">
              <span>
                <strong>自定义真人图片</strong>
                <small>PNG、JPG、WEBP · 即时应用</small>
              </span>
              <button
                type="button"
                className="pc-compact"
                disabled={busy}
                onClick={() => realImageInput.current?.click()}
              >
                选择图片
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

          <details className="pc-advanced-drawer">
            <summary>高级：真人驱动与自定义多状态视频素材（已配 {configuredVideos}/8）</summary>
            <div className="pc-advanced-content">
              <div className="pc-fields">
                <label>
                  形象类型
                  <select
                    value={type}
                    disabled={busy}
                    onChange={(event) => setType(event.target.value as AvatarState['avatar_type'])}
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
