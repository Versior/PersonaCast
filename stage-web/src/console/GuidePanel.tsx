import { useId, useState } from 'react';
import type { ConfigTab } from './ConfigPanel';

export type GuideTargetSection = 'overview' | 'config' | 'avatar' | 'danmaku' | 'operator';

export interface GuidePanelProps {
  onNavigate: (section: GuideTargetSection, configTab?: ConfigTab) => void;
  onCopyObsUrl: (layout: 'landscape' | 'portrait') => void;
  onOpenDesktopPet?: () => void;
  onOpenDesktopStage?: () => void;
}

type GuideFilter = 'all' | 'overview' | 'config' | 'companion' | 'obs' | 'danmaku';

const guideTabs: Array<{ id: GuideFilter; label: string }> = [
  { id: 'all', label: '全部图解' },
  { id: 'overview', label: '开播总览' },
  { id: 'config', label: '模型与语音' },
  { id: 'companion', label: '直播伴侣' },
  { id: 'obs', label: '竖屏与 OBS' },
  { id: 'danmaku', label: '弹幕与快捷键' },
];

const overviewStages = [
  { title: '平台弹幕 / 下单 / 语音', details: ['B站 / 抖音 / 快手', '麦克风'], color: '#a1f477', tint: '#20352a', icon: 'M3 4h18v12h-9l-5 4v-4H3z M7 8h10 M7 12h6' },
  { title: 'AI 大脑', details: ['OpenAI 兼容 LLM', '火山豆包流式 TTS'], color: '#aab3ff', tint: '#292d50', icon: 'M8 4h8l4 4v8l-4 4H8l-4-4V8z M8 12h3l2-4 2 7 2-3h2' },
  { title: '透明数字人舞台', details: ['9:16 竖屏电商 / 16:9 横屏', 'VRM / Live2D / 真人'], color: '#5fe6a0', tint: '#203a36', icon: 'M2 5h20v14H2z M8 16c0-4 8-4 8 0 M12 8a2 2 0 1 1 0 4 2 2 0 0 1 0-4z' },
  { title: '直播伴侣 / OBS 推流', details: ['抖音 / 快手 / 视频号', '窗口采集 / 浏览器源 + 虚拟声卡'], color: '#f1ba63', tint: '#3b2e20', icon: 'M6 8a7 7 0 0 0 0 8 M18 8a7 7 0 0 1 0 8 M3 5a11 11 0 0 0 0 14 M21 5a11 11 0 0 1 0 14 M12 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4z' },
] as const;

const overviewLayouts = {
  wide: {
    viewBox: '0 0 1100 164',
    cardWidth: 238,
    cardHeight: 144,
    positions: [[10, 10], [290, 10], [570, 10], [850, 10]],
    connectors: ['M252 82h34', 'M532 82h34', 'M812 82h34'],
  },
  grid: {
    viewBox: '0 0 546 270',
    cardWidth: 256,
    cardHeight: 108,
    positions: [[8, 8], [282, 8], [8, 154], [282, 154]],
    connectors: ['M266 62h13', 'M410 119v16H136v15', 'M266 208h13'],
  },
  mobile: {
    viewBox: '0 0 276 534',
    cardWidth: 256,
    cardHeight: 108,
    positions: [[10, 10], [10, 146], [10, 282], [10, 418]],
    connectors: ['M138 121v20', 'M138 257v20', 'M138 393v20'],
  },
} as const;

type OverviewLayout = keyof typeof overviewLayouts;

