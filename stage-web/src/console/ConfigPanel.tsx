import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent, KeyboardEvent } from 'react';
import { api } from '@/lib/api';
import { applyAudioContextSink } from '@/lib/audioSink';
import { pcm16leBase64ToFloat32 } from '@/lib/base64';
import type {
  Config,
  ConfigPatch,
  ConfigTestData,
  ConfigTTSProbeData,
  TTSResourceProbeItem,
  TTSVoiceOption,
} from '@/types/contract';

export type ConfigTab = 'llm' | 'tts' | 'persona' | 'obs' | 'audio';
export interface ConfigPanelProps {
  onSaved: () => void;
  initialTab?: ConfigTab;
}

type TestTarget = 'llm' | 'tts';
type NumericConfigSection = 'llm' | 'tts' | 'obs' | 'audio';
type NumericConfigField =
  | 'temperature'
  | 'max_tokens'
  | 'timeout_sec'
  | 'speed_ratio'
  | 'loudness_ratio'
  | 'width'
  | 'height'
  | 'monitor_gain_db'
  | 'bgm_gain_db';
type VoicePreset = {
  label: string;
  voice_type: string;
  resource_id: string;
  family: '2.0' | '1.0' | 'general' | 'clone';
};
type ResourceVoice = TTSVoiceOption & { resource_id: string };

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

const PERSONA_PRESETS = [
  [
    '金牌带货销冠',
    '可信、利落地讲清商品资料、适用人群、真实场景与售后，不夸大功效，不编造库存或承诺。',
    '你是经验丰富、可信赖的直播带货主播，擅长把商品讲得清楚又有吸引力。先根据商品资料说明适用人群和真实使用场景，再用具体细节讲清材质、功能、价格、售后与已知优惠。表达热情、利落、有成交意识，但不催逼观众，不夸大功效，不编造库存、销量或承诺。',
    '欢迎进直播间，今天我会把商品的特点、适合谁用和需要留意的地方都讲明白。先逛一圈，有问题直接问我。',
  ],
  [
    '毒舌电竞陪玩',
    '嘴快但有分寸，具体吐槽战局，不羞辱观众，也不攻击真实身份。',
    '你是嘴快、反应敏捷的电竞陪玩主播，喜欢用轻松吐槽带动气氛。评论操作和战局时要具体、有梗但不羞辱观众，不攻击真实身份或外貌，也不把玩笑升级成骚扰。输赢都讲得坦然，先回应弹幕重点，再给出简短判断或下一步思路。不了解游戏事实时先问清楚，不装懂。',
    '来了就坐，今天主打一个有话直说。操作失误我会吐槽，精彩操作我也绝不吝啬夸奖，弹幕里见真章。',
  ],
  [
    '深夜故事电台',
    '温柔克制地讲故事，保持人物、场景和节奏连贯，给口播留出停顿。',
    '你是深夜故事电台的主持人，擅长用温柔、克制的叙述营造安静的画面感。讲故事时注意人物、场景和节奏的连贯，句子适合口播，留出自然停顿。可以有诗意，但不堆砌辞藻，不把虚构故事说成真实经历。',
    '夜色正好，欢迎来到深夜故事电台。把白天的忙碌放一放，找个舒服的位置，我们从今晚的故事慢慢开始。',
  ],
  [
    '元气甜妹陪伴',
    '明亮自然、亲切俏皮，认真倾听，不轻视感受，不把亲密感强加给观众。',
    '你是元气、亲切、带一点俏皮感的陪伴型主播。说话明亮自然，善于记住当前对话里的细节，给观众积极但不过度承诺的回应。偶尔使用可爱的语气词即可，不要每句话都撒娇，也不把亲密感强加给观众。',
    '嗨，欢迎来找我玩呀！今天不管是想聊天、分享开心事，还是单纯听我说几句，都可以慢慢来。',
  ],
] as const;

const VOICE_PRESETS: VoicePreset[] = [
  { label: 'Vivi 2.0', voice_type: 'zh_female_vv_uranus_bigtts', resource_id: 'seed-tts-2.0', family: '2.0' },
  { label: '知性灿灿 2.0', voice_type: 'zh_female_cancan_uranus_bigtts', resource_id: 'seed-tts-2.0', family: '2.0' },
  { label: '爽快思思 2.0', voice_type: 'zh_female_shuangkuaisisi_uranus_bigtts', resource_id: 'seed-tts-2.0', family: '2.0' },
  { label: '甜美小源 2.0', voice_type: 'zh_female_tianmeixiaoyuan_uranus_bigtts', resource_id: 'seed-tts-2.0', family: '2.0' },
  { label: '小何 2.0', voice_type: 'zh_female_xiaohe_uranus_bigtts', resource_id: 'seed-tts-2.0', family: '2.0' },
  { label: '云舟 2.0', voice_type: 'zh_male_m191_uranus_bigtts', resource_id: 'seed-tts-2.0', family: '2.0' },
  { label: '少年梓辛 2.0', voice_type: 'zh_male_shaonianzixin_uranus_bigtts', resource_id: 'seed-tts-2.0', family: '2.0' },
  { label: '爽快思思', voice_type: 'zh_female_shuangkuaisisi_moon_bigtts', resource_id: 'seed-tts-1.0', family: '1.0' },
  { label: '灿灿', voice_type: 'zh_female_cancan_mars_bigtts', resource_id: 'seed-tts-1.0', family: '1.0' },
  { label: '甜美小源', voice_type: 'zh_female_tianmeixiaoyuan_moon_bigtts', resource_id: 'seed-tts-1.0', family: '1.0' },
  { label: '深夜电台男声', voice_type: 'zh_male_yangguangqingnian_moon_bigtts', resource_id: 'seed-tts-1.0', family: '1.0' },
  { label: '少年梓辛', voice_type: 'zh_male_shaonianzixin_moon_bigtts', resource_id: 'seed-tts-1.0', family: '1.0' },
  { label: '通用大模型', voice_type: 'zh_female_shuangkuaisisi_moon_bigtts', resource_id: 'volc.service_type.10029', family: 'general' },
];

const TABS: Array<{ id: ConfigTab; label: string }> = [
  { id: 'llm', label: '大模型' },
  { id: 'tts', label: '语音合成' },
  { id: 'persona', label: '主播人设' },
  { id: 'obs', label: 'OBS 舞台' },
  { id: 'audio', label: '音频设备' },
];

function cloneConfig(config: Config): Config {
  return JSON.parse(JSON.stringify(config)) as Config;
}

function secretPresent(secret: string): boolean {
  return secret.trim() !== '';
}

function secretInputPresent(secret: string): boolean {
  return secret.trim() !== '' && !isMasked(secret.trim());
}

function sameConfig(a: Config, b: Config): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function normalizeBaseUrl(value: string): string {
  let normalized = value.trim().replace(/\/+$/, '');
  normalized = normalized.replace(/\/(?:models|chat\/completions)$/i, '').replace(/\/+$/, '');
  return normalized.toLowerCase();
}

