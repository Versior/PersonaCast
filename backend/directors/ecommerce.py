from __future__ import annotations

import base64
import mimetypes
from pathlib import Path
from typing import Any, Mapping
from urllib.parse import urlparse

from backend.schemas import Product
from backend.directors.base import BaseDirector, SYSTEM_PROMPT_CONSTRAINT, model_data


class EcommerceDirector(BaseDirector):
    mode = "ECOMMERCE"

    def __init__(self, runtime: Any) -> None:
        super().__init__(runtime)
        self.product_id: str | None = None
        self.slot_index = 0
        self.active_product: dict[str, Any] | None = None
        self._idle_speaking = False
        self._interrupted = False
        self._recent_points: list[str] = []
        self._last_spotlight_id: str | None = None

    async def on_enter(self) -> None:
        await super().on_enter()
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
            broadcaster = getattr(self.runtime, "_broadcast_products", None)
            if broadcaster is not None:
                import asyncio

                asyncio.create_task(broadcaster())

    async def on_danmaku(self, event: Mapping[str, Any] | Any) -> None:
        payload = model_data(event) if hasattr(event, "model_dump") else dict(event) if isinstance(event, Mapping) else vars(event)
        text = str(payload.get("text", "")).strip()
        if not text or not self.active:
            return
        self._interrupted = True
        if payload.get("priority") == "P0" and self.runtime.audio_pipeline is not None:
            await self.runtime.audio_pipeline.interrupt(reason="danmaku_p0")
        prompt = self._grounded_question_prompt(text)
        images = await self._product_image(self.active_product)
        try:
            await self.speak_llm(prompt, system_prompt=self._system_prompt(), images=images)
        finally:
            self._interrupted = False

    def _grounded_question_prompt(self, text: str) -> str:
        product = self.active_product or {}
        points = "；".join(product.get("selling_points", [])) or "无"
        return (
            f"请回答观众问题：{text}\n当前商品真实信息如下，只能引用这些信息，不得推测价格、库存或商品属性。"
            f"商品标题：{product.get('name', '')}。售价：{product.get('price', '')}。"
            f"原价：{product.get('original_price', '')}。优惠：{product.get('coupon_text', '')}。"
            f"库存：{product.get('stock', '未提供')}。卖点：{points}。"
            f"当前讲解游标为卖点 {self.slot_index + 1}。回答后自然回到尚未讲完的卖点。"
        )

    def _system_prompt(self) -> str:
        repeated = "、".join(self._recent_points[-6:]) or "无"
        return f"{SYSTEM_PROMPT_CONSTRAINT}\n最近讲过的表述：{repeated}。请换一种说法，避免重复。仅用当前商品资料回答具体事实。"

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
        if not self.active or self._idle_speaking or self._interrupted:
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
        try:
            await self.speak_direct(
                f"{product['name']}的一个特点是，{point}。",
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
            if not self._interrupted:
                self._recent_points.append(point)
                self._recent_points = self._recent_points[-8:]
                self.slot_index += 1
        finally:
            self._idle_speaking = False

    def _advance_product(self, products: list[dict[str, Any]]) -> None:
        current_position = next((index for index, item in enumerate(products) if item["id"] == self.product_id), -1)
        next_product = products[(current_position + 1) % len(products)]
        self.product_id = next_product["id"]
        self.slot_index = 0
        self.active_product = next_product
        self._recent_points.clear()
        self._last_spotlight_id = None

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
