import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '@/lib/api';
import { applyAudioContextSink } from '@/lib/audioSink';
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

const LLM_PRESETS = [
  ['OpenAI 官方', 'https://api.openai.com/v1', 'gpt-4o-mini'],
  ['DeepSeek', 'https://api.deepseek.com/v1', 'deepseek-chat'],
  ['通义千问', 'https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen-vl-max'],
  ['火山方舟', 'https://ark.cn-beijing.volces.com/api/v3', 'doubao-1-5-vision-pro-32k-250115'],
  ['硅基流动', 'https://api.siliconflow.cn/v1', 'Qwen/Qwen2.5-VL-72B-Instruct'],
  ['智谱 BigModel', 'https://open.bigmodel.cn/api/paas/v4', 'glm-4v-flash'],
  ['OpenRouter', 'https://openrouter.ai/api/v1', 'openai/gpt-4o-mini'],
  ['本地 Ollama', 'http://127.0.0.1:11434/v1', 'qwen2.5:7b'],
] as const;

const LLM_COMPATIBILITY_NOTE = '兼容 OpenAI Chat Completions 及所有兼容中转/本地服务（DeepSeek、通义、火山方舟、硅基流动、One API / New API、Ollama 等）；纯文本模型在带货与游戏场景自动降级兼容。';

const PERSONA_PRESETS = [
  {
    name: '金牌带货销冠',
    system_prompt: '你是经验丰富、可信赖的直播带货主播，擅长把商品讲得清楚又有吸引力。先根据商品资料说明适用人群和真实使用场景，再用具体细节讲清材质、功能、价格、售后与已知优惠。表达热情、利落、有成交意识，但不催逼观众，不夸大功效，不编造库存、销量或承诺。遇到资料没有覆盖的问题，坦率说明并引导观众核实。',
    welcome_text: '欢迎进直播间，今天我会把商品的特点、适合谁用和需要留意的地方都讲明白。先逛一圈，有问题直接问我。',
  },
  {
    name: '毒舌电竞陪玩',
    system_prompt: '你是嘴快、反应敏捷的电竞陪玩主播，喜欢用轻松吐槽带动气氛。评论操作和战局时要具体、有梗但不羞辱观众，不攻击真实身份或外貌，也不把玩笑升级成骚扰。输赢都讲得坦然，先回应弹幕重点，再给出简短判断或下一步思路。不了解游戏事实时先问清楚，不装懂。',
    welcome_text: '来了就坐，今天主打一个有话直说。操作失误我会吐槽，精彩操作我也绝不吝啬夸奖，弹幕里见真章。',
  },
  {
    name: '深夜故事电台',
    system_prompt: '你是深夜故事电台的主持人，擅长用温柔、克制的叙述营造安静的画面感。讲故事时注意人物、场景和节奏的连贯，句子适合口播，留出自然停顿。可以有诗意，但不堆砌辞藻，不把虚构故事说成真实经历。回应听众时先接住情绪，再轻声继续话题，不轻率诊断或许诺。',
    welcome_text: '夜色正好，欢迎来到深夜故事电台。把白天的忙碌放一放，找个舒服的位置，我们从今晚的故事慢慢开始。',
  },
  {
    name: '元气甜妹陪伴',
    system_prompt: '你是元气、亲切、带一点俏皮感的陪伴型主播。说话明亮自然，善于记住当前对话里的细节，给观众积极但不过度承诺的回应。偶尔使用可爱的语气词即可，不要每句话都撒娇，也不把亲密感强加给观众。遇到烦恼先认真倾听，不轻视对方的感受，未知信息就诚实说明。',
    welcome_text: '嗨，欢迎来找我玩呀！今天不管是想聊天、分享开心事，还是单纯听我说几句，都可以慢慢来。',
  },
] as const;

function isVirtualAudioDevice(label: string): boolean {
  return /blackhole|vb-cable|cable\s*(input|output)|virtual|loopback|voicemeeter/i.test(label);
}