function OverviewDiagram({ layout }: { layout: OverviewLayout }) {
  const id = useId();
  const { viewBox, cardWidth, cardHeight, positions, connectors } = overviewLayouts[layout];
  const compact = layout !== 'wide';
  return (
    <svg className={`pc-guide-svg pc-guide-overview-${layout}`} viewBox={viewBox} width="100%" role="img" aria-labelledby={id}>
      <title id={id}>平台弹幕、下单和语音进入 AI 大脑，生成语音驱动透明舞台，由直播伴侣或 OBS 推流</title>
      <defs>
        <marker id={`${id}-arrow`} markerWidth="7" markerHeight="8" refX="6" refY="4" orient="auto">
          <path d="M0 0L6 4 0 8" fill="none" stroke="#a1f477" strokeWidth="1.4" />
        </marker>
      </defs>
      {overviewStages.map(({ title, details, color, tint, icon }, index) => {
        const [x, y] = positions[index];
        return (
          <g key={title} transform={`translate(${x} ${y})`}>
            <rect width={cardWidth} height={cardHeight} rx="14" fill="#111824" stroke={color} strokeOpacity=".38" />
            <circle cx="31" cy="30" r="16" fill={tint} className="pc-guide-svg-glow" style={{ color }} />
            <path d={icon} transform="translate(21 20) scale(.84)" fill="none" stroke={color} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
            <text x={compact ? '56' : '16'} y={compact ? '36' : '73'} fill="#edf2fa" fontSize={compact ? '16' : '18'} fontWeight="700">{title}</text>
            {details.map((line, lineIndex) => <text key={line} x="16" y={(compact ? 67 : 102) + lineIndex * 20} fill="#aebbd0" fontSize="14">{line}</text>)}
          </g>
        );
      })}
      {connectors.map((path) => <path key={path} d={path} fill="none" stroke="#5fe6a0" strokeWidth="1.6" markerEnd={`url(#${id}-arrow)`} />)}
    </svg>
  );
}

function CompanionDiagram() {
  const id = useId();
  return (
    <svg className="pc-guide-svg" viewBox="0 0 332 326" width="100%" role="img" aria-labelledby={id}>
      <title id={id}>桌面数字人画面通过窗口采集进入直播伴侣，或在 OBS 使用浏览器源</title>
      <defs><marker id={`${id}-arrow`} markerWidth="7" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0 0L6 4 0 8" fill="none" stroke="#a1f477" strokeWidth="1.4" /></marker></defs>
      <rect x="8" y="8" width="316" height="114" rx="14" fill="#111824" stroke="#375446" />
      <path d="M26 26h27v19H26z M32 49h15 M39 45v4" fill="none" stroke="#a1f477" strokeWidth="1.8" strokeLinecap="round" />
      <text x="65" y="40" fill="#a1f477" fontSize="15" fontWeight="700">PersonaCast 画面</text>
      <text x="26" y="75" fill="#edf2fa" fontSize="14">透明桌面挂件 · ⌘/Ctrl + Shift + T</text>
      <text x="26" y="98" fill="#b9c6d9" fontSize="14">1080p 独立舞台 · ⌘/Ctrl + Shift + P</text>
      <path d="M166 126v29" stroke="#a1f477" strokeWidth="1.6" markerEnd={`url(#${id}-arrow)`} />
      <rect x="8" y="160" width="316" height="78" rx="14" fill="#211c15" stroke="#68512f" />
      <text x="26" y="191" fill="#f1ba63" fontSize="14" fontWeight="700">抖音 / 快手 / 视频号直播伴侣</text>
      <text x="26" y="218" fill="#efe0c6" fontSize="15">添加素材 → 窗口采集</text>
      <rect x="8" y="254" width="316" height="62" rx="12" fill="#181e35" stroke="#444e7a" />
      <text x="26" y="280" fill="#b4beff" fontSize="13">可选画面入口</text>
      <text x="26" y="302" fill="#e5e8ff" fontSize="14" fontWeight="600">OBS 浏览器源 → OBS 虚拟摄像头</text>
    </svg>
  );
}

