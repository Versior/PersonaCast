from __future__ import annotations

import json
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlsplit

from backend.schemas import (
    DanmakuBridgeScriptData,
    DanmakuPlatform,
    PlatformCategory,
    PlatformComplianceLevel,
    PlatformLayout,
    PlatformMetadata,
)

DEFAULT_BASE_URL = "http://127.0.0.1:8765"


@dataclass(frozen=True, slots=True)
class _PlatformDefinition:
    platform: DanmakuPlatform
    display_name: str
    category: PlatformCategory
    recommended_layout: PlatformLayout
    resolution: str
    stream_method: str
    compliance_level: PlatformComplianceLevel
    compliance_note: str
    ai_badge_recommended: bool
    supports_native_ws: bool
    supports_bridge_ws: bool
    supports_browser_bridge: bool
    console_url: str


@dataclass(frozen=True, slots=True)
class _BridgeSelectors:
    comment_containers: tuple[str, ...]
    order_containers: tuple[str, ...]
    comment_items: tuple[str, ...]
    order_items: tuple[str, ...]


_PLATFORM_DEFINITIONS: tuple[_PlatformDefinition, ...] = (
    _PlatformDefinition(
        platform="taobao",
        display_name="淘宝直播",
        category="ecommerce",
        recommended_layout="portrait",
        resolution="1080x1920",
        stream_method="淘宝直播专业版 / OBS 推流码",
        compliance_level="friendly",
        compliance_note=(
            "平台官方开放数字人/AI主播开播能力，建议按规范开启 AI 主播标识"
            "并避免夸大宣传。"
        ),
        ai_badge_recommended=True,
        supports_native_ws=False,
        supports_bridge_ws=True,
        supports_browser_bridge=True,
        console_url="https://liveplatform.taobao.com/",
    ),
    _PlatformDefinition(
        platform="douyin",
        display_name="抖音电商",
        category="ecommerce",
        recommended_layout="portrait",
        resolution="1080x1920",
        stream_method="抖音直播伴侣 + OBS 虚拟摄像头/窗口采集",
        compliance_level="strict",
        compliance_note=(
            "风控较严，严禁无人录播或纯静态循环画面；必须开启实时高频互动、"
            "真人辅助接管并规范标注 AI 虚拟主播。"
        ),
        ai_badge_recommended=True,
        supports_native_ws=False,
        supports_bridge_ws=True,
        supports_browser_bridge=True,
        console_url="https://buyin.jinritemai.com/dashboard/live/control",
    ),
    _PlatformDefinition(
        platform="kuaishou",
        display_name="快手电商",
        category="ecommerce",
        recommended_layout="portrait",
        resolution="1080x1920",
        stream_method="快手直播伴侣 + OBS 虚拟摄像头/推流",
        compliance_level="moderate",
        compliance_note=(
            "支持虚拟形象与数字人辅助带货，需开启 AI 生成标识并保持实时问答"
            "互动避免录播判定。"
        ),
        ai_badge_recommended=True,
        supports_native_ws=False,
        supports_bridge_ws=True,
        supports_browser_bridge=True,
        console_url="https://zs.kwaixiaodian.com/",
    ),
    _PlatformDefinition(
        platform="wechat_channels",
        display_name="微信视频号",
        category="ecommerce",
        recommended_layout="portrait",
        resolution="1080x1920",
        stream_method="微信视频号直播伴侣（仅建议真人辅助模式）",
        compliance_level="restricted",
        compliance_note=(
            "高风险限制：微信视频号严厉打击非真人虚拟直播/数字人无人播报，"
            "极易触发断播或封号；仅建议作为真人主播提词与辅助工具使用，"
            "切勿无人托管纯数字人开播。"
        ),
        ai_badge_recommended=True,
        supports_native_ws=False,
        supports_bridge_ws=True,
        supports_browser_bridge=True,
        console_url="https://channels.weixin.qq.com/platform/live/home",
    ),
    _PlatformDefinition(
        platform="jd",
        display_name="京东直播",
        category="ecommerce",
        recommended_layout="portrait",
        resolution="1080x1920",
        stream_method="京东直播主播端 / OBS 推流码",
        compliance_level="friendly",
        compliance_note=(
            "对合规品牌数字人带货友好，支持 OBS 推流，建议按京东规则清晰标注 "
            "AI 虚拟主播并严格核对商品价格库存。"
        ),
        ai_badge_recommended=True,
        supports_native_ws=False,
        supports_bridge_ws=True,
        supports_browser_bridge=True,
        console_url="https://jlive.jd.com/",
    ),
    _PlatformDefinition(
        platform="xiaohongshu",
        display_name="小红书直播",
        category="ecommerce",
        recommended_layout="portrait",
        resolution="1080x1920",
        stream_method="小红书直播助手 / 千帆中控台 OBS 推流",
        compliance_level="moderate",
        compliance_note=(
            "注重真实种草与社区互动，建议结合高自然度口播、实时弹幕答疑"
            "并明确展示 AI 标识。"
        ),
        ai_badge_recommended=True,
        supports_native_ws=False,
        supports_bridge_ws=True,
        supports_browser_bridge=True,
        console_url="https://ark.xiaohongshu.com/",
    ),
    _PlatformDefinition(
        platform="pinduoduo",
        display_name="拼多多多多直播",
        category="ecommerce",
        recommended_layout="portrait",
        resolution="1080x1920",
        stream_method="多多直播 PC 推流端 / OBS 推流",
        compliance_level="moderate",
        compliance_note=(
            "支持 PC 推流与商品讲解联动，建议控制话术合规、避免极限词"
            "并保持实时回复买家咨询。"
        ),
        ai_badge_recommended=True,
        supports_native_ws=False,
        supports_bridge_ws=True,
        supports_browser_bridge=True,
        console_url="https://live.pinduoduo.com/",
    ),
    _PlatformDefinition(
        platform="bilibili",
        display_name="哔哩哔哩",
        category="live",
        recommended_layout="landscape",
        resolution="1920x1080",
        stream_method="OBS 直接 RTMP 推流 + 原生弹幕协议直连",
        compliance_level="friendly",
        compliance_note=(
            "原生支持虚拟主播与 VRM/Live2D 直播生态，可直接填写房间号连接 "
            "B 站原生弹幕服务器。"
        ),
        ai_badge_recommended=False,
        supports_native_ws=True,
        supports_bridge_ws=True,
        supports_browser_bridge=True,
        console_url="https://link.bilibili.com/p/center/index#/my-room/start-live",
    ),
    _PlatformDefinition(
        platform="mock",
        display_name="本地联调 Mock",
        category="debug",
        recommended_layout="landscape",
        resolution="1920x1080",
        stream_method="本地仿真事件流",
        compliance_level="friendly",
        compliance_note="仅用于本地离线联调，周期性生成聊天、礼物与下单测试事件。",
        ai_badge_recommended=False,
        supports_native_ws=False,
        supports_bridge_ws=True,
        supports_browser_bridge=False,
        console_url="http://127.0.0.1:8765/console",
    ),
)

