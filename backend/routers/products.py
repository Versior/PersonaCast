from __future__ import annotations

from fastapi import APIRouter, Request

from backend.routers import get_runtime, ok_response
from backend.schemas import ProductCreateRequest, ProductId, ProductUpdateRequest

router = APIRouter()


@router.get("/api/products")
async def list_products(request: Request):
    runtime = get_runtime(request)
    return ok_response({"products": await runtime.list_products()})


@router.post("/api/products", status_code=201)
async def create_product(request: Request, body: ProductCreateRequest):
    runtime = get_runtime(request)
    product = await runtime.create_product(body)
    return ok_response({"product": product}, 201)


@router.post("/api/products/{product_id}/select")
async def select_product(request: Request, product_id: ProductId):
    runtime = get_runtime(request)
    return ok_response(await runtime.select_product(product_id))


@router.put("/api/products/{product_id}")
async def update_product(request: Request, product_id: ProductId, body: ProductUpdateRequest):
    runtime = get_runtime(request)
    product = await runtime.update_product(product_id, body)
    return ok_response({"product": product})


@router.delete("/api/products/{product_id}")
async def delete_product(request: Request, product_id: ProductId):
    runtime = get_runtime(request)
    await runtime.delete_product(product_id)
    return ok_response({"deleted_id": product_id})