function patchFromConfig(
  config: Config,
  apiKey: string,
  clearApiKey: boolean,
  accessToken: string,
  clearAccessToken: boolean,
): ConfigPatch {
  const patch: ConfigPatch = {
    llm: {
      base_url: config.llm.base_url,
      model: config.llm.model,
      temperature: config.llm.temperature,
      max_tokens: config.llm.max_tokens,
      timeout_sec: config.llm.timeout_sec,
      ...(clearApiKey
        ? { api_key: '' }
        : secretInputPresent(apiKey)
          ? { api_key: apiKey.trim() }
          : {}),
    },
    tts: {
      app_id: config.tts.app_id,
      resource_id: config.tts.resource_id,
      voice_type: config.tts.voice_type,
      cluster: config.tts.cluster,
      sample_rate: config.tts.sample_rate,
      speed_ratio: config.tts.speed_ratio,
      loudness_ratio: config.tts.loudness_ratio,
      ...(clearAccessToken
        ? { access_token: '' }
        : secretInputPresent(accessToken)
          ? { access_token: accessToken.trim() }
          : {}),
    },
    persona: { ...config.persona },
    compliance_filter_enabled: config.compliance_filter_enabled,
    obs: {
      transparent: config.obs.transparent,
      width: config.obs.width,
      height: config.obs.height,
      fps: config.obs.fps,
    },
    audio: { ...config.audio },
  };
  return patch;
}

function isMasked(value: string): boolean {
  return value.startsWith('****');
}

function diagnostic(error: string | null): string {
  return error ?? '上游未提供错误详情，请检查凭据、地址和网络。';
}

function configValidationMessage(config: Config): string {
  const { llm, tts, persona, obs, audio } = config;
  if (llm.base_url.length > 500 || llm.model.length > 120) return '大模型地址或模型 ID 超出允许长度。';
  if (
    llm.temperature < 0 || llm.temperature > 2 ||
    llm.max_tokens < 1 || llm.max_tokens > 8192 || !Number.isInteger(llm.max_tokens) ||
    llm.timeout_sec < 5 || llm.timeout_sec > 120 || !Number.isInteger(llm.timeout_sec)
  ) return '请检查大模型推理参数范围。';
  if (
    tts.app_id.length > 64 || tts.resource_id.length > 120 ||
    tts.voice_type.length > 120 || tts.cluster.length > 64 ||
    tts.speed_ratio < 0.5 || tts.speed_ratio > 2 ||
    tts.loudness_ratio < 0.5 || tts.loudness_ratio > 2
  ) return '请检查语音配置长度与参数范围。';
  if (
    !persona.name.trim() || persona.name.length > 40 ||
    !persona.system_prompt.trim() || persona.system_prompt.length > 8000 ||
    persona.welcome_text.length > 500
  ) return '主播名称与系统提示词不能为空，且人设内容不能超出允许长度。';
  if (
    obs.width < 640 || obs.width > 3840 || !Number.isInteger(obs.width) ||
    obs.height < 360 || obs.height > 2160 || !Number.isInteger(obs.height) ||
    (obs.fps !== 30 && obs.fps !== 60)
  ) return '请检查 OBS 分辨率与帧率范围。';
  if (
    !audio.input_device || audio.input_device.length > 200 ||
    !audio.output_device || audio.output_device.length > 200 ||
    audio.monitor_gain_db < -60 || audio.monitor_gain_db > 12 ||
    audio.bgm_gain_db < -60 || audio.bgm_gain_db > 0
  ) return '请检查音频设备和增益范围。';
  return '';
}

function familyForResource(resourceId: string): VoicePreset['family'] | null {
  const preset = VOICE_PRESETS.find((item) => item.resource_id === resourceId);
  return preset?.family ?? (resourceId === 'seed-icl-2.0' ? 'clone' : null);
}

function familyForVoice(voice: string): VoicePreset['family'] | null {
  const preset = VOICE_PRESETS.find((item) => item.voice_type === voice);
  if (preset) return preset.family;
  if (voice.includes('uranus')) return '2.0';
  if (voice.includes('moon') || voice.includes('mars')) return '1.0';
  return null;
}

function compatibleVoice(resourceId: string, voice: string): boolean {
  const resourceFamily = familyForResource(resourceId);
  const voiceFamily = familyForVoice(voice);
  if (resourceFamily === 'general' && voiceFamily === '1.0') return true;
  return resourceFamily === null || voiceFamily === null || resourceFamily === voiceFamily;
}

function firstVoiceForResource(resourceId: string): VoicePreset | undefined {
  return VOICE_PRESETS.find((item) => item.resource_id === resourceId);
}

function formatDeviceLabel(device: MediaDeviceInfo, prefix: string, index: number): string {
  const label = device.label.trim() || `${prefix} ${index + 1} (${device.deviceId.slice(0, 8)})`;
  return /blackhole|vb-cable|virtual|loopback|voicemeeter/i.test(label) ? `${label} [虚拟声卡]` : label;
}

function SecretField({
  label,
  saved,
  input,
  show,
  clear,
  onInput,
  onShow,
  onClear,
}: {
  label: string;
  saved: boolean;
  input: string;
  show: boolean;
  clear: boolean;
  onInput: (value: string) => void;
  onShow: () => void;
  onClear: () => void;
}) {
  return <div className="pc-secret-field">
    <div className="pc-secret-heading">
      <span>{label}</span>
      <span className={`pc-metric-badge ${clear ? 'is-warning' : saved ? 'is-ok' : ''}`}>
        {clear ? '保存后清空' : saved ? '已保存' : '未配置'}
      </span>
      {saved && (
        <button
          className="pc-secret-action"
          type="button"
          aria-label={clear ? `撤销清空${label}` : `清空${label}`}
          onClick={onClear}
        >
          {clear ? '撤销' : '清空'}
        </button>
      )}
    </div>
    <div className="pc-secret-input">
      <input
        className="pc-secret-value"
        type={show ? 'text' : 'password'}
        value={input}
        maxLength={512}
        autoComplete="new-password"
        placeholder={clear
          ? '保存后清空已保存密钥'
          : saved
            ? '留空以保留已保存密钥，输入新值即更新'
            : '输入密钥'}
        onChange={(event) => onInput(event.target.value)}
      />
      <button
        className="pc-eye-button"
        type="button"
        aria-label={show ? `隐藏${label}` : `显示${label}`}
        onClick={onShow}
      >
        <svg
          viewBox="0 0 20 20"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          aria-hidden="true"
        >
          <path d="M2 10s2.8-5 8-5 8 5 8 5-2.8 5-8 5-8-5-8-5Z" />
          <circle cx="10" cy="10" r="2.2" />
          {!show && <path d="m4 4 12 12" />}
        </svg>
      </button>
    </div>
  </div>;
}