_COMMON_COMMENT_ITEMS = (
    '[data-personacast-event]',
    '[data-e2e="comment-item"]',
    '[data-e2e="chat-item"]',
    '[class*="comment-item"]',
    '[class*="CommentItem"]',
    ".comment-item",
    ".chat-item",
)

_COMMON_ORDER_ITEMS = (
    '[data-personacast-order]',
    '[data-personacast-event]',
    '[data-e2e="order-item"]',
    '[class*="order-item"]',
    '[class*="OrderItem"]',
    '[class*="purchase-item"]',
    ".order-item",
)

_BRIDGE_SELECTORS: dict[DanmakuPlatform, _BridgeSelectors] = {
    "taobao": _BridgeSelectors(
        comment_containers=(
            '[data-personacast-container="comment"]',
            '[class*="comment-list"]',
            '[class*="CommentList"]',
            '[class*="live-comment"]',
        ),
        order_containers=(
            '[data-personacast-container="order"]',
            '[class*="order-list"]',
            '[class*="OrderList"]',
            '[class*="purchase-list"]',
            '[class*="buy-notice"]',
        ),
        comment_items=_COMMON_COMMENT_ITEMS,
        order_items=_COMMON_ORDER_ITEMS,
    ),
    "douyin": _BridgeSelectors(
        comment_containers=(
            '[data-e2e="comment-list"]',
            '[class*="webcast-chatroom"]',
            '[class*="comment-list"]',
            '[class*="CommentList"]',
        ),
        order_containers=(
            '[data-e2e="order-list"]',
            '[class*="order-list"]',
            '[class*="OrderList"]',
            '[class*="purchase-list"]',
            '[class*="live-order"]',
        ),
        comment_items=_COMMON_COMMENT_ITEMS,
        order_items=_COMMON_ORDER_ITEMS,
    ),
    "kuaishou": _BridgeSelectors(
        comment_containers=(
            '[data-testid*="comment-list"]',
            '[data-testid*="chat-list"]',
            '[class*="comment-list"]',
            '[class*="CommentList"]',
        ),
        order_containers=(
            '[data-testid*="order-list"]',
            '[class*="order-list"]',
            '[class*="OrderList"]',
            '[class*="buy-list"]',
        ),
        comment_items=_COMMON_COMMENT_ITEMS,
        order_items=_COMMON_ORDER_ITEMS,
    ),
    "wechat_channels": _BridgeSelectors(
        comment_containers=(
            '[data-testid*="comment-list"]',
            '[class*="comment-list"]',
            '[class*="CommentList"]',
            '[class*="live-comment"]',
        ),
        order_containers=(
            '[data-testid*="order-list"]',
            '[class*="order-list"]',
            '[class*="OrderList"]',
            '[class*="purchase-list"]',
        ),
        comment_items=_COMMON_COMMENT_ITEMS,
        order_items=_COMMON_ORDER_ITEMS,
    ),
    "jd": _BridgeSelectors(
        comment_containers=(
            '[data-testid*="comment-list"]',
            '[class*="comment-list"]',
            '[class*="CommentList"]',
            '[class*="chat-list"]',
        ),
        order_containers=(
            '[data-testid*="order-list"]',
            '[class*="order-list"]',
            '[class*="OrderList"]',
            '[class*="purchase-list"]',
        ),
        comment_items=_COMMON_COMMENT_ITEMS,
        order_items=_COMMON_ORDER_ITEMS,
    ),
    "xiaohongshu": _BridgeSelectors(
        comment_containers=(
            '[data-testid*="comment-list"]',
            '[class*="comment-list"]',
            '[class*="CommentList"]',
            '[class*="chat-list"]',
        ),
        order_containers=(
            '[data-testid*="order-list"]',
            '[class*="order-list"]',
            '[class*="OrderList"]',
            '[class*="purchase-list"]',
        ),
        comment_items=_COMMON_COMMENT_ITEMS,
        order_items=_COMMON_ORDER_ITEMS,
    ),
    "pinduoduo": _BridgeSelectors(
        comment_containers=(
            '[data-testid*="comment-list"]',
            '[class*="comment-list"]',
            '[class*="CommentList"]',
            '[class*="chat-list"]',
        ),
        order_containers=(
            '[data-testid*="order-list"]',
            '[class*="order-list"]',
            '[class*="OrderList"]',
            '[class*="purchase-list"]',
        ),
        comment_items=_COMMON_COMMENT_ITEMS,
        order_items=_COMMON_ORDER_ITEMS,
    ),
    "bilibili": _BridgeSelectors(
        comment_containers=(
            '[data-personacast-container="comment"]',
            ".chat-history-list",
            ".chat-history-panel",
            '[class*="chat-history"]',
            '[class*="danmaku-list"]',
        ),
        order_containers=(
            '[data-personacast-container="order"]',
            ".commodity-list",
            '[class*="order-list"]',
            '[class*="purchase-list"]',
        ),
        comment_items=_COMMON_COMMENT_ITEMS
        + (
            ".danmaku-item",
            '[class*="danmaku-item"]',
        ),
        order_items=_COMMON_ORDER_ITEMS
        + (
            ".commodity-item",
            '[class*="commodity-item"]',
        ),
    ),
    "mock": _BridgeSelectors(
        comment_containers=(
            '[data-personacast-container="comment"]',
            "#comment-list",
            ".comment-list",
        ),
        order_containers=(
            '[data-personacast-container="order"]',
            "#order-list",
            ".order-list",
        ),
        comment_items=_COMMON_COMMENT_ITEMS,
        order_items=_COMMON_ORDER_ITEMS,
    ),
}

