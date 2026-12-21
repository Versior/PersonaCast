import { useCallback, useEffect, useRef, useState } from 'react';
import type { BroadcastAppId, BroadcastAppInfo, BroadcastAppsData, BroadcastPrepareData, StageLayout } from '@/types/contract';
import { BROADCAST_APP_IDS } from '@/types/contract';
import { api, ApiRequestError, obsSceneDownloadUrl } from '@/lib/api';

export interface BroadcastLauncherProps {
  active: boolean;
  compatible: boolean;
  connected: boolean;
  stageLayout: StageLayout;
  onStageLayoutChange: (layout: StageLayout) => void;
  onPrepared: () => Promise<void>;
  onOpenConfig: (tab: 'llm' | 'tts' | 'audio') => void;
  onOpenDanmaku: () => void;
  onOpenStageWindow: (layout: StageLayout) => Promise<void>;
  onCopyUrl: (url: string) => Promise<void>;
}

const SELECTED_APP_STORAGE_KEY = ['personacast', 'broadcast_app', 'v1'].join('.');
const SKIP_GUIDE_STORAGE_KEY = ['personacast', 'broadcast_skip_guide', 'v1'].join('.');

const appMonograms: Record<BroadcastAppId, string> = {
  douyin_companion: '抖',
  obs_studio: 'OBS',
  kuaishou_companion: '快',
  wechat_channels: '视',
  taobao_live: '淘',
  bilibili_livehime: 'B',
};

