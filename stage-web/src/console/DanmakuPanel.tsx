import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api, stageUrl } from '@/lib/api';
import { DANMAKU_PLATFORMS } from '@/types/contract';
import type {
  DanmakuAdapterMode,
  DanmakuBridgeScriptData,
  DanmakuEvent,
  DanmakuEventType,
  DanmakuQuickRule,
  DanmakuPlatform,
  DanmakuPlatformsData,
  DanmakuPriority,
  DanmakuStatsData,
  LiveModeratorConfig,
  ManualHandoffItem,
  TalentClip,
  DanmakuWebhookEventInput,
  PlatformComplianceLevel,
  PlatformMetadata,
  PlatformLayout,
  ViewerProfile,
} from '@/types/contract';

interface DanmakuPanelProps {
  events: DanmakuEvent[];
  sessionActive: boolean;
  onChanged: (text?: string) => void;
}

type EventFilter = 'ALL' | DanmakuPriority | 'DROPPED';

const FALLBACK_PLATFORMS: PlatformMetadata[] = [
  {
    platform: 'taobao', display_name: '淘宝直播', category: 'ecommerce', recommended_layout: 'portrait', resolution: '1080x1920',
    stream_method: '竖屏 9:16，建议通过官方中控台桥接或 Webhook 接入互动事件。',
    compliance_level: 'friendly', compliance_note: '平台已开放数字人/AI 主播开播能力，建议按规范开启 AI 主播标识并避免夸大宣传。',
    ai_badge_recommended: true, supports_native_ws: false, supports_bridge_ws: true, supports_browser_bridge: true,
    console_url: 'https://liveplatform.taobao.com/', webhook_url: 'http://127.0.0.1:8765/api/danmaku/webhook/taobao',
    connected: false, connection_state: null, room_id: null, adapter: null, bridge_ws_url: null, reconnect_count: 0, last_error: null,
  },
  {
    platform: 'douyin', display_name: '抖音电商', category: 'ecommerce', recommended_layout: 'portrait', resolution: '1080x1920',
    stream_method: '竖屏 9:16，商品卡与评论区保留安全空间。',
    compliance_level: 'strict', compliance_note: '虚拟主播需遵循平台标识和直播规范，具体要求以官方规则为准。',
    ai_badge_recommended: true, supports_native_ws: false, supports_bridge_ws: true, supports_browser_bridge: true,
    console_url: 'https://buyin.jinritemai.com/dashboard/live/control', webhook_url: 'http://127.0.0.1:8765/api/danmaku/webhook/douyin',
    connected: false, connection_state: null, room_id: null, adapter: null, bridge_ws_url: null, reconnect_count: 0, last_error: null,
  },
  {
    platform: 'kuaishou', display_name: '快手电商', category: 'ecommerce', recommended_layout: 'portrait', resolution: '1080x1920',
    stream_method: '竖屏 9:16，主播主体居中，底部留出评论和购物入口区域。',
    compliance_level: 'moderate', compliance_note: '按平台要求披露数字人身份并保持互动内容真实、清晰。',
    ai_badge_recommended: true, supports_native_ws: false, supports_bridge_ws: true, supports_browser_bridge: true,
    console_url: 'https://zs.kwaixiaodian.com/', webhook_url: 'http://127.0.0.1:8765/api/danmaku/webhook/kuaishou',
    connected: false, connection_state: null, room_id: null, adapter: null, bridge_ws_url: null, reconnect_count: 0, last_error: null,
  },
  {
    platform: 'wechat_channels', display_name: '微信视频号', category: 'ecommerce', recommended_layout: 'portrait', resolution: '1080x1920',
    stream_method: '竖屏 9:16；开播前核实账号资质、数字人标识和直播内容要求。',
    compliance_level: 'restricted',
    compliance_note: '视频号对非真人直播和 AI 虚拟主播审核较严格，须核对当前官方规范。',
    ai_badge_recommended: true, supports_native_ws: false, supports_bridge_ws: true, supports_browser_bridge: true,
    console_url: 'https://channels.weixin.qq.com/platform/live/home', webhook_url: 'http://127.0.0.1:8765/api/danmaku/webhook/wechat_channels',
    connected: false, connection_state: null, room_id: null, adapter: null, bridge_ws_url: null, reconnect_count: 0, last_error: null,
  },
  {
    platform: 'jd', display_name: '京东直播', category: 'ecommerce', recommended_layout: 'portrait', resolution: '1080x1920',
    stream_method: '竖屏 9:16，开播前确认直播间商品和优惠信息一致。',
    compliance_level: 'friendly', compliance_note: '对合规品牌数字人带货友好，建议按京东规则清晰标注 AI 虚拟主播并严格核对商品价格库存。',
    ai_badge_recommended: true, supports_native_ws: false, supports_bridge_ws: true, supports_browser_bridge: true,
    console_url: 'https://jlive.jd.com/', webhook_url: 'http://127.0.0.1:8765/api/danmaku/webhook/jd',
    connected: false, connection_state: null, room_id: null, adapter: null, bridge_ws_url: null, reconnect_count: 0, last_error: null,
  },
  {
    platform: 'xiaohongshu', display_name: '小红书直播', category: 'ecommerce', recommended_layout: 'portrait', resolution: '1080x1920',
    stream_method: '竖屏 9:16，画面和商品介绍应符合社区直播规范。',
    compliance_level: 'moderate', compliance_note: '注重真实种草与社区互动，建议保持自然口播、实时弹幕答疑并明确展示 AI 标识。',
    ai_badge_recommended: true, supports_native_ws: false, supports_bridge_ws: true, supports_browser_bridge: true,
    console_url: 'https://ark.xiaohongshu.com/', webhook_url: 'http://127.0.0.1:8765/api/danmaku/webhook/xiaohongshu',
    connected: false, connection_state: null, room_id: null, adapter: null, bridge_ws_url: null, reconnect_count: 0, last_error: null,
  },
  {
    platform: 'pinduoduo', display_name: '拼多多多多直播', category: 'ecommerce', recommended_layout: 'portrait', resolution: '1080x1920',
    stream_method: '竖屏 9:16，保持商品卡和主播主体清晰可见。',
    compliance_level: 'moderate', compliance_note: '确保商品价格、库存、促销条件与平台实际信息一致。',
    ai_badge_recommended: true, supports_native_ws: false, supports_bridge_ws: true, supports_browser_bridge: true,
    console_url: 'https://live.pinduoduo.com/', webhook_url: 'http://127.0.0.1:8765/api/danmaku/webhook/pinduoduo',
    connected: false, connection_state: null, room_id: null, adapter: null, bridge_ws_url: null, reconnect_count: 0, last_error: null,
  },
  {
    platform: 'bilibili', display_name: '哔哩哔哩', category: 'live', recommended_layout: 'landscape', resolution: '1920x1080',
    stream_method: '横屏 16:9。通过账号安全允许的官方方式获取直播互动。',
    compliance_level: 'friendly', compliance_note: '原生支持虚拟主播与 VRM/Live2D 直播生态，可直接填写房间号连接 B 站原生弹幕服务器。',
    ai_badge_recommended: false, supports_native_ws: true, supports_bridge_ws: true, supports_browser_bridge: false,
    console_url: 'https://link.bilibili.com/p/center/index#/my-room/start-live', webhook_url: 'http://127.0.0.1:8765/api/danmaku/webhook/bilibili',
    connected: false, connection_state: null, room_id: null, adapter: null, bridge_ws_url: null, reconnect_count: 0, last_error: null,
  },
  {
    platform: 'mock', display_name: 'Mock', category: 'debug', recommended_layout: 'landscape', resolution: '1920x1080',
    stream_method: '仅用于本地联调，不用于真实直播推流。',
    compliance_level: 'friendly', compliance_note: '仅用于本地调试，不代表任何真实平台规则。',
    ai_badge_recommended: false, supports_native_ws: false, supports_bridge_ws: true, supports_browser_bridge: false,
    console_url: '', webhook_url: 'http://127.0.0.1:8765/api/danmaku/webhook/mock',
    connected: false, connection_state: null, room_id: null, adapter: null, bridge_ws_url: null, reconnect_count: 0, last_error: null,
  },
];

