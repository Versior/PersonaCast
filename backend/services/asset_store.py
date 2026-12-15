from __future__ import annotations

import asyncio
import io
import json
import logging
import os
import random
import re
import shutil
import threading
import time
import zipfile
from pathlib import Path, PureWindowsPath
from typing import Any, BinaryIO, Mapping

from backend.config_store import _data_directory

LOGGER = logging.getLogger(__name__)

ALLOWED_EXTENSIONS: dict[str, set[str]] = {
    "vrm": {".vrm"}, "live2d": {".zip"},
    "real_video": {".mp4", ".webm", ".mov"},
    "real_image": {".png", ".jpg", ".jpeg", ".webp"},
    "product_image": {".png", ".jpg", ".jpeg", ".webp"},
    "bgm": {".mp3", ".wav", ".m4a", ".aac", ".ogg"},
    "background": {".png", ".jpg", ".jpeg", ".webp", ".mp4", ".webm"},
    "action_clip": {".mp4", ".webm"},
}
SIZE_LIMITS: dict[str, int] = {
    "vrm": 256 * 1024 * 1024, "live2d": 256 * 1024 * 1024,
    "real_video": 512 * 1024 * 1024, "real_image": 32 * 1024 * 1024,
    "product_image": 32 * 1024 * 1024, "bgm": 128 * 1024 * 1024,
    "background": 512 * 1024 * 1024, "action_clip": 512 * 1024 * 1024,
}


def _ulid(prefix: str) -> str:
    alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
    value = (int(time.time() * 1000) << 80) | random.getrandbits(80)
    chars: list[str] = []
    for _ in range(26):
        chars.append(alphabet[value & 31])
        value >>= 5
    return prefix + "".join(reversed(chars))


class AssetValidationError(ValueError):
    """Raised when an uploaded asset violates category or archive constraints."""


