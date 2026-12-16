import { useEffect, useRef, useState } from 'react';
import { api, stageUrl } from '@/lib/api';
import { AVATAR_TYPES, EMOTIONS, MOTIONS, REAL_DRIVERS } from '@/types/contract';
import type { AvatarState, Emotion, HardwareProfile, Motion } from '@/types/contract';

const slots = ['idle', 'talk', 'wave', 'point_card', 'nod', 'cheer', 'shocked', 'listen'] as const;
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
interface AvatarPanelProps { avatar: AvatarState; hardware: HardwareProfile | null; sessionActive: boolean; onSaved: () => void; }
export function AvatarPanel({ avatar, hardware, sessionActive, onSaved }: AvatarPanelProps) {
  const [type, setType] = useState(avatar.avatar_type);
  const [driver, setDriver] = useState(avatar.real_driver ?? 'realtime-video-canvas');
  const [modelUrl, setModelUrl] = useState(avatar.model_url ?? '');
  const [assetId, setAssetId] = useState(avatar.asset_id ?? '');
  const [videos, setVideos] = useState({ ...avatar.video_states });
  const [emotion, setEmotion] = useState<Emotion>('neutral');
  const [motion, setMotion] = useState<Motion>('idle');
  const [fps, setFps] = useState<number | null>(null);
  const [videoSlot, setVideoSlot] = useState<typeof slots[number]>('talk');
  const [position, setPosition] = useState({ scale: avatar.scale, offset_x: avatar.offset_x, offset_y: avatar.offset_y });
  const [busy, setBusy] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [error, setError] = useState('');
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const receiveFps = (event: MessageEvent<unknown>) => {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow || typeof event.data !== 'object' || event.data === null) return;
      const message = event.data as { type?: unknown; fps?: unknown };
      if (message.type === 'personacast_preview_fps' && typeof message.fps === 'number') setFps(message.fps);
    };
    window.addEventListener('message', receiveFps);
    return () => window.removeEventListener('message', receiveFps);
  }, []);
  function preview(nextEmotion: Emotion, nextMotion: Motion) {
    frame.current?.contentWindow?.postMessage({
      type: 'personacast_preview_motion',
      emotion: nextEmotion,
      motion: nextMotion,
    }, window.location.origin);
  }
  async function takePreview(nextEmotion: Emotion, nextMotion: Motion) {
    setEmotion(nextEmotion);
    setMotion(nextMotion);
    preview(nextEmotion, nextMotion);
    if (!sessionActive) return;
    setPreviewBusy(true);
    setError('');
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
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPreviewBusy(false);
    }
  }
  async function upload(file: File | undefined, category: 'vrm' | 'live2d' | 'real_image' | 'real_video') {
    if (!file) return;
    setBusy(true); setError('');
    try {
      const data = await api.uploadAsset({ file, category });
      if (category === 'real_video') {
        setVideos((current) => ({ ...current, [videoSlot]: data.url }));
        if (!modelUrl && !assetId) {
          if (videoSlot === 'talk') setModelUrl(data.url);
          else setAssetId(data.asset_id);
        }
      } else { setAssetId(''); setModelUrl(data.url); }
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); } finally { setBusy(false); }
  }
  async function save() {
    setBusy(true); setError('');
    try {
      await api.updateAvatar({ avatar_type: type, asset_id: modelUrl ? null : assetId || null, model_url: modelUrl || null, real_driver: type === 'real_human' ? driver : null, video_states: videos, ...position });
      onSaved();
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); } finally { setBusy(false); }
  }

  function changeType(next: AvatarState['avatar_type']) {
    setType(next);
    setAssetId('');
    setModelUrl(next === 'real_human' ? 'http://127.0.0.1:8765/demo/portrait.webp' : '');
    if (next === 'real_human') setDriver(hardware?.recommended_driver ?? 'realtime-video-canvas');
  }

  function changeEmotion(value: Emotion) {
    setEmotion(value);
    preview(value, motion);
  }

  function changeMotion(value: Motion) {
    setMotion(value);
    preview(emotion, value);
  }

  const assetCategory = type === 'real_human' ? 'real_image' : type;
  const assetLabel = type === 'vrm' ? '.vrm' : type === 'live2d' ? 'Live2D ZIP' : '真人图片';
  const assetAccept = type === 'vrm' ? '.vrm' : type === 'live2d' ? '.zip' : 'image/*';

  return <section className="pc-panel">
    <div className="pc-heading"><h2>形象</h2><button type="button" className="pc-primary" aria-busy={busy} disabled={busy} onClick={() => void save()}>{busy ? '保存中…' : '应用形象'}</button></div>
    <div className="pc-fields">
      <label>类型
        <select disabled={busy} value={type} onChange={(event) => changeType(event.target.value as AvatarState['avatar_type'])}>
          {AVATAR_TYPES.map((item) => <option key={item} value={item}>{item === 'real_human' ? '真人' : item === 'vrm' ? 'VRM' : 'Live2D'}</option>)}
        </select>
      </label>
      {type === 'real_human' && <label>真人驱动
        <select value={driver} onChange={(event) => setDriver(event.target.value as typeof driver)}>
          {REAL_DRIVERS.map((item) => <option key={item} value={item} disabled={!!hardware && !hardware.available_drivers.includes(item)}>{item}{hardware?.recommended_driver === item ? ' · 推荐' : ''}</option>)}
        </select>
      </label>}
      <label className="pc-wide">模型地址<input value={modelUrl} onChange={(event) => setModelUrl(event.target.value)} placeholder="上传资产后自动填入" /></label>
    </div>
    <div className="pc-transform-grid">
      <label className="pc-slider-field">缩放
        <div className="pc-slider-control">
          <input type="range" min={0.5} max={2} step={0.01} value={Math.min(2, Math.max(0.5, position.scale))} onChange={(event) => setPosition((current) => ({ ...current, scale: Number(event.target.value) }))} />
          <input type="number" min={0.1} max={4} step={0.01} value={position.scale} onChange={(event) => setPosition((current) => ({ ...current, scale: Number(event.target.value) }))} />
        </div>
      </label>
      <label className="pc-slider-field">水平偏移
        <div className="pc-slider-control">
          <input type="range" min={-480} max={480} step={1} value={Math.min(480, Math.max(-480, position.offset_x))} onChange={(event) => setPosition((current) => ({ ...current, offset_x: Number(event.target.value) }))} />
          <input type="number" min={-1920} max={1920} step={1} value={position.offset_x} onChange={(event) => setPosition((current) => ({ ...current, offset_x: Number(event.target.value) }))} />
        </div>
      </label>
      <label className="pc-slider-field">垂直偏移
        <div className="pc-slider-control">
          <input type="range" min={-360} max={360} step={1} value={Math.min(360, Math.max(-360, position.offset_y))} onChange={(event) => setPosition((current) => ({ ...current, offset_y: Number(event.target.value) }))} />
          <input type="number" min={-1080} max={1080} step={1} value={position.offset_y} onChange={(event) => setPosition((current) => ({ ...current, offset_y: Number(event.target.value) }))} />
        </div>
      </label>
      <button type="button" onClick={() => setPosition({ scale: 1, offset_x: 0, offset_y: 0 })}>一键归位</button>
    </div>
    <div className="pc-upload-row">
      <label className="pc-upload" aria-busy={busy}>上传 {assetLabel}
        <input type="file" accept={assetAccept} disabled={busy} onChange={(event) => void upload(event.target.files?.[0], assetCategory)} />
      </label>
      {type === 'real_human' && <>
        <label>视频状态
          <select disabled={busy} value={videoSlot} onChange={(event) => setVideoSlot(event.target.value as typeof videoSlot)}>{slots.map((slot) => <option key={slot} value={slot}>{MOTION_LABELS[slot]}</option>)}</select>
        </label>
        <label className="pc-upload" aria-busy={busy}>上传状态视频
          <input type="file" accept=".mp4,.webm,.mov" disabled={busy} onChange={(event) => void upload(event.target.files?.[0], 'real_video')} />
        </label>
      </>}
    </div>
    {type === 'real_human' && <div className="pc-video-grid">
      {slots.map((slot) => <label key={slot}>{MOTION_LABELS[slot]}
        <input value={videos[slot] ?? ''} onChange={(event) => setVideos((current) => ({ ...current, [slot]: event.target.value || null }))} placeholder="未配置" />
      </label>)}
    </div>}
    <div className="pc-preview-motion">
      <div>
        <h3>动作预览</h3>
        <div className="pc-fields">
          <label>情绪<select value={emotion} onChange={(event) => changeEmotion(event.target.value as Emotion)}>{EMOTIONS.map((item) => <option key={item} value={item}>{EMOTION_LABELS[item]}</option>)}</select></label>
          <label>动作<select value={motion} onChange={(event) => changeMotion(event.target.value as Motion)}>{MOTIONS.map((item) => <option key={item} value={item}>{MOTION_LABELS[item]}</option>)}</select></label>
        </div>
        <p className="pc-muted">舞台帧率 {fps === null ? '—' : `${fps.toFixed(0)} FPS`}</p>
      </div>
      <iframe ref={frame} title="形象预览" src={stageUrl({ preview: true })} />
    </div>
    <section className="pc-action-toolbar" aria-label="动作与表情现场联调">
      <div className="pc-heading"><h3>动作与表情现场联调</h3>{previewBusy && <span className="pc-muted" role="status">正在触发舞台播报…</span>}</div>
      {!sessionActive && <p className="pc-toolbar-hint">当前未开播，已同步局部动作预览；开播后点击将同步舞台语音播报</p>}
      <section>
        <strong>情绪</strong>
        <div>{EMOTIONS.map((value) => <button
          type="button"
          className={emotion === value ? 'is-selected' : ''}
          aria-busy={previewBusy}
          disabled={previewBusy}
          key={value}
          onClick={() => void takePreview(value, motion)}
        >{EMOTION_LABELS[value]}</button>)}</div>
      </section>
      <section>
        <strong>动作</strong>
        <div>{MOTIONS.map((value) => <button
          type="button"
          className={motion === value ? 'is-selected' : ''}
          aria-busy={previewBusy}
          disabled={previewBusy}
          key={value}
          onClick={() => void takePreview(emotion, value)}
        >{MOTION_LABELS[value]}</button>)}</div>
      </section>
    </section>
    {error && <p className="pc-error" role="alert">{error}</p>}
  </section>;
}