function AudioDiagram() {
  const id = useId();
  return (
    <svg className="pc-guide-svg" viewBox="0 0 332 326" width="100%" role="img" aria-labelledby={id}>
      <title id={id}>PersonaCast 输出到虚拟声卡，直播伴侣采集该虚拟声卡作为音频输入</title>
      <defs><marker id={`${id}-arrow`} markerWidth="7" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0 0L6 4 0 8" fill="none" stroke="#5fe6a0" strokeWidth="1.4" /></marker></defs>
      <rect x="8" y="8" width="316" height="66" rx="14" fill="#111824" stroke="#375446" />
      <path d="M26 40h5l4-8 6 16 5-10 4 2h6" fill="none" stroke="#a1f477" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <text x="67" y="38" fill="#a1f477" fontSize="15" fontWeight="700">PersonaCast 音频输出</text>
      <text x="67" y="58" fill="#b9c6d9" fontSize="13">设置 → 音频 → 输出设备（setSinkId）</text>
      <path d="M166 78v19" stroke="#5fe6a0" strokeWidth="1.6" markerEnd={`url(#${id}-arrow)`} />
      <rect x="8" y="102" width="316" height="78" rx="14" fill="#181e35" stroke="#444e7a" />
      <path d="M26 126h25v19H26z M31 150h3m4 0h3m4 0h3 M32 133h13m-13 5h8" fill="none" stroke="#aab3ff" strokeWidth="1.6" strokeLinecap="round" />
      <text x="67" y="133" fill="#bdc8ff" fontSize="15" fontWeight="700">专用虚拟声卡</text>
      <text x="67" y="158" fill="#e0e5f7" fontSize="14">BlackHole 2ch（Mac）/ VB-Cable（Win）</text>
      <path d="M166 184v19" stroke="#5fe6a0" strokeWidth="1.6" markerEnd={`url(#${id}-arrow)`} />
      <rect x="8" y="208" width="316" height="66" rx="14" fill="#211c15" stroke="#68512f" />
      <path d="M39 225a5 5 0 0 0-5 5v8a5 5 0 0 0 10 0v-8a5 5 0 0 0-5-5z M29 237c0 13 20 13 20 0 M39 247v7" fill="none" stroke="#f1ba63" strokeWidth="1.7" strokeLinecap="round" />
      <text x="67" y="237" fill="#f1ba63" fontSize="15" fontWeight="700">直播伴侣</text>
      <text x="67" y="257" fill="#efe0c6" fontSize="14">麦克风 / 音频输入 → 选同一张虚拟声卡</text>
      <rect x="8" y="286" width="316" height="30" rx="10" fill="#1a2b21" />
      <text x="166" y="305" textAnchor="middle" fill="#b9efa3" fontSize="13">防回声 · 不串系统提示音</text>
    </svg>
  );
}

function PortraitDiagram() {
  const id = useId();
  return (
    <svg className="pc-guide-svg" viewBox="0 0 280 452" width="100%" role="img" aria-labelledby={id}>
      <title id={id}>9:16 竖屏参考构图：顶部 AI 角标，中间数字人，下方商品与字幕，底部避开评论流和小黄车</title>
      <rect x="17" y="14" width="246" height="424" rx="23" fill="#090d15" stroke="#45566e" strokeWidth="1.6" />
      <rect x="27.5" y="26" width="225" height="400" rx="12" fill="#111824" stroke="#283447" />
      <path d="M117 20h46" stroke="#45566e" strokeWidth="2.5" strokeLinecap="round" />
      <rect x="38" y="36" width="204" height="46" rx="8" fill="#3b2c20" />
      <circle cx="51" cy="53" r="3" fill="#f1ba63" />
      <text x="63" y="58" fill="#ffe1b6" fontSize="13" fontWeight="700">AI 虚拟主播实时互动</text>
      <text x="51" y="74" fill="#d5b988" fontSize="11">竖屏默认开启 · ai_badge=1</text>
      <rect x="38" y="89" width="204" height="220" rx="8" fill="#131e2b" stroke="#578568" strokeDasharray="4 4" />
      <path d="M47 100v194m-4-190 4-4 4 4m-8 186 4 4 4-4" fill="none" stroke="#a1f477" strokeWidth="1.3" />
      <path d="M95 182v-24a45 45 0 0 1 90 0v24a45 45 0 0 1-90 0z M125 222v14c-25 3-50 19-57 46h144c-7-27-32-43-57-46v-14" fill="#244734" stroke="#5fe6a0" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M95 165c22-2 42-15 52-36 7 19 19 30 38 36 M133 198q7 5 14 0" fill="none" stroke="#a1f477" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="122" cy="176" r="3" fill="#a1f477" /><circle cx="159" cy="176" r="3" fill="#a1f477" />
      <text x="140" y="299" textAnchor="middle" fill="#baf1ac" fontSize="12" fontWeight="700">数字人建议 ≥55% 画面高度</text>
      <rect x="38" y="316" width="204" height="55" rx="7" fill="#1d2c3c" />
      <path d="M48 327h29v32H48z M52 353l6-12 6 6 5-8 4 14" fill="none" stroke="#aab3ff" strokeWidth="1.5" strokeLinejoin="round" />
      <text x="88" y="340" fill="#e5eaf6" fontSize="13" fontWeight="700">实时商品卡</text>
      <text x="88" y="357" fill="#bbc8db" fontSize="12">弹幕口播字幕</text>
      <rect x="38" y="378" width="204" height="45.83" rx="7" fill="#3b2630" stroke="#a65e6d" strokeDasharray="4 4" />
      <text x="51" y="397" fill="#ffb4bd" fontSize="12" fontWeight="700">底部 220px 避让区</text>
      <text x="51" y="414" fill="#e3b7c0" fontSize="12">平台评论流 / 小黄车</text>
    </svg>
  );
}

