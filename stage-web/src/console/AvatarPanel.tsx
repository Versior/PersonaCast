import { useEffect, useRef, useState } from 'react';
import { api, stageUrl } from '@/lib/api';
import { AVATAR_TYPES, EMOTIONS, MOTIONS, REAL_DRIVERS } from '@/types/contract';
import type { AvatarState, Emotion, HardwareProfile, Motion } from '@/types/contract';

const slots = ['idle', 'talk', 'wave', 'point_card', 'nod', 'cheer', 'shocked', 'listen'] as const;
interface AvatarPanelProps { avatar: AvatarState; hardware: HardwareProfile | null; onSaved: () => void; }
export function AvatarPanel({ avatar, hardware, onSaved }: AvatarPanelProps) {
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
  function preview(kind: 'emotion' | 'motion', value: string) {
    const next = kind === 'emotion' ? { emotion: value, motion } : { emotion, motion: value };
    frame.current?.contentWindow?.postMessage({ type: 'personacast_preview_motion', ...next }, window.location.origin);
  }
  async function upload(file: File | undefined, category: 'vrm' | 'live2d' | 'real_image' | 'real_video') {
    if (!file) return;
    setBusy(true); setError('');
    try {
      const data = await api.uploadAsset(file, category);
      if (category === 'real_video') {
        setVideos((current) => ({ ...current, [videoSlot]: data.url }));
        if (!modelUrl && !assetId) {
          if (videoSlot === 'talk') setModelUrl(data.url);
          else setAssetId(data.asset_id);
        }
      } else { setAssetId(''); setModelUrl(data.url); }
    } catch (cause) { setError(String(cause)); } finally { setBusy(false); }
  }
  async function save() {
    setBusy(true); setError('');
    try {
      await api.updateAvatar({ avatar_type: type, asset_id: modelUrl ? null : assetId || null, model_url: modelUrl || null, real_driver: type === 'real_human' ? driver : null, video_states: videos, ...position });
      onSaved();
    } catch (cause) { setError(String(cause)); } finally { setBusy(false); }
  }

  function changeType(next: AvatarState['avatar_type']) {
    setType(next);
    setAssetId('');
    setModelUrl(next === 'real_human' ? 'http://127.0.0.1:8765/demo/portrait.webp' : '');
    if (next === 'real_human') setDriver(hardware?.recommended_driver ?? 'realtime-video-canvas');
  }

  function changeEmotion(value: Emotion) {
    setEmotion(value);
    preview('emotion', value);
  }

  function changeMotion(value: Motion) {
    setMotion(value);
    preview('motion', value);
  }

  const assetCategory = type === 'real_human' ? 'real_image' : type;
  const assetLabel = type === 'vrm' ? '.vrm' : type === 'live2d' ? 'Live2D ZIP' : '真人图片';
  const assetAccept = type === 'vrm' ? '.vrm' : type === 'live2d' ? '.zip' : 'image/*';

  return <section className="pc-panel">
    <div className="pc-heading"><h2>形象</h2><button type="button" className="pc-primary" disabled={busy} onClick={() => void save()}>{busy ? '保存中…' : '应用形象'}</button></div>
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
      <label>缩放<input type="number" min={0.1} max={4} step={0.01} value={position.scale} onChange={(event) => setPosition({ ...position, scale: Number(event.target.value) })} /></label>
      <label>水平偏移<input type="number" min={-1920} max={1920} value={position.offset_x} onChange={(event) => setPosition({ ...position, offset_x: Number(event.target.value) })} /></label>
      <label>垂直偏移<input type="number" min={-1080} max={1080} value={position.offset_y} onChange={(event) => setPosition({ ...position, offset_y: Number(event.target.value) })} /></label>
    </div>
    <div className="pc-upload-row">
      <label className="pc-upload">上传 {assetLabel}
        <input type="file" accept={assetAccept} disabled={busy} onChange={(event) => void upload(event.target.files?.[0], assetCategory)} />
      </label>
      {type === 'real_human' && <>
        <label>视频状态
          <select disabled={busy} value={videoSlot} onChange={(event) => setVideoSlot(event.target.value as typeof videoSlot)}>{slots.map((slot) => <option key={slot}>{slot}</option>)}</select>
        </label>
        <label className="pc-upload">上传状态视频
          <input type="file" accept=".mp4,.webm,.mov" disabled={busy} onChange={(event) => void upload(event.target.files?.[0], 'real_video')} />
        </label>
      </>}
    </div>
    {type === 'real_human' && <div className="pc-video-grid">
      {slots.map((slot) => <label key={slot}>{slot}
        <input value={videos[slot] ?? ''} onChange={(event) => setVideos((current) => ({ ...current, [slot]: event.target.value || null }))} placeholder="未配置" />
      </label>)}
    </div>}
    <div className="pc-preview-motion">
      <div>
        <h3>动作预览</h3>
        <div className="pc-fields">
          <label>情绪<select value={emotion} onChange={(event) => changeEmotion(event.target.value as Emotion)}>{EMOTIONS.map((item) => <option key={item}>{item}</option>)}</select></label>
          <label>动作<select value={motion} onChange={(event) => changeMotion(event.target.value as Motion)}>{MOTIONS.map((item) => <option key={item}>{item}</option>)}</select></label>
        </div>
        <p className="pc-muted">舞台帧率 {fps === null ? '—' : `${fps.toFixed(0)} FPS`}</p>
      </div>
      <iframe ref={frame} title="形象预览" src={stageUrl({ preview: true })} />
    </div>
    {error && <p className="pc-error" role="alert">{error}</p>}
  </section>;
}
