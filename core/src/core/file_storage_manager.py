# Copyright 2025 DataRobot, Inc.
#
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
#   http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.

"""Centralized file storage management for uploaded datasets."""

from __future__ import annotations

import json
import logging
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)


class StoredFileInfo(BaseModel):
    """Metadata record for a stored original upload file."""

    file_hash: str
    original_name: str
    content_type: str | None = None
    size: int = 0
    upload_timestamp: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc)
    )
    storage_rel_path: str
    dataset_names: list[str] = Field(default_factory=list)

    @property
    def extension(self) -> str:
        return Path(self.original_name).suffix.lower()


class FileStorageManager:
    """Persistent disk-backed storage for original uploaded dataset files.

    Directory layout::

        {base_path}/uploads/{user_id}/
            {file_hash[:2]}/
                {file_hash}/
                    {original_filename}
            .manifest.json          # per-user metadata index

    Files are deduplicated by SHA-256 hash: re-uploading the same file
    (same content) by the same user reuses the already-stored copy.
    """

    def __init__(self, base_path: str | Path = "data") -> None:
        self._base_path = Path(base_path).resolve()
        self._uploads_root = self._base_path / "uploads"

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def store_file(
        self,
        file_bytes: bytes,
        original_name: str,
        file_hash: str,
        user_id: str,
        content_type: str | None = None,
        dataset_name: str | None = None,
    ) -> StoredFileInfo:
        """Store an uploaded file's bytes on disk.

        Returns a ``StoredFileInfo`` describing the stored copy.
        If a file with the same hash already exists for this user, the
        existing record is returned (the bytes are *not* written again).
        """
        user_dir = self._user_dir(user_id)
        hash_dir = self._hash_dir(user_dir, file_hash)
        dest = hash_dir / original_name

        existing = self._load_manifest(user_dir)

        if file_hash in existing:
            info = existing[file_hash]
            if dataset_name and dataset_name not in info.dataset_names:
                info.dataset_names.append(dataset_name)
                self._save_manifest(user_dir, existing)
            return info

        hash_dir.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(file_bytes)
        logger.info(
            "Stored uploaded file at %s (hash=%s, user=%s)",
            dest,
            file_hash[:12],
            user_id,
        )

        rel_path = str(dest.relative_to(self._uploads_root))
        info = StoredFileInfo(
            file_hash=file_hash,
            original_name=original_name,
            content_type=content_type,
            size=len(file_bytes),
            upload_timestamp=datetime.now(timezone.utc),
            storage_rel_path=rel_path,
            dataset_names=[dataset_name] if dataset_name else [],
        )
        existing[file_hash] = info
        self._save_manifest(user_dir, existing)
        return info

    def get_file_path(self, file_hash: str, user_id: str) -> Path | None:
        """Return the absolute path to the stored file, or ``None``."""
        manifest = self._load_manifest(self._user_dir(user_id))
        info = manifest.get(file_hash)
        if info is None:
            return None
        path = self._uploads_root / info.storage_rel_path
        return path if path.exists() else None

    def get_metadata(self, file_hash: str, user_id: str) -> StoredFileInfo | None:
        """Return stored metadata for a given hash, or ``None``."""
        return self._load_manifest(self._user_dir(user_id)).get(file_hash)

    def list_files(self, user_id: str) -> list[StoredFileInfo]:
        """Return all stored file records for *user_id*."""
        return list(self._load_manifest(self._user_dir(user_id)).values())

    def remove_dataset_reference(
        self, file_hash: str, dataset_name: str, user_id: str
    ) -> None:
        """Remove a dataset reference from a file record.

        When the last reference is removed the underlying file is deleted
        from disk.
        """
        user_dir = self._user_dir(user_id)
        manifest = self._load_manifest(user_dir)
        info = manifest.get(file_hash)
        if info is None:
            return

        if dataset_name in info.dataset_names:
            info.dataset_names.remove(dataset_name)

        if not info.dataset_names:
            self._delete_file(file_hash, user_dir, manifest)
        else:
            manifest[file_hash] = info
            self._save_manifest(user_dir, manifest)

    def cleanup_orphaned(self, user_id: str, known_hashes: set[str]) -> int:
        """Remove stored files whose hash is not in *known_hashes*.

        Returns the number of files removed.
        """
        user_dir = self._user_dir(user_id)
        manifest = self._load_manifest(user_dir)
        removed = 0
        for fhash in list(manifest.keys()):
            if fhash not in known_hashes:
                self._delete_file(fhash, user_dir, manifest)
                removed += 1
        return removed

    def file_exists(self, file_hash: str, user_id: str) -> bool:
        """Return ``True`` if a file with *file_hash* is already stored."""
        return file_hash in self._load_manifest(self._user_dir(user_id))

    # ------------------------------------------------------------------
    # Internals
    # ------------------------------------------------------------------

    def _user_dir(self, user_id: str) -> Path:
        return self._uploads_root / user_id

    @staticmethod
    def _hash_dir(user_dir: Path, file_hash: str) -> Path:
        return user_dir / file_hash[:2] / file_hash

    @staticmethod
    def _manifest_path(user_dir: Path) -> Path:
        return user_dir / ".manifest.json"

    def _load_manifest(self, user_dir: Path) -> dict[str, StoredFileInfo]:
        path = self._manifest_path(user_dir)
        if not path.exists():
            return {}
        try:
            raw = json.loads(path.read_text("utf-8"))
            return {k: StoredFileInfo(**v) for k, v in raw.items()}
        except (json.JSONDecodeError, KeyError, TypeError) as exc:
            logger.warning("Corrupt manifest at %s: %s", path, exc)
            return {}

    def _save_manifest(
        self, user_dir: Path, manifest: dict[str, StoredFileInfo]
    ) -> None:
        user_dir.mkdir(parents=True, exist_ok=True)
        raw: dict[str, dict[str, Any]] = {
            k: v.model_dump(mode="json") for k, v in manifest.items()
        }
        path = self._manifest_path(user_dir)
        path.write_text(json.dumps(raw, indent=2, default=str), "utf-8")

    def _delete_file(
        self,
        file_hash: str,
        user_dir: Path,
        manifest: dict[str, StoredFileInfo],
    ) -> None:
        info = manifest.pop(file_hash, None)
        if info is None:
            return
        hash_dir = self._hash_dir(user_dir, file_hash)
        if hash_dir.exists():
            shutil.rmtree(hash_dir, ignore_errors=True)
            logger.info(
                "Removed stored file %s (hash=%s)", info.original_name, file_hash[:12]
            )
        else:
            logger.warning("Stored file directory missing: %s", hash_dir)
        self._save_manifest(user_dir, manifest)