const appTags: Record<BroadcastAppId, string> = {
  douyin_companion: '抖音带货',
  obs_studio: '通用推流',
  kuaishou_companion: '快手带货',
  wechat_channels: '微信视频号',
  taobao_live: '淘宝直播',
  bilibili_livehime: 'B站直播',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isBroadcastAppId(value: unknown): value is BroadcastAppId {
  return typeof value === 'string' && BROADCAST_APP_IDS.some((id) => id === value);
}

function readStoredAppId(): BroadcastAppId | null {
  try {
    const value = window.localStorage.getItem(SELECTED_APP_STORAGE_KEY);
    return isBroadcastAppId(value) ? value : null;
  } catch {
    return null;
  }
}

function writeStoredAppId(appId: BroadcastAppId): void {
  try {
    window.localStorage.setItem(SELECTED_APP_STORAGE_KEY, appId);
  } catch {
    // The launcher remains usable when browser storage is unavailable.
  }
}

function readSkipGuideMap(): Partial<Record<BroadcastAppId, boolean>> {
  try {
    const raw = window.localStorage.getItem(SKIP_GUIDE_STORAGE_KEY);
    if (raw === null) return {};

    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return {};

    const skipGuide: Partial<Record<BroadcastAppId, boolean>> = {};
    for (const appId of BROADCAST_APP_IDS) {
      if (parsed[appId] === true) skipGuide[appId] = true;
    }
    return skipGuide;
  } catch {
    return {};
  }
}

function writeSkipGuideMap(
  skipGuide: Partial<Record<BroadcastAppId, boolean>>,
): void {
  try {
    window.localStorage.setItem(SKIP_GUIDE_STORAGE_KEY, JSON.stringify(skipGuide));
  } catch {
    // The guide preference is best-effort and does not block launching.
  }
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function isConfigurationError(cause: unknown, message: string): boolean {
  return (
    (cause instanceof ApiRequestError && cause.code === 'CONFIG_INCOMPLETE') ||
    /缺少配置|CONFIG_INCOMPLETE|LLM|TTS/i.test(message)
  );
}

function sortInstalledFirst(apps: BroadcastAppInfo[]): BroadcastAppInfo[] {
  return [
    ...apps.filter((app) => app.installed),
    ...apps.filter((app) => !app.installed),
  ];
}

export function BroadcastLauncher({
  active,
  compatible,
  connected,
  stageLayout,
  onStageLayoutChange,
  onPrepared,
  onOpenConfig,
  onOpenDanmaku,
  onOpenStageWindow,
  onCopyUrl,
}: BroadcastLauncherProps) {
  const [appsData, setAppsData] = useState<BroadcastAppsData | null>(null);
  const [selectedAppId, setSelectedAppId] = useState<BroadcastAppId | null>(null);
  const [skipGuideByApp, setSkipGuideByApp] = useState<Partial<Record<BroadcastAppId, boolean>>>(readSkipGuideMap);
  const [launchResult, setLaunchResult] = useState<BroadcastPrepareData | null>(null);
  const [scanError, setScanError] = useState('');
  const [launchError, setLaunchError] = useState('');
  const [launchErrorNeedsConfig, setLaunchErrorNeedsConfig] = useState(false);
  const [launchWarning, setLaunchWarning] = useState('');
  const [scanning, setScanning] = useState(true);
  const [launching, setLaunching] = useState(false);
  const [copied, setCopied] = useState(false);
  const scanRequestId = useRef(0);
  const selectedAppIdRef = useRef<BroadcastAppId | null>(null);
  const selectionInitialized = useRef(false);
  const skipGuideByAppRef = useRef(skipGuideByApp);

  const scanApps = useCallback(async () => {
    const requestId = scanRequestId.current + 1;
    scanRequestId.current = requestId;
    setScanning(true);
    setScanError('');

    try {
      const data = await api.getBroadcastApps();
      if (requestId !== scanRequestId.current) return;

      const sortedApps = sortInstalledFirst(data.apps);
      const sortedData = { ...data, apps: sortedApps };
      const currentApp = sortedApps.find((app) => app.id === selectedAppIdRef.current);
      const isInitialSelection = !selectionInitialized.current;
      let nextApp = currentApp;

      if (isInitialSelection) {
        const storedAppId = readStoredAppId();
        nextApp = sortedApps.find((app) => app.id === storedAppId);
      }

      if (nextApp === undefined) {
        nextApp = sortedApps.find((app) => app.installed) ?? sortedApps[0];
      }

      selectionInitialized.current = true;
      setAppsData(sortedData);
      setScanError('');

      if (nextApp) {
        const selectionChanged = selectedAppIdRef.current !== nextApp.id;
        selectedAppIdRef.current = nextApp.id;
        setSelectedAppId(nextApp.id);
        writeStoredAppId(nextApp.id);
        if (selectionChanged || isInitialSelection) {
          onStageLayoutChange(nextApp.recommended_layout);
        }
      } else {
        selectedAppIdRef.current = null;
        setSelectedAppId(null);
      }
    } catch (cause) {
      if (requestId === scanRequestId.current) {
        setScanError(errorMessage(cause));
      }
    } finally {
      if (requestId === scanRequestId.current) setScanning(false);
    }
  }, [onStageLayoutChange]);

  useEffect(() => {
    void scanApps();
    return () => {
      scanRequestId.current += 1;
    };
  }, [scanApps]);

  const apps = appsData?.apps ?? [];
  const selectedApp = apps.find((app) => app.id === selectedAppId) ?? null;
  const installedCount = apps.filter((app) => app.installed).length;
  const skipGuideForSelected = selectedApp !== null && skipGuideByApp[selectedApp.id] === true;
  const showGuide =
    launchResult !== null &&
    launchResult.app.id === selectedApp?.id &&
    !skipGuideForSelected;
  const canExportObsScene =
    selectedApp?.id === 'obs_studio' || selectedApp?.supports_obs_scene_export === true;

  function selectApp(app: BroadcastAppInfo): void {
    selectedAppIdRef.current = app.id;
    setSelectedAppId(app.id);
    writeStoredAppId(app.id);
    onStageLayoutChange(app.recommended_layout);
    setLaunchResult(null);
    setLaunchError('');
    setLaunchWarning('');
    setCopied(false);
  }

  function updateSkipGuide(appId: BroadcastAppId, skip: boolean): void {
    const nextSkipGuide = { ...skipGuideByAppRef.current };
    if (skip) nextSkipGuide[appId] = true;
    else delete nextSkipGuide[appId];

    skipGuideByAppRef.current = nextSkipGuide;
    setSkipGuideByApp(nextSkipGuide);
    writeSkipGuideMap(nextSkipGuide);
  }

  async function copyStageAddress(url: string): Promise<void> {
    try {
      await onCopyUrl(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  async function prepareBroadcast(): Promise<void> {
    if (selectedApp === null) return;

    const app = selectedApp;
    setLaunching(true);
    setLaunchError('');
    setLaunchErrorNeedsConfig(false);
    setLaunchWarning('');
    setLaunchResult(null);
    setCopied(false);

    try {
      const result = await api.prepareBroadcastApp({
        app_id: app.id,
        layout: stageLayout,
        start_session: !active,
        launch_app: app.installed,
      });

      await copyStageAddress(result.stage_url);

      if (window.personacast?.openStageWindow || !app.installed) {
        try {
          await onOpenStageWindow(result.layout);
        } catch (cause) {
          setLaunchWarning(
            `开播配置已完成，但舞台窗口未能弹出。${errorMessage(cause)}`,
          );
        }
      }

      await onPrepared();
      setLaunchResult(result);
    } catch (cause) {
      const message = errorMessage(cause);
      setLaunchError(message);
      setLaunchErrorNeedsConfig(isConfigurationError(cause, message));
    } finally {
      setLaunching(false);
    }
  }

  async function openDownloadPage(): Promise<void> {
    if (selectedApp === null) return;

    try {
      if (window.personacast?.openExternal) {
        await window.personacast.openExternal(selectedApp.download_url);
        return;
      }
      window.open(selectedApp.download_url, '_blank', 'noopener,noreferrer');
    } catch (cause) {
      setLaunchWarning(errorMessage(cause));
    }
  }

  function downloadObsScene(): void {
    const anchor = document.createElement('a');
    anchor.href = obsSceneDownloadUrl(stageLayout);
    anchor.download = `personacast-obs-${stageLayout}-scene.json`;
    anchor.rel = 'noopener';
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
  }

  async function openGuideStage(): Promise<void> {
    if (launchResult === null) return;
    try {
      await onOpenStageWindow(launchResult.layout);
    } catch (cause) {
      setLaunchWarning(errorMessage(cause));
    }
  }

  return (
    <section className="pc-launcher pc-console-surface" aria-labelledby="pc-launcher-title">
      <header className="pc-launcher-head pc-console-surface-head">
        <div className="pc-launcher-head-left">
          <h2 id="pc-launcher-title">一键选软件开播</h2>
          <span className="pc-launcher-pill">
            {appsData
              ? `已检测 ${installedCount} 款本机直播软件`
              : scanError
                ? '本机软件检测失败'
                : '正在检测本机直播软件'}
          </span>
          {appsData && (
            <span
              className={`pc-launcher-pill pc-launcher-audio-pill${appsData.virtual_audio_detected ? ' is-ready' : ' is-muted'}`}
              title={appsData.recommended_audio_tip}
            >
              {appsData.virtual_audio_detected
                ? `虚拟声卡已就绪${appsData.virtual_audio_device ? ` · ${appsData.virtual_audio_device}` : ''}`
                : '使用系统桌面声音'}
            </span>
          )}
        </div>
        <div className="pc-launcher-head-right">
          <button
            type="button"
            className="pc-compact"
            aria-busy={scanning}
            disabled={scanning}
            onClick={() => void scanApps()}
          >
            {scanning ? '扫描中…' : '重新扫描'}
          </button>
          <div className="pc-preview-toggle" role="group" aria-label="开播舞台画幅">
            <button
              type="button"
              className={stageLayout === 'portrait' ? 'is-active' : ''}
              aria-pressed={stageLayout === 'portrait'}
              onClick={() => onStageLayoutChange('portrait')}
            >
              9:16 竖屏
            </button>
            <button
              type="button"
              className={stageLayout === 'landscape' ? 'is-active' : ''}
              aria-pressed={stageLayout === 'landscape'}
              onClick={() => onStageLayoutChange('landscape')}
            >
              16:9 横屏
            </button>
          </div>
        </div>
      </header>

      {scanError && (
        <div className="pc-error pc-action-error" role="alert">
          <span>{scanError}</span>
          {/缺少配置|CONFIG_INCOMPLETE|LLM|TTS/i.test(scanError) && (
            <button type="button" onClick={() => onOpenConfig('llm')}>前往设置</button>
          )}
        </div>
      )}
      {launchError && (
        <div className="pc-error pc-action-error" role="alert">
          <span>{launchError}</span>
          {launchErrorNeedsConfig && (
            <button type="button" onClick={() => onOpenConfig('llm')}>前往设置</button>
          )}
          <button type="button" onClick={() => setLaunchError('')}>关闭</button>
        </div>
      )}
      {launchWarning && (
        <div className="pc-error pc-action-error" role="alert">
          <span>{launchWarning}</span>
          <button type="button" onClick={() => setLaunchWarning('')}>关闭</button>
        </div>
      )}

      <section className="pc-launcher-selection" aria-labelledby="pc-launcher-selection-title">
        <div className="pc-launcher-section-heading"><div><h3 id="pc-launcher-selection-title">选择直播软件</h3><p className="pc-muted">已安装的软件优先排列，选择后会匹配建议画幅。</p></div><span>{installedCount} 款已安装</span></div>
        {apps.length > 0 ? (
          <div className="pc-launcher-grid" role="group" aria-label="选择本机直播软件">
            {apps.map((app) => (
                <button
                  key={app.id}
                  type="button"
                  className={`pc-launcher-card${app.id === selectedAppId ? ' is-selected' : ''}${app.installed ? ' is-installed' : ''}`}
                  aria-pressed={app.id === selectedAppId}
                  onClick={() => selectApp(app)}
                  >
                  <span className="pc-launcher-card-top">
                    <span className={`pc-launcher-icon pc-launcher-icon--${app.id}`} aria-hidden="true">
                      {appMonograms[app.id]}
                    </span>
                    <strong>{app.name}</strong>
                    <span className={`pc-launcher-badge${app.installed ? ' is-installed' : ''}`}>
                      {app.installed ? '已安装' : '未安装'}
                    </span>
                  </span>
                  <span className="pc-launcher-card-detail">
                    {`${app.recommended_layout === 'portrait' ? '竖屏' : '横屏'} ${app.width}×${app.height} · ${appTags[app.id]}`}
                  </span>
                </button>
              ))}
          </div>
        ) : (
          <p className="pc-muted" role="status">
            {scanning ? '正在读取本机直播软件列表…' : '暂未发现可用的直播软件信息，请重新扫描。'}
          </p>
        )}
      </section>

      <section className="pc-launcher-launch" aria-label="开播配置与启动">
        <div className="pc-launcher-bar">
          <div className="pc-launcher-summary">
            <p>
              {selectedApp
                ? `自动配好 ${stageLayout === 'portrait' ? '1080×1920 竖屏' : '1920×1080 横屏'} · ${active ? '保持直播运行' : '启动 AI 主播'} · 弹出独立舞台${selectedApp.installed ? ` · 拉起${selectedApp.name}` : ''}`
                : '选择直播软件后自动配置舞台与开播流程'}
            </p>
            {selectedApp && (
              <label className="pc-launcher-skip">
                <input
                  type="checkbox"
                  checked={skipGuideForSelected}
                  onChange={(event) => updateSkipGuide(selectedApp.id, event.target.checked)}
                  />
                <span>已在软件中添加过舞台（跳过引导）</span>
              </label>
            )}
          </div>
          <div className="pc-launcher-actions">
            {canExportObsScene && (
              <button type="button" onClick={downloadObsScene}>导出 OBS 场景配置</button>
            )}
            {selectedApp && !selectedApp.installed && (
              <button type="button" onClick={() => void openDownloadPage()}>前往官网下载</button>
            )}
            <button
              type="button"
              className="pc-primary"
              aria-busy={launching}
              disabled={
                launching ||
                selectedApp === null ||
                !connected ||
                (!active && !compatible)
              }
              onClick={() => void prepareBroadcast()}
              >
              {launching
                ? '正在配置并启动…'
                : selectedApp === null
                ? '请选择直播软件'
                : !selectedApp.installed
                ? '仅在本地开播并弹出舞台'
                : active
                ? `再次拉起 ${selectedApp.name}`
                : `一键配置并启动 ${selectedApp.name} 开播`}
            </button>
          </div>
        </div>
      </section>

      {showGuide && launchResult && (
        <section className="pc-launcher-guide" aria-label="开播完成与首次设置指引">
          <div className="pc-launcher-guide-heading">
            <div>
              <p className="pc-launcher-guide-status">
                AI 主播已开播 · {copied ? '舞台地址已自动复制' : '舞台地址待手动复制'}
                {launchResult.app_launched ? ` · 已拉起${launchResult.app.name}` : ''}
              </p>
              {launchResult.launch_note && <p className="pc-launcher-guide-note">{launchResult.launch_note}</p>}
            </div>
          </div>
          <ol className="pc-launcher-guide-steps">
            {launchResult.first_time_steps.map((step, index) => (
              <li key={`${launchResult.app.id}-${index}`}>{step}</li>
            ))}
          </ol>
          <p className="pc-launcher-guide-tip">音频建议 · {launchResult.audio_tip}</p>
          <div className="pc-launcher-guide-actions" aria-label="开播快捷操作">
            <button type="button" className="pc-compact" onClick={() => void copyStageAddress(launchResult.stage_url)}>复制舞台地址</button>
            <button type="button" className="pc-compact" onClick={() => void openGuideStage()}>弹出舞台窗口</button>
            <button type="button" className="pc-compact" onClick={onOpenDanmaku}>接入实时弹幕</button>
            <button type="button" className="pc-compact" onClick={() => onOpenConfig('audio')}>音频路由设置</button>
            <button type="button" className="pc-compact" onClick={() => updateSkipGuide(launchResult.app.id, true)}>下次跳过此引导</button>
          </div>
        </section>
      )}
    </section>
  );
}
