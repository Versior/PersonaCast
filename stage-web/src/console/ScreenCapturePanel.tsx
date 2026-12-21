import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '@/lib/api';
import { encodeBase64 } from '@/lib/base64';
import type { PersonaCastBridge, ScreenCaptureConfig, ScreenFrame } from '@/types/contract';

interface ScreenCapturePanelProps {
  config: ScreenCaptureConfig;
  connected: boolean;
  send: (type: 'screen_frame', payload: ScreenFrame) => boolean;
  onChanged: () => void;
}
type CaptureSource = Awaited<ReturnType<PersonaCastBridge['getScreenCaptureSources']>>[number];

export function ScreenCapturePanel({ config, connected, send, onChanged }: ScreenCapturePanelProps) {
  const [draft, setDraft] = useState(config);
  const [sources, setSources] = useState<CaptureSource[]>([]);
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [browserStream, setBrowserStream] = useState<MediaStream | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const desktop = window.personacast;
  const { capture_source: source, enabled, fps, max_width: maxWidth } = config;

  useEffect(() => {
    setDraft(config);
    setSelectedSourceId(
      sources[config.monitor_index]?.id ?? sources[0]?.id ?? null,
    );
  }, [enabled, source, fps, maxWidth, config.monitor_index, config.diff_threshold]);
  useEffect(() => {
    setSelectedSourceId((current) => {
      if (current !== null && sources.some((item) => item.id === current)) {
        return current;
      }
      return sources[draft.monitor_index]?.id ?? sources[0]?.id ?? null;
    });
  }, [draft.monitor_index, sources]);
  useEffect(() => () => { browserStream?.getTracks().forEach((track) => track.stop()); }, [browserStream]);
  useEffect(() => {
    if (!browserStream || !enabled || source !== 'electron_desktop' || !connected || !video.current) return;
    const element = video.current;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) { setError('浏览器无法创建屏幕采集画布。'); return; }
    element.srcObject = browserStream;
    void element.play().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)));
    let previous: Uint8ClampedArray | null = null;
    let processing = false;
    let disposed = false;

    async function capture() {
      if (!context || processing || !element.videoWidth || !element.videoHeight) return;
      processing = true;
      const capturedAt = Date.now();
      try {
        const scale = Math.min(1, maxWidth / element.videoWidth, 1080 / element.videoHeight);
        const width = Math.max(2, Math.floor(element.videoWidth * scale / 2) * 2);
        const height = Math.max(2, Math.floor(element.videoHeight * scale / 2) * 2);
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width; canvas.height = height; previous = null;
        }
        context.drawImage(element, 0, 0, width, height);
        const pixels = context.getImageData(0, 0, width, height).data;
        let changed = 0;
        let sampled = 0;
        if (previous) {
          for (let index = 0; index < pixels.length; index += 64) {
            sampled += 1;
            if (Math.abs(pixels[index] - previous[index]) > 24 || Math.abs(pixels[index + 1] - previous[index + 1]) > 24 || Math.abs(pixels[index + 2] - previous[index + 2]) > 24) changed += 1;
          }
        }
        const diffScore = sampled ? changed / sampled : 1;
        previous = pixels;
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.72));
        if (disposed) return;
        if (!blob || blob.size > 1_500_000) throw new Error('截图无法编码或超过 2 MB，请减小最大宽度。');
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (!disposed) {
          const accepted = send('screen_frame', { mime: 'image/jpeg', frame_b64: encodeBase64(bytes), width, height, diff_score: diffScore, captured_at_ms: capturedAt });
          if (!accepted) {
            setError('屏幕帧通道未连接，已暂停采集。');
            setBrowserStream(null);
          }
        }
      } catch (cause) {
        if (!disposed) { setError(cause instanceof Error ? cause.message : String(cause)); setBrowserStream(null); }
      } finally { processing = false; }
    }

    const timer = window.setInterval(() => void capture(), Math.ceil(1000 / fps));
    return () => { disposed = true; window.clearInterval(timer); element.pause(); element.srcObject = null; };
  }, [browserStream, source, enabled, fps, maxWidth, connected, send]);

  async function refreshSources() {
    if (!desktop) return;
    setError('');
    try {
      setSources((await desktop.getScreenCaptureSources()).slice(0, 16));
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const { screen_capture_config } = await api.updateScreenCaptureConfig(draft);
      setDraft(screen_capture_config);
      if (desktop) {
        const shouldCaptureElectron = screen_capture_config.enabled && screen_capture_config.capture_source === 'electron_desktop';
        if (shouldCaptureElectron) {
          if (desktop.startScreenCapture) {
            const resolvedSources = sources.length > 0 ? sources : (await desktop.getScreenCaptureSources()).slice(0, 16);
            if (sources.length === 0) setSources(resolvedSources);
            const sourceId = (selectedSourceId && resolvedSources.some((item) => item.id === selectedSourceId)
              ? selectedSourceId
              : resolvedSources[screen_capture_config.monitor_index]?.id ?? resolvedSources[0]?.id);
            if (sourceId) {
              await desktop.startScreenCapture({
                source_id: sourceId,
                width: screen_capture_config.max_width,
                height: Math.max(2, Math.round(screen_capture_config.max_width * 9 / 16 / 2) * 2),
                fps: screen_capture_config.fps,
              });
              setSelectedSourceId(sourceId);
            }
          }
        } else if (desktop.stopScreenCapture) {
          await desktop.stopScreenCapture();
        }
      }
      if (!screen_capture_config.enabled || screen_capture_config.capture_source !== 'electron_desktop') setBrowserStream(null);
      onChanged();
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  }

  async function browserCapture() {
    setError('');
    if (browserStream) { setBrowserStream(null); return; }
    if (!navigator.mediaDevices?.getDisplayMedia) { setError('当前浏览器不支持屏幕共享。'); return; }
    setBusy(true);
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const { screen_capture_config } = await api.updateScreenCaptureConfig({ ...draft, enabled: true, capture_source: 'electron_desktop' });
      if (stream.getVideoTracks()[0].readyState === 'ended') throw new Error('浏览器已停止共享画面。');
      stream.getVideoTracks()[0].addEventListener('ended', () => setBrowserStream(null), { once: true });
      setDraft(screen_capture_config);
      setBrowserStream(stream);
      onChanged();
    } catch (cause) {
      stream?.getTracks().forEach((track) => track.stop());
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally { setBusy(false); }
  }

  const captureStatus = browserStream && connected && enabled && source === 'electron_desktop' ? '共享中' : enabled && (desktop || source === 'backend_mss') ? '已启用' : '未采集';
  return <section className="pc-panel pc-capture-panel" aria-labelledby="pc-capture-title">
    <header className="pc-heading pc-capture-heading">
      <div><h2 id="pc-capture-title">屏幕采集</h2><p className="pc-muted">配置游戏画面分析来源、采样频率与变化阈值。</p></div>
      <span className={`pc-status ${captureStatus !== '未采集' ? 'pc-status-live' : ''}`}>{captureStatus}</span>
    </header>
    <video ref={video} muted playsInline hidden />
    <form className="pc-form pc-capture-form" onSubmit={(event) => void save(event)}>
      <section className="pc-capture-config" aria-labelledby="pc-capture-config-title">
        <div className="pc-capture-section-heading"><h3 id="pc-capture-config-title">采集配置</h3><label className="pc-check"><input type="checkbox" checked={draft.enabled} onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })} />启用游戏画面分析</label></div>
        <div className="pc-fields pc-capture-fields">
          <label>采集来源
            <select value={draft.capture_source} onChange={(event) => setDraft({ ...draft, capture_source: event.target.value as ScreenCaptureConfig['capture_source'] })}>
              <option value="electron_desktop">{desktop ? '桌面采集' : '浏览器共享'}</option>
              <option value="backend_mss">后端 MSS</option>
            </select>
          </label>
          {(desktop || draft.capture_source === 'backend_mss') && <label>显示器序号
              <input type="number" min={0} max={15} value={draft.monitor_index} required onChange={(event) => setDraft({ ...draft, monitor_index: Number(event.target.value) })} />
            </label>}
          <label>频率（FPS）<input type="number" min={0.1} max={5} step="any" value={draft.fps} required onChange={(event) => setDraft({ ...draft, fps: Number(event.target.value) })} /></label>
          <label>画面变化阈值<input type="number" min={0} max={1} step="any" value={draft.diff_threshold} required onChange={(event) => setDraft({ ...draft, diff_threshold: Number(event.target.value) })} /></label>
          <label className={!desktop && draft.capture_source !== 'backend_mss' ? 'pc-wide' : undefined}>最大宽度<input type="number" min={320} max={1920} value={draft.max_width} required onChange={(event) => setDraft({ ...draft, max_width: Number(event.target.value) })} /></label>
        </div>
      </section>
      <section className="pc-capture-source-section" aria-labelledby="pc-capture-source-title">
        <div className="pc-capture-section-heading"><div><h3 id="pc-capture-source-title">画面来源</h3><p className="pc-muted">选择桌面显示器，或使用当前浏览器共享画面。</p></div>
          {desktop && <button type="button" onClick={() => void refreshSources()}>刷新显示器</button>}
          {!desktop && <button type="button" aria-busy={busy} disabled={busy || (!connected && !browserStream)} onClick={() => void browserCapture()}>{busy ? '处理中…' : browserStream ? '停止共享' : '选择共享画面'}</button>}
        </div>
        {sources.length > 0 && (
          <div className="pc-capture-sources">
            {sources.map((item, index) => (
                <button
                  type="button"
                  className={selectedSourceId === item.id ? 'is-selected' : ''}
                  aria-pressed={selectedSourceId === item.id}
                  key={item.id}
                  onClick={() => {
                    setSelectedSourceId(item.id);
                    setDraft({ ...draft, monitor_index: index, capture_source: 'electron_desktop' });
                  }}
                  >
                  <img src={item.thumbnail_data_url} alt="" />
                  <span>{item.name}</span>
                </button>
              ))}
          </div>
        )}
      </section>
      <footer className="pc-capture-actions">
        <button className="pc-primary" type="submit" aria-busy={busy} disabled={busy}>{busy ? '处理中…' : '保存并应用设置'}</button>
      </footer>
    </form>
    {error && <p className="pc-error" role="alert">{error}</p>}
  </section>;
}