_PLATFORM_MATCH_DOMAINS: dict[DanmakuPlatform, tuple[str, ...]] = {
    "taobao": (
        "liveplatform.taobao.com",
        "live.taobao.com",
        "creator.taobao.com",
    ),
    "douyin": (
        "buyin.jinritemai.com",
        "live.douyin.com",
        "fxg.jinritemai.com",
        "creator.douyin.com",
    ),
    "kuaishou": (
        "zs.kwaixiaodian.com",
        "live.kuaishou.com",
        "s.kwaixiaodian.com",
    ),
    "wechat_channels": (
        "channels.weixin.qq.com",
    ),
    "jd": (
        "jlive.jd.com",
    ),
    "xiaohongshu": (
        "ark.xiaohongshu.com",
        "creator.xiaohongshu.com",
        "www.xiaohongshu.com",
    ),
    "pinduoduo": (
        "live.pinduoduo.com",
        "mms.pinduoduo.com",
    ),
    "bilibili": (
        "link.bilibili.com",
        "live.bilibili.com",
    ),
    "mock": (
        "127.0.0.1",
        "localhost",
    ),
}

_PLATFORM_BY_ID: dict[DanmakuPlatform, _PlatformDefinition] = {
    definition.platform: definition for definition in _PLATFORM_DEFINITIONS
}

CANONICAL_PLATFORMS: tuple[DanmakuPlatform, ...] = tuple(
    definition.platform for definition in _PLATFORM_DEFINITIONS
)


BRIDGE_ALLOWED_ORIGINS: tuple[str, ...] = tuple(
    dict.fromkeys(
        f"https://{domain}"
        for platform, domains in _PLATFORM_MATCH_DOMAINS.items()
        if platform != "mock"
        for domain in domains
    )
)

