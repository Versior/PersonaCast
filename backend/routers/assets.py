from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, File, Form, Request, UploadFile

from backend.routers import get_runtime, ok_response
from backend.schemas import AssetCategory

router = APIRouter()


@router.post("/api/assets/upload", status_code=201)
async def upload_asset(
    request: Request,
    file: Annotated[UploadFile, File(...)],
    category: Annotated[AssetCategory, Form(...)],
):
    runtime = get_runtime(request)
    result = await runtime.upload_asset(category, file)
    return ok_response(result, 201)
