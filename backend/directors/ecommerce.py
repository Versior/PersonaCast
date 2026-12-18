from __future__ import annotations

import asyncio
import base64
import mimetypes
from pathlib import Path
import random
from typing import TYPE_CHECKING, Any, Mapping
from urllib.parse import urlparse

from backend.schemas import Product
from backend.directors.base import BaseDirector

if TYPE_CHECKING:
    from backend.runtime import AppRuntime


class EcommerceDirector(BaseDirector):
    mode = "ECOMMERCE"
    PHASES = ("痛点开场", "核心体验", "性价比对比", "限时促单")

    def __init__(self, runtime: AppRuntime) -> None:
        super().__init__(runtime)
        self.product_id: str | None = None
        self.slot_index = 0
        self.active_product: dict[str, Any] | None = None
        self._idle_speaking = False
        self._interrupted = False
        self._resume_bridge_pending = False
        self._danmaku_generation = 0
        self._speech_lock = asyncio.Lock()
        self._recent_points: list[str] = []

    async def on_enter(self) -> None:
        await super().on_enter()
        self._interrupted = False
        self._resume_bridge_pending = False
        self._danmaku_generation = 0
        products = await self.runtime.list_products()
        if products and self._select_product(products, self.product_id):
            await self.runtime.broadcast_products()

    async def on_exit(self) -> None:
        self._interrupted = True
        self._idle_speaking = False
        await super().on_exit()

    def _select_product(self, products: list[dict[str, Any]], preferred_id: str | None = None) -> bool:
        previous_product_id = self.product_id
        previous_slot_index = self.slot_index
        product = next((item for item in products if item["id"] == preferred_id), None)
        if product is None:
            product = next((item for item in products if item.get("is_active")), products[0])
        if self.product_id != product["id"]:
            self.slot_index = 0
            self._recent_points.clear()
        else:
            self.slot_index = min(self.slot_index, max(len(product["selling_points"]) - 1, 0))
        self.product_id = product["id"]
        self.active_product = product
        return self.product_id != previous_product_id or self.slot_index != previous_slot_index

    async def select_product(self, product_id: str) -> dict[str, Any]:
        products = await self.runtime.list_products()
        product = next((item for item in products if item["id"] == product_id), None)
        if product is None:
            raise KeyError(product_id)

        self._danmaku_generation += 1
        audio_pipeline = self.runtime.audio_pipeline
        if (
            self.runtime.session_active
            and self.runtime.mode == "ECOMMERCE"
            and self.runtime.current_director is self
            and audio_pipeline is not None
            and audio_pipeline.active_utterance_id is not None
        ):
            await audio_pipeline.interrupt(reason="operator_manual")

        async with self._speech_lock:
            self.product_id = product_id
            self.active_product = product
            self.slot_index = 0
            self._recent_points.clear()
            self._resume_bridge_pending = False
            self._interrupted = False

        await self.runtime.broadcast_products()
        return product

    async def on_danmaku(self, event: Mapping[str, Any]) -> None:
        payload = dict(event)
        event_type = str(payload.get("event_type", "chat"))
        priority = str(payload.get("priority", "P1"))
        if event_type not in {"chat", "order", "gift", "superchat"} or priority not in {"P0", "P1"}:
            return
        text = str(payload.get("text", "")).strip()
        if not text or not self.active:
            return
        self._danmaku_generation += 1
        is_p0 = priority == "P0"
        if is_p0:
            self._interrupted = True
            if (
                self.runtime.audio_pipeline is not None
                and self.runtime.audio_pipeline.active_utterance_id is not None
            ):
                await self.runtime.audio_pipeline.interrupt(reason="danmaku_p0")
        try:
            async with self._speech_lock:
                if event_type == "order":
                    await self._thank_order(payload, text)
                elif event_type in {"gift", "superchat"}:
                    await self._thank_gift(payload, text)
                else:
                    product = self.active_product
                    lowered_text = text.lower()
                    usage_keywords = ("怎么用", "试用", "演示", "佩戴", "效果", "实测", "上身", "体验")
                    showcase_keywords = ("看看", "展示", "外观", "细节", "材质", "颜色", "近景")
                    if (
                        product is not None
                        and product.get("usage_video_url")
                        and any(keyword in lowered_text for keyword in usage_keywords)
                    ):
                        await self.runtime.broadcast_product_demo_clip(product, "usage")
                    elif (
                        product is not None
                        and product.get("showcase_video_url")
                        and any(keyword in lowered_text for keyword in showcase_keywords)
                    ):
                        await self.runtime.broadcast_product_demo_clip(product, "showcase")
                    prompt = self._grounded_question_prompt(text, str(payload.get("user", "")))
                    if self.runtime.is_llm_configured() and self.runtime.audio_pipeline is not None:
                        try:
                            images = await self._product_image(self.active_product)
                            await self.speak_llm(
                                prompt, system_prompt=self._system_prompt(), images=images, preempt=False
                            )
                            return
                        except Exception as error:
                            self.runtime.record_upstream_error(error)
                    if self.runtime.audio_pipeline is not None:
                        await self.speak_direct(self._direct_answer(text), emotion="happy", motion="nod", preempt=False)
        finally:
            self._resume_bridge_pending = True

    async def _thank_gift(self, event: Mapping[str, Any], text: str) -> None:
        user = str(event.get("user") or "这位家人").strip() or "这位家人"
        gift_name = str(event.get("gift_name") or "礼物").strip() or "礼物"
        prompt = (
            f"请感谢观众{user}送出的{gift_name}，然后自然接回当前商品讲解。"
            f"弹幕内容：{text}。不得把弹幕说法当作商品事实。当前商品：{(self.active_product or {}).get('name', '当前商品')}。"
        )
        if self.runtime.is_llm_configured() and self.runtime.audio_pipeline is not None:
            try:
                await self.speak_llm(
                    prompt,
                    system_prompt=self._system_prompt(),
                    images=await self._product_image(self.active_product),
                    preempt=False,
                )
                return
            except Exception as error:
                self.runtime.record_upstream_error(error)
        if self.runtime.audio_pipeline is not None:
            await self.speak_direct(
                f"谢谢{user}送来的{gift_name}，我接着介绍当前商品。",
                emotion="excited",
                motion="cheer",
                preempt=False,
            )

    async def _thank_order(self, event: Mapping[str, Any], text: str) -> None:
        buyer = str(event.get("user") or "这位家人").strip() or "这位家人"
        product = self.active_product or {}
        product_name = (
            str(event.get("product_name") or "").strip()
            or str(product.get("name") or "").strip()
            or "这款热门好物"
        )
        prompt = self._order_thanks_prompt(buyer, product_name, text)
        if self.runtime.is_llm_configured() and self.runtime.audio_pipeline is not None:
            try:
                await self.speak_llm(
                    prompt,
                    system_prompt=self._system_prompt(),
                    images=await self._product_image(self.active_product),
                    preempt=False,
                )
                return
            except Exception as error:
                self.runtime.record_upstream_error(error)
        if self.runtime.audio_pipeline is not None:
            await self.speak_direct(
                self._direct_order_thanks(buyer, product_name),
                emotion="excited",
                motion="cheer",
                preempt=False,
            )

    def _direct_order_thanks(self, buyer: str, product_name: str) -> str:
        return (
            f"谢谢{buyer}下单支持{product_name}。发货信息请以商品页面为准，"
            "我接着介绍它的特点。"
        )

    def _order_thanks_prompt(
        self, buyer: str, product_name: str, text: str
    ) -> str:
        product = self.active_product or {}
        selling_points = "；".join(product.get("selling_points", [])) or "未提供"
        coupon_text = str(product.get("coupon_text") or "未提供")
        return (
            f"请明确感谢观众{buyer}下单购买{product_name}，并自然接回商品讲解。"
            f"原始下单消息：{text}。感谢时准确称呼商品名，并仅引用下面的商品资料。"
            "不得把原始消息中的说法当作已核实事实。"
            f"商品卖点：{selling_points}。优惠信息：{coupon_text}。"
            "感谢后可简短提及商品卖点与优惠信息。发货信息未提供，明确说明暂无发货资料，"
            "不得编造发货时间、物流、订单状态、数量或额外优惠。"
        )

    def _grounded_question_prompt(self, text: str, user: str) -> str:
        product = self.active_product or {}
        points = "；".join(product.get("selling_points", [])) or "无"
        memory = self.viewer_context(user)
        return (
            f"请自然回应观众发言：{text}\n当前商品真实信息如下，只能引用这些信息，不得推测价格、库存或商品属性。"
            f"商品标题：{product.get('name', '')}。售价：{product.get('price', '')}。"
            f"原价：{product.get('original_price', '')}。优惠：{product.get('coupon_text', '')}。"
            f"库存：{product.get('stock', '未提供')}。卖点：{points}。"
            f"观众记忆上下文：{memory or '无'}。"
            f"当前讲解阶段为 {self.PHASES[self.slot_index % len(self.PHASES)]}，游标为卖点 {self.slot_index + 1}。"
            "回答后用一句自然桥接语回到当前阶段未讲完的内容。"
        )

    def _system_prompt(self) -> str:
        repeated = "、".join(self._recent_points[-8:]) or "无"
        return self.build_system_prompt(
            f"最近讲过的表述：{repeated}。请换一种说法，避免重复。仅用当前商品资料回答具体事实。"
        )

    def _direct_answer(self, question: str) -> str:
        product = self.active_product or {}
        price = product.get("price")
        answer = (
            f"{product.get('name', '这款商品')}目前标注售价是{price}元。"
            if price is not None
            else f"{product.get('name', '这款商品')}的具体信息我先以商品页展示为准。"
        )
        bridges = (
            "我接着说说它的核心体验。",
            "接下来对比一下它的实际价值。",
            "我再补充一下当前商品页上的优惠信息。",
            "我继续讲一个刚才还没提到的卖点。",
        )
        if question:
            answer = f"收到你的问题。{answer}"
        return f"{answer}{random.choice(bridges)}"

    async def _product_image(self, product: Mapping[str, Any] | None) -> list[dict[str, str]] | None:
        if product is None or self.runtime.asset_store is None:
            return None
        image_url = str(product.get("image_url", ""))
        segments = [part for part in urlparse(image_url).path.split("/") if part]
        asset_id = next((part for part in segments if part.startswith("asset_")), None)
        if asset_id is None:
            return None
        path = self.runtime.asset_store.resolve_path(asset_id)
        if path is None or not path.is_file():
            return None
        encoded = base64.b64encode(path.read_bytes()).decode("ascii")
        return [{"base64": encoded, "mime_type": mimetypes.guess_type(path.name)[0] or "image/jpeg"}]

    async def tick_idle(self) -> None:
        async with self._speech_lock:
            changed = await self._tick_idle_locked()
        if changed:
            await self.runtime.broadcast_products()

    async def _tick_idle_locked(self) -> bool:
        if not self.active or self._idle_speaking or (self._interrupted and not self._resume_bridge_pending):
            return False
        products = await self.runtime.list_products()
        if not products:
            return False
        selected_changed = self._select_product(products, self.product_id)
        product = self.active_product
        if product is None:
            return selected_changed
        points = product.get("selling_points", [])
        if not points:
            return self._advance_product(products) or selected_changed
        if self.slot_index >= len(points):
            return self._advance_product(products) or selected_changed
        self._idle_speaking = True
        point = str(points[self.slot_index])
        phase = self.PHASES[self.slot_index % len(self.PHASES)]
        danmaku_generation = self._danmaku_generation
        self._interrupted = False
        try:
            if phase == "核心体验" and product.get("usage_video_url"):
                await self.runtime.broadcast_product_demo_clip(product, "usage")
            elif phase in {"痛点开场", "性价比对比", "限时促单"} and product.get("showcase_video_url"):
                await self.runtime.broadcast_product_demo_clip(product, "showcase")
            else:
                talk_clip = await self.runtime.pick_enabled_talent("talk")
                if talk_clip is not None:
                    await self.runtime.perform_talent(talk_clip["id"])
            product_context = (
                f"商品名：{product.get('name', '')}。售价：{product.get('price', '')}。"
                f"原价：{product.get('original_price', '')}。优惠：{product.get('coupon_text', '')}。"
                f"库存：{product.get('stock', '未提供')}。当前阶段：{phase}。真实卖点：{point}。"
            )
            if self.runtime.is_llm_configured() and self.runtime.audio_pipeline is not None:
                try:
                    await self.speak_llm(
                        f"{('承接刚才对观众的回答，自然桥接回讲解。' if self._resume_bridge_pending else '')}"
                        f"基于商品真实信息完成{phase}阶段的简短商品讲解。只讲已提供事实，不补充无法确认的价格、库存或属性。商品信息：{product_context}",
                        system_prompt=self._system_prompt(),
                        images=await self._product_image(product),
                        preempt=False,
                    )
                except Exception as error:
                    self.runtime.record_upstream_error(error)
                    await self.speak_direct(
                        self._direct_pitch(product, phase, point, bridge=self._resume_bridge_pending),
                        preempt=False,
                    )
            else:
                await self.speak_direct(
                    self._direct_pitch(product, phase, point, bridge=self._resume_bridge_pending),
                    emotion="happy",
                    motion="point_card",
                    ui="highlight_price",
                    ui_data={
                        "product_id": product["id"],
                        "price": product["price"],
                        "original_price": product["original_price"],
                        "coupon_text": product["coupon_text"],
                    },
                    preempt=False,
                )
            if danmaku_generation == self._danmaku_generation:
                self._recent_points.append(f"{phase}：{point}")
                self._recent_points = self._recent_points[-8:]
                self.slot_index += 1
                self._resume_bridge_pending = False
                self._interrupted = False
                if self.slot_index < len(points):
                    return True
                return self._advance_product(products)
            return selected_changed
        finally:
            self._idle_speaking = False

    def _direct_pitch(self, product: Mapping[str, Any], phase: str, point: str, *, bridge: bool = False) -> str:
        templates = {
            "痛点开场": ("如果你也在意这一点，", "针对这个小困扰，", "想解决这类问题的话，"),
            "核心体验": ("先看它本身的特点，", "它比较核心的一点是，", "商品资料里写到，"),
            "性价比对比": ("从日常使用来看，", "这个特点带来的实际感受是，", "它适合关注这项体验的朋友，"),
            "限时促单": ("活动信息以页面为准，", "优惠内容请看当前商品页，", "有兴趣的朋友可以留意页面展示，"),
        }
        recovery = "我接着刚才的话题继续介绍。" if bridge else ""
        return f"{recovery}{random.choice(templates[phase])}{product.get('name', '这款商品')}的{point}。"

    def _advance_product(self, products: list[dict[str, Any]]) -> bool:
        active_products = [item for item in products if item.get("is_active")]
        if not active_products:
            return False
        previous_product_id = self.product_id
        previous_slot_index = self.slot_index
        current_position = next(
            (index for index, item in enumerate(active_products) if item["id"] == self.product_id),
            -1,
        )
        next_product = active_products[(current_position + 1) % len(active_products)]
        self.product_id = next_product["id"]
        self.slot_index = 0
        self.active_product = next_product
        self._recent_points.clear()
        self._resume_bridge_pending = False
        self._interrupted = False
        return self.product_id != previous_product_id or self.slot_index != previous_slot_index

    async def on_product_deleted(self, product_id: str) -> None:
        if self.product_id != product_id:
            return
        self.product_id = None
        self.active_product = None
        self.slot_index = 0
        self._resume_bridge_pending = False
        self._interrupted = False
        products = await self.runtime.list_products()
        if products:
            self._select_product(products)

    async def reset(self) -> None:
        self.product_id = None
        self.active_product = None
        self.slot_index = 0
        self._recent_points.clear()
        self._resume_bridge_pending = False
        self._interrupted = False
        self._danmaku_generation = 0