_BRIDGE_SCRIPT_TEMPLATE = r"""// ==UserScript==
// @name         PersonaCast Bridge - @@DISPLAY_NAME@@
// @namespace    http://127.0.0.1:8765/
// @version      6.0.0
// @description  Forward @@DISPLAY_NAME@@ live events to PersonaCast
@@MATCH_PATTERNS@@
// @grant        GM_xmlhttpRequest
// @connect      127.0.0.1
// @connect      localhost
// @run-at       document-idle
// ==/UserScript==

(() => {
  "use strict";

  const existingBridge = window.__personaCastBridge;
  if (existingBridge && typeof existingBridge.destroy === "function") {
    existingBridge.destroy();
  }

  const PLATFORM = @@PLATFORM_JSON@@;
  const DISPLAY_NAME = @@DISPLAY_NAME_JSON@@;
  const WEBHOOK_URL = @@WEBHOOK_URL_JSON@@;
  const PLATFORM_SELECTORS = @@PLATFORM_SELECTORS_JSON@@;
  const BATCH_DELAY_MS = 300;
  const MAX_BATCH_SIZE = 50;
  const MAX_PENDING_EVENTS = 200;
  const DEDUP_TTL_MS = 5000;
  const DEDUP_LIMIT = 1200;

  const DEFAULT_CONFIG = {
    comment_container_selectors: [...PLATFORM_SELECTORS.comment_containers],
    order_container_selectors: [...PLATFORM_SELECTORS.order_containers],
    comment_item_selectors: [...PLATFORM_SELECTORS.comment_items],
    order_item_selectors: [...PLATFORM_SELECTORS.order_items],
    user_selectors: [
      "[data-user-name]",
      "[data-username]",
      "[class*='nickname']",
      "[class*='user-name']",
      "[class*='username']",
      ".user",
    ],
    text_selectors: [
      "[data-e2e='comment-text']",
      "[class*='comment-content']",
      "[class*='message-content']",
      "[class*='content']",
      ".text",
    ],
    product_selectors: [
      "[data-product-name]",
      "[data-goods-name]",
      "[class*='product-name']",
      "[class*='goods-name']",
    ],
  };

  let config = cloneDefaultConfig();
  let configWarning = "";
  let selectorWarning = "";
  let lastSendError = "";
  let paused = false;
  let messageObserver = null;
  let containerObserver = null;
  let observedTargets = [];
  let containerSyncTimer = null;
  let flushTimer = null;
  let inFlight = 0;
  let sentCount = 0;
  let failedCount = 0;
  let droppedCount = 0;
  let badge = null;
  let statusDot = null;
  let statusText = null;
  let pauseButton = null;
  let configPanel = null;
  const configFields = {};
  const pendingEvents = [];
  const seenEvents = new Map();
  const elementSignatures = new WeakMap();

  function errorMessage(error) {
    if (error && typeof error.message === "string" && error.message) {
      return error.message;
    }
    return String(error);
  }

  function normalizeText(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function cloneDefaultConfig() {
    return {
      comment_container_selectors: [
        ...DEFAULT_CONFIG.comment_container_selectors,
      ],
      order_container_selectors: [
        ...DEFAULT_CONFIG.order_container_selectors,
      ],
      comment_item_selectors: [...DEFAULT_CONFIG.comment_item_selectors],
      order_item_selectors: [...DEFAULT_CONFIG.order_item_selectors],
      user_selectors: [...DEFAULT_CONFIG.user_selectors],
      text_selectors: [...DEFAULT_CONFIG.text_selectors],
      product_selectors: [...DEFAULT_CONFIG.product_selectors],
    };
  }

  function normalizeSelectorList(value, fallback) {
    if (!Array.isArray(value)) {
      return [...fallback];
    }
    const selectors = new Set();
    for (const item of value) {
      if (typeof item !== "string") {
        continue;
      }
      const selector = item.trim().slice(0, 300);
      if (selector) {
        selectors.add(selector);
      }
    }
    return [...selectors].slice(0, 50);
  }

  function parseSelectorLines(value) {
    return normalizeSelectorList(String(value || "").split(/\r?\n/), []);
  }

  function loadConfig() {
    const fallback = cloneDefaultConfig();
    let raw = "";
    try {
      raw = window.localStorage.getItem('personacast_selector_' + PLATFORM) || "";
    } catch (error) {
      configWarning =
        "读取本地选择器 override 失败，已回退为默认值：" + errorMessage(error);
      return fallback;
    }
    const trimmed = raw.trim();
    if (!trimmed) {
      return fallback;
    }

    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch (error) {
      if (!trimmed.startsWith("{")) {
        const customItems = normalizeSelectorList(
          trimmed.split(/\r?\n/),
          []
        );
        if (customItems.length > 0) {
          fallback.comment_item_selectors = [...customItems];
          fallback.order_item_selectors = [...customItems];
          return fallback;
        }
      }
      configWarning =
        "本地选择器 override 不是有效 JSON：" + errorMessage(error);
      return fallback;
    }

    if (Array.isArray(parsed) || typeof parsed === "string") {
      const customItems = normalizeSelectorList(
        Array.isArray(parsed) ? parsed : [parsed],
        []
      );
      fallback.comment_item_selectors = [...customItems];
      fallback.order_item_selectors = [...customItems];
      return fallback;
    }
    if (!parsed || typeof parsed !== "object") {
      configWarning = "本地选择器 override 格式无效，已回退为默认值";
      return fallback;
    }

    for (const key of Object.keys(fallback)) {
      if (Array.isArray(parsed[key])) {
        fallback[key] = normalizeSelectorList(parsed[key], fallback[key]);
      }
    }
    return fallback;
  }

  function recordSelectorError(selector, error) {
    if (selectorWarning) {
      return;
    }
    selectorWarning = "无效 CSS 选择器 " + selector + "：" + errorMessage(error);
    refreshBadge();
  }

  function selectFirst(scope, selector) {
    try {
      if (typeof scope.matches === "function" && scope.matches(selector)) {
        return scope;
      }
      if (typeof scope.querySelector === "function") {
        return scope.querySelector(selector);
      }
    } catch (error) {
      recordSelectorError(selector, error);
    }
    return null;
  }

  function readNodeText(node) {
    if (!node) {
      return "";
    }
    return normalizeText(
      node.getAttribute("data-value") ||
        node.getAttribute("data-text") ||
        node.getAttribute("data-content") ||
        node.getAttribute("data-user-name") ||
        node.getAttribute("data-username") ||
        node.getAttribute("data-product-name") ||
        node.getAttribute("data-goods-name") ||
        node.textContent ||
        ""
    );
  }

  function firstText(scope, selectors) {
    for (const selector of selectors) {
      const match = selectFirst(scope, selector);
      if (!match) {
        continue;
      }
      const value = readNodeText(match);
      if (value) {
        return value;
      }
    }
    return "";
  }

  function resolveEventType(explicitType, text, context, containerKind = "") {
    const aliases = {
      chat: "chat",
      comment: "chat",
      message: "chat",
      gift: "gift",
      superchat: "superchat",
      join: "join",
      joined: "join",
      enter: "join",
      order: "order",
      purchase: "order",
      buy: "order",
      like: "like",
    };
    const normalizedExplicit = normalizeText(explicitType).toLowerCase();
    if (aliases[normalizedExplicit]) {
      return aliases[normalizedExplicit];
    }

    const haystack = context + " " + text;
    if (/(醒目留言|super\s*chat)/i.test(haystack)) {
      return "superchat";
    }
    if (
      /(下单|购买|拍下|成交|正在去买|\border\b|purchased|\bpaid\b)/i.test(
        haystack
      )
    ) {
      return "order";
    }
    if (/(送出|赠送|礼物|打赏|\bgift\b|tipped)/i.test(haystack)) {
      return "gift";
    }
    if (/(进入直播间|加入直播间|来了|joined|entered)/i.test(haystack)) {
      return "join";
    }
    if (/(点赞|双击|赞了|\blike\b|liked)/i.test(haystack)) {
      return "like";
    }
    if (containerKind === "order") {
      return "order";
    }
    return "chat";
  }

  function productFromText(text) {
    const match = text.match(
      /(?:下单了?|购买了?|拍下了?|正在去买|已购(?:买)?|\border(?:ed)?\b|purchased|\bpaid\b)[\s:：#-]*([^，,。；;|\n]{1,120})/i
    );
    if (!match) {
      return "";
    }
    return normalizeText(match[1]).slice(0, 120);
  }

  function extractProductName(element, eventType, text) {
    const explicit =
      element.getAttribute("data-personacast-product") ||
      element.getAttribute("data-product-name") ||
      element.getAttribute("data-goods-name") ||
      "";
    const fromDom = normalizeText(explicit) || firstText(element, config.product_selectors);
    if (fromDom) {
      return fromDom.slice(0, 120);
    }
    return eventType === "order" ? productFromText(text) : "";
  }

  function rememberEvent(event) {
    const now = Date.now();
    for (const [key, timestamp] of seenEvents) {
      if (now - timestamp <= DEDUP_TTL_MS) {
        break;
      }
      seenEvents.delete(key);
    }

    const key = JSON.stringify([
      event.user,
      event.event_type,
      event.text,
      event.product_name || "",
    ]);
    if (seenEvents.has(key)) {
      return false;
    }
    seenEvents.set(key, now);
    while (seenEvents.size > DEDUP_LIMIT) {
      const oldestKey = seenEvents.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      seenEvents.delete(oldestKey);
    }
    return true;
  }

  function scheduleFlush() {
    if (paused || flushTimer !== null) {
      return;
    }
    flushTimer = window.setTimeout(flushPending, BATCH_DELAY_MS);
  }

  function enqueueEvent(event) {
    pendingEvents.push(event);
    if (pendingEvents.length > MAX_PENDING_EVENTS) {
      pendingEvents.shift();
      droppedCount += 1;
    }
    scheduleFlush();
    refreshBadge();
  }

  function finishSuccess(batchSize) {
    inFlight = Math.max(0, inFlight - 1);
    sentCount += batchSize;
    lastSendError = "";
    refreshBadge();
  }

  function finishFailure(batchSize, error) {
    inFlight = Math.max(0, inFlight - 1);
    failedCount += batchSize;
    lastSendError = "Webhook 发送失败：" + errorMessage(error);
    refreshBadge();
  }

  function postBatch(batch) {
    const body = JSON.stringify({ events: batch });
    inFlight += 1;
    refreshBadge();

    if (typeof GM_xmlhttpRequest === "function") {
      try {
        GM_xmlhttpRequest({
          method: "POST",
          url: WEBHOOK_URL,
          headers: { "Content-Type": "application/json" },
          data: body,
          timeout: 10000,
          onload(response) {
            if (response.status >= 200 && response.status < 300) {
              finishSuccess(batch.length);
              return;
            }
            finishFailure(batch.length, new Error("HTTP " + response.status));
          },
          onerror(error) {
            finishFailure(batch.length, error);
          },
          ontimeout() {
            finishFailure(batch.length, new Error("请求超时"));
          },
        });
      } catch (error) {
        finishFailure(batch.length, error);
      }
      return;
    }

    fetch(WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error("HTTP " + response.status);
        }
        finishSuccess(batch.length);
      })
      .catch((error) => {
        finishFailure(batch.length, error);
      });
  }

  function flushPending() {
    flushTimer = null;
    if (paused || pendingEvents.length === 0) {
      return;
    }
    const batch = pendingEvents.splice(0, MAX_BATCH_SIZE);
    postBatch(batch);
    if (pendingEvents.length > 0) {
      scheduleFlush();
    }
  }

  function matchesSelector(element, selector) {
    if (!(element instanceof Element)) {
      return false;
    }
    try {
      return element.matches(selector);
    } catch (error) {
      recordSelectorError(selector, error);
      return false;
    }
  }

  function queryAll(scope, selector) {
    const results = [];
    try {
      if (
        typeof scope.matches === "function" &&
        scope.matches(selector)
      ) {
        results.push(scope);
      }
      if (typeof scope.querySelectorAll === "function") {
        for (const element of scope.querySelectorAll(selector)) {
          results.push(element);
        }
      }
    } catch (error) {
      recordSelectorError(selector, error);
    }
    return results;
  }

  function findContainerContext(element) {
    if (!(element instanceof Element)) {
      return null;
    }
    for (const selector of config.order_container_selectors) {
      try {
        const match = element.closest(selector);
        if (match) {
          return { kind: "order", element: match };
        }
      } catch (error) {
        recordSelectorError(selector, error);
      }
    }
    for (const selector of config.comment_container_selectors) {
      try {
        const match = element.closest(selector);
        if (match) {
          return { kind: "comment", element: match };
        }
      } catch (error) {
        recordSelectorError(selector, error);
      }
    }
    return null;
  }

  function nearestContainerChild(element, container) {
    let current = element;
    while (current && current !== container) {
      if (current.parentElement === container) {
        return current;
      }
      current = current.parentElement;
    }
    return null;
  }

  function collectActiveContainers() {
    const containers = new Set();
    const selectors = [
      ...config.order_container_selectors,
      ...config.comment_container_selectors,
    ];
    for (const selector of selectors) {
      for (const element of queryAll(document, selector)) {
        containers.add(element);
      }
    }
    return [...containers];
  }

  function processMessageElement(element, containerKind = "") {
    if (
      !(element instanceof Element) ||
      element.closest("[data-personacast-ui='1']")
    ) {
      return;
    }

    const explicitText =
      element.getAttribute("data-personacast-text") ||
      element.getAttribute("data-personacast-content") ||
      "";
    const text = normalizeText(
      explicitText ||
        firstText(element, config.text_selectors) ||
        element.textContent ||
        ""
    ).slice(0, 500);
    if (!text) {
      return;
    }

    const explicitUser = element.getAttribute("data-personacast-user") || "";
    const explicitUserFallback =
      element.getAttribute("data-user-name") ||
      element.getAttribute("data-username") ||
      "";
    const user = (
      normalizeText(
        explicitUser ||
          explicitUserFallback ||
          firstText(element, config.user_selectors)
      ) ||
      "观众"
    ).slice(0, 64);
    const context = normalizeText(
      (element.getAttribute("class") || "") +
        " " +
        (element.getAttribute("aria-label") || "")
    ).toLowerCase();
    const containerContext = containerKind
      ? null
      : findContainerContext(element);
    const resolvedContainerKind =
      containerKind || (containerContext ? containerContext.kind : "");
    const explicitType =
      element.getAttribute("data-personacast-type") ||
      element.getAttribute("data-event-type") ||
      "";
    const eventType = resolveEventType(
      explicitType,
      text,
      context,
      resolvedContainerKind
    );
    const event = {
      user,
      text,
      event_type: eventType,
    };
    const productName = extractProductName(element, eventType, text);
    if (productName) {
      event.product_name = productName;
    }

    const signature = JSON.stringify(event);
    if (elementSignatures.get(element) === signature) {
      return;
    }
    elementSignatures.set(element, signature);
    if (rememberEvent(event)) {
      enqueueEvent(event);
    }
  }

  function scanNode(node) {
    if (paused || !node) {
      return;
    }
    const root =
      node.nodeType === Node.ELEMENT_NODE ||
      node.nodeType === Node.DOCUMENT_FRAGMENT_NODE ||
      node.nodeType === Node.DOCUMENT_NODE
        ? node
        : node.parentElement;
    if (
      !root ||
      typeof root.querySelectorAll !== "function" ||
      (typeof root.closest === "function" &&
        root.closest("[data-personacast-ui='1']"))
    ) {
      return;
    }

    const candidates = new Set();
    const itemSelectors = [
      ...new Set([
        ...config.comment_item_selectors,
        ...config.order_item_selectors,
      ]),
    ];
    for (const selector of itemSelectors) {
      for (const element of queryAll(root, selector)) {
        candidates.add(element);
      }
    }

    const containerContext = findContainerContext(root);
    if (containerContext && candidates.size === 0) {
      if (root === containerContext.element) {
        for (const child of root.children) {
          candidates.add(child);
        }
      } else if (root instanceof Element) {
        const containerChild = nearestContainerChild(
          root,
          containerContext.element
        );
        if (containerChild) {
          candidates.add(containerChild);
        }
      }
    } else if (root instanceof Element) {
      let ancestor = root;
      while (ancestor && ancestor !== document.documentElement) {
        let matched = false;
        for (const selector of itemSelectors) {
          if (matchesSelector(ancestor, selector)) {
            candidates.add(ancestor);
            matched = true;
            break;
          }
        }
        if (matched) {
          break;
        }
        ancestor = ancestor.parentElement;
      }
    }

    for (const element of candidates) {
      const context = findContainerContext(element);
      processMessageElement(element, context ? context.kind : "");
    }
  }

  function handleMessageMutations(records) {
    for (const record of records) {
      if (record.type === "characterData") {
        scanNode(record.target);
        continue;
      }
      for (const addedNode of record.addedNodes) {
        scanNode(addedNode);
      }
    }
  }

  function sameTargets(left, right) {
    return (
      left.length === right.length &&
      left.every((target, index) => target === right[index])
    );
  }

  function syncObservationTargets(force = false) {
    if (paused) {
      return;
    }
    const containers = collectActiveContainers();
    const fallbackTarget = document.body || document.documentElement;
    const targets =
      containers.length > 0
        ? containers
        : fallbackTarget
          ? [fallbackTarget]
          : [];
    if (!force && sameTargets(observedTargets, targets)) {
      return;
    }

    if (!messageObserver) {
      messageObserver = new MutationObserver(handleMessageMutations);
    } else {
      messageObserver.disconnect();
    }
    observedTargets = targets;
    for (const target of targets) {
      messageObserver.observe(target, {
        childList: true,
        subtree: true,
        characterData: true,
      });
      scanNode(target);
    }
  }

  function scheduleContainerSync() {
    if (paused || containerSyncTimer !== null) {
      return;
    }
    containerSyncTimer = window.setTimeout(() => {
      containerSyncTimer = null;
      syncObservationTargets();
    }, 100);
  }

  function stopObserver() {
    if (containerSyncTimer !== null) {
      window.clearTimeout(containerSyncTimer);
      containerSyncTimer = null;
    }
    if (messageObserver) {
      messageObserver.disconnect();
      messageObserver = null;
    }
    if (containerObserver) {
      containerObserver.disconnect();
      containerObserver = null;
    }
    observedTargets = [];
  }

  function startObserver() {
    if (paused || containerObserver) {
      return;
    }
    const target = document.documentElement || document;
    containerObserver = new MutationObserver(scheduleContainerSync);
    containerObserver.observe(target, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "id", "data-testid", "data-e2e"],
    });
    syncObservationTargets(true);
  }

  function setPaused(nextPaused) {
    paused = Boolean(nextPaused);
    if (paused) {
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
        flushTimer = null;
      }
      pendingEvents.length = 0;
      stopObserver();
    } else {
      startObserver();
    }
    refreshBadge();
  }

  function createButton(label) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.style.cssText =
      "border:1px solid rgba(148,163,184,.45);border-radius:6px;" +
      "background:#1e293b;color:#f8fafc;padding:4px 8px;font:12px/1.2 sans-serif;" +
      "cursor:pointer;white-space:nowrap;";
    return button;
  }

  function refreshBadge() {
    if (!badge || !statusDot || !statusText) {
      return;
    }
    let color = "#22c55e";
    if (paused) {
      color = "#94a3b8";
    } else if (selectorWarning || configWarning) {
      color = "#f59e0b";
    } else if (lastSendError) {
      color = "#ef4444";
    } else if (inFlight > 0 || pendingEvents.length > 0) {
      color = "#3b82f6";
    }
    statusDot.style.backgroundColor = color;
    const webhookStatus = lastSendError ? "ERR" : "OK";
    statusText.textContent =
      "PersonaCast · " +
      DISPLAY_NAME +
      " · 已转发 " +
      sentCount +
      " · " +
      webhookStatus +
      (paused ? " · 已暂停" : "");
    if (pauseButton) {
      pauseButton.textContent = paused ? "继续" : "暂停";
    }

    const warnings = [configWarning, selectorWarning, lastSendError].filter(Boolean);
    badge.title = warnings.length
      ? warnings.join("\n")
      : "已转发 " +
        sentCount +
        " 条，失败 " +
        failedCount +
        " 条，丢弃 " +
        droppedCount +
        " 条，待发送 " +
        pendingEvents.length +
        " 条，去重缓存 " +
        seenEvents.size +
        "/" +
        DEDUP_LIMIT;
  }

  function addSelectorField(container, labelText, key) {
    const label = document.createElement("label");
    label.style.cssText =
      "display:block;margin-top:10px;color:#e2e8f0;font:600 12px/1.4 sans-serif;";
    const caption = document.createElement("span");
    caption.textContent = labelText;
    const textarea = document.createElement("textarea");
    textarea.rows = 3;
    textarea.spellcheck = false;
    textarea.style.cssText =
      "display:block;width:100%;box-sizing:border-box;margin-top:4px;" +
      "border:1px solid rgba(148,163,184,.4);border-radius:6px;" +
      "background:#0f172a;color:#f8fafc;padding:6px;font:12px/1.4 monospace;";
    label.append(caption, textarea);
    container.append(label);
    configFields[key] = textarea;
  }

  function openConfigPanel() {
    if (!configPanel) {
      return;
    }
    configFields.comment_container_selectors.value =
      config.comment_container_selectors.join("\n");
    configFields.order_container_selectors.value =
      config.order_container_selectors.join("\n");
    configFields.comment_item_selectors.value =
      config.comment_item_selectors.join("\n");
    configFields.order_item_selectors.value =
      config.order_item_selectors.join("\n");
    configFields.user_selectors.value = config.user_selectors.join("\n");
    configFields.text_selectors.value = config.text_selectors.join("\n");
    configFields.product_selectors.value = config.product_selectors.join("\n");
    configPanel.style.display = "block";
  }

  function saveConfigPanel() {
    const nextConfig = {
      comment_container_selectors: parseSelectorLines(
        configFields.comment_container_selectors.value
      ),
      order_container_selectors: parseSelectorLines(
        configFields.order_container_selectors.value
      ),
      comment_item_selectors: parseSelectorLines(
        configFields.comment_item_selectors.value
      ),
      order_item_selectors: parseSelectorLines(
        configFields.order_item_selectors.value
      ),
      user_selectors: parseSelectorLines(configFields.user_selectors.value),
      text_selectors: parseSelectorLines(configFields.text_selectors.value),
      product_selectors: parseSelectorLines(
        configFields.product_selectors.value
      ),
    };
    try {
      window.localStorage.setItem(
        'personacast_selector_' + PLATFORM,
        JSON.stringify(nextConfig)
      );
    } catch (error) {
      window.alert("PersonaCast 选择器配置保存失败：" + errorMessage(error));
      return;
    }
    config = nextConfig;
    configWarning = "";
    selectorWarning = "";
    configPanel.style.display = "none";
    syncObservationTargets(true);
    refreshBadge();
  }

  function createUi() {
    badge = document.createElement("div");
    badge.id = "personacast-bridge-badge";
    badge.setAttribute("data-personacast-ui", "1");
    badge.style.cssText =
      "position:fixed;right:16px;bottom:16px;z-index:2147483647;" +
      "display:flex;align-items:center;gap:8px;padding:8px 10px;" +
      "border:1px solid rgba(148,163,184,.45);border-radius:10px;" +
      "background:rgba(15,23,42,.94);color:#f8fafc;" +
      "box-shadow:0 8px 24px rgba(0,0,0,.3);font:600 12px/1.2 sans-serif;";

    statusDot = document.createElement("span");
    statusDot.style.cssText =
      "width:9px;height:9px;border-radius:50%;background:#22c55e;flex:0 0 auto;";
    statusText = document.createElement("span");
    pauseButton = createButton("暂停");
    pauseButton.addEventListener("click", () => setPaused(!paused));
    const configureButton = createButton("配置");
    configureButton.addEventListener("click", openConfigPanel);
    badge.append(statusDot, statusText, pauseButton, configureButton);

    configPanel = document.createElement("section");
    configPanel.id = "personacast-bridge-config";
    configPanel.setAttribute("data-personacast-ui", "1");
    configPanel.style.cssText =
      "display:none;position:fixed;right:16px;bottom:62px;z-index:2147483647;" +
      "width:min(380px,calc(100vw - 32px));max-height:75vh;overflow:auto;" +
      "box-sizing:border-box;padding:14px;border:1px solid rgba(148,163,184,.45);" +
      "border-radius:12px;background:rgba(15,23,42,.98);color:#f8fafc;" +
      "box-shadow:0 12px 32px rgba(0,0,0,.4);";

    const heading = document.createElement("div");
    heading.textContent = "PersonaCast " + DISPLAY_NAME + " 选择器";
    heading.style.cssText = "color:#f8fafc;font:700 14px/1.3 sans-serif;";
    const hint = document.createElement("div");
    hint.textContent =
      "每行一个 CSS 选择器。保存到 localStorage 的 personacast_selector_" +
      PLATFORM +
      "，并立即切换监听容器。";
    hint.style.cssText =
      "margin-top:4px;color:#94a3b8;font:12px/1.5 sans-serif;";
    configPanel.append(heading, hint);
    addSelectorField(
      configPanel,
      "评论容器选择器",
      "comment_container_selectors"
    );
    addSelectorField(
      configPanel,
      "订单容器选择器",
      "order_container_selectors"
    );
    addSelectorField(
      configPanel,
      "评论节点选择器",
      "comment_item_selectors"
    );
    addSelectorField(
      configPanel,
      "订单节点选择器",
      "order_item_selectors"
    );
    addSelectorField(configPanel, "用户选择器", "user_selectors");
    addSelectorField(configPanel, "文本选择器", "text_selectors");
    addSelectorField(configPanel, "商品名选择器", "product_selectors");

    const actions = document.createElement("div");
    actions.style.cssText =
      "display:flex;justify-content:flex-end;gap:8px;margin-top:12px;";
    const cancelButton = createButton("取消");
    cancelButton.addEventListener("click", () => {
      configPanel.style.display = "none";
    });
    const saveButton = createButton("保存");
    saveButton.addEventListener("click", saveConfigPanel);
    actions.append(cancelButton, saveButton);
    configPanel.append(actions);

    const mountTarget = document.documentElement || document.body;
    mountTarget.append(badge, configPanel);
    refreshBadge();
  }

  function forward(event) {
    if (!event || typeof event !== "object") {
      return false;
    }
    const text = normalizeText(
      event.text || event.content || event.comment || ""
    ).slice(0, 500);
    if (!text) {
      return false;
    }
    const user = (
      normalizeText(event.user || event.nickname || "") || "观众"
    ).slice(0, 64);
    const eventType = resolveEventType(
      event.event_type || event.type || "",
      text,
      ""
    );
    const normalizedEvent = {
      user,
      text,
      event_type: eventType,
    };
    const productName = normalizeText(event.product_name || "").slice(0, 120);
    if (productName) {
      normalizedEvent.product_name = productName;
    }
    if (!rememberEvent(normalizedEvent)) {
      return false;
    }
    enqueueEvent(normalizedEvent);
    return true;
  }

  function destroy() {
    stopObserver();
    if (flushTimer !== null) {
      window.clearTimeout(flushTimer);
      flushTimer = null;
    }
    pendingEvents.length = 0;
    if (badge && badge.parentNode) {
      badge.parentNode.removeChild(badge);
    }
    if (configPanel && configPanel.parentNode) {
      configPanel.parentNode.removeChild(configPanel);
    }
    delete window.__personaCastBridge;
  }

  config = loadConfig();
  createUi();
  startObserver();

  window.__personaCastBridge = {
    platform: PLATFORM,
    webhook_url: WEBHOOK_URL,
    forward,
    destroy,
  };
})();
"""