const providerNames = ['OpenAI', 'DeepSeek', '通义', '火山方舟', '硅基流动', '智谱', 'OpenRouter', '本地 Ollama'];

const shortcuts = [
  ['X', '全局急停（清空播报并播垫词）'],
  ['T', '弹出 / 切换透明桌面挂件'],
  ['P', '打开 1080p 独立舞台'],
  ['A', '切换舞台置顶'],
  ['U', '复制 OBS 地址'],
] as const;

export function GuidePanel({ onNavigate, onCopyObsUrl, onOpenDesktopPet, onOpenDesktopStage }: GuidePanelProps) {
  const [filter, setFilter] = useState<GuideFilter>('all');
  const titleId = useId();
  const visible = (id: GuideFilter) => filter === 'all' || filter === id;

  return (
    <section className="pc-guide" aria-labelledby={titleId}>
      <header className="pc-guide-header"><h2 id={titleId}>新手图解教程与开播指南</h2></header>
      <div className="pc-guide-tabs" role="group" aria-label="筛选图解教程">
        {guideTabs.map(({ id, label }) => (
          <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>
        ))}
      </div>

      {visible('overview') && <article className="pc-guide-card pc-guide-card--overview">
        <h3>一图看懂 PersonaCast 怎么协同直播伴侣开播</h3>
        <div className="pc-guide-diagram"><OverviewDiagram layout="wide" /><OverviewDiagram layout="grid" /><OverviewDiagram layout="mobile" /></div>
        <ol className="pc-guide-quick-steps" aria-label="五步开播流程">
          <li>配置 API</li>
          <li>选择形象</li>
          <li><button type="button" className="pc-guide-cta" onClick={() => onNavigate('overview')}>选模式开播</button></li>
          <li>接入平台 / OBS</li>
          <li>实时互动</li>
        </ol>
        <div className="pc-actions pc-guide-actions">
          <button type="button" className="pc-guide-cta pc-guide-cta--primary" onClick={() => onNavigate('config', 'llm')}>去配置模型与语音</button>
          <button type="button" className="pc-guide-cta" onClick={() => onCopyObsUrl('portrait')}>复制 9:16 地址</button>
        </div>
      </article>}

      {visible('config') && <article className="pc-guide-card">
        <h3>图解 1：3 分钟配好模型与语音（OpenAI 兼容 + 火山豆包）</h3>
        <div className="pc-guide-config-grid">
          <section className="pc-guide-wireframe">
            <h4>OpenAI 兼容大模型</h4>
            <div>
              <p>选服务商预设</p>
              <ul className="pc-guide-provider-list">{providerNames.map((name) => <li key={name}>{name}</li>)}</ul>
              <ul className="pc-guide-wire-fields"><li>API 地址</li><li>API Key <span aria-hidden="true">••••••••</span></li></ul>
              <ol><li>拉取可用模型并选择模型</li><li>直接用草稿测试，确认后保存设置</li></ol>
            </div>
          </section>
          <section className="pc-guide-wireframe">
            <h4>火山引擎豆包 TTS</h4>
            <div>
              <p>填写火山引擎凭据</p>
              <ul className="pc-guide-wire-fields"><li>App ID</li><li>Access Token <span aria-hidden="true">••••••••</span></li><li>Resource ID</li></ul>
              <ol><li>一键探测已开通版本并选择音色</li><li>直接试听草稿配置，确认后保存设置</li></ol>
            </div>
          </section>
        </div>
        <p className="pc-guide-note">连通测试与试听可直接使用当前草稿，满意后再保存。电商看商品和游戏看屏的图片请求被上游以 400 或 422 拒绝时，PersonaCast 会改用纯文本重试。</p>
        <div className="pc-actions pc-guide-actions">
          <button type="button" className="pc-guide-cta pc-guide-cta--primary" onClick={() => onNavigate('config', 'llm')}>前往设置配置模型与语音</button>
        </div>
      </article>}

      {visible('companion') && <article className="pc-guide-card">
        <h3>图解 2：配合抖音 / 快手 / 视频号直播伴侣开播</h3>
        <div className="pc-guide-diagram-grid">
          <div className="pc-guide-diagram"><CompanionDiagram /></div>
          <div className="pc-guide-diagram"><AudioDiagram /></div>
        </div>
        <p className="pc-guide-note">将虚拟声卡专用于数字人播报，系统默认输出保留实体扬声器或耳机。直播伴侣内只采集该音频线一次。</p>
        <div className="pc-actions pc-guide-actions">
          {onOpenDesktopPet && <button type="button" className="pc-guide-cta" onClick={onOpenDesktopPet}>一键弹出透明桌面挂件</button>}
          {onOpenDesktopStage && <button type="button" className="pc-guide-cta" onClick={onOpenDesktopStage}>打开 1080p 独立舞台</button>}
          <button type="button" className="pc-guide-cta" onClick={() => onCopyObsUrl('portrait')}>复制 9:16 竖屏地址</button>
          <button type="button" className="pc-guide-cta" onClick={() => onNavigate('config', 'audio')}>前往音频设置选虚拟声卡</button>
        </div>
      </article>}

      {visible('obs') && <article className="pc-guide-card">
        <h3>图解 3：9:16 竖屏电商安全区 &amp; OBS 浏览器源参数图解</h3>
        <div className="pc-guide-diagram-grid pc-guide-obs-grid">
          <figure className="pc-guide-diagram pc-guide-phone">
            <PortraitDiagram />
            <figcaption>1080 × 1920 · 抖音 / 快手电商构图参考。以平台实时界面与当前规则为准。</figcaption>
          </figure>
          <div className="pc-guide-obs-settings">
            <table className="pc-guide-spec-table">
              <caption>OBS 浏览器源</caption>
              <tbody>
                <tr><th scope="row">竖屏电商</th><td>1080 × 1920 · 9:16</td></tr>
                <tr><th scope="row">横屏直播</th><td>1920 × 1080 · 16:9</td></tr>
                <tr><th scope="row">自定义帧率</th><td>60 FPS</td></tr>
                <tr><th scope="row">背景</th><td>透明，无需绿幕</td></tr>
                <tr><th scope="row">音频</th><td>由 OBS 控制音频（按需）</td></tr>
              </tbody>
            </table>
            <p>把舞台地址粘贴到「浏览器源」的 URL。若音频也由 OBS 汇总，勾选「通过 OBS 控制音频」。</p>
          </div>
        </div>
        <div className="pc-actions pc-guide-actions">
          <button type="button" className="pc-guide-cta pc-guide-cta--primary" onClick={() => onCopyObsUrl('portrait')}>复制 9:16 地址</button>
          <button type="button" className="pc-guide-cta" onClick={() => onCopyObsUrl('landscape')}>复制 16:9 地址</button>
          <button type="button" className="pc-guide-cta" onClick={() => onNavigate('avatar')}>调整形象构图</button>
        </div>
      </article>}

      {visible('danmaku') && <article className="pc-guide-card">
        <h3>图解 4：多平台实时弹幕/下单接入 &amp; 快捷键速查</h3>
        <div className="pc-guide-tracks">
          <section><h4>轨道 ① 原生直连</h4><p>输入 B站直播间号。</p><strong>直播间 → PersonaCast</strong></section>
          <section><h4>轨道 ② 本地抓包转发</h4><p>BarrageGrab / douyinLive 转发抖音或快手的弹幕、礼物、进房、下单。</p><code>ws://127.0.0.1:8888</code></section>
          <section><h4>轨道 ③ 7 平台油猴桥接</h4><p>抖音 / 快手 / 视频号 / 淘宝 / 小红书 / 拼多多 / 京东中控台，无需外部采集器。</p><strong>复制油猴脚本 → Webhook</strong></section>
        </div>
        <dl className="pc-keycap-grid" aria-label="快捷键速查">
          {shortcuts.map(([key, description]) => (
            <div key={key}>
              <dt><kbd>⌘/Ctrl</kbd><span aria-hidden="true">+</span><kbd>Shift</kbd><span aria-hidden="true">+</span><kbd>{key}</kbd></dt>
              <dd>{description}</dd>
            </div>
          ))}
        </dl>
        <div className="pc-actions pc-guide-actions">
          <button type="button" className="pc-guide-cta pc-guide-cta--primary" onClick={() => onNavigate('danmaku')}>前往平台与弹幕接入</button>
          <button type="button" className="pc-guide-cta" onClick={() => onNavigate('operator')}>前往人工接管</button>
        </div>
      </article>}
    </section>
  );
}
