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
        self._recent_points: list[str] = []
        self._last_spotlight_id: str | None = None

    async def on_enter(self) -> None:
        await super().on_enter()
        self._interrupted = False
        self._resume_bridge_pending = False
        self._danmaku_generation = 0
        products = await self.runtime.list_products()
        if products:
            self._select_product(products, self.product_id)

    async def on_exit(self) -> None:
        self._interrupted = True
        self._idle_speaking = False
        await super().on_exit()

    def _select_product(self, products: list[dict[str, Any]], preferred_id: str | None = None) -> None:
        product = next((item for item in products if item["id"] == preferred_id), None)
        if product is None:
            product = next((item for item in products if item.get("is_active")), products[0])
            self.slot_index = 0
        if self.product_id != product["id"]:
            self.slot_index = min(self.slot_index, max(len(product["selling_points"]) - 1, 0))
            self._recent_points.clear()
        self.product_id = product["id"]
        self.active_product = product
        if self._last_spotlight_id != product["id"]:
            self._last_spotlight_id = product["id"]
            asyncio.create_task(self.runtime.broadcast_products())

    async def on_danmaku(self, event: Mapping[str, Any]) -> None:
        payload = dict(event)
        event_type = str(payload.get("event_type", "chat"))
        if event_type == "like":
            return
        text = str(payload.get("text", "")).strip()
        if not text or not self.active:
            return
        self._danmaku_generation += 1
        self._interrupted = True
        try:
            if event_type == "order":
                if (
                    payload.get("priority") == "P0" or self._idle_speaking
                ) and self.runtime.audio_pipeline is not None:
                    await self.runtime.audio_pipeline.interrupt(reason="danmaku_p0")
                await self._thank_order(payload, text)
                return
            if (payload.get("priority") == "P0" or self._idle_speaking) and self.runtime.audio_pipeline is not None:
                reason = "danmaku_p0" if payload.get("priority") == "P0" else "user_barge_in"
                await self.runtime.audio_pipeline.interrupt(reason=reason)
            prompt = self._grounded_question_prompt(text, str(payload.get("user", "")))
            if self.runtime.is_llm_configured() and self.runtime.audio_pipeline is not None:
                try:
                    images = await self._product_image(self.active_product)
                    await self.speak_llm(prompt, system_prompt=self._system_prompt(), images=images)
                    return
                except Exception as error:
                    self.runtime.record_upstream_error(error)
            if self.runtime.audio_pipeline is not None:
                await self.speak_direct(self._direct_answer(text), emotion="happy", motion="nod")
        finally:
            self._resume_bridge_pending = True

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
                )
                return
            except Exception as error:
                self.runtime.record_upstream_error(error)
        if self.runtime.audio_pipeline is not None:
            await self.speak_direct(
                self._direct_order_thanks(buyer, product_name),
                emotion="excited",
                motion="cheer",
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
            f"请回答观众问题：{text}\n当前商品真实信息如下，只能引用这些信息，不得推测价格、库存或商品属性。"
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
        if not self.active or self._idle_speaking or (self._interrupted and not self._resume_bridge_pending):
            return
        products = await self.runtime.list_products()
        if not products:
            return
        self._select_product(products, self.product_id)
        product = self.active_product
        if product is None:
            return
        points = product.get("selling_points", [])
        if not points:
            self._advance_product(products)
            return
        if self.slot_index >= len(points):
            self._advance_product(products)
            return
        self._idle_speaking = True
        point = str(points[self.slot_index])
        phase = self.PHASES[self.slot_index % len(self.PHASES)]
        danmaku_generation = self._danmaku_generation
        self._interrupted = False
        try:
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
                    )
                except Exception as error:
                    self.runtime.record_upstream_error(error)
                    await self.speak_direct(
                        self._direct_pitch(product, phase, point, bridge=self._resume_bridge_pending)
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
                )
            if danmaku_generation == self._danmaku_generation:
                self._recent_points.append(f"{phase}：{point}")
                self._recent_points = self._recent_points[-8:]
                self.slot_index += 1
                self._resume_bridge_pending = False
                self._interrupted = False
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

    def _advance_product(self, products: list[dict[str, Any]]) -> None:
        current_position = next((index for index, item in enumerate(products) if item["id"] == self.product_id), -1)
        next_product = products[(current_position + 1) % len(products)]
        self.product_id = next_product["id"]
        self.slot_index = 0
        self.active_product = next_product
        self._recent_points.clear()
        self._last_spotlight_id = None
        self._resume_bridge_pending = False
        self._interrupted = False
        self._danmaku_generation = 0

    async def on_product_deleted(self, product_id: str) -> None:
        if self.product_id != product_id:
            return
        self.product_id = None
        self.active_product = None
        self.slot_index = 0
        products = await self.runtime.list_products()
        if products:
            self._select_product(products)

    async def reset(self) -> None:
        self.product_id = None
        self.active_product = None
        self.slot_index = 0
        self._recent_points.clear()
        self._last_spotlight_id = None
        self._resume_bridge_pending = False
        self._interrupted = False
        self._danmaku_generation = 0
