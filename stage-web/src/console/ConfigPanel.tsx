import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '@/lib/api';
import type { Config, ConfigPatch } from '@/types/contract';

interface ConfigPanelProps {
  onSaved: () => void;
}

export function ConfigPanel({ onSaved }: ConfigPanelProps) {
  const [config, setConfig] = useState<Config | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let current = true;
    api.getConfig().then(({ config }) => {
      if (current) setConfig(config);
    }).catch((cause: unknown) => {
      if (current) setError(String(cause));
    });
    return () => { current = false; };
  }, [revision]);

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
            <label>音色<input name="voice_type" maxLength={120} defaultValue={tts.voice_type} /></label>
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
        {error && <p className="pc-error" role="alert">{error}</p>}
        <div className="pc-actions"><button type="submit" className="pc-primary" disabled={busy}>{busy ? '保存中…' : '保存设置'}</button>{saved && <span role="status">已保存。云服务连接参数将在下次开播时生效。</span>}</div>
      </form>
    </section>
  );
}
