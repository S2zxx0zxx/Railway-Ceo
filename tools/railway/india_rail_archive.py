"""Verify that each locally selected territory component is an exact archive member.

Only local streaming reads; no extraction, geometry export or network access.
RAR support needs the locally installed rarfile package and its configured
decompression backend. Missing support is a blocking error, never a bypass.
"""
from __future__ import annotations

import hashlib
from pathlib import Path, PurePosixPath
import zipfile

from india_rail_territory import TerritoryError

COMPONENTS = {".shp", ".shx", ".dbf", ".prj"}


def _member_name(name: str) -> str:
    normalized = name.replace("\\", "/")
    parts = normalized.split("/")
    if (not normalized or normalized.startswith("/") or ":" in normalized
            or any(p in ("", ".", "..") for p in parts)):
        raise TerritoryError("Unsafe territory archive member path")
    return normalized


def _hash_stream(stream) -> str:
    digest = hashlib.sha256()
    while chunk := stream.read(1024 * 1024):
        digest.update(chunk)
    return digest.hexdigest()


def verify_archive_members(archive: Path, shp_path: Path, component_hashes: dict,
                           component_members: dict) -> None:
    """Bind all four local components to unambiguous members of one archive layer."""
    if not isinstance(component_members, dict) or set(component_members) != COMPONENTS:
        raise TerritoryError("Exact territory archive component member mapping required")
    if not isinstance(component_hashes, dict) or set(component_hashes) != COMPONENTS:
        raise TerritoryError("Exact territory component hashes required")
    if any(not isinstance(value, str) for value in component_members.values()):
        raise TerritoryError("Invalid territory archive member mapping")
    selected = {suffix: _member_name(name) for suffix, name in component_members.items()}
    stems = set()
    for suffix, name in selected.items():
        member = PurePosixPath(name)
        if member.suffix.lower() != suffix:
            raise TerritoryError("Territory archive member extension mismatch")
        stems.add(str(member.with_suffix("")).casefold())
    if len(stems) != 1:
        raise TerritoryError("Territory components do not belong to the same archive layer")
    try:
        if zipfile.is_zipfile(archive):
            reader = zipfile.ZipFile(archive)
        else:
            with archive.open("rb") as stream:
                signature = stream.read(8)
            if not signature.startswith(b"Rar!\x1a\x07"):
                raise TerritoryError("Unsupported territory archive format")
            try:
                import rarfile
            except ImportError as exc:
                raise TerritoryError("Local RAR reader unavailable; install verified rarfile and backend") from exc
            reader = rarfile.RarFile(archive)
        with reader:
            entries = {}
            for entry in reader.infolist():
                if entry.is_dir():
                    continue
                name = _member_name(entry.filename)
                key = name.casefold()
                if key in entries:
                    raise TerritoryError("Ambiguous duplicate territory archive member")
                entries[key] = (name, entry)
            for suffix, name in selected.items():
                match = entries.get(name.casefold())
                if match is None or match[0] != name:
                    raise TerritoryError("Selected territory archive member missing")
                entry = match[1]
                local = shp_path.with_suffix(suffix)
                if not local.is_file() or entry.file_size != local.stat().st_size:
                    raise TerritoryError("Territory archive/local component size mismatch")
                expected = component_hashes[suffix]
                if not isinstance(expected, str) or len(expected) != 64:
                    raise TerritoryError("Invalid territory component SHA-256")
                with reader.open(entry) as stream:
                    actual = _hash_stream(stream)
                with local.open("rb") as stream:
                    local_hash = _hash_stream(stream)
                if actual != expected.lower() or local_hash != actual:
                    raise TerritoryError("Territory archive/local component checksum mismatch")
    except TerritoryError:
        raise
    except Exception as exc:
        raise TerritoryError("Territory archive member verification failed") from exc