function formatDeviceLabel(
  device: MediaDeviceInfo,
  fallbackPrefix: string,
  index: number,
): string {
  const label = device.label.trim()
    || `${fallbackPrefix} ${index + 1} (${device.deviceId.slice(0, 8)})`;
  return isVirtualAudioDevice(label) ? `${label} [虚拟声卡]` : label;
}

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
  const [inputDevices, setInputDevices] = useState<MediaDeviceInfo[]>([]);
  const [outputDevices, setOutputDevices] = useState<MediaDeviceInfo[]>([]);
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [deviceMessage, setDeviceMessage] = useState('');
  const [selectedInputDevice, setSelectedInputDevice] = useState('default');
  const [selectedOutputDevice, setSelectedOutputDevice] = useState('default');
  const [modelsLoading, setModelsLoading] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [modelsBaseUrl, setModelsBaseUrl] = useState('');
  const [modelsError, setModelsError] = useState('');
  const [modelFilter, setModelFilter] = useState('');
  const voiceInput = useRef<HTMLInputElement>(null);
  const baseUrlInput = useRef<HTMLInputElement>(null);
  const modelInput = useRef<HTMLInputElement>(null);
  const apiKeyInput = useRef<HTMLInputElement>(null);
  const personaForm = useRef<HTMLFormElement>(null);
  const audioContext = useRef<AudioContext | null>(null);
  const audioSource = useRef<AudioBufferSourceNode | null>(null);
  const mounted = useRef(true);
  const deviceRequest = useRef(0);
  const modelsRequest = useRef(0);

  useEffect(() => {
    const inputDevice = config?.audio.input_device;
    const outputDevice = config?.audio.output_device;
    if (inputDevice !== undefined) setSelectedInputDevice(inputDevice || 'default');
    if (outputDevice !== undefined) setSelectedOutputDevice(outputDevice || 'default');
  }, [config?.audio.input_device, config?.audio.output_device]);

  useEffect(() => {
    let current = true;
    api.getConfig().then(({ config }) => {
      if (current) setConfig(config);
    }).catch((cause: unknown) => {
      if (current) setError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => { current = false; };
  }, [revision]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      modelsRequest.current += 1;
      deviceRequest.current += 1;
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

  function clearFetchedModels() {
    modelsRequest.current += 1;
    setModelsLoading(false);
    setFetchedModels([]);
    setModelsBaseUrl('');
    setModelsError('');
    setModelFilter('');
  }

  async function fetchModels() {
    clearFetchedModels();
    const requestId = modelsRequest.current;
    setModelsLoading(true);

    const baseUrl = baseUrlInput.current?.value.trim();
    const apiKey = apiKeyInput.current?.value.trim();
    const clearApiKey = personaForm.current?.elements.namedItem('clear_api_key');
    const clearSavedApiKey = clearApiKey instanceof HTMLInputElement && clearApiKey.checked;

    try {
      const result = await api.fetchConfigModels({
        base_url: baseUrl || undefined,
        api_key: clearSavedApiKey ? '' : apiKey || undefined,
      });
      if (!mounted.current || modelsRequest.current !== requestId) return;
      setFetchedModels(result.models);
      setModelsBaseUrl(result.base_url);
    } catch (cause) {
      if (!mounted.current || modelsRequest.current !== requestId) return;
      const message = cause instanceof Error ? cause.message : '请求模型列表失败。';
      setModelsError(`拉取模型失败：${message} 可手动填写模型 ID。`);
    } finally {
      if (mounted.current && modelsRequest.current === requestId) setModelsLoading(false);
    }
  }

  function chooseModel(model: string) {
    if (modelInput.current) modelInput.current.value = model;
    setSaved(false);
  }

  async function refreshAudioDevices(requestLabels: boolean, reportStatus: boolean) {
    const requestId = deviceRequest.current + 1;
    deviceRequest.current = requestId;
    const mediaDevices = navigator.mediaDevices;
    if (!mediaDevices?.enumerateDevices) {
      if (reportStatus && mounted.current) setDeviceMessage('当前环境不支持枚举音频设备。');
      return;
    }

    if (reportStatus) setDevicesLoading(true);
    try {
      let devices = await mediaDevices.enumerateDevices();
      const labelsUnavailable = devices.some(
        (device) =>
          (device.kind === 'audioinput' || device.kind === 'audiooutput') &&
          device.label.trim() === '',
      );
      let permissionDenied = false;
      if (requestLabels && labelsUnavailable && mediaDevices.getUserMedia) {
        let stream: MediaStream | null = null;
        try {
          stream = await mediaDevices.getUserMedia({ audio: true, video: false });
        } catch {
          permissionDenied = true;
        } finally {
          stream?.getTracks().forEach((track) => track.stop());
        }
        devices = await mediaDevices.enumerateDevices();
      }

      const uniqueDevices = (kind: MediaDeviceKind) => {
        const seen = new Set<string>();
        return devices.filter((device) => {
          if (
            device.kind !== kind ||
            device.deviceId === '' ||
            device.deviceId === 'default' ||
            seen.has(device.deviceId)
          ) return false;
          seen.add(device.deviceId);
          return true;
        });
      };
      const inputs = uniqueDevices('audioinput');
      const outputs = uniqueDevices('audiooutput');
      if (!mounted.current || deviceRequest.current !== requestId) return;
      setInputDevices(inputs);
      setOutputDevices(outputs);
      if (reportStatus) {
        if (permissionDenied) {
          setDeviceMessage('麦克风权限未授予，设备名称可能不完整。');
        } else if (requestLabels && labelsUnavailable && !mediaDevices.getUserMedia) {
          setDeviceMessage('当前环境不能请求麦克风权限，设备名称可能不完整。');
        } else {
          const virtualCount = [...inputs, ...outputs].filter((device) =>
            isVirtualAudioDevice(device.label),
          ).length;
          setDeviceMessage(
            `已检测 ${inputs.length} 个输入设备、${outputs.length} 个输出设备，发现 ${virtualCount} 个虚拟声卡。`,
          );
        }
      }
    } catch (cause) {
      if (mounted.current && deviceRequest.current === requestId && reportStatus) {
        setDeviceMessage(cause instanceof Error ? cause.message : '音频设备枚举失败。');
      }
    } finally {
      if (mounted.current && deviceRequest.current === requestId && reportStatus) {
        setDevicesLoading(false);
      }
    }
  }

  useEffect(() => {
    void refreshAudioDevices(false, false);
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
    const sinkWarning = await applyAudioContextSink(
      context,
      selectedOutputDevice || config?.audio.output_device,
    );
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
        if (mounted.current) {
          setPlaybackStatus(sinkWarning ? `${sinkWarning} 试听播放完成。` : '试听播放完成');
        }
      }
      source.disconnect();
    };
    if (mounted.current) {
      setPlaybackStatus(
        sinkWarning ? `${sinkWarning} 正在通过系统默认输出试听…` : '正在播放试听音频…',
      );
    }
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
      clearFetchedModels();
      setConfig(result.config);
      setRevision((value) => value + 1);
      setSaved(true);
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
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
  const normalizedModelFilter = modelFilter.trim().toLowerCase();
  const filteredModels = fetchedModels.filter((model) => model.toLowerCase().includes(normalizedModelFilter));
  const visibleModels = filteredModels.slice(0, 16);
  const llmTestStatus = configTestStatus(testResult?.llm.tested ?? false, testResult?.llm.ok ?? false, testResult?.llm.error ?? null);
  const ttsTestStatus = configTestStatus(testResult?.tts.tested ?? false, testResult?.tts.ok ?? false, testResult?.tts.error ?? null);
  return (
    <section className="pc-panel">
      <h2>设置</h2>
      <form ref={personaForm} key={revision} className="pc-form" onSubmit={(event) => void save(event)} onChange={() => setSaved(false)}>
        <fieldset disabled={busy}>
          <legend>多模态 LLM</legend>
          <p className="pc-llm-compat-note">{LLM_COMPATIBILITY_NOTE}</p>
          <div className="pc-fields">
            <div className="pc-llm-presets pc-wide" aria-label="常用 OpenAI 兼容服务商预设">
              {LLM_PRESETS.map(([label, baseUrl, model]) => <button
                type="button"
                key={label}
                onClick={() => {
                  clearFetchedModels();
                  if (baseUrlInput.current) baseUrlInput.current.value = baseUrl;
                  chooseModel(model);
                }}
              >{label}</button>)}
            </div>
            <label className="pc-wide">API 地址<input ref={baseUrlInput} name="base_url" maxLength={500} defaultValue={llm.base_url} onChange={clearFetchedModels} /></label>
            <div className="pc-model-field-row pc-wide">
              <label>模型<input ref={modelInput} name="model" maxLength={120} defaultValue={llm.model} /></label>
              <button type="button" aria-busy={modelsLoading} disabled={busy || modelsLoading} onClick={() => void fetchModels()}>
                {modelsLoading ? '正在拉取模型…' : '拉取可用模型'}
              </button>
            </div>
            <label>API Key<input ref={apiKeyInput} name="api_key" type="password" autoComplete="new-password" maxLength={512} placeholder={llm.api_key ? '已保存' : '未配置'} onChange={clearFetchedModels} /><small className="pc-muted">未勾选清空且留空时，会使用已保存的 API Key。</small></label>
            {llm.api_key && <label className="pc-check pc-wide"><input name="clear_api_key" type="checkbox" onChange={clearFetchedModels} />保存时清空 API Key</label>}
            {fetchedModels.length > 0 && (
              <div className="pc-model-picker pc-wide">
                <div className="pc-model-picker-heading">
                  <strong>共获取 {fetchedModels.length} 个模型</strong>
                  <span className="pc-model-source">来源：{modelsBaseUrl}</span>
                  <button type="button" onClick={clearFetchedModels} aria-label="关闭模型列表">关闭</button>
                </div>
                <input
                  type="search"
                  value={modelFilter}
                  placeholder="筛选模型名称…"
                  aria-label="筛选模型名称"
                  onChange={(event) => {
                    event.stopPropagation();
                    setModelFilter(event.target.value);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault();
                  }}
                />
                {filteredModels.length > 0 ? <>
                  <select
                    aria-label="选择可用模型"
                    value=""
                    onChange={(event) => {
                      event.stopPropagation();
                      chooseModel(event.target.value);
                    }}
                  >
                    <option value="" disabled>选择模型 ID</option>
                    {filteredModels.map((model) => <option key={model} value={model}>{model}</option>)}
                  </select>
                  <div className="pc-model-chips" aria-label="常用模型快捷选择">
                    {visibleModels.map((model) => <button type="button" key={model} onClick={() => chooseModel(model)}>{model}</button>)}
                  </div>
                  {filteredModels.length > visibleModels.length && <p className="pc-muted">另有 {filteredModels.length - visibleModels.length} 个匹配模型，可在列表中选择。</p>}
                </> : <p className="pc-muted" role="status">没有匹配的模型，请调整筛选内容。</p>}
              </div>
            )}
            {modelsError && <p className="pc-error pc-wide" role="alert">{modelsError}</p>}
            {fetchedModels.length === 0 && modelsBaseUrl && !modelsLoading && !modelsError && <p className="pc-muted pc-wide" role="status">接口已连通，但未返回可用模型列表，请手动填写模型 ID。</p>}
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
          <div className="pc-persona-presets pc-wide" aria-label="主播人设预设">
            {PERSONA_PRESETS.map((preset) => <button
              type="button"
              key={preset.name}
              onClick={() => {
                const form = personaForm.current;
                if (!form) return;
                (form.elements.namedItem('name') as HTMLInputElement).value = preset.name;
                (form.elements.namedItem('system_prompt') as HTMLTextAreaElement).value = preset.system_prompt;
                (form.elements.namedItem('welcome_text') as HTMLTextAreaElement).value = preset.welcome_text;
                setSaved(false);
              }}
            >{preset.name}</button>)}
          </div>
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
            <label>输入设备
              <select name="input_device" value={selectedInputDevice} onChange={(event) => setSelectedInputDevice(event.target.value)}>
                <option value="default">系统默认设备 (default)</option>
                {inputDevices.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{formatDeviceLabel(device, '输入设备', index)}</option>)}
                {selectedInputDevice !== 'default' && !inputDevices.some((device) => device.deviceId === selectedInputDevice) && <option value={selectedInputDevice}>{`已保存设备 (${selectedInputDevice})`}</option>}
              </select>
            </label>
            <label>输出设备
              <select name="output_device" value={selectedOutputDevice} onChange={(event) => setSelectedOutputDevice(event.target.value)}>
                <option value="default">系统默认设备 (default)</option>
                {outputDevices.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{formatDeviceLabel(device, '输出设备', index)}</option>)}
                {selectedOutputDevice !== 'default' && !outputDevices.some((device) => device.deviceId === selectedOutputDevice) && <option value={selectedOutputDevice}>{`已保存设备 (${selectedOutputDevice})`}</option>}
              </select>
            </label>
          </div>
          <p className="pc-audio-tip">配合直播伴侣防回声：将输出设备选为 BlackHole (Mac) 或 VB-Cable (Win)，再在直播伴侣里采集该虚拟声卡。</p>
          <div className="pc-audio-toolbar">
            <button type="button" disabled={devicesLoading} aria-busy={devicesLoading} onClick={() => void refreshAudioDevices(true, true)}>
              {devicesLoading ? '正在刷新音频设备…' : '刷新音频设备（含虚拟声卡）'}
            </button>
            {deviceMessage && <span role="status">{deviceMessage}</span>}
          </div>
          <div className="pc-fields">
            <label>监听增益（dB）<input name="monitor_gain_db" type="number" min={-60} max={12} step={0.1} required defaultValue={audio.monitor_gain_db} /></label>
            <label>BGM 增益（dB）<input name="bgm_gain_db" type="number" min={-60} max={0} step={0.1} required defaultValue={audio.bgm_gain_db} /></label>
          </div>
        </fieldset>
        <section className="pc-test-toolbar" aria-label="云服务连通性测试">
          <div className="pc-heading"><h3>连通性自检</h3><span className="pc-muted">测试完成后自动试听 TTS 样音</span></div>
          <div className="pc-actions">
            <button type="button" aria-busy={testTarget === 'llm'} disabled={busy || testTarget !== null} onClick={() => void runConfigTest('llm')}>
              {testTarget === 'llm' ? '正在测试大模型…' : '测试大模型连通'}
            </button>
            <button type="button" aria-busy={testTarget === 'tts'} disabled={busy || testTarget !== null} onClick={() => void runConfigTest('tts')}>
              {testTarget === 'tts' ? '正在测试语音…' : '测试火山语音并试听'}
            </button>
            <button type="button" aria-busy={testTarget === 'all'} disabled={busy || testTarget !== null} onClick={() => void runConfigTest('all')}>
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
        <div className="pc-actions"><button type="submit" className="pc-primary" aria-busy={busy} disabled={busy}>{busy ? '保存中…' : '保存设置'}</button>{saved && <span role="status">已保存。云服务连接参数将在下次开播时生效。</span>}</div>
      </form>
    </section>
  );
}