class AssetStore:
    def __init__(self, data_dir: str | Path | None = None, base_url: str = "http://127.0.0.1:8765") -> None:
        self.data_dir = Path(data_dir).expanduser().absolute() if data_dir else _data_directory()
        self.assets_dir = self.data_dir / "assets"
        self.assets_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.index_path = self.assets_dir / "assets_index.json"
        self.legacy_index_path = self.assets_dir / "index.json"
        self.base_url = base_url.rstrip("/")
        self._lock = asyncio.Lock()
        self._thread_lock = threading.RLock()
        self._index = self._load_index()

    def _load_index(self) -> dict[str, dict[str, Any]]:
        for path in (self.index_path, self.legacy_index_path):
            try:
                value = json.loads(path.read_text(encoding="utf-8"))
                if isinstance(value, dict):
                    return value
            except (FileNotFoundError, OSError, json.JSONDecodeError):
                continue
        return {}

    def _write_json_atomically(self, target: Path, encoded: str) -> None:
        temporary = target.with_name(f".{target.name}.{_ulid('tmp_')}")
        flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
        descriptor = os.open(temporary, flags, 0o600)
        try:
            with os.fdopen(descriptor, "w", encoding="utf-8", newline="\n") as output:
                output.write(encoded)
                output.flush()
                os.fsync(output.fileno())
            os.replace(temporary, target)
        except BaseException:
            temporary.unlink(missing_ok=True)
            raise

    def _save_index_sync(self) -> None:
        encoded = json.dumps(self._index, ensure_ascii=False, indent=2, allow_nan=False)
        self._write_json_atomically(self.index_path, encoded)
        self._write_json_atomically(self.legacy_index_path, encoded)

    @staticmethod
    def sanitize_filename(filename: str) -> str:
        value = os.path.basename(str(filename)).replace("\\", "_").replace("/", "_")
        value = re.sub(r"[\x00-\x1f\x7f]", "_", value).strip(" .")
        value = re.sub(r"[^A-Za-z0-9._()\-\u4e00-\u9fff ]", "_", value)
        if not value or value in {".", ".."}:
            raise AssetValidationError("文件名非法")
        return value[:240]

    def _validate(self, category: str, filename: str, size: int) -> tuple[str, int]:
        if category not in ALLOWED_EXTENSIONS:
            raise AssetValidationError("资产类别不支持")
        safe_name = self.sanitize_filename(filename)
        extension = Path(safe_name).suffix.lower()
        if extension not in ALLOWED_EXTENSIONS[category]:
            raise AssetValidationError("文件类型不支持")
        limit = SIZE_LIMITS[category]
        if size > limit:
            raise AssetValidationError("文件超过大小限制")
        return safe_name, limit

    async def save_upload(
        self,
        file: bytes | BinaryIO | Any,
        category: str | Any,
        filename: str | None = None,
    ) -> dict[str, Any]:
        if filename is None and isinstance(file, str) and file in ALLOWED_EXTENSIONS:
            category_name = file
            upload_obj = category
            category = category_name
            file = upload_obj
            filename = getattr(upload_obj, "filename", None)
        if filename is None:
            raise AssetValidationError("缺少上传文件名")
        category = str(category)
        safe_name, limit = self._validate(category, filename, 0)
        asset_id = _ulid("asset_")
        directory = self.assets_dir / category / asset_id
        directory.mkdir(parents=True, exist_ok=False)
        stored = directory / safe_name
        try:
            size_bytes = await self._stream_upload(file, stored, limit)
            main_path = stored
            if category == "live2d":
                relative_model_path = self._extract_live2d(stored, directory)
                main_path = directory / relative_model_path
            relative_main_path = main_path.relative_to(directory).as_posix()
            record = {
                "asset_id": asset_id, "category": category, "filename": safe_name,
                "url": f"{self.base_url}/media/{category}/{asset_id}/{relative_main_path}",
                "size_bytes": size_bytes, "stored_path": str(directory),
                "main_path": str(main_path),
                "created_at_ms": time.time_ns() // 1_000_000,
            }
            async with self._lock:
                self._index[asset_id] = record
                try:
                    with self._thread_lock:
                        self._save_index_sync()
                except BaseException:
                    self._index.pop(asset_id, None)
                    raise
            return dict(record)
        except BaseException:
            try:
                shutil.rmtree(directory)
            except OSError:
                LOGGER.exception("failed to clean incomplete asset directory")
            raise

    async def _stream_upload(self, source: bytes | BinaryIO | Any, destination: Path, limit: int) -> int:
        if isinstance(source, bytes):
            source = io.BytesIO(source)
        if not hasattr(source, "read"):
            raise AssetValidationError("上传内容无效")
        total = 0
        with destination.open("xb") as output:
            while True:
                chunk = source.read(min(1024 * 1024, limit + 1 - total))
                if hasattr(chunk, "__await__"):
                    chunk = await chunk
                if not chunk:
                    break
                chunk = bytes(chunk)
                total += len(chunk)
                if total > limit:
                    raise AssetValidationError("文件超过大小限制")
                output.write(chunk)
            output.flush()
            os.fsync(output.fileno())
        return total

    async def upload(self, category: str, file: Any) -> dict[str, Any]:
        return await self.save_upload(category, file)

    def _extract_live2d(self, archive: Path, destination: Path) -> str:
        max_files = 500
        max_total = 256 * 1024 * 1024
        try:
            with zipfile.ZipFile(archive) as zf:
                members = zf.infolist()
                if len(members) > max_files:
                    raise AssetValidationError("ZIP 文件数量超限")
                total = 0
                safe_members: list[tuple[zipfile.ZipInfo, Path]] = []
                for member in members:
                    name = member.filename.replace("\\", "/")
                    windows_name = PureWindowsPath(name)
                    path_parts = tuple(part for part in name.split("/") if part)
                    if windows_name.drive or windows_name.root or name.startswith("/") or ".." in path_parts:
                        raise AssetValidationError("ZIP 包含非法路径")
                    target = (destination / name).resolve()
                    if target != destination.resolve() and destination.resolve() not in target.parents:
                        raise AssetValidationError("ZIP 包含非法路径")
                    if target == archive.resolve():
                        raise AssetValidationError("ZIP 条目覆盖上传文件")
                    total += member.file_size
                    if total > max_total:
                        raise AssetValidationError("ZIP 解压后超过大小限制")
                    safe_members.append((member, target))
                model_path: Path | None = None
                for member, target in safe_members:
                    if member.is_dir():
                        target.mkdir(parents=True, exist_ok=True)
                        continue
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with zf.open(member) as source, target.open("wb") as output:
                        shutil.copyfileobj(source, output, length=1024 * 1024)
                    if target.name.lower().endswith(".model3.json"):
                        model_path = target
                if model_path is None:
                    raise AssetValidationError("Live2D ZIP 缺少 model3.json")
                return str(model_path.relative_to(destination))
        except zipfile.BadZipFile as exc:
            raise AssetValidationError("ZIP 文件无效") from exc
        finally:
            archive.unlink(missing_ok=True)

    def list_assets(self, category: str | None = None) -> list[dict[str, Any]]:
        values = list(self._index.values())
        if category is not None:
            values = [item for item in values if item.get("category") == category]
        return sorted((dict(item) for item in values), key=lambda item: item.get("created_at_ms", 0))

    def list(self, category: str | None = None) -> list[dict[str, Any]]:
        return self.list_assets(category)

    def get_asset(self, asset_id: str) -> dict[str, Any] | None:
        record = self._index.get(asset_id)
        return dict(record) if record else None

    def get(self, asset_id: str) -> dict[str, Any] | None:
        return self.get_asset(asset_id)

    def resolve_path(self, asset_id: str) -> Path | None:
        record = self._index.get(asset_id)
        if not record:
            return None
        path = Path(str(record.get("stored_path", ""))).resolve()
        root = self.assets_dir.resolve()
        if path != root and root not in path.parents:
            return None
        if not path.is_dir():
            return None
        main_path = record.get("main_path")
        if isinstance(main_path, str):
            candidate = Path(main_path).resolve()
            if candidate.is_file() and root in candidate.parents:
                return candidate
        filename = record.get("filename")
        if isinstance(filename, str):
            candidate = (path / filename).resolve()
            if candidate.is_file() and root in candidate.parents:
                return candidate
        return None

    def resolve(self, asset_id: str) -> Path | None:
        return self.resolve_path(asset_id)

    async def delete_asset(self, asset_id: str) -> bool:
        async with self._lock:
            record = self._index.pop(asset_id, None)
            if record is None:
                return False
            directory = Path(str(record.get("stored_path", ""))).resolve()
            root = self.assets_dir.resolve()
            if root == directory or root not in directory.parents:
                self._index[asset_id] = record
                raise AssetValidationError("资产路径非法")
            try:
                shutil.rmtree(directory)
            except OSError:
                self._index[asset_id] = record
                raise
            with self._thread_lock:
                self._save_index_sync()
            return True

    async def delete(self, asset_id: str) -> bool:
        return await self.delete_asset(asset_id)

    def serving_url(self, asset_id: str) -> str | None:
        record = self._index.get(asset_id)
        return str(record["url"]) if record else None

    def close(self) -> None:
        with self._thread_lock:
            self._save_index_sync()
