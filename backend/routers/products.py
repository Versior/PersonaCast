from __future__ import annotations

from fastapi import APIRouter, Request

from backend.routers import dump_model, get_runtime, invoke, ok_response
from backend.schemas import ProductCreateRequest, ProductId, ProductUpdateRequest

router = APIRouter()


@router.get("/api/products")
async def list_products(request: Request):
    runtime = get_runtime(request)
    return ok_response({"products": await invoke(runtime.list_products)})


@router.post("/api/products", status_code=201)
async def create_product(request: Request, body: ProductCreateRequest):
    runtime = get_runtime(request)
    product = await invoke(runtime.create_product, dump_model(body, exclude_none=True))
    return ok_response({"product": product}, 201)


@router.put("/api/products/{product_id}")
async def update_product(request: Request, product_id: ProductId, body: ProductUpdateRequest):
    runtime = get_runtime(request)
    product = await invoke(runtime.update_product, product_id, dump_model(body))
    return ok_response({"product": product})


@router.delete("/api/products/{product_id}")
async def delete_product(request: Request, product_id: ProductId):
    runtime = get_runtime(request)
    await invoke(runtime.delete_product, product_id)
    return ok_response({"deleted_id": product_id})