def _webhook_url(platform: DanmakuPlatform, base_url: str) -> str:
    normalized_base_url = base_url.rstrip("/")
    return f"{normalized_base_url}/api/danmaku/webhook/{platform}"


def _match_patterns_for(definition: _PlatformDefinition) -> list[str]:
    parsed = urlsplit(definition.console_url)
    if parsed.scheme not in {"http", "https"} or parsed.hostname is None:
        raise ValueError(f"无效的 console_url：{definition.console_url}")
    patterns = [f"{parsed.scheme}://{parsed.hostname}/*"]
    scheme = "http" if definition.platform == "mock" else "https"
    for domain in _PLATFORM_MATCH_DOMAINS[definition.platform]:
        pattern = f"{scheme}://{domain}/*"
        if pattern not in patterns:
            patterns.append(pattern)
    return patterns


def build_platform_metadata_list(
    connections: Mapping[str, Mapping[str, Any]] | None = None,
    base_url: str = DEFAULT_BASE_URL,
) -> list[PlatformMetadata]:
    connection_map = connections or {}
    platforms: list[PlatformMetadata] = []
    for definition in _PLATFORM_DEFINITIONS:
        connection = connection_map.get(definition.platform)
        connected = bool(connection and connection.get("connected", False))
        platforms.append(
            PlatformMetadata(
                platform=definition.platform,
                display_name=definition.display_name,
                category=definition.category,
                recommended_layout=definition.recommended_layout,
                resolution=definition.resolution,
                stream_method=definition.stream_method,
                compliance_level=definition.compliance_level,
                compliance_note=definition.compliance_note,
                ai_badge_recommended=definition.ai_badge_recommended,
                supports_native_ws=definition.supports_native_ws,
                supports_bridge_ws=definition.supports_bridge_ws,
                supports_browser_bridge=definition.supports_browser_bridge,
                console_url=definition.console_url,
                webhook_url=_webhook_url(definition.platform, base_url),
                connected=connected,
                connection_state=(
                    connection.get("connection_state") if connection else None
                ),
                room_id=connection.get("room_id") if connection else None,
                adapter=connection.get("adapter") if connection else None,
                bridge_ws_url=(
                    connection.get("bridge_ws_url") if connection else None
                ),
                reconnect_count=(
                    connection.get("reconnect_count", 0) if connection else 0
                ),
                last_error=connection.get("last_error") if connection else None,
            )
        )
    return platforms


