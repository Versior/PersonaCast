import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '@/lib/api';
import { pcm16leBase64ToFloat32 } from '@/lib/base64';
import type { Config, ConfigPatch, ConfigTestData } from '@/types/contract';

type ConfigTestTarget = 'llm' | 'tts' | 'all';

const VOICE_PRESETS = [
  ['爽快思思', 'zh_female_shuangkuaisisi_moon_bigtts'],
  ['灿灿', 'zh_female_cancan_mars_bigtts'],
  ['甜美小源', 'zh_female_tianmeixiaoyuan_moon_bigtts'],
  ['深夜电台男声', 'zh_male_yangguangqingnian_moon_bigtts'],
  ['少年子心', 'zh_male_shaonianzixin_moon_bigtts'],
] as const;

function configTestStatus(tested: boolean, ok: boolean, error: string | null) {
  if (ok) return { label: '连通', tone: 'is-ok' };
  if (tested || error) return { label: '失败', tone: 'is-error' };
  return { label: '未测试', tone: 'is-idle' };
}

interface ConfigPanelProps {
  onSaved: () => void;
}

export function ConfigPanel({ onSaved }: ConfigPanelProps) {
  const [config, setConfig] = useState<Config | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [revision, setRevision] = useState(0);
  const [testTarget, setTestTarget] = useState<ConfigTestTarget | null>(null);
  const [testResult, setTestResult] = useState<ConfigTestData | null>(null);
  const [testError, setTestError] = useState('');
  const [playbackStatus, setPlaybackStatus] = useState('');
  const voiceInput = useRef<HTMLInputElement>(null);
  const audioContext = useRef<AudioContext | null>(null);
  const audioSource = useRef<AudioBufferSourceNode | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    let current = true;
    api.getConfig().then(({ config }) => {
      if (current) setConfig(config);
    }).catch((cause: unknown) => {
      if (current) setError(String(cause));
    });
    return () => { current = false; };
  }, [revision]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const source = audioSource.current;
      audioSource.current = null;
      if (source) {
        source.onended = null;
        try {
          source.stop();
        } catch {
          source.disconnect();
        }
        source.disconnect();
      }
      const context = audioContext.current;
      audioContext.current = null;
      if (context && context.state !== 'closed') void context.close();
    };
  }, []);

  function getAudioContext() {
    if (typeof AudioContext === 'undefined') {
      throw new Error('当前环境不支持 Web Audio，无法试听 TTS 样音。');
    }
    const existing = audioContext.current;
    const context = existing && existing.state !== 'closed' ? existing : new AudioContext();
    audioContext.current = context;
    return context;
  }

  async function playSample(pcmBase64: string, sampleRate: number) {
    const samples = pcm16leBase64ToFloat32(pcmBase64);
    if (samples.length === 0) throw new Error('TTS 返回的试听音频为空。');
    const context = getAudioContext();
    if (context.state === 'suspended') await context.resume();
    if (!mounted.current) return;

    const previous = audioSource.current;
    if (previous) {
      previous.onended = null;
      try {
        previous.stop();
      } catch {
        previous.disconnect();
      }
      previous.disconnect();
    }

    const buffer = context.createBuffer(1, samples.length, sampleRate || 24000);
    buffer.getChannelData(0).set(samples);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    audioSource.current = source;
    source.onended = () => {
      if (audioSource.current === source) {
        audioSource.current = null;
        if (mounted.current) setPlaybackStatus('试听播放完成');
      }
      source.disconnect();
    };
    if (mounted.current) setPlaybackStatus('正在播放试听音频…');
    source.start();
  }

  async function runConfigTest(target: ConfigTestTarget) {
    setTestTarget(target);
    setTestResult(null);
    setTestError('');
    setPlaybackStatus('');
    try {
      if (target !== 'llm') {
        try {
          const context = getAudioContext();
          if (context.state === 'suspended') {
            void context.resume().catch((cause: unknown) => {
              if (mounted.current) setPlaybackStatus(cause instanceof Error ? cause.message : String(cause));
            });
          }
        } catch (cause) {
          if (mounted.current) setPlaybackStatus(cause instanceof Error ? cause.message : String(cause));
        }
      }
      const result = await api.testConfig({ target, sample_text: '你好，欢迎来到 PersonaCast。' });
      if (!mounted.current) return;
      setTestResult(result);
      if (result.tts.sample_pcm_b64 !== null) {
        await playSample(result.tts.sample_pcm_b64, result.tts.sample_rate || 24000);
      }
    } catch (cause) {
      if (mounted.current) setTestError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (mounted.current) setTestTarget(null);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (field: string) => String(form.get(field) ?? '');
    const num = (field: string) => Number(text(field));
    const apiKey = text('api_key');
    const accessToken = text('access_token');
    const patch: ConfigPatch = {
      llm: {
        base_url: text('base_url'), model: text('model'),
        temperature: num('temperature'), max_tokens: num('max_tokens'), timeout_sec: num('timeout_sec'),
        ...(form.has('clear_api_key') ? { api_key: '' } : apiKey ? { api_key: apiKey } : {}),
      },
      tts: {
        app_id: text('app_id'), resource_id: text('resource_id'), voice_type: text('voice_type'), cluster: text('cluster'),
        speed_ratio: num('speed_ratio'), loudness_ratio: num('loudness_ratio'),
        ...(form.has('clear_access_token') ? { access_token: '' } : accessToken ? { access_token: accessToken } : {}),
      },
      persona: { name: text('name'), system_prompt: text('system_prompt'), welcome_text: text('welcome_text') },
      compliance_filter_enabled: form.has('compliance'),
      obs: { transparent: form.has('transparent'), width: num('width'), height: num('height'), fps: text('fps') === '30' ? 30 : 60 },
      audio: {
        output_device: text('output_device'), input_device: text('input_device'),
        monitor_gain_db: num('monitor_gain_db'), bgm_gain_db: num('bgm_gain_db'),
      },
    };
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      const result = await api.updateConfig(patch);
      setConfig(result.config);
      setRevision((value) => value + 1);
      setSaved(true);
      onSaved();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  }

  if (!config) {
    return (
      <section className="pc-panel">
        <h2>设置</h2>
        {error ? <>
          <p className="pc-error" role="alert">{error}</p>
          <button type="button" onClick={() => { setError(''); setRevision((value) => value + 1); }}>重新读取</button>
        </> : <p className="pc-muted">正在读取设置…</p>}
      </section>
    );
  }
  const { llm, tts, persona, obs, audio } = config;
  const llmTestStatus = configTestStatus(testResult?.llm.tested ?? false, testResult?.llm.ok ?? false, testResult?.llm.error ?? null);
  const ttsTestStatus = configTestStatus(testResult?.tts.tested ?? false, testResult?.tts.ok ?? false, testResult?.tts.error ?? null);
  return (
    <section className="pc-panel">
      <h2>设置</h2>
      <form key={revision} className="pc-form" onSubmit={(event) => void save(event)} onChange={() => setSaved(false)}>
        <fieldset disabled={busy}>
          <legend>多模态 LLM</legend>
          <div className="pc-fields">
            <label className="pc-wide">API 地址<input name="base_url" maxLength={500} defaultValue={llm.base_url} /></label>
            <label>模型<input name="model" maxLength={120} defaultValue={llm.model} /></label>
            <label>API Key<input name="api_key" type="password" autoComplete="new-password" maxLength={512} placeholder={llm.api_key || '未配置'} /></label>
            {llm.api_key && <label className="pc-check pc-wide"><input name="clear_api_key" type="checkbox" />保存时清空 API Key</label>}
            <label>温度<input name="temperature" type="number" min={0} max={2} step={0.1} required defaultValue={llm.temperature} /></label>
            <label>Token 上限<input name="max_tokens" type="number" min={1} max={8192} required defaultValue={llm.max_tokens} /></label>
            <label>超时（秒）<input name="timeout_sec" type="number" min={5} max={120} required defaultValue={llm.timeout_sec} /></label>
          </div>
        </fieldset>
        <fieldset disabled={busy}>
          <legend>火山引擎 TTS</legend>
          <div className="pc-fields">
            <label>App ID<input name="app_id" maxLength={64} defaultValue={tts.app_id} /></label>
            <label>Access Token<input name="access_token" type="password" autoComplete="new-password" maxLength={512} placeholder={tts.access_token || '未配置'} /></label>
            {tts.access_token && <label className="pc-check pc-wide"><input name="clear_access_token" type="checkbox" />保存时清空 Access Token</label>}
            <label>Resource ID<input name="resource_id" maxLength={120} defaultValue={tts.resource_id} /></label>
            <label>音色<input ref={voiceInput} name="voice_type" maxLength={120} defaultValue={tts.voice_type} /></label>
            <div className="pc-voice-presets pc-wide" aria-label="常用火山音色">
              {VOICE_PRESETS.map(([label, voice]) => <button
                type="button"
                key={voice}
                onClick={() => {
                  if (voiceInput.current) voiceInput.current.value = voice;
                  setSaved(false);
                }}
              >{label}</button>)}
            </div>
            <label>集群<input name="cluster" maxLength={64} defaultValue={tts.cluster} /></label>
            <label>语速<input name="speed_ratio" type="number" min={0.5} max={2} step={0.01} required defaultValue={tts.speed_ratio} /></label>
            <label>音量<input name="loudness_ratio" type="number" min={0.5} max={2} step={0.01} required defaultValue={tts.loudness_ratio} /></label>
          </div>
        </fieldset>
        <fieldset disabled={busy}>
          <legend>主播人设</legend>
          <div className="pc-fields">
            <label>名称<input name="name" required maxLength={40} defaultValue={persona.name} /></label>
            <label className="pc-check"><input name="compliance" type="checkbox" defaultChecked={config.compliance_filter_enabled} />合规过滤</label>
            <label className="pc-wide">人设提示词<textarea name="system_prompt" rows={4} required maxLength={8000} defaultValue={persona.system_prompt} /></label>
            <label className="pc-wide">开播欢迎词<textarea name="welcome_text" rows={2} maxLength={500} defaultValue={persona.welcome_text} /></label>
          </div>
        </fieldset>
        <fieldset disabled={busy}>
          <legend>OBS</legend>
          <div className="pc-fields">
            <label className="pc-check pc-wide"><input name="transparent" type="checkbox" defaultChecked={obs.transparent} />配置透明舞台</label>
            <label>宽度<input name="width" type="number" min={640} max={3840} required defaultValue={obs.width} /></label>
            <label>高度<input name="height" type="number" min={360} max={2160} required defaultValue={obs.height} /></label>
            <label>FPS<select name="fps" defaultValue={obs.fps}><option value={60}>60</option><option value={30}>30</option></select></label>
          </div>
        </fieldset>
        <fieldset disabled={busy}>
          <legend>音频</legend>
          <div className="pc-fields">
            <label>输入设备 ID<input name="input_device" required maxLength={200} defaultValue={audio.input_device} /></label>
            <label>输出设备 ID<input name="output_device" required maxLength={200} defaultValue={audio.output_device} /></label>
            <label>监听增益（dB）<input name="monitor_gain_db" type="number" min={-60} max={12} step={0.1} required defaultValue={audio.monitor_gain_db} /></label>
            <label>BGM 增益（dB）<input name="bgm_gain_db" type="number" min={-60} max={0} step={0.1} required defaultValue={audio.bgm_gain_db} /></label>
          </div>
        </fieldset>
        <section className="pc-test-toolbar" aria-label="云服务连通性测试">
          <div className="pc-heading"><h3>连通性自检</h3><span className="pc-muted">测试完成后自动试听 TTS 样音</span></div>
          <div className="pc-actions">
            <button type="button" disabled={busy || testTarget !== null} onClick={() => void runConfigTest('llm')}>
              {testTarget === 'llm' ? '正在测试大模型…' : '测试大模型连通'}
            </button>
            <button type="button" disabled={busy || testTarget !== null} onClick={() => void runConfigTest('tts')}>
              {testTarget === 'tts' ? '正在测试语音…' : '测试火山语音并试听'}
            </button>
            <button type="button" disabled={busy || testTarget !== null} onClick={() => void runConfigTest('all')}>
              {testTarget === 'all' ? '正在进行全链路自检…' : '全链路一键自检'}
            </button>
          </div>
          {testError && <p className="pc-error" role="alert">{testError}</p>}
          {testResult && <div className="pc-test-results">
            <article className={llmTestStatus.tone}>
              <strong>大模型 · {llmTestStatus.label}</strong>
              <span>TTFT {testResult.llm.ttft_ms === null ? '—' : `${testResult.llm.ttft_ms} ms`}</span>
              {testResult.llm.preview && <p>{testResult.llm.preview}</p>}
              {testResult.llm.error && <p className="pc-error">{testResult.llm.error}</p>}
            </article>
            <article className={ttsTestStatus.tone}>
              <strong>火山语音 · {ttsTestStatus.label}</strong>
              <span>TTFB {testResult.tts.ttfb_ms === null ? '—' : `${testResult.tts.ttfb_ms} ms`}</span>
              <span>音频时长 {testResult.tts.duration_ms === null ? '—' : `${testResult.tts.duration_ms} ms`}</span>
              {testResult.tts.error && <p className="pc-error">{testResult.tts.error}</p>}
              {playbackStatus && <p className="pc-muted" role="status">{playbackStatus}</p>}
            </article>
          </div>}
        </section>
        {error && <p className="pc-error" role="alert">{error}</p>}
        <div className="pc-actions"><button type="submit" className="pc-primary" disabled={busy}>{busy ? '保存中…' : '保存设置'}</button>{saved && <span role="status">已保存。云服务连接参数将在下次开播时生效。</span>}</div>
      </form>
    </section>
  );
}