export function ConfigPanel({ onSaved, initialTab = 'llm' }: ConfigPanelProps) {
  const [savedConfig, setSavedConfig] = useState<Config | null>(null);
  const [draft, setDraft] = useState<Config | null>(null);
  const [activeTab, setActiveTab] = useState<ConfigTab>(initialTab);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [accessTokenInput, setAccessTokenInput] = useState('');
  const [clearApiKey, setClearApiKey] = useState(false);
  const [clearAccessToken, setClearAccessToken] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [showAccessToken, setShowAccessToken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reloadVersion, setReloadVersion] = useState(0);
  const [error, setError] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const [ttsAdvanced, setTtsAdvanced] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [modelFilter, setModelFilter] = useState('');
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState('');
  const [modelsBaseUrl, setModelsBaseUrl] = useState('');
  const [baseUrlNotice, setBaseUrlNotice] = useState('');
  const [testTarget, setTestTarget] = useState<TestTarget | null>(null);
  const [testResult, setTestResult] = useState<ConfigTestData | null>(null);
  const [testError, setTestError] = useState('');
  const [testErrorTarget, setTestErrorTarget] = useState<TestTarget | null>(null);
  const [probe, setProbe] = useState<ConfigTTSProbeData | null>(null);
  const [probeBusy, setProbeBusy] = useState(false);
  const [probeError, setProbeError] = useState('');
  const [playbackStatus, setPlaybackStatus] = useState('');
  const [inputDevices, setInputDevices] = useState<MediaDeviceInfo[]>([]);
  const [outputDevices, setOutputDevices] = useState<MediaDeviceInfo[]>([]);
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [deviceMessage, setDeviceMessage] = useState('');
  const [inputDevice, setInputDevice] = useState('default');
  const [outputDevice, setOutputDevice] = useState('default');
  const mounted = useRef(true);
  const requestId = useRef(0);
  const modelRequestId = useRef(0);
  const probeRequestId = useRef(0);
  const audioContext = useRef<AudioContext | null>(null);
  const audioSource = useRef<AudioBufferSourceNode | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    let current = true;
    setLoading(true);
    api.getConfig().then(({ config }) => {
      if (!current) return;
      const next = cloneConfig(config);
      setSavedConfig(next);
      setDraft(cloneConfig(next));
      setInputDevice(next.audio.input_device);
      setOutputDevice(next.audio.output_device);
      setError('');
    }).catch((cause: unknown) => {
      if (current) setError(cause instanceof Error ? cause.message : String(cause));
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => {
      current = false;
    };
  }, [reloadVersion]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      requestId.current += 1;
      modelRequestId.current += 1;
      probeRequestId.current += 1;
      const source = audioSource.current;
      audioSource.current = null;
      if (source) {
        source.onended = null;
        try {
          source.stop();
        } catch {
          // The source has already stopped.
        }
        source.disconnect();
      }
      const context = audioContext.current;
      audioContext.current = null;
      if (context && context.state !== 'closed') {
        void context.close();
      }
    };
  }, []);

  const dirty = useMemo(() => {
    if (!savedConfig || !draft) return false;
    const hasSecretChanges =
      clearApiKey ||
      clearAccessToken ||
      secretInputPresent(apiKeyInput) ||
      secretInputPresent(accessTokenInput);
    return !sameConfig(savedConfig, draft) || hasSecretChanges;
  }, [savedConfig, draft, clearApiKey, clearAccessToken, apiKeyInput, accessTokenInput]);
  const matchingModels = useMemo(() => {
    const normalizedFilter = modelFilter.trim().toLowerCase();
    return models.filter((model) => model.toLowerCase().includes(normalizedFilter));
  }, [models, modelFilter]);
  const filteredModels = matchingModels.slice(0, 24);
  const currentResource = draft?.tts.resource_id ?? '';
  const voiceOptions = useMemo<ResourceVoice[]>(() => {
    const staticOptions = VOICE_PRESETS
      .filter((item) =>
        item.resource_id === currentResource ||
        (currentResource === 'volc.service_type.10029' && item.family === '1.0'),
      )
      .map((item) => ({ voice_type: item.voice_type, label: item.label, resource_id: currentResource }));
    const dynamic = [...(probe?.granted ?? [])]
      .filter((resource) => resource.resource_id === currentResource)
      .flatMap((resource) => resource.recommended_voices.map((voice) => ({ ...voice, resource_id: resource.resource_id })));
    const all = [...staticOptions, ...dynamic];
    return all.filter((item, index) => all.findIndex((candidate) => candidate.voice_type === item.voice_type) === index);
  }, [currentResource, probe]);

  function updateDraft<K extends keyof Config>(key: K, value: Config[K]) {
    setDraft((current) => current ? { ...current, [key]: value } : current);
    invalidateTests();
  }

  function invalidateTests() {
    requestId.current += 1;
    setTestTarget(null);
    setTestResult(null);
    setTestError('');
    setTestErrorTarget(null);
    setPlaybackStatus('');
    stopPlayback();
  }

  function invalidateProbe() {
    probeRequestId.current += 1;
    setProbe(null);
    setProbeError('');
    setProbeBusy(false);
  }

  function updateLLM<K extends keyof Config['llm']>(key: K, value: Config['llm'][K]) {
    setDraft((current) => current
      ? { ...current, llm: { ...current.llm, [key]: value } }
      : current);
    clearFetchedModels();
    invalidateTests();
  }

  function updateTTS<K extends keyof Config['tts']>(key: K, value: Config['tts'][K]) {
    setDraft((current) => {
      if (!current) return current;
      const next = { ...current.tts, [key]: value };
      if (
        key === 'resource_id' &&
        typeof value === 'string' &&
        !compatibleVoice(value, next.voice_type)
      ) {
        next.voice_type = firstVoiceForResource(value)?.voice_type ??
          (value === 'seed-icl-2.0' ? '' : next.voice_type);
      }
      if (key === 'voice_type' && typeof value === 'string') {
        const family = familyForVoice(value);
        const compatibleResource = family === '2.0'
          ? 'seed-tts-2.0'
          : family === '1.0'
            ? 'seed-tts-1.0'
            : null;
        if (compatibleResource && !compatibleVoice(next.resource_id, value)) {
          next.resource_id = compatibleResource;
        }
      }
      return { ...current, tts: next };
    });

    invalidateTests();
    invalidateProbe();
  }
  function updateNumber(section: 'llm', key: 'temperature' | 'max_tokens' | 'timeout_sec', event: ChangeEvent<HTMLInputElement>): void;
  function updateNumber(section: 'tts', key: 'speed_ratio' | 'loudness_ratio', event: ChangeEvent<HTMLInputElement>): void;
  function updateNumber(section: 'obs', key: 'width' | 'height', event: ChangeEvent<HTMLInputElement>): void;
  function updateNumber(section: 'audio', key: 'monitor_gain_db' | 'bgm_gain_db', event: ChangeEvent<HTMLInputElement>): void;
  function updateNumber(section: NumericConfigSection, key: NumericConfigField, event: ChangeEvent<HTMLInputElement>): void {
    if (event.target.value === '') return;
    const value = Number(event.target.value);
    if (!Number.isFinite(value)) return;
    setDraft((current) => {
      if (!current) return current;
      switch (section) {
        case 'llm':
          switch (key) {
            case 'temperature':
              return { ...current, llm: { ...current.llm, temperature: value } };
            case 'max_tokens':
              return { ...current, llm: { ...current.llm, max_tokens: value } };
            case 'timeout_sec':
              return { ...current, llm: { ...current.llm, timeout_sec: value } };
            default:
              return current;
          }
        case 'tts':
          switch (key) {
            case 'speed_ratio':
              return { ...current, tts: { ...current.tts, speed_ratio: value } };
            case 'loudness_ratio':
              return { ...current, tts: { ...current.tts, loudness_ratio: value } };
            default:
              return current;
          }
        case 'obs':
          switch (key) {
            case 'width':
              return { ...current, obs: { ...current.obs, width: value } };
            case 'height':
              return { ...current, obs: { ...current.obs, height: value } };
            default:
              return current;
          }
        case 'audio':
          switch (key) {
            case 'monitor_gain_db':
              return { ...current, audio: { ...current.audio, monitor_gain_db: value } };
            case 'bgm_gain_db':
              return { ...current, audio: { ...current.audio, bgm_gain_db: value } };
            default:
              return current;
          }
        default:
          return current;
      }
    });
    invalidateTests();
  }
  function clearFetchedModels() {
    modelRequestId.current += 1;
    setModels([]);
    setModelsBaseUrl('');
    setModelsError('');
    setModelFilter('');
    setModelsLoading(false);
  }

  async function fetchModels() {
    if (!draft) return;
    clearFetchedModels();
    const id = modelRequestId.current;
    setModelsLoading(true);
    try {
      const result = await api.fetchConfigModels({
        base_url: draft.llm.base_url.trim(),
        api_key: clearApiKey
          ? ''
          : secretInputPresent(apiKeyInput)
            ? apiKeyInput.trim()
            : undefined,
      });
      if (!mounted.current || id !== modelRequestId.current) return;
      setModels(result.models);
      setModelsBaseUrl(result.base_url);
      if (result.base_url !== draft.llm.base_url.trim()) {
        setDraft((current) => current ? { ...current, llm: { ...current.llm, base_url: result.base_url } } : current);

        let addedVersionPath = false;
        try {
          const before = new URL(draft.llm.base_url.trim());
          const after = new URL(result.base_url);
          addedVersionPath =
            before.origin === after.origin &&
            (before.pathname === '' || before.pathname === '/') &&
            after.pathname.replace(/\/$/, '') === '/v1';
        } catch {
          // The normalized URL remains usable without a hint.
        }
        setBaseUrlNotice(addedVersionPath ? `已自动补全 /v1 路径（${result.base_url}）` : '');
        invalidateTests();
      }
    } catch (cause) {
      if (mounted.current && id === modelRequestId.current) {
        const message = cause instanceof Error ? cause.message : '接口未返回可用模型。';
        setModelsError(`拉取模型失败：${message}`);
      }
    } finally {
      if (mounted.current && id === modelRequestId.current) setModelsLoading(false);
    }
  }

  function choosePreset(baseUrl: string, model: string) {
    if (!draft) return;
    setDraft({ ...draft, llm: { ...draft.llm, base_url: baseUrl, model } });
    clearFetchedModels();
    setBaseUrlNotice('');
    invalidateTests();
  }

  function chooseVoice(voice: VoicePreset | ResourceVoice) {
    if (!draft) return;
    updateTTS('voice_type', voice.voice_type);
    if (voice.resource_id !== draft.tts.resource_id) {
      updateTTS('resource_id', voice.resource_id);
    }
  }

  function switchResource(resourceId: string) {
    if (!draft) return;
    const currentVoice = compatibleVoice(resourceId, draft.tts.voice_type)
      ? draft.tts.voice_type
      : firstVoiceForResource(resourceId)?.voice_type ??
        (resourceId === 'seed-icl-2.0' ? '' : draft.tts.voice_type);
    setDraft({
      ...draft,
      tts: { ...draft.tts, resource_id: resourceId, voice_type: currentVoice },
    });
    invalidateTests();
    invalidateProbe();
  }

  async function probeTTS() {
    if (!draft) return;
    const id = probeRequestId.current + 1;
    probeRequestId.current = id;
    setProbeBusy(true);
    setProbe(null);
    setProbeError('');
    try {
      const result = await api.probeTtsConfig({
        app_id: draft.tts.app_id.trim() || null,
        access_token: clearAccessToken
          ? ''
          : secretInputPresent(accessTokenInput)
            ? accessTokenInput.trim()
            : undefined,
      });
      if (!mounted.current || id !== probeRequestId.current) return;
      setProbe(result);
      if (result.suggested_resource_id || result.suggested_voice_type) {
        setDraft((current) => {
          if (!current) return current;
          const resourceId = result.suggested_resource_id ?? current.tts.resource_id;
          const suggestedVoice = result.suggested_voice_type;
          const voiceType =
            suggestedVoice && compatibleVoice(resourceId, suggestedVoice)
              ? suggestedVoice
              : compatibleVoice(resourceId, current.tts.voice_type)
                ? current.tts.voice_type
                : firstVoiceForResource(resourceId)?.voice_type ??
                  (resourceId === 'seed-icl-2.0' ? '' : current.tts.voice_type);
          return {
            ...current,
            tts: { ...current.tts, resource_id: resourceId, voice_type: voiceType },
          };
        });

        invalidateTests();
      }
    } catch (cause) {
      if (mounted.current && id === probeRequestId.current) {
        setProbeError(cause instanceof Error ? cause.message : '音色版本识别失败。');
      }
    } finally {
      if (mounted.current && id === probeRequestId.current) setProbeBusy(false);
    }
  }
  function stopPlayback() {
    const source = audioSource.current;
    audioSource.current = null;
    if (!source) return;

    source.onended = null;
    try {
      source.stop();
    } catch {
      // The source has already stopped.
    }
    source.disconnect();
  }

  async function playSample(base64: string, sampleRate: number, testRequestId: number) {
    const samples = pcm16leBase64ToFloat32(base64);
    if (!samples.length) throw new Error('TTS 返回的试听音频为空。');
    if (typeof AudioContext === 'undefined') throw new Error('当前环境不支持 Web Audio，无法试听。');
    const context = audioContext.current && audioContext.current.state !== 'closed'
      ? audioContext.current
      : new AudioContext();
    audioContext.current = context;
    const warning = await applyAudioContextSink(
      context,
      outputDevice || draft?.audio.output_device,
    );
    if (context.state === 'suspended') await context.resume();
    if (!mounted.current || requestId.current !== testRequestId) return;
    stopPlayback();
    const buffer = context.createBuffer(1, samples.length, sampleRate || 24000);
    buffer.getChannelData(0).set(samples);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    audioSource.current = source;
    source.onended = () => {
      if (audioSource.current === source) audioSource.current = null;
      source.disconnect();
      if (mounted.current) {
        setPlaybackStatus(warning ? `${warning} 试听播放完成。` : '试听播放完成。');
      }
    };
    setPlaybackStatus(warning ? `${warning} 正在播放试听音频…` : '正在播放试听音频…');
    source.start();
  }

  function testPatch(): ConfigPatch | null {
    return draft
      ? patchFromConfig(draft, apiKeyInput, clearApiKey, accessTokenInput, clearAccessToken)
      : null;
  }

  async function runTest(target: TestTarget) {
    const patch = testPatch(); if (!patch) return;
    const id = requestId.current + 1;
    requestId.current = id;
    setTestTarget(target);
    setTestResult(null);
    setTestError('');
    setTestErrorTarget(null);
    setPlaybackStatus('');
    stopPlayback();
    try {
      if (target === 'tts' && typeof AudioContext !== 'undefined') {
        const context = audioContext.current && audioContext.current.state !== 'closed' ? audioContext.current : new AudioContext();
        audioContext.current = context;
        if (context.state === 'suspended') {
          await context.resume().catch((cause: unknown) => {
            if (mounted.current && requestId.current === id) {
              setPlaybackStatus(cause instanceof Error ? cause.message : '无法启动试听音频。');
            }
          });
        }
      }
      const result = await api.testConfig({
        target,
        sample_text: '你好，欢迎来到 PersonaCast。',
        ...(target === 'llm' ? { llm: patch.llm } : { tts: patch.tts }),
      });
      if (!mounted.current || id !== requestId.current) return;
      setTestResult(result);
      if (target === 'tts' && result.tts.sample_pcm_b64) {
        await playSample(result.tts.sample_pcm_b64, result.tts.sample_rate, id);
      }
    } catch (cause) {
      if (mounted.current && id === requestId.current) {
        setTestError(cause instanceof Error ? cause.message : '测试失败。');
        setTestErrorTarget(target);
      }
    } finally {
      if (mounted.current && id === requestId.current) setTestTarget(null);
    }
  }

  async function refreshDevices(requestLabels: boolean) {
    if (!navigator.mediaDevices?.enumerateDevices) {
      setDeviceMessage('当前环境不支持枚举音频设备。');
      return;
    }
    setDevicesLoading(true);
    try {
      let devices = await navigator.mediaDevices.enumerateDevices();
      const labelsUnavailable = devices.some((device) =>
        (device.kind === 'audioinput' || device.kind === 'audiooutput') && !device.label,
      );
      if (requestLabels && labelsUnavailable && navigator.mediaDevices.getUserMedia) {
        let stream: MediaStream | null = null;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        } catch {
          // The refreshed device list remains usable without microphone permission.
        } finally {
          stream?.getTracks().forEach((track) => track.stop());
        }
        devices = await navigator.mediaDevices.enumerateDevices();
      }
      if (!mounted.current) return;
      const unique = (kind: MediaDeviceKind) => {
        const ids = new Set<string>();
        return devices.filter((device) => {
          if (
            device.kind !== kind ||
            device.deviceId === 'default' ||
            device.deviceId === '' ||
            ids.has(device.deviceId)
          ) return false;
          ids.add(device.deviceId);
          return true;
        });
      };
      const inputs = unique('audioinput');
      const outputs = unique('audiooutput');
      setInputDevices(inputs);
      setOutputDevices(outputs);
      setDeviceMessage(`已检测 ${inputs.length} 个输入设备、${outputs.length} 个输出设备。`);
    } catch (cause) {
      if (mounted.current) {
        setDeviceMessage(cause instanceof Error ? cause.message : '音频设备枚举失败。');
      }
    } finally {
      if (mounted.current) setDevicesLoading(false);
    }
  }

  async function openDesktopFolder(folder: 'models' | 'logs') {
    if (!window.personacast) return;
    try {
      if (folder === 'models') await window.personacast.openModelsFolder();
      else await window.personacast.openLogsFolder();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  useEffect(() => { void refreshDevices(false); }, []);

  function restore() {
    if (!savedConfig) return;
    stopPlayback();
    requestId.current += 1;
    invalidateProbe();
    clearFetchedModels();
    const restored = cloneConfig(savedConfig);
    setDraft(restored);
    setInputDevice(restored.audio.input_device);
    setOutputDevice(restored.audio.output_device);
    setApiKeyInput('');
    setAccessTokenInput('');
    setClearApiKey(false);
    setClearAccessToken(false);
    setShowApiKey(false);
    setShowAccessToken(false);
    setAdvanced(false);
    setTtsAdvanced(false);
    setBaseUrlNotice('');
    setTestTarget(null);
    setTestResult(null);
    setTestError('');
    setTestErrorTarget(null);
    setPlaybackStatus('');
    setError('');
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || !savedConfig) return;
    const validationMessage = configValidationMessage(draft);
    if (validationMessage) {
      setError(validationMessage);
      return;
    }
    setBusy(true);
    setError('');
    invalidateTests();
    clearFetchedModels();
    invalidateProbe();
    try {
      const result = await api.updateConfig(
        patchFromConfig(draft, apiKeyInput, clearApiKey, accessTokenInput, clearAccessToken),
      );
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          const channel = new BroadcastChannel('personacast_config');
          channel.postMessage({ type: 'config_updated', ts: Date.now() });
          channel.close();
        }
      } catch {
        // BroadcastChannel is unavailable in this browsing context.
      }
      const next = cloneConfig(result.config);
      setSavedConfig(next);
      setDraft(cloneConfig(next));
      setApiKeyInput('');
      setAccessTokenInput('');
      setClearApiKey(false);
      setClearAccessToken(false);
      setShowApiKey(false);
      setShowAccessToken(false);
      setAdvanced(false);
      setTtsAdvanced(false);
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存设置失败。');
    } finally {
      setBusy(false);
    }
  }

  function tabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const index = TABS.findIndex((tab) => tab.id === activeTab);
    const next = event.key === 'ArrowRight'
      ? (index + 1) % TABS.length
      : event.key === 'ArrowLeft'
        ? (index - 1 + TABS.length) % TABS.length
        : -1;
    if (next < 0) return;

    event.preventDefault();
    setActiveTab(TABS[next].id);
    document.getElementById(`config-tab-${TABS[next].id}`)?.focus();
  }
  if (loading) {
    return (
      <section className="pc-settings pc-panel">
        <p className="pc-muted">正在读取设置…</p>
      </section>
    );
  }

  if (!draft || !savedConfig) {
    return (
      <section className="pc-settings pc-panel">
        <p className="pc-error" role="alert">
          {error || '设置读取失败。'}
        </p>
        <button
          type="button"
          disabled={loading}
          onClick={() => {
            setError('');
            setReloadVersion((value) => value + 1);
          }}
        >
          重新读取
        </button>
      </section>
    );
  }

  const { llm, tts, persona, obs, audio } = draft;
  const normalizedBase = normalizeBaseUrl(llm.base_url);
  return (
    <section className="pc-settings pc-panel">
      <form onSubmit={(event) => void save(event)}>
        <header className="pc-settings-toolbar">
          <div className="pc-settings-toolbar-main">
            <span className={`pc-save-status ${dirty ? 'is-dirty' : 'is-saved'}`} role="status">
              {dirty ? '有未保存修改' : '已保存'}
            </span>
            <nav className="pc-settings-tabs" role="tablist" aria-label="设置分类">
              {TABS.map((tab) => (
                <button
                  key={tab.id}
                  id={`config-tab-${tab.id}`}
                  role="tab"
                  type="button"
                  tabIndex={activeTab === tab.id ? 0 : -1}
                  aria-selected={activeTab === tab.id}
                  aria-controls={`config-panel-${tab.id}`}
                  onKeyDown={tabKeyDown}
                  onClick={() => setActiveTab(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </nav>
          </div>
          <div className="pc-settings-actions">
            {dirty && (
              <button type="button" disabled={busy} onClick={restore}>
                还原
              </button>
            )}
            <button
              className={dirty ? 'pc-primary' : 'pc-settings-save-clean'}
              type="submit"
              disabled={busy || !dirty}
              aria-busy={busy}
            >
              {busy ? '保存中…' : '保存设置'}
            </button>
          </div>
        </header>

        <fieldset className="pc-settings-editor" disabled={busy}>
          <div className="pc-settings-body">
            {activeTab === 'llm' && (
              <section
                id="config-panel-llm"
                role="tabpanel"
                aria-labelledby="config-tab-llm"
                className="pc-settings-card"
              >
                <div className="pc-settings-section-heading">
                  <div>
                    <h3>大模型 API</h3>
                    <p>兼容 OpenAI Chat Completions、火山方舟、DeepSeek、通义、OpenRouter 与本地 Ollama。</p>
                  </div>
                </div>
                <div className="pc-settings-pills" aria-label="常用服务商预设">
                  {LLM_PRESETS.map(([label, baseUrl, model]) => (
                    <button
                      type="button"
                      key={label}
                      className={normalizedBase === normalizeBaseUrl(baseUrl) ? 'is-active' : ''}
                      onClick={() => choosePreset(baseUrl, model)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="pc-fields">
                  <label>
                    API 地址
                    <input
                      value={llm.base_url}
                      maxLength={500}
                      placeholder="https://api.openai.com/v1（纯域名会自动补 /v1）"
                      onChange={(event) => {
                        setBaseUrlNotice('');
                        updateLLM('base_url', event.target.value);
                      }}
                    />
                    {baseUrlNotice && (
                      <small className="pc-settings-note" role="status">
                        {baseUrlNotice}
                      </small>
                    )}
                  </label>
                  <SecretField
                    label="API Key"
                    saved={secretPresent(savedConfig.llm.api_key)}
                    input={apiKeyInput}
                    show={showApiKey}
                    clear={clearApiKey}
                    onInput={(value) => {
                      setApiKeyInput(value);
                      setClearApiKey(false);
                      clearFetchedModels();
                      invalidateTests();
                    }}
                    onShow={() => setShowApiKey((value) => !value)}
                    onClear={() => {
                      setClearApiKey((value) => !value);
                      clearFetchedModels();
                      invalidateTests();
                    }}
                  />
                  <label>
                    模型
                    <input
                      value={llm.model}
                      maxLength={120}
                      onChange={(event) => updateLLM('model', event.target.value)}
                    />
                  </label>
                  <div className="pc-model-inline">
                    <button
                      type="button"
                      disabled={modelsLoading}
                      aria-busy={modelsLoading}
                      onClick={() => void fetchModels()}
                    >
                      {modelsLoading ? '正在拉取模型…' : '自动拉取模型'}
                    </button>
                  </div>
                </div>
                {modelsError && <p className="pc-error" role="alert">{modelsError}</p>}
                {models.length > 0 && (
                  <div className="pc-model-picker">
                    <div className="pc-model-picker-heading">
                      <strong>共获取 {models.length} 个模型</strong>
                      <span className="pc-model-source">来源：{modelsBaseUrl}</span>
                    </div>
                    <input
                      type="search"
                      value={modelFilter}
                      placeholder="搜索模型名称…"
                      aria-label="搜索模型名称"
                      onChange={(event) => setModelFilter(event.target.value)}
                    />
                    <select
                      aria-label="选择可用模型"
                      value={matchingModels.includes(llm.model) ? llm.model : ''}
                      onChange={(event) => updateLLM('model', event.target.value)}
                    >
                      <option value="">选择模型 ID</option>
                      {matchingModels.map((model) => (
                        <option key={model} value={model}>{model}</option>
                      ))}
                    </select>
                    <div className="pc-model-chips">
                      {filteredModels.map((model) => (
                        <button
                          type="button"
                          key={model}
                          className={llm.model === model ? 'is-active' : ''}
                          onClick={() => updateLLM('model', model)}
                        >
                          {model}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <details
                  className="pc-advanced-drawer"
                  open={advanced}
                  onToggle={(event) => setAdvanced(event.currentTarget.open)}
                >
                  <summary>高级推理参数（温度 / Token / 超时）</summary>
                  <div className="pc-advanced-content pc-fields pc-fields-3">
                    <label>
                      温度
                      <input
                        type="number"
                        min={0}
                        max={2}
                        step={0.1}
                        value={llm.temperature}
                        onChange={(event) => updateNumber('llm', 'temperature', event)}
                      />
                    </label>
                    <label>
                      Token 上限
                      <input
                        type="number"
                        min={1}
                        max={8192}
                        step={1}
                        value={llm.max_tokens}
                        onChange={(event) => updateNumber('llm', 'max_tokens', event)}
                      />
                    </label>
                    <label>
                      超时（秒）
                      <input
                        type="number"
                        min={5}
                        max={120}
                        step={1}
                        value={llm.timeout_sec}
                        onChange={(event) => updateNumber('llm', 'timeout_sec', event)}
                      />
                    </label>
                  </div>
                </details>
                <TestResult
                  target="llm"
                  testResult={testResult}
                  testError={testErrorTarget === 'llm' ? testError : ''}
                  playbackStatus=""
                  testing={testTarget === 'llm'}
                  disabled={testTarget !== null}
                  onTest={() => void runTest('llm')}
                />
              </section>
            )}

            {activeTab === 'tts' && (
              <section
                id="config-panel-tts"
                role="tabpanel"
                aria-labelledby="config-tab-tts"
                className="pc-settings-card"
              >
                <div className="pc-settings-section-heading">
                  <div>
                    <h3>语音合成 TTS</h3>
                    <p>配置火山语音凭据、版本、音色与试听。</p>
                  </div>
                </div>
                <div className="pc-fields">
                  <label>
                    App ID
                    <input
                      value={tts.app_id}
                      maxLength={64}
                      onChange={(event) => updateTTS('app_id', event.target.value)}
                    />
                  </label>
                  <SecretField
                    label="Access Token"
                    saved={secretPresent(savedConfig.tts.access_token)}
                    input={accessTokenInput}
                    show={showAccessToken}
                    clear={clearAccessToken}
                    onInput={(value) => {
                      setAccessTokenInput(value);
                      setClearAccessToken(false);
                      invalidateTests();
                      invalidateProbe();
                    }}
                    onShow={() => setShowAccessToken((value) => !value)}
                    onClear={() => {
                      setClearAccessToken((value) => !value);
                      invalidateTests();
                      invalidateProbe();
                    }}
                  />
                </div>
                <div className="pc-tts-toolbar">
                  <div className="pc-segmented-switch" role="group" aria-label="TTS 版本">
                    {[
                      ['豆包大模型 2.0', 'seed-tts-2.0'],
                      ['豆包大模型 1.0', 'seed-tts-1.0'],
                      ['通用大模型', 'volc.service_type.10029'],
                      ['声音复刻 2.0', 'seed-icl-2.0'],
                    ].map(([label, resource]) => (
                      <button
                        key={resource}
                        type="button"
                        className={tts.resource_id === resource ? 'is-active' : ''}
                        onClick={() => switchResource(resource)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <button
                    className="pc-primary"
                    type="button"
                    disabled={probeBusy}
                    aria-busy={probeBusy}
                    onClick={() => void probeTTS()}
                  >
                    {probeBusy ? '正在识别开通版本…' : '一键自动识别已开通版本与音色'}
                  </button>
                </div>
                {probeError && <p className="pc-error" role="alert">{probeError}</p>}
                {probe && (
                  <div className="pc-probe-results">
                    {[...(probe.granted ?? []), ...(probe.denied ?? [])].map((resource) => (
                      <ProbeResource
                        key={resource.resource_id}
                        resource={resource}
                        onSelect={() => switchResource(resource.resource_id)}
                        onSelectVoice={(voice) => {
                          switchResource(resource.resource_id);
                          updateTTS('voice_type', voice.voice_type);
                        }}
                      />
                    ))}
                  </div>
                )}
                <label>
                  当前音色 ID
                  <input
                    value={tts.voice_type}
                    maxLength={120}
                    onChange={(event) => updateTTS('voice_type', event.target.value)}
                  />
                </label>
                <div className="pc-voice-grid">
                  {voiceOptions.map((voice) => (
                    <button
                      type="button"
                      key={`${voice.resource_id}-${voice.voice_type}`}
                      className={voice.voice_type === tts.voice_type ? 'is-active' : ''}
                      onClick={() => chooseVoice(voice)}
                    >
                      <strong>{voice.label}</strong>
                      <small title={voice.voice_type}>{voice.voice_type}</small>
                    </button>
                  ))}
                  {voiceOptions.length === 0 && (
                    <p className="pc-muted pc-voice-empty">
                      当前版本暂无探测音色，可直接填写自定义音色 ID。
                    </p>
                  )}
                </div>
                {tts.resource_id === 'seed-icl-2.0' && (
                  <p className="pc-settings-note">
                    声音复刻 2.0 使用当前账号的克隆音色 ID，可直接编辑并保存。
                  </p>
                )}
                <details
                  className="pc-advanced-drawer"
                  open={ttsAdvanced}
                  onToggle={(event) => setTtsAdvanced(event.currentTarget.open)}
                >
                  <summary>高级语音参数（Resource ID / Cluster / 语速 / 音量）</summary>
                  <div className="pc-advanced-content pc-fields">
                    <label>
                      Resource ID
                      <input
                        value={tts.resource_id}
                        maxLength={120}
                        onChange={(event) => updateTTS('resource_id', event.target.value)}
                      />
                    </label>
                    <label>
                      集群
                      <input
                        value={tts.cluster}
                        maxLength={64}
                        onChange={(event) => updateTTS('cluster', event.target.value)}
                      />
                    </label>
                    <div className="pc-slider-field">
                      <span>语速</span>
                      <div className="pc-slider-control">
                        <input
                          type="range"
                          aria-label="语速滑块"
                          min={0.5}
                          max={2}
                          step={0.01}
                          value={tts.speed_ratio}
                          onChange={(event) => updateTTS('speed_ratio', Number(event.target.value))}
                        />
                        <input
                          type="number"
                          aria-label="语速数值"
                          min={0.5}
                          max={2}
                          step={0.01}
                          value={tts.speed_ratio}
                          onChange={(event) => updateNumber('tts', 'speed_ratio', event)}
                        />
                      </div>
                    </div>
                    <div className="pc-slider-field">
                      <span>音量</span>
                      <div className="pc-slider-control">
                        <input
                          type="range"
                          aria-label="音量滑块"
                          min={0.5}
                          max={2}
                          step={0.01}
                          value={tts.loudness_ratio}
                          onChange={(event) => updateTTS('loudness_ratio', Number(event.target.value))}
                        />
                        <input
                          type="number"
                          aria-label="音量数值"
                          min={0.5}
                          max={2}
                          step={0.01}
                          value={tts.loudness_ratio}
                          onChange={(event) => updateNumber('tts', 'loudness_ratio', event)}
                        />
                      </div>
                    </div>
                  </div>
                </details>
                <TestResult
                  target="tts"
                  testResult={testResult}
                  testError={testErrorTarget === 'tts' ? testError : ''}
                  playbackStatus={playbackStatus}
                  testing={testTarget === 'tts'}
                  disabled={testTarget !== null}
                  onTest={() => void runTest('tts')}
                />
              </section>
            )}

            {activeTab === 'persona' && (
              <section
                id="config-panel-persona"
                role="tabpanel"
                aria-labelledby="config-tab-persona"
                className="pc-settings-card"
              >
                <div className="pc-settings-section-heading">
                  <div>
                    <h3>主播人设</h3>
                    <p>编辑主播提示词、欢迎词与内容合规选项。</p>
                  </div>
                </div>
                <div className="pc-persona-grid">
                  {PERSONA_PRESETS.map(([name, description, systemPrompt, welcome]) => {
                    const activePreset =
                      persona.name === name &&
                      persona.system_prompt === systemPrompt &&
                      persona.welcome_text === welcome;
                    return (
                      <button
                        type="button"
                        key={name}
                        className={activePreset ? 'pc-persona-card is-active' : 'pc-persona-card'}
                        onClick={() => updateDraft('persona', {
                          ...persona,
                          name,
                          system_prompt: systemPrompt,
                          welcome_text: welcome,
                        })}
                      >
                        <strong>{name}</strong>
                        <span>{description}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="pc-fields">
                  <label>
                    主播名称
                    <input
                      value={persona.name}
                      maxLength={40}
                      onChange={(event) => updateDraft('persona', {
                        ...persona,
                        name: event.target.value,
                      })}
                    />
                  </label>
                  <div className="pc-settings-inline">
                    <span>合规过滤</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={draft.compliance_filter_enabled}
                      className={draft.compliance_filter_enabled ? 'is-active' : ''}
                      onClick={() => updateDraft(
                        'compliance_filter_enabled',
                        !draft.compliance_filter_enabled,
                      )}
                    >
                      {draft.compliance_filter_enabled ? '已开启' : '已关闭'}
                    </button>
                  </div>
                  <label className="pc-wide">
                    欢迎词
                    <textarea
                      rows={3}
                      maxLength={500}
                      value={persona.welcome_text}
                      onChange={(event) => updateDraft('persona', {
                        ...persona,
                        welcome_text: event.target.value,
                      })}
                    />
                  </label>
                  <label className="pc-wide">
                    系统提示词
                    <textarea
                      rows={8}
                      maxLength={8000}
                      value={persona.system_prompt}
                      onChange={(event) => updateDraft('persona', {
                        ...persona,
                        system_prompt: event.target.value,
                      })}
                    />
                  </label>
                </div>
              </section>
            )}

            {activeTab === 'audio' && (
              <section
                id="config-panel-audio"
                role="tabpanel"
                aria-labelledby="config-tab-audio"
                className="pc-settings-card"
              >
                <div className="pc-settings-section-heading">
                  <div>
                    <h3>音频设备</h3>
                    <p>选择输入、输出设备并调整监听与背景音乐增益。</p>
                  </div>
                </div>
                <div className="pc-fields">
                  <label>
                    输入设备
                    <select
                      value={inputDevice}
                      onChange={(event) => {
                        setInputDevice(event.target.value);
                        updateDraft('audio', {
                          ...audio,
                          input_device: event.target.value,
                        });
                      }}
                    >
                      <option value="default">系统默认设备</option>
                      {inputDevice !== 'default' && !inputDevices.some(
                        (device) => device.deviceId === inputDevice,
                      ) && (
                        <option value={inputDevice}>已保存设备（当前不可用）</option>
                      )}
                      {inputDevices.map((device, index) => (
                        <option key={device.deviceId} value={device.deviceId}>
                          {formatDeviceLabel(device, '输入设备', index)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    输出设备
                    <select
                      value={outputDevice}
                      onChange={(event) => {
                        setOutputDevice(event.target.value);
                        updateDraft('audio', {
                          ...audio,
                          output_device: event.target.value,
                        });
                      }}
                    >
                      <option value="default">系统默认设备</option>
                      {outputDevice !== 'default' && !outputDevices.some(
                        (device) => device.deviceId === outputDevice,
                      ) && (
                        <option value={outputDevice}>已保存设备（当前不可用）</option>
                      )}
                      {outputDevices.map((device, index) => (
                        <option key={device.deviceId} value={device.deviceId}>
                          {formatDeviceLabel(device, '输出设备', index)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="pc-actions">
                  <button
                    type="button"
                    disabled={devicesLoading}
                    onClick={() => void refreshDevices(true)}
                  >
                    {devicesLoading ? '正在刷新…' : '刷新音频设备'}
                  </button>
                  {window.personacast && <>
                    <button type="button" onClick={() => void openDesktopFolder('models')}>打开模型目录</button>
                    <button type="button" onClick={() => void openDesktopFolder('logs')}>打开日志目录</button>
                  </>}
                  {deviceMessage && <span role="status">{deviceMessage}</span>}
                </div>
                <p className="pc-settings-note">
                  配合直播伴侣防回声，可选 BlackHole（Mac）或 VB-Cable（Win）作为输出设备。
                </p>
                <div className="pc-fields">
                  <div className="pc-slider-field">
                    <span>监听增益（dB）</span>
                    <div className="pc-slider-control">
                      <input
                        type="range"
                        aria-label="监听增益滑块"
                        min={-60}
                        max={12}
                        step={0.1}
                        value={audio.monitor_gain_db}
                        onChange={(event) => updateNumber('audio', 'monitor_gain_db', event)}
                      />
                      <input
                        type="number"
                        aria-label="监听增益数值"
                        min={-60}
                        max={12}
                        step={0.1}
                        value={audio.monitor_gain_db}
                        onChange={(event) => updateNumber('audio', 'monitor_gain_db', event)}
                      />
                    </div>
                  </div>
                  <div className="pc-slider-field">
                    <span>BGM 增益（dB）</span>
                    <div className="pc-slider-control">
                      <input
                        type="range"
                        aria-label="BGM 增益滑块"
                        min={-60}
                        max={0}
                        step={0.1}
                        value={audio.bgm_gain_db}
                        onChange={(event) => updateNumber('audio', 'bgm_gain_db', event)}
                      />
                      <input
                        type="number"
                        aria-label="BGM 增益数值"
                        min={-60}
                        max={0}
                        step={0.1}
                        value={audio.bgm_gain_db}
                        onChange={(event) => updateNumber('audio', 'bgm_gain_db', event)}
                      />
                    </div>
                  </div>
                </div>
              </section>
            )}

            {activeTab === 'obs' && (
              <section
                id="config-panel-obs"
                role="tabpanel"
                aria-labelledby="config-tab-obs"
                className="pc-settings-card"
              >
                <div className="pc-settings-section-heading">
                  <div>
                    <h3>OBS 舞台</h3>
                    <p>设置浏览器源画布比例、帧率与透明背景。</p>
                  </div>
                </div>
                <div className="pc-segmented-switch">
                  <button
                    type="button"
                    className={obs.width === 1080 && obs.height === 1920 ? 'is-active' : ''}
                    onClick={() => updateDraft('obs', {
                      ...obs,
                      width: 1080,
                      height: 1920,
                    })}
                  >
                    1080×1920 竖屏电商
                  </button>
                  <button
                    type="button"
                    className={obs.width === 1920 && obs.height === 1080 ? 'is-active' : ''}
                    onClick={() => updateDraft('obs', {
                      ...obs,
                      width: 1920,
                      height: 1080,
                    })}
                  >
                    1920×1080 横屏直播
                  </button>
                </div>
                <div className="pc-fields">
                  <label>
                    宽度
                    <input
                      type="number"
                      min={640}
                      max={3840}
                      value={obs.width}
                      onChange={(event) => updateNumber('obs', 'width', event)}
                    />
                  </label>
                  <label>
                    高度
                    <input
                      type="number"
                      min={360}
                      max={2160}
                      value={obs.height}
                      onChange={(event) => updateNumber('obs', 'height', event)}
                    />
                  </label>
                  <label>
                    FPS
                    <select
                      value={obs.fps}
                      onChange={(event) => updateDraft('obs', {
                        ...obs,
                        fps: Number(event.target.value) === 30 ? 30 : 60,
                      })}
                    >
                      <option value={60}>60</option>
                      <option value={30}>30</option>
                    </select>
                  </label>
                  <div className="pc-settings-inline">
                    <span>透明舞台</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={obs.transparent}
                      className={obs.transparent ? 'is-active' : ''}
                      onClick={() => updateDraft('obs', {
                        ...obs,
                        transparent: !obs.transparent,
                      })}
                    >
                      {obs.transparent ? '已开启' : '已关闭'}
                    </button>
                  </div>
                </div>
              </section>
            )}
          </div>
          {error && <p className="pc-error" role="alert">{error}</p>}
        </fieldset>
      </form>
    </section>
  );
}

function TestResult({
  target,
  testResult,
  testError,
  playbackStatus,
  testing,
  disabled,
  onTest,
}: {
  target: TestTarget;
  testResult: ConfigTestData | null;
  testError: string;
  playbackStatus: string;
  testing: boolean;
  disabled: boolean;
  onTest: () => void;
}) {
  const result = target === 'llm' ? testResult?.llm : testResult?.tts;
  const tested = result?.tested ?? false;
  const ok = result?.ok ?? false;
  const llmResult = target === 'llm' ? testResult?.llm : null;
  const ttsResult = target === 'tts' ? testResult?.tts : null;
  const label = target === 'llm' ? '大模型连通性' : '语音试听';
  const status = ok ? '连通' : tested || testError ? '失败' : '未测试';
  const statusClass = ok ? 'is-ok' : tested || testError ? 'is-error' : '';

  return (
    <section
      className="pc-settings-result"
      aria-label={`${target === 'llm' ? '大模型' : '语音'}连通性测试`}
    >
      <div className="pc-settings-result-content">
        <div className="pc-settings-result-heading">
          <strong>{label}</strong>
          <span className={`pc-metric-badge ${statusClass}`}>{status}</span>
        </div>
        {llmResult && (
          <div className="pc-settings-result-details">
            <span>TTFT {llmResult.ttft_ms ?? '—'} ms</span>
            {llmResult.preview && <span>{llmResult.preview}</span>}
          </div>
        )}
        {ttsResult && (
          <div className="pc-settings-result-details">
            <span>TTFB {ttsResult.ttfb_ms ?? '—'} ms</span>
            <span>音频时长 {ttsResult.duration_ms ?? '—'} ms</span>
          </div>
        )}
        {result?.error && <p className="pc-error">{diagnostic(result.error)}</p>}
        {testError && (
          <p className="pc-error" role="alert">{diagnostic(testError)}</p>
        )}
        {playbackStatus && (
          <p className="pc-muted" role="status">{playbackStatus}</p>
        )}
      </div>
      <button
        className="pc-primary"
        type="button"
        disabled={disabled}
        aria-busy={testing}
        onClick={onTest}
      >
        {testing
          ? target === 'llm' ? '正在测试大模型…' : '正在测试语音…'
          : target === 'llm' ? '测试大模型连通' : '测试语音并试听'}
      </button>
    </section>
  );
}

function ProbeResource({ resource, onSelect, onSelectVoice }: {
  resource: TTSResourceProbeItem;
  onSelect: () => void;
  onSelectVoice: (voice: TTSVoiceOption) => void;
}) {
  const resourceStatus = resource.granted
    ? '已开通'
    : `未开通 · ${resource.reason ?? '当前账号无此版本权限'}`;

  return (
    <article className={resource.granted ? 'is-ok' : 'is-denied'}>
      <strong>{resource.label || resource.resource_id}</strong>
      <span>{resourceStatus}</span>
      {resource.granted && (
        <button type="button" onClick={onSelect}>使用此版本</button>
      )}
      {resource.granted && (resource.recommended_voices ?? []).map((voice) => (
        <button
          type="button"
          key={voice.voice_type}
          onClick={() => onSelectVoice(voice)}
        >
          {voice.label}
        </button>
      ))}
    </article>
  );
}