def generate_bridge_script(
    platform: DanmakuPlatform,
    base_url: str = DEFAULT_BASE_URL,
) -> dict[str, Any]:
    definition = _PLATFORM_BY_ID.get(platform)
    if definition is None:
        raise ValueError(f"不支持的弹幕平台：{platform}")

    selectors = _BRIDGE_SELECTORS[platform]
    selector_payload = {
        "comment_containers": list(selectors.comment_containers),
        "order_containers": list(selectors.order_containers),
        "comment_items": list(selectors.comment_items),
        "order_items": list(selectors.order_items),
    }
    webhook_url = _webhook_url(platform, base_url)
    match_lines = "\n".join(
        f"// @match        {pattern}"
        for pattern in _match_patterns_for(definition)
    )
    replacements = {
        "@@DISPLAY_NAME@@": definition.display_name,
        "@@MATCH_PATTERNS@@": match_lines,
        "@@PLATFORM_JSON@@": json.dumps(platform, ensure_ascii=False),
        "@@DISPLAY_NAME_JSON@@": json.dumps(
            definition.display_name,
            ensure_ascii=False,
        ),
        "@@WEBHOOK_URL_JSON@@": json.dumps(
            webhook_url,
            ensure_ascii=False,
        ),
        "@@PLATFORM_SELECTORS_JSON@@": json.dumps(
            selector_payload,
            ensure_ascii=False,
        ),
    }
    script = _BRIDGE_SCRIPT_TEMPLATE
    for placeholder, value in replacements.items():
        script = script.replace(placeholder, value)
    payload = DanmakuBridgeScriptData(
        platform=platform,
        display_name=definition.display_name,
        filename=f"personacast-bridge-{platform}.user.js",
        console_url=definition.console_url,
        webhook_url=webhook_url,
        script=script,
    )
    return payload.model_dump(mode="python")
