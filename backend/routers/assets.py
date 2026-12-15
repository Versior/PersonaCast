from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, File, Form, Request, UploadFile

from backend.routers import api_error, get_runtime, invoke, ok_response
from backend.schemas import AssetCategory

router = APIRouter()


@router.post("/api/assets/upload", status_code=201)
async def upload_asset(
    request: Request,
    file: Annotated[UploadFile, File(...)],
    category: Annotated[AssetCategory, Form(...)],
):
    runtime = get_runtime(request)
    if not file.filename:
        raise api_error("INVALID_ARGUMENT", "上传文件必须包含文件名")
    asset_store = getattr(runtime, "asset_store", None)
    if asset_store is not None:
        result = await invoke(asset_store.save_upload, file, category, file.filename)
    else:
        result = await invoke(runtime.upload_asset, category, file)
    if not isinstance(result, dict):
        raise RuntimeError("asset_upload_invalid_result")
    result = {
        "asset_id": result.get("asset_id"),
        "category": result.get("category"),
        "filename": result.get("filename"),
        "url": result.get("url"),
        "size_bytes": result.get("size_bytes"),
    }
    return ok_response(result, 201)