const PLATFORM_NAMES: Record<DanmakuPlatform, string> = {
  taobao: '淘宝', douyin: '抖音', kuaishou: '快手', wechat_channels: '视频号',
  jd: '京东', xiaohongshu: '小红书', pinduoduo: '拼多多', bilibili: 'B站', mock: 'Mock',
};
const PLATFORM_LABELS = new Map<string, string>(
  DANMAKU_PLATFORMS.map((platform): [string, string] => [platform, PLATFORM_NAMES[platform]]),
);

const EVENT_NAMES: Record<DanmakuEventType, string> = {
  chat: '弹幕', gift: '礼物', superchat: 'SC', join: '进房', order: '下单', like: '点赞',
};

const COMPLIANCE_NAMES: Record<PlatformComplianceLevel, string> = {
  friendly: '较友好', moderate: '中等', strict: '严格', restricted: '高风控预警',
};

const ADAPTER_NAMES: Record<DanmakuAdapterMode, string> = {
  native_ws: '原生直连', bridge_ws: '采集器WS', external_webhook: 'Webhook待命', mock: 'Mock 模拟',
};

function defaultRoom(platform: DanmakuPlatform): string {
  return platform === 'mock' ? 'mock' : '';
}

function makeSampleEvents(platform: DanmakuPlatform, roomId: string): DanmakuWebhookEventInput[] {
  const room = roomId || undefined;
  return [
    { user: '星河来信', text: '主播，这款商品有什么特点？', event_type: 'chat', priority: 'P1', room_id: room },
    {
      user: '青柠气泡',
      text: '送出一份小心心',
      event_type: 'gift',
      priority: 'P0',
      gift_name: '小心心',
      gift_value: 1,
      room_id: room,
    },
    {
      user: '晚风',
      text: '刚刚下单了',
      event_type: 'order',
      priority: 'P0',
      product_name: `${PLATFORM_NAMES[platform]}精选商品`,
      room_id: room,
    },
  ];
}

function adapterName(adapter: string | null): string {
  if (adapter === 'native_ws' || adapter === 'bridge_ws' || adapter === 'external_webhook' || adapter === 'mock') {
    return ADAPTER_NAMES[adapter];
  }
  return '接入中';
}

function connectionStatus(item: PlatformMetadata): string {
  if (!item.connected) return '未连接';
  if (item.connection_state === 'webhook_ready' || item.adapter === 'external_webhook') return 'Webhook待命';
  if (item.connection_state === 'reconnecting') return '重连中';
  if (item.connection_state === 'connecting') return '连接中';
  return '在线';
}

function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString();
}

function formatHandoffTime(timestamp: number): string {
  const date = new Date(timestamp);
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((value) => String(value).padStart(2, '0'))
    .join(':');
}

const DEFAULT_LIVE_MODERATOR: LiveModeratorConfig = {
  welcome_enabled: false,
  welcome_cooldown_sec: 20,
  welcome_templates: [
    '欢迎{user}来到直播间，想看哪款直接扣在公屏上哦！',
    '哈喽{user}，欢迎新来的朋友，点个关注不迷路！',
  ],
  gift_thanks_enabled: true,
  gift_min_value: 0,
  gift_templates: [
    '超级感谢{user}送出的{gift}，祝老板发大财！',
    '谢谢{user}的{gift}支持，爱你哟！',
  ],
  blocked_keywords: [],
  blocked_users: [],
};

function splitList(value: string): string[] {
  return [...new Set(value.split(/[,，\n]/).map((item) => item.trim()).filter(Boolean))];
}

function parseHandoffKeywords(value: string): string[] {
  return [...new Set(value
    .split(/[\s,，]+/)
    .map((keyword) => keyword.trim())
    .filter(Boolean))];
}

