from __future__ import annotations

import asyncio
from typing import Any

from fastapi import APIRouter, Request

from backend.routers import get_runtime, invoke, ok_response
from backend.schemas import (
    ProductCreateRequest,
    StoryCreateRequest,
    TemplateSeedData,
    TemplateSeedRequest,
)

router = APIRouter()
_SEED_LOCK = asyncio.Lock()

_SEED_PRODUCTS: tuple[dict[str, Any], ...] = (
    {
        "name": "极光 Pro 主动降噪蓝牙耳机",
        "price": 549.0,
        "original_price": 599.0,
        "coupon_text": "下单立减 50 元",
        "selling_points": [
            "自适应主动降噪",
            "双设备快速切换",
            "单次续航约 8 小时",
            "通透模式清晰聆听环境声",
        ],
        "image_url": (
            "https://images.unsplash.com/photo-1505740420928-5e560c06d30e"
            "?auto=format&fit=crop&w=1200&q=80"
        ),
        "is_active": True,
        "stock": 120,
    },
    {
        "name": "星耀 75% 客制化机械键盘",
        "price": 399.0,
        "original_price": 459.0,
        "coupon_text": "晒单再享 20 元返现",
        "selling_points": [
            "75% 紧凑配列保留功能区",
            "全键热插拔卫星轴结构",
            "三模连接支持多设备切换",
            "RGB 灯效与实心铝合金旋钮",
        ],
        "image_url": (
            "https://images.unsplash.com/photo-1587829741301-dc798b83add3"
            "?auto=format&fit=crop&w=1200&q=80"
        ),
        "is_active": False,
        "stock": 80,
    },
    {
        "name": "云雾庄园手冲挂耳咖啡礼盒",
        "price": 168.0,
        "original_price": 198.0,
        "coupon_text": "新客领券再减 10 元",
        "selling_points": [
            "精选高海拔阿拉比卡豆",
            "浅中深三种烘焙风味",
            "独立氮气锁鲜包装",
            "礼盒内含手冲分享杯",
        ],
        "image_url": (
            "https://images.unsplash.com/photo-1511081692775-05d0f180a065"
            "?auto=format&fit=crop&w=1200&q=80"
        ),
        "is_active": False,
        "stock": 200,
    },
)

_ENTRY_CHAPTER_ID = "ch_7a3f2b10"
_FIRST_ENDING_ID = "ch_1d4e9c20"
_SECOND_ENDING_ID = "ch_8b6a2f30"

_SEED_STORY: dict[str, Any] = {
    "title": "午夜信号站",
    "synopsis": (
        "午夜零点，废弃信号站突然收到来自未来的求救广播。"
        "你必须在十五秒内决定追踪地下频段，还是回到直播间接线。"
    ),
    "is_active": True,
    "entry_chapter_id": _ENTRY_CHAPTER_ID,
    "chapters": [
        {
            "chapter_id": _ENTRY_CHAPTER_ID,
            "title": "第一章：失真的求救",
            "script": "",
            "beats": [
                {
                    "beat_id": "beat_2c7d9a01",
                    "text": "雨点砸在废弃信号站的铁皮屋顶，午夜零点，沉睡十年的主机忽然亮起。",
                    "emotion": "neutral",
                    "motion": "listen",
                    "ui": "none",
                    "pause_ms": 500,
                },
                {
                    "beat_id": "beat_6f1b3e02",
                    "text": "扬声器里传来你自己的声音：十五秒后做出选择，否则这条时间线会被永久静音。",
                    "emotion": "surprised",
                    "motion": "shocked",
                    "ui": "none",
                    "pause_ms": 300,
                },
            ],
            "bgm_url": "",
            "bgm_ducking_db": -12,
            "vote": {
                "enabled": True,
                "timer_sec": 15,
                "prompt": "十五秒内选择行动：追踪地下频段，还是回到直播间接线？",
                "options": [
                    {
                        "option_id": "opt_a194c720",
                        "label": "追踪地下频段",
                        "next_chapter_id": _FIRST_ENDING_ID,
                    },
                    {
                        "option_id": "opt_5bc3e810",
                        "label": "回到直播间接线",
                        "next_chapter_id": _SECOND_ENDING_ID,
                    },
                ],
            },
        },
        {
            "chapter_id": _FIRST_ENDING_ID,
            "title": "结局一：地下回声",
            "script": "",
            "beats": [
                {
                    "beat_id": "beat_91c4a303",
                    "text": "你钻入地下机房，发现求救信号来自一台仍在运转的时间广播器。",
                    "emotion": "thinking",
                    "motion": "nod",
                    "ui": "none",
                    "pause_ms": 300,
                },
                {
                    "beat_id": "beat_3e8f6b04",
                    "text": "你切断电源，城市的钟表同时停在零点，窗外却亮起了从未见过的晨光。",
                    "emotion": "excited",
                    "motion": "cheer",
                    "ui": "none",
                    "pause_ms": 0,
                },
            ],
            "bgm_url": "",
            "bgm_ducking_db": -12,
            "vote": {
                "enabled": False,
                "timer_sec": 15,
                "prompt": "",
                "options": [],
            },
        },
        {
            "chapter_id": _SECOND_ENDING_ID,
            "title": "结局二：直播间的陌生人",
            "script": "",
            "beats": [
                {
                    "beat_id": "beat_7d2a5c05",
                    "text": "你冲回直播间接通线路，屏幕里出现的却是今晚所有观众的脸。",
                    "emotion": "surprised",
                    "motion": "shocked",
                    "ui": "none",
                    "pause_ms": 300,
                },
                {
                    "beat_id": "beat_c05e1d06",
                    "text": "他们齐声说出同一个名字，而那个名字正是你明天才会使用的身份。",
                    "emotion": "whisper",
                    "motion": "listen",
                    "ui": "none",
                    "pause_ms": 0,
                },
            ],
            "bgm_url": "",
            "bgm_ducking_db": -12,
            "vote": {
                "enabled": False,
                "timer_sec": 15,
                "prompt": "",
                "options": [],
            },
        },
    ],
}


async def _seed_templates(runtime: Any, kind: str) -> dict[str, Any]:
    async with _SEED_LOCK:
        products_added = 0
        stories_added = 0
        products = []
        stories = []

        if kind in {"ecommerce", "all"}:
            existing_products = await runtime.list_products()
            by_name = {item["name"]: item for item in existing_products}
            for seed in _SEED_PRODUCTS:
                product = by_name.get(seed["name"])
                if product is None:
                    product = await runtime.create_product(
                        ProductCreateRequest.model_validate(seed)
                    )
                    products_added += 1
                    by_name[seed["name"]] = product
                products.append(product)

        if kind in {"story", "all"}:
            existing_stories = await runtime.list_stories()
            story = next(
                (item for item in existing_stories if item["title"] == _SEED_STORY["title"]),
                None,
            )
            if story is None:
                story = await runtime.create_story(
                    StoryCreateRequest.model_validate(_SEED_STORY)
                )
                stories_added = 1
            stories.append(story)

        return TemplateSeedData(
            products_added=products_added,
            stories_added=stories_added,
            products=products,
            stories=stories,
        ).model_dump(mode="json")


@router.post("/api/templates/seed")
async def seed_templates(request: Request, payload: TemplateSeedRequest):
    runtime = get_runtime(request)
    data = await invoke(_seed_templates, runtime, payload.kind)
    return ok_response(data)
