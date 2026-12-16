import { useEffect, useState } from 'react';
import type { HardwareProfile, HardwareTelemetry, RealDriver } from '@/types/contract';

export const DRIVER_NAMES: Record<RealDriver, string> = {
  'realtime-video-canvas': '实时视频 · 零权重',
  'musetalk-mlx': 'MuseTalk · MLX',
  'onnx-coreml': 'ONNX · Core ML',
  'musetalk-cuda': 'MuseTalk · CUDA',
  'ditto-cuda': 'Ditto · CUDA',
  'onnx-directml': 'ONNX · DirectML',
};

interface HardwarePanelProps {
  hardware: HardwareProfile | null;
  telemetry: HardwareTelemetry | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

export function HardwarePanel({ hardware, telemetry, loading, error, refresh }: HardwarePanelProps) {
  const [folderError, setFolderError] = useState('');
  const [modelsPath, setModelsPath] = useState('');
  const [pathCopied, setPathCopied] = useState(false);

  useEffect(() => {
    if (window.personacast) {
      void window.personacast.getSidecarInfo().then(({ models_dir }) => setModelsPath(models_dir)).catch((cause: unknown) => setFolderError(cause instanceof Error ? cause.message : String(cause)));
    } else if (hardware?.platform === 'windows') {
      setModelsPath('%APPDATA%\\PersonaCast\\models');
    } else if (hardware?.platform === 'macos') {
      setModelsPath('~/Library/Application Support/PersonaCast/models');
    }
  }, [hardware?.platform]);

  async function openFolder(folder: 'models' | 'logs') {
    if (!window.personacast) return;
    setFolderError('');
    try {
      if (folder === 'models') await window.personacast.openModelsFolder();
      else await window.personacast.openLogsFolder();
    } catch (cause) {
      setFolderError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  return (
    <section className="pc-panel">
      <div className="pc-heading"><h2>系统</h2><button type="button" aria-busy={loading} disabled={loading} onClick={() => void refresh()}>{loading ? '探测中…' : '重新探测'}</button></div>
      {error && <p className="pc-error" role="alert">{error}</p>}
      {hardware && <>
        <dl className="pc-facts">
          <div><dt>系统</dt><dd>{hardware.platform} · {hardware.arch}</dd></div>
          <div><dt>CPU</dt><dd>{hardware.cpu_cores} 核</dd></div>
          <div><dt>内存</dt><dd>{hardware.ram_gb} GB</dd></div>
          <div><dt>GPU</dt><dd>{hardware.gpu_name || '未识别'}</dd></div>
          {hardware.vram_gb > 0 && <div><dt>显存</dt><dd>{hardware.vram_gb} GB</dd></div>}
          <div><dt>加速器</dt><dd>{hardware.accelerators.join(' / ') || '未探测到'}</dd></div>
        </dl>
        <h3>真人驱动</h3>
        <ul className="pc-list">
          {(Object.keys(DRIVER_NAMES) as RealDriver[]).map((driver) => (
            <li key={driver} className="pc-row">
              <strong>{DRIVER_NAMES[driver]}</strong>
              <span className={hardware.available_drivers.includes(driver) ? 'pc-good' : 'pc-muted'}>{driver === hardware.recommended_driver ? '推荐' : hardware.available_drivers.includes(driver) ? '可用' : '不可用'}</span>
              <span className="pc-muted">{driver === 'realtime-video-canvas' ? '无需权重' : hardware.models_detected[driver] ? '已检测到权重' : '未检测到权重'}</span>
            </li>
          ))}
        </ul>
      </>}
      {telemetry && <><h3>运行遥测</h3><dl className="pc-facts">
        <div><dt>CPU</dt><dd>{telemetry.cpu_percent.toFixed(1)}%</dd></div>
        <div><dt>内存</dt><dd>{telemetry.ram_percent.toFixed(1)}%</dd></div>
        {telemetry.gpu_util_percent !== undefined && <div><dt>GPU</dt><dd>{telemetry.gpu_util_percent}%</dd></div>}
        {telemetry.vram_used_mb !== undefined && <div><dt>显存占用</dt><dd>{telemetry.vram_used_mb} MB</dd></div>}
        {telemetry.tts_latency_ms !== undefined && <div><dt>TTS 首包</dt><dd>{telemetry.tts_latency_ms} ms</dd></div>}
        {telemetry.llm_ttft_ms !== undefined && <div><dt>LLM 首 token</dt><dd>{telemetry.llm_ttft_ms} ms</dd></div>}
        <div><dt>真人驱动</dt><dd>{DRIVER_NAMES[telemetry.active_real_driver]}</dd></div>
      </dl></>}
      {window.personacast && <div className="pc-actions">
        <button type="button" onClick={() => void openFolder('models')}>打开权重目录</button>
        <button type="button" onClick={() => void openFolder('logs')}>打开日志目录</button>
      </div>}
      {!window.personacast && modelsPath && (
        <div className="pc-path-card">
          <code>{modelsPath}</code>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(modelsPath)
                .then(() => setPathCopied(true))
                .catch((cause: unknown) => setFolderError(cause instanceof Error ? cause.message : String(cause)));
            }}
          >
            {pathCopied ? '已复制' : '复制权重目录路径'}
          </button>
        </div>
      )}
      {folderError && <p className="pc-error" role="alert">{folderError}</p>}
    </section>
  );
}