export function DanmakuPanel({ events, sessionActive, onChanged }: DanmakuPanelProps) {
  const [platformData, setPlatformData] = useState<DanmakuPlatformsData | null>(null);
  const [platformError, setPlatformError] = useState('');
  const [platformBusy, setPlatformBusy] = useState(false);
  const [selectedPlatform, setSelectedPlatform] = useState<DanmakuPlatform>('taobao');
  const [room, setRoom] = useState(defaultRoom('taobao'));
  const [cookie, setCookie] = useState('');
  const [bridgeWsUrl, setBridgeWsUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [viewers, setViewers] = useState<ViewerProfile[]>([]);
  const [viewerTotal, setViewerTotal] = useState(0);
  const [viewerBusy, setViewerBusy] = useState(false);
  const [viewerError, setViewerError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [webhookResult, setWebhookResult] = useState<{ accepted: number; dropped: number } | null>(null);
  const [scriptCache, setScriptCache] = useState<Partial<Record<DanmakuPlatform, DanmakuBridgeScriptData>>>({});
  const [scriptBusy, setScriptBusy] = useState(false);
  const [eventFilter, setEventFilter] = useState<EventFilter>('ALL');
  const [eventSearch, setEventSearch] = useState('');
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [stats, setStats] = useState<DanmakuStatsData | null>(null);
  const [statsError, setStatsError] = useState('');
  const [handoffs, setHandoffs] = useState<ManualHandoffItem[]>([]);
  const [handoffBusy, setHandoffBusy] = useState(false);
  const [handoffAction, setHandoffAction] = useState<{ id: string; kind: 'faq' | 'dismiss' } | null>(null);
  const [handoffError, setHandoffError] = useState('');
  const [handoffNotice, setHandoffNotice] = useState('');
  const [faqHandoffId, setFaqHandoffId] = useState<string | null>(null);
  const [faqTitle, setFaqTitle] = useState('');
  const [faqKeywords, setFaqKeywords] = useState('');
  const [faqContent, setFaqContent] = useState('');
  const [rules, setRules] = useState<DanmakuQuickRule[]>([]);
  const [talents, setTalents] = useState<TalentClip[]>([]);
  const [ruleKeywords, setRuleKeywords] = useState('');
  const [ruleReply, setRuleReply] = useState('');
  const [ruleTalentId, setRuleTalentId] = useState('');
  const [ruleBusy, setRuleBusy] = useState(false);
  const [aiBudget, setAiBudget] = useState<number>(0);
  const [budgetBusy, setBudgetBusy] = useState(false);
  const [moderator, setModerator] = useState<LiveModeratorConfig>(DEFAULT_LIVE_MODERATOR);
  const [moderatorBusy, setModeratorBusy] = useState(false);
  const [moderatorError, setModeratorError] = useState('');
  const [moderatorFeedback, setModeratorFeedback] = useState('');
  const handoffMountedRef = useRef(true);
  const handoffBusyRef = useRef(false);
  const handoffMutatingRef = useRef(false);
  const handoffRequestRef = useRef(0);

  const platforms = platformData?.platforms ?? FALLBACK_PLATFORMS;
  const activeConnections = platforms.filter((item) => item.connected);
  const selectedMeta =
    platforms.find((item) => item.platform === selectedPlatform) ??
    FALLBACK_PLATFORMS.find((item) => item.platform === selectedPlatform) ??
    FALLBACK_PLATFORMS[0];
  const activeConnection = activeConnections.find((item) => item.platform === selectedPlatform) ?? null;
  const selectedLayout: PlatformLayout = selectedMeta.recommended_layout;

  const refreshPlatforms = useCallback(async () => {
    setPlatformBusy(true);
    try {
      const result = await api.getDanmakuPlatforms();
      const hasPlatformMatrix = Array.isArray(result.platforms) &&
        DANMAKU_PLATFORMS.every((platform) => result.platforms.some((metadata) => metadata.platform === platform));
      if (!hasPlatformMatrix || typeof result.active_count !== 'number') {
        throw new Error('平台接口响应与当前前端契约不一致。');
      }
      setPlatformData(result);
      setPlatformError('');
    } catch (cause) {
      setPlatformData(null);
      setPlatformError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPlatformBusy(false);
    }
  }, []);

  const refreshViewers = useCallback(async () => {
    setViewerBusy(true);
    setViewerError('');
    try {
      const result = await api.getViewers();
      setViewers(result.viewers);
      setViewerTotal(result.total);
    } catch (cause) {
      setViewerError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setViewerBusy(false);
    }
  }, []);

  useEffect(() => {
    void refreshPlatforms();
    void refreshViewers();
    let active = true;
    void api.getConfig().then(({ config }) => {
      if (!active) return;
      setRules(config.danmaku_rules ?? []);
      setAiBudget(config.danmaku_ai_budget ?? 0);
      setModerator(config.live_moderator);
    }).catch((cause: unknown) => {
      if (active) setStatsError(cause instanceof Error ? cause.message : String(cause));
    });
    void api.listTalents().then(({ talents: items }) => {
      if (active) setTalents(items);
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => {
      active = false;
    };
  }, [refreshPlatforms, refreshViewers]);

  useEffect(() => {
    handoffMountedRef.current = true;
    return () => {
      handoffMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const refreshStats = async (quiet = false) => {
      try {
        const { stats: data } = await api.getDanmakuStats();
        if (active) {
          setStats(data);
          setStatsError('');
        }
      } catch (cause) {
        if (active && !quiet) setStatsError(cause instanceof Error ? cause.message : String(cause));
      }
    };
    const refreshHandoffsQuietly = async () => {
      if (handoffBusyRef.current || handoffMutatingRef.current) return;
      const requestId = handoffRequestRef.current + 1;
      handoffRequestRef.current = requestId;
      try {
        const { items } = await api.listHandoffs();
        if (active && handoffMountedRef.current && requestId === handoffRequestRef.current) {
          setHandoffs(items);
        }
      } catch {
        // 后台轮询失败保持静默，避免打断正在进行的直播弹幕监控。
      }
    };
    void refreshStats();
    void refreshHandoffsQuietly();
    const interval = window.setInterval(() => {
      void refreshStats(true);
      void refreshHandoffsQuietly();
    }, 3000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  async function refreshHandoffQueue() {
    if (handoffBusyRef.current || handoffMutatingRef.current) return;
    setHandoffBusy(true);
    handoffBusyRef.current = true;
    setHandoffError('');
    setHandoffNotice('');
    const requestId = handoffRequestRef.current + 1;
    handoffRequestRef.current = requestId;
    try {
      const { items } = await api.listHandoffs();
      if (!handoffMountedRef.current || requestId !== handoffRequestRef.current) return;
      setHandoffs(items);
    } catch (cause) {
      if (handoffMountedRef.current && requestId === handoffRequestRef.current) {
        setHandoffError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      handoffBusyRef.current = false;
      if (handoffMountedRef.current) setHandoffBusy(false);
    }
  }

  function closeFaqForm() {
    setFaqHandoffId(null);
    setFaqTitle('');
    setFaqKeywords('');
    setFaqContent('');
  }

  function toggleFaqForm(item: ManualHandoffItem) {
    setHandoffError('');
    setHandoffNotice('');
    if (faqHandoffId === item.id) {
      closeFaqForm();
      return;
    }
    const question = item.text.trim();
    setFaqHandoffId(item.id);
    setFaqTitle(question.slice(0, 48));
    setFaqKeywords(question.slice(0, 32));
    setFaqContent('');
  }

  async function saveHandoffAsFaq(item: ManualHandoffItem) {
    if (handoffMutatingRef.current || handoffBusyRef.current) return;
    const title = faqTitle.trim();
    const content = faqContent.trim();
    if (!title) {
      setHandoffNotice('');
      setHandoffError('请填写 FAQ 标题。');
      return;
    }
    if (!content) {
      setHandoffNotice('');
      setHandoffError('请填写 FAQ 回答内容后再保存。');
      return;
    }

    setHandoffError('');
    setHandoffNotice('');
    setHandoffAction({ id: item.id, kind: 'faq' });
    handoffMutatingRef.current = true;
    handoffRequestRef.current += 1;
    try {
      const { entry } = await api.createKnowledge({
        title,
        category: 'general',
        keywords: parseHandoffKeywords(faqKeywords),
        content,
        enabled: true,
      });
      try {
        await api.dismissHandoff(item.id);
      } catch (cause) {
        if (handoffMountedRef.current) {
          closeFaqForm();
          setHandoffError(`FAQ「${entry.title}」已保存，但标记已处理失败：${cause instanceof Error ? cause.message : String(cause)}。请点击「已处理」重试。`);
        }
        return;
      }
      if (!handoffMountedRef.current) return;
      setHandoffs((current) => current.filter((handoff) => handoff.id !== item.id));
      closeFaqForm();
      setHandoffNotice(`已将「${item.user}」的提问保存为知识库 FAQ 并标记已处理。`);
    } catch (cause) {
      if (handoffMountedRef.current) {
        setHandoffError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      handoffMutatingRef.current = false;
      if (handoffMountedRef.current) setHandoffAction(null);
    }
  }

  async function markHandoffHandled(item: ManualHandoffItem) {
    if (handoffMutatingRef.current || handoffBusyRef.current) return;
    setHandoffError('');
    setHandoffNotice('');
    setHandoffAction({ id: item.id, kind: 'dismiss' });
    handoffMutatingRef.current = true;
    handoffRequestRef.current += 1;
    try {
      await api.dismissHandoff(item.id);
      if (!handoffMountedRef.current) return;
      setHandoffs((current) => current.filter((handoff) => handoff.id !== item.id));
      if (faqHandoffId === item.id) closeFaqForm();
      setHandoffNotice(`已将「${item.user}」的提问标记为已处理。`);
    } catch (cause) {
      if (handoffMountedRef.current) {
        setHandoffError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      handoffMutatingRef.current = false;
      if (handoffMountedRef.current) setHandoffAction(null);
    }
  }

  async function saveRules(nextRules: DanmakuQuickRule[]): Promise<boolean> {
    setRuleBusy(true);
    try {
      const { config } = await api.updateConfig({ danmaku_rules: nextRules });
      setRules(config.danmaku_rules);
      onChanged('本机弹幕规则已更新');
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      return false;
    } finally {
      setRuleBusy(false);
    }
  }

  async function saveAiBudget(value: number) {
    const previousBudget = aiBudget;
    setBudgetBusy(true);
    setAiBudget(value);
    try {
      const { config } = await api.updateConfig({ danmaku_ai_budget: value });
      setAiBudget(config.danmaku_ai_budget);
    } catch (cause) {
      setAiBudget(previousBudget);
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBudgetBusy(false);
    }
  }

  async function saveModerator() {
    setModeratorBusy(true);
    setModeratorError('');
    setModeratorFeedback('');
    try {
      const { config } = await api.updateConfig({ live_moderator: moderator });
      setModerator(config.live_moderator);
      setModeratorFeedback('场控设置已保存。');
    } catch (cause) {
      setModeratorError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setModeratorBusy(false);
    }
  }

  async function addRule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const keywords = ruleKeywords.split(',').map((keyword) => keyword.trim()).filter(Boolean);
    if (keywords.length === 0 || !ruleReply.trim()) {
      setError('请填写至少一个关键词和自动回复。');
      return;
    }
    if (keywords.some((keyword) => keyword.length > 32)) {
      setError('每个关键词最多 32 个字符。');
      return;
    }
    setError('');
    const saved = await saveRules([...rules, {
      id: crypto.randomUUID(),
      enabled: true,
      keywords,
      reply_text: ruleReply.trim(),
      talent_id: ruleTalentId || null,
    }]);
    if (saved) {
      setRuleKeywords('');
      setRuleReply('');
      setRuleTalentId('');
    }
  }

  useEffect(() => {
    setRoom(activeConnection?.room_id ?? defaultRoom(selectedPlatform));
    setBridgeWsUrl(activeConnection?.bridge_ws_url ?? '');
  }, [activeConnection, selectedPlatform]);

  function selectPlatform(platform: DanmakuPlatform) {
    setSelectedPlatform(platform);
    setCookie('');
    setFeedback('');
    setWebhookResult(null);
  }

  async function removeViewer(user: string) {
    setViewerBusy(true);
    setViewerError('');
    try {
      await api.deleteViewer(user);
      await refreshViewers();
    } catch (cause) {
      setViewerError(cause instanceof Error ? cause.message : String(cause));
      setViewerBusy(false);
    }
  }

  async function connectOrDisconnect() {
    if (!activeConnection && !room.trim()) {
      setError('请先填写直播间标识。');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (activeConnection) {
        await api.disconnectDanmaku({
          platform: selectedPlatform,
          ...(activeConnection.room_id ? { room_id: activeConnection.room_id } : {}),
        });
        setFeedback(`${PLATFORM_NAMES[selectedPlatform]} 已断开。`);
      } else {
        await api.connectDanmaku({
          platform: selectedPlatform,
          room_id: room.trim(),
          ...(selectedPlatform === 'bilibili' && cookie ? { cookie } : {}),
          ...(selectedMeta.supports_bridge_ws && bridgeWsUrl.trim() ? { bridge_ws_url: bridgeWsUrl.trim() } : {}),
        });
        setCookie('');
        setFeedback(`${PLATFORM_NAMES[selectedPlatform]} 接入已激活。`);
      }
      await refreshPlatforms();
      onChanged('平台接入状态已更新');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  async function disconnectConnection(connection: PlatformMetadata) {
    setBusy(true);
    setError('');
    try {
      await api.disconnectDanmaku({
        platform: connection.platform,
        ...(connection.room_id ? { room_id: connection.room_id } : {}),
      });
      await refreshPlatforms();
      onChanged(`${PLATFORM_NAMES[connection.platform]} 已断开`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  async function copyText(text: string, success: string) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('当前环境不支持剪贴板访问。');
      await navigator.clipboard.writeText(text);
      setFeedback(success);
    } catch (cause) {
      setFeedback(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function copyPlatformStage() {
    const url = stageUrl({
      transparent: true,
      layout: selectedMeta.recommended_layout,
      aiBadge: selectedMeta.ai_badge_recommended || selectedMeta.recommended_layout === 'portrait' ? true : undefined,
    });
    await copyText(url, '该平台 OBS 地址已复制。');
  }

  async function openConsole() {
    if (!selectedMeta.console_url.startsWith('https://')) return;
    try {
      if (window.personacast?.openExternal) await window.personacast.openExternal(selectedMeta.console_url);
      else window.open(selectedMeta.console_url, '_blank', 'noopener,noreferrer');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function loadBridgeScript(): Promise<DanmakuBridgeScriptData> {
    const cached = scriptCache[selectedPlatform];
    if (cached) return cached;
    setScriptBusy(true);
    try {
      const result = await api.getDanmakuBridgeScript(selectedPlatform);
      setScriptCache((current) => ({ ...current, [selectedPlatform]: result }));
      return result;
    } finally {
      setScriptBusy(false);
    }
  }

  async function copyBridgeScript() {
    setError('');
    try {
      const script = await loadBridgeScript();
      await copyText(script.script, '平台桥接脚本已复制。');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function downloadBridgeScript() {
    setError('');
    try {
      const script = await loadBridgeScript();
      const filename = script.filename || `personacast-${selectedPlatform}-bridge.user.js`;
      const url = URL.createObjectURL(new Blob([script.script], { type: 'text/javascript;charset=utf-8' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
      setFeedback('桥接脚本下载已开始。');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function showBridgeScript() {
    setError('');
    try {
      await loadBridgeScript();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function testWebhook() {
    setBusy(true);
    setError('');
    setWebhookResult(null);
    try {
      const result = await api.sendDanmakuWebhook(selectedPlatform, makeSampleEvents(selectedPlatform, room.trim()));
      setWebhookResult({ accepted: result.accepted, dropped: result.dropped });
      onChanged('模拟互动事件已发送');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  async function inject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const eventType = String(values.get('event_type')) as DanmakuEventType;
    const text = String(values.get('text') ?? '').trim();
    const productName = String(values.get('product_name') ?? '').trim();
    setBusy(true);
    setError('');
    try {
      await api.injectDanmaku({
        user: String(values.get('user') ?? '').trim(),
        text,
        event_type: eventType,
        priority: String(values.get('priority')) as DanmakuPriority,
        gift_name: eventType === 'gift' ? '礼物' : null,
        gift_value: eventType === 'gift' ? 1 : null,
        product_name: productName || null,
      });
      form.reset();
      onChanged('互动事件已注入');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  async function replyToEvent(event: DanmakuEvent) {
    setReplyingId(event.id);
    setError('');
    try {
      await api.chatSession({ user: event.user, text: event.text, interrupt: true });
      onChanged('已发起主播回复');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setReplyingId(null);
    }
  }

  const matchingEvents = useMemo(() => [...events]
    .sort((left, right) => right.created_at_ms - left.created_at_ms)
    .filter((event) => {
      if (eventFilter === 'DROPPED' && !event.dropped) return false;
      if (eventFilter !== 'ALL' && eventFilter !== 'DROPPED' && event.priority !== eventFilter) return false;
      const query = eventSearch.trim().toLocaleLowerCase();
      const searchableText = `${event.user} ${PLATFORM_NAMES[event.platform]} ${event.text} ${event.product_name ?? ''}`;
      return query === '' || searchableText.toLocaleLowerCase().includes(query);
    })
    .slice(0, 60), [eventFilter, eventSearch, events]);

  const eventFilterCounts: Record<EventFilter, number> = {
    ALL: events.length,
    P0: events.filter((event) => event.priority === 'P0').length,
    P1: events.filter((event) => event.priority === 'P1').length,
    P2: events.filter((event) => event.priority === 'P2').length,
    DROPPED: events.filter((event) => event.dropped).length,
  };

  return (
    <section className="pc-panel pc-platform-workbench pc-danmaku-panel" aria-label="弹幕接入、自动化与人工处理">
      <section className="pc-danmaku-overview" aria-labelledby="pc-danmaku-overview-title">
        <div className="pc-heading pc-danmaku-panel-heading">
          <div><h2 id="pc-danmaku-overview-title">弹幕概览</h2><p className="pc-muted">统一查看互动规模、自动回复与各平台接入状态。</p></div>
          <span className={`pc-status ${platformData?.active_count ? 'pc-status-live' : ''}`}>
            {platformData === null ? '连接状态读取中' : `${platformData.active_count} 个平台在线`}
          </span>
        </div>

        <section className="pc-dm-stats-bar pc-danmaku-stats" aria-label="弹幕统计">
          <article><span>新增弹幕</span><strong>{stats?.total_danmaku ?? '—'}</strong></article>
          <article><span>进场提示 · 已欢迎</span><strong>{stats?.welcomed_count ?? '—'} <small>/ {stats?.total_joins ?? '—'}</small></strong></article>
          <article><span>本机规则命中</span><strong>{stats?.local_rule_hits ?? '—'}</strong></article>
          <article>
            <label>
              在线 AI 上限
              <select
                value={String(aiBudget)}
                disabled={budgetBusy}
                onChange={(event) => void saveAiBudget(Number(event.target.value))}
                >
                <option value="0">不限</option>
                <option value="10">10 次</option>
                <option value="30">30 次</option>
                <option value="100">100 次</option>
              </select>
            </label>
            <span>在线 AI 回复</span>
            <strong>
              {stats?.ai_reply_count ?? '—'}{' '}
              <small>/ {aiBudget === 0 ? '不限' : aiBudget}</small>
            </strong>
          </article>
          <button type="button" className="pc-compact" disabled={!stats} onClick={() => void api.resetDanmakuStats().then(({ stats: nextStats }) => setStats(nextStats)).catch((cause: unknown) => setStatsError(cause instanceof Error ? cause.message : String(cause)))}>清零</button>
          {statsError && <small className="pc-danmaku-stats-error" role="status">统计/配置读取失败：{statsError}</small>}
        </section>
      </section>

      <section className="pc-danmaku-connections" aria-labelledby="pc-danmaku-connections-title">
        <div className="pc-danmaku-section-heading"><div><h3 id="pc-danmaku-connections-title">连接与接入</h3><p className="pc-muted">选择平台后配置房间、连接方式与互动桥接。</p></div></div>
        {platformError && (
          <div className="pc-error pc-platform-error" role="alert">
            <span>平台目录暂不可用，当前显示内置平台资料。连接状态不会使用本地推测。</span>
            <button type="button" aria-busy={platformBusy} disabled={platformBusy} onClick={() => void refreshPlatforms()}>
              {platformBusy ? '重试中…' : '重试'}
            </button>
            <small>{platformError}</small>
          </div>
        )}

        <div className="pc-platform-matrix" aria-label="平台矩阵">
          {DANMAKU_PLATFORMS.map((platform) => {
              const metadata = platforms.find((item) => item.platform === platform) ?? FALLBACK_PLATFORMS.find((item) => item.platform === platform)!;
              const status = platformData === null
              ? platformError ? '状态不可用' : '读取中'
              : connectionStatus(metadata);
              return <button
                className={`pc-platform-card${selectedPlatform === platform ? ' is-selected' : ''}`}
                type="button"
                key={platform}
                aria-pressed={selectedPlatform === platform}
                onClick={() => selectPlatform(platform)}
                >
                <span className="pc-platform-card__top">
                  <strong>{metadata.display_name}</strong>
                  <span className={`pc-compliance-badge pc-compliance-badge--${metadata.compliance_level}`}>
                    {COMPLIANCE_NAMES[metadata.compliance_level]}
                  </span>
                </span>
                <span className="pc-platform-card__bottom">
                  <span className="pc-layout-tag">
                    {metadata.recommended_layout === 'portrait' ? '9:16 竖屏' : '16:9 横屏'}
                  </span>
                  <span className={`pc-connection-status${status === '在线' || status === 'Webhook待命' ? ' is-online' : ''}`}>
                    <i />{status}
                  </span>
                </span>
              </button>;
            })}
        </div>

        <section className="pc-active-connections" aria-label="活动平台连接">
          <div className="pc-heading"><h3>活动连接</h3><span>{platformData?.active_count ?? 0} 路</span></div>
          {platformData === null ? <p className="pc-muted">平台连接状态尚未读取完成。</p> : activeConnections.length === 0 ? <p className="pc-muted">当前没有活动平台连接。</p> : <div className="pc-active-connections__list">
              {activeConnections.map((connection) => <article className="pc-active-conn-pill" key={`${connection.platform}-${connection.room_id}`}>
                  <span className="pc-active-conn-pill__dot" />
                  <strong>{connection.display_name}</strong>
                  <span className="pc-adapter-tag">{adapterName(connection.adapter)}</span>
                  <span className="pc-connection-status">{connectionStatus(connection)}</span>
                  <code>{connection.room_id ?? '房间未知'}</code>
                  {connection.reconnect_count > 0 && <small>重连 {connection.reconnect_count} 次</small>}
                  {connection.last_error && <small title={connection.last_error}>异常：{connection.last_error.slice(0, 48)}{connection.last_error.length > 48 ? '…' : ''}</small>}
                  <button type="button" aria-busy={busy} disabled={busy} onClick={() => void disconnectConnection(connection)}>断开</button>
                </article>)}
            </div>}
        </section>

        <section className="pc-step-card">
          <header><span>01</span><div><h3>合规与推流提示</h3><p>{selectedMeta.display_name}</p></div></header>
          {(selectedPlatform === 'wechat_channels' || selectedMeta.compliance_level === 'restricted') && <div className="pc-compliance-warning" role="alert"><strong>高风控提示</strong><span>平台对非真人直播与 AI 虚拟主播存在较高审核风险。开播前请核验账号资格、平台现行规则和必要标识。</span></div>}
          <p className="pc-stream-guide">{selectedMeta.stream_method}</p>
          <p className="pc-compliance-note">{selectedMeta.compliance_note}</p>
          <div className="pc-actions">
            <button type="button" onClick={() => void copyPlatformStage()}>复制该平台 OBS 地址</button>
            {selectedPlatform !== 'mock' && selectedMeta.console_url.startsWith('https://') && <button type="button" onClick={() => void openConsole()}>打开官方中控台 ↗</button>}
          </div>
        </section>

        <section className="pc-step-card">
          <header><span>02</span><div><h3>弹幕与下单接入</h3><p>{selectedMeta.display_name} · {selectedLayout === 'portrait' ? '竖屏电商' : '横屏直播'}</p></div></header>
          <div className="pc-fields">
            <label>房间号 / 直播间标识<input value={room} onChange={(event) => setRoom(event.target.value)} placeholder={selectedPlatform === 'mock' ? 'mock' : '填写直播间标识'} /></label>
            {selectedPlatform === 'bilibili' && <label>Cookie（仅本次连接使用）<input type="password" value={cookie} onChange={(event) => setCookie(event.target.value)} autoComplete="off" placeholder="连接时临时使用" /></label>}
            {selectedMeta.supports_bridge_ws && <label className="pc-wide">外部采集器 WS 地址 (可选)<input value={bridgeWsUrl} onChange={(event) => setBridgeWsUrl(event.target.value)} placeholder="ws://127.0.0.1:8888 (兼容 BarrageGrab / douyinLive)" /></label>}
          </div>
          {activeConnection && (room.trim() !== activeConnection.room_id || (bridgeWsUrl || '') !== (activeConnection.bridge_ws_url ?? '')) && <p className="pc-muted">修改中的地址不会更改当前连接。断开时将按当前活动连接房间号操作。</p>}
          {activeConnection?.reconnect_count ? <p className="pc-muted">已重连 {activeConnection.reconnect_count} 次。</p> : null}
          {activeConnection?.last_error && <p className="pc-error" role="alert">{activeConnection.last_error}</p>}
          <button className={activeConnection ? 'pc-danger' : 'pc-primary'} type="button" aria-busy={busy} disabled={busy || platformData === null} onClick={() => void connectOrDisconnect()}>{busy ? '处理中…' : activeConnection ? '断开该平台' : bridgeWsUrl.trim() ? '连接采集器 WS' : '连接 / 激活接入'}</button>
          {feedback && <p className="pc-good" role="status">{feedback}</p>}
        </section>

        {(selectedMeta.supports_browser_bridge || selectedMeta.webhook_url !== '') && <section className="pc-step-card">
            <header><span>03</span><div><h3>官方中控台浏览器桥接脚本 &amp; Webhook 测试</h3><p>{selectedMeta.display_name} 互动通道</p></div></header>
            {selectedMeta.supports_browser_bridge && <div className="pc-actions">
                {!scriptCache[selectedPlatform] && <button type="button" aria-busy={scriptBusy} disabled={scriptBusy} onClick={() => void showBridgeScript()}>{scriptBusy ? '读取脚本…' : '加载脚本预览'}</button>}
                <button type="button" aria-busy={scriptBusy} disabled={scriptBusy} onClick={() => void copyBridgeScript()}>{scriptBusy ? '读取脚本…' : '复制油猴/控制台脚本'}</button>
                <button type="button" aria-busy={scriptBusy} disabled={scriptBusy} onClick={() => void downloadBridgeScript()}>{scriptBusy ? '读取脚本…' : '下载 .user.js 脚本'}</button>
              </div>}
            <div className="pc-script-box">
              <div><code>{selectedMeta.webhook_url}</code><button type="button" onClick={() => void copyText(selectedMeta.webhook_url, 'Webhook 地址已复制。')}>复制 Webhook 地址</button></div>
              {scriptCache[selectedPlatform] && <details><summary>预览桥接脚本</summary><pre><code>{scriptCache[selectedPlatform]?.script}</code></pre></details>}
            </div>
            <button type="button" aria-busy={busy} disabled={busy} onClick={() => void testWebhook()}>{busy ? '发送中…' : '发送本平台模拟测试（弹幕+礼物+下单）'}</button>
            {webhookResult && <p className="pc-test-feedback" role="status">已接收 {webhookResult.accepted} 条，已丢弃 {webhookResult.dropped} 条。</p>}
          </section>}

      </section>

      <section className="pc-danmaku-automation" aria-labelledby="pc-danmaku-automation-title">
        <div className="pc-danmaku-section-heading"><div><h3 id="pc-danmaku-automation-title">自动化规则</h3><p className="pc-muted">设置欢迎、礼物答谢与关键词回复。</p></div></div>
        <section className="pc-moderator-card" aria-label="智能场控">
          <div className="pc-heading">
            <div><h3>智能场控（进场欢迎 · 礼物答谢 · 黑名单防黑粉）</h3><p className="pc-muted">自动回复只使用你配置的话术和名单。</p></div>
            {moderatorFeedback && <span className="pc-good" role="status">{moderatorFeedback}</span>}
          </div>
          <div className="pc-moderator-grid">
            <div className="pc-moderator-column">
              <label className="pc-check"><input type="checkbox" disabled={moderatorBusy} checked={moderator.welcome_enabled} onChange={(event) => setModerator((current) => ({ ...current, welcome_enabled: event.target.checked }))} />开启进场自动欢迎</label>
              <label>防刷屏冷却（秒）<input type="number" min={5} max={300} step={1} disabled={moderatorBusy} value={moderator.welcome_cooldown_sec} onChange={(event) => setModerator((current) => ({ ...current, welcome_cooldown_sec: Number(event.target.value) }))} /></label>
              <label>欢迎话术模板（每行一条，支持 {'{user}'}）<textarea rows={5} maxLength={1200} disabled={moderatorBusy} value={moderator.welcome_templates.join('\n')} onChange={(event) => setModerator((current) => ({ ...current, welcome_templates: event.target.value.split('\n').map((line) => line.trim()).filter(Boolean) }))} /></label>
            </div>
            <div className="pc-moderator-column">
              <label className="pc-check"><input type="checkbox" disabled={moderatorBusy} checked={moderator.gift_thanks_enabled} onChange={(event) => setModerator((current) => ({ ...current, gift_thanks_enabled: event.target.checked }))} />开启礼物自动答谢</label>
              <label>最低答谢价值<input type="number" min={0} max={100000} step={0.01} disabled={moderatorBusy} value={moderator.gift_min_value} onChange={(event) => setModerator((current) => ({ ...current, gift_min_value: Number(event.target.value) }))} /></label>
              <label>答谢话术模板（每行一条，支持 {'{user}'} / {'{gift}'}）<textarea rows={5} maxLength={1200} disabled={moderatorBusy} value={moderator.gift_templates.join('\n')} onChange={(event) => setModerator((current) => ({ ...current, gift_templates: event.target.value.split('\n').map((line) => line.trim()).filter(Boolean) }))} /></label>
            </div>
          </div>
          <div className="pc-moderator-blocklist">
            <label>屏蔽违禁/广告弹幕词（逗号分隔）<input disabled={moderatorBusy} value={moderator.blocked_keywords.join(', ')} onChange={(event) => setModerator((current) => ({ ...current, blocked_keywords: splitList(event.target.value) }))} placeholder="加微信, 私聊, 返现" /></label>
            <label>拉黑黑粉用户名（逗号分隔）<input disabled={moderatorBusy} value={moderator.blocked_users.join(', ')} onChange={(event) => setModerator((current) => ({ ...current, blocked_users: splitList(event.target.value) }))} placeholder="用户昵称" /></label>
          </div>
          <div className="pc-moderator-footer">
            {moderatorError && <p className="pc-error" role="alert">{moderatorError}</p>}
            <button type="button" className="pc-primary" aria-busy={moderatorBusy} disabled={moderatorBusy} onClick={() => void saveModerator()}>{moderatorBusy ? '保存中…' : '保存场控设置'}</button>
          </div>
        </section>

        <section className="pc-dm-rules pc-danmaku-rules" aria-label="本机快捷规则">
          <div className="pc-heading"><div><h3>本机快捷规则（0 大模型费用 · 秒回 / 触发跳舞）</h3><p className="pc-muted">按关键词自动回复，可附带才艺。</p></div><span>{rules.length} 条规则</span></div>
          {rules.length === 0 && <p className="pc-muted">尚未添加本机规则。</p>}
          <div className="pc-danmaku-rule-list">{rules.map((rule) => <article className="pc-danmaku-rule" key={rule.id}>
                <label className="pc-danmaku-rule-enabled"><input type="checkbox" checked={rule.enabled} disabled={ruleBusy} onChange={(event) => void saveRules(rules.map((item) => item.id === rule.id ? { ...item, enabled: event.target.checked } : item))} />启用</label>
                <div><strong>{rule.keywords.join('、')}</strong><p>{rule.reply_text}</p></div>
                <span className="pc-danmaku-talent-badge">{talents.find((talent) => talent.id === rule.talent_id)?.name ?? (rule.talent_id ? '才艺已删除' : '普通回复')}</span>
                <button type="button" className="pc-compact" disabled={ruleBusy} onClick={() => void saveRules(rules.filter((item) => item.id !== rule.id))}>删除</button>
              </article>)}</div>
          <form className="pc-danmaku-rule-form" onSubmit={addRule}>
            <label>关键词（逗号分隔）<input value={ruleKeywords} onChange={(event) => setRuleKeywords(event.target.value)} placeholder="价格, 怎么样" /></label>
            <label>自动回复<input value={ruleReply} onChange={(event) => setRuleReply(event.target.value)} maxLength={300} placeholder="填写主播自动回复" /></label>
            <label>才艺（可选）<select value={ruleTalentId} onChange={(event) => setRuleTalentId(event.target.value)}><option value="">不触发才艺</option>{talents.map((talent) => <option key={talent.id} value={talent.id}>{talent.name}</option>)}</select></label>
            <button type="submit" className="pc-primary" disabled={ruleBusy}>{ruleBusy ? '保存中…' : '添加并保存规则'}</button>
          </form>
        </section>

      </section>

      <section className="pc-danmaku-human-events" aria-labelledby="pc-danmaku-human-events-title">
        <div className="pc-danmaku-section-heading"><div><h3 id="pc-danmaku-human-events-title">转人工与事件</h3><p className="pc-muted">处理待接管问题，检索实时互动并管理观众记忆。</p></div></div>
        <section className="pc-handoff-queue" aria-label="未命中 / 超预算转人工队列">
          {handoffs.length === 0 ? (
            <div className="pc-handoff-empty-bar">
              <span>待人工接管队列 · 0 条积压，全自动答疑运行正常</span>
              <button
                type="button"
                className="pc-compact"
                aria-busy={handoffBusy}
                disabled={handoffBusy || handoffAction !== null}
                onClick={() => void refreshHandoffQueue()}
                >
                {handoffBusy ? '刷新中…' : '刷新'}
              </button>
            </div>
          ) : (
            <>
            <div className="pc-handoff-header">
              <h3>未命中 / 超预算转人工队列</h3>
              <span className="pc-handoff-count">{handoffs.length} 条待处理</span>
              <button
                type="button"
                className="pc-compact"
                aria-busy={handoffBusy}
                disabled={handoffBusy || handoffAction !== null}
                onClick={() => void refreshHandoffQueue()}
                >
                {handoffBusy ? '刷新中…' : '刷新队列'}
              </button>
            </div>
            <div className="pc-handoff-list">
              {handoffs.map((item) => {
                  const isEditingFaq = faqHandoffId === item.id;
                  const itemAction = handoffAction !== null && handoffAction.id === item.id ? handoffAction.kind : null;
                  return (
                  <article className="pc-handoff-item" key={item.id}>
                    <div className="pc-handoff-meta">
                      <strong>{item.user}</strong>
                      <span className="pc-event-platform">{PLATFORM_LABELS.get(item.platform) ?? item.platform}</span>
                      <time className="pc-mono" dateTime={new Date(item.created_at_ms).toISOString()}>{formatHandoffTime(item.created_at_ms)}</time>
                      <span className="pc-handoff-reason">{item.reason}</span>
                    </div>
                    <p className="pc-handoff-text">{item.text}</p>
                    <div className="pc-handoff-actions">
                      <button
                        type="button"
                        className="pc-compact"
                        aria-expanded={isEditingFaq}
                        disabled={handoffBusy || handoffAction !== null}
                        onClick={() => toggleFaqForm(item)}
                        >
                        转存为知识库 FAQ
                      </button>
                      <button
                        type="button"
                        className="pc-compact"
                        aria-busy={itemAction === 'dismiss'}
                        disabled={handoffBusy || handoffAction !== null}
                        onClick={() => void markHandoffHandled(item)}
                        >
                        {itemAction === 'dismiss' ? '处理中…' : '已处理'}
                      </button>
                    </div>
                    {isEditingFaq && (
                      <form
                        className="pc-handoff-faq-form"
                        onSubmit={(event) => {
                            event.preventDefault();
                            void saveHandoffAsFaq(item);
                          }}
                        >
                        <label>
                          FAQ 标题
                          <input
                            value={faqTitle}
                            maxLength={48}
                            required
                            disabled={handoffAction !== null}
                            onChange={(event) => setFaqTitle(event.target.value)}
                            />
                        </label>
                        <label>
                          关键词（逗号或空格分隔）
                          <input
                            value={faqKeywords}
                            disabled={handoffAction !== null}
                            onChange={(event) => setFaqKeywords(event.target.value)}
                            />
                        </label>
                        <label>
                          FAQ 回答（必填）
                          <textarea
                            value={faqContent}
                            rows={3}
                            required
                            disabled={handoffAction !== null}
                            onChange={(event) => setFaqContent(event.target.value)}
                            />
                        </label>
                        <div className="pc-handoff-actions">
                          <button
                            type="submit"
                            className="pc-primary pc-compact"
                            aria-busy={itemAction === 'faq'}
                            disabled={handoffBusy || handoffAction !== null}
                            >
                            {itemAction === 'faq' ? '保存中…' : '保存 FAQ 并标记已处理'}
                          </button>
                          <button
                            type="button"
                            className="pc-compact"
                            disabled={handoffAction !== null}
                            onClick={closeFaqForm}
                            >
                            取消
                          </button>
                        </div>
                      </form>
                    )}
                  </article>
                );
                })}
            </div>
          </>
      )}
      {handoffNotice && <p className="pc-good" role="status">{handoffNotice}</p>}
      {handoffError && <p className="pc-error" role="alert">{handoffError}</p>}
      </section>

      <form className="pc-inject" onSubmit={(event) => void inject(event)}>
      <h3>手动注入互动</h3>
      <div className="pc-fields">
        <label>用户<input name="user" required maxLength={64} /></label>
        <label>事件类型<select name="event_type" defaultValue="chat"><option value="chat">弹幕</option><option value="order">下单</option><option value="gift">礼物</option><option value="join">进房</option><option value="like">点赞</option></select></label>
        <label>优先级<select name="priority" defaultValue="P1"><option>P0</option><option>P1</option><option>P2</option></select></label>
        <label>商品名 (可选)<input name="product_name" maxLength={120} /></label>
        <label className="pc-wide">内容<input name="text" required maxLength={500} /></label>
      </div>
      <button type="submit" aria-busy={busy} disabled={busy}>注入互动</button>
      </form>

      {error && <p className="pc-error" role="alert">{error}</p>}



      <div className="pc-danmaku-toolbar">
      <div className="pc-filter-tabs" role="group" aria-label="弹幕优先级与状态筛选">
        {(['ALL', 'P0', 'P1', 'P2', 'DROPPED'] as const).map((filter) => <button type="button" className={eventFilter === filter ? 'is-active' : ''} aria-pressed={eventFilter === filter} key={filter} onClick={() => setEventFilter(filter)}><span>{filter === 'ALL' ? '全部' : filter === 'DROPPED' ? '已过滤' : filter}</span><small>{eventFilterCounts[filter]}</small></button>)}
      </div>
      <input type="search" value={eventSearch} onChange={(event) => setEventSearch(event.target.value)} placeholder="搜索观众昵称、平台或互动内容…" aria-label="搜索实时互动" />
      </div>
      <div className="pc-event-list">
      {matchingEvents.length === 0 && <p className="pc-muted">没有符合条件的互动。</p>}
      {matchingEvents.map((event) => <article className={`pc-event ${event.dropped ? 'is-dropped' : ''}`} key={event.id}>
          <div className="pc-event-head">
            <strong>{event.user}</strong>
            <span className="pc-event-platform">{PLATFORM_NAMES[event.platform]}</span>
            <span className={`pc-event-type pc-event-type--${event.event_type}`}>{EVENT_NAMES[event.event_type]}</span>
            <span className={`pc-event-priority pc-event-priority--${event.priority.toLowerCase()}`}>{event.priority}</span>
            {event.product_name && <span className="pc-event-product">{event.product_name}</span>}
            <time dateTime={new Date(event.created_at_ms).toISOString()}>{formatTime(event.created_at_ms)}</time>
          </div>
          <p>{event.text}</p>
          {event.dropped ? <small>{event.drop_reason}</small> : <button className="pc-event-reply" type="button" aria-busy={replyingId === event.id} title={sessionActive ? '让主播优先回复这条弹幕' : '请先点击右上角「开始直播」'} disabled={!sessionActive || replyingId !== null} onClick={() => void replyToEvent(event)}>{replyingId === event.id ? '回复中…' : '让主播回复'}</button>}
        </article>)}
      </div>

      <section className="pc-viewer-memory">
      <div className="pc-heading"><div><h3>老粉记忆</h3><p className="pc-muted">已记住 {viewerTotal} 位观众</p></div><button type="button" aria-busy={viewerBusy} disabled={viewerBusy} onClick={() => void refreshViewers()}>{viewerBusy ? '读取中…' : '刷新'}</button></div>
      {viewerError && <p className="pc-error" role="alert">{viewerError}</p>}
      {viewers.length === 0 && !viewerBusy && !viewerError && <p className="pc-muted">还没有观众记忆。</p>}
      <div className="pc-viewer-list">{viewers.map((viewer) => <article className="pc-viewer-row" key={`${viewer.platform}-${viewer.user}`}>
            <div><strong>{viewer.user}</strong><small><span className="pc-viewer-platform">{PLATFORM_NAMES[viewer.platform as DanmakuPlatform] ?? viewer.platform}</span> · 互动 {viewer.interactions} 次 · 礼物 {viewer.gift_count} 次 / {viewer.total_gift_value}</small></div>
            <button type="button" aria-busy={viewerBusy} disabled={viewerBusy} onClick={() => void removeViewer(viewer.user)}>删除</button>
            {viewer.tags.length > 0 && <div className="pc-viewer-tags">{viewer.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>}
            <p>{viewer.recent_messages[viewer.recent_messages.length - 1] ?? '暂无近期消息'}</p>
          </article>)}</div>
      </section>
      </section>
    </section>
  );
}
