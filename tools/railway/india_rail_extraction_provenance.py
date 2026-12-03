"""Private MAP-02 output identity helpers. No geography or approval decisions."""
from __future__ import annotations

import hashlib
from pathlib import Path


def sha256(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def output_identity(path: Path) -> dict:
    """Hash/count exactly the retained JSONL bytes in one streaming pass."""
    digest = hashlib.sha256()
    size = records = 0
    last = b""
    with path.open("rb") as stream:
        while chunk := stream.read(1024 * 1024):
            digest.update(chunk)
            size += len(chunk)
            records += chunk.count(b"\n")
            last = chunk[-1:]
    if size and last != b"\n":
        raise ValueError("Prior MAP-02 output has an incomplete final record")
    return {"outputSha256": digest.hexdigest(),
            "outputBytes": size, "outputRecords": records}


def validate_prior_extraction(prior: object, basis: dict, output: Path) -> None:
    """Refuse stale results; callers leave both records intact for local review."""
    if (type(prior) is not dict or
            type(prior.get("schemaVersion")) is not int or prior["schemaVersion"] != 1 or
            prior.get("referenceClosurePassed") is not True or
            any(prior.get(key) != value for key, value in basis.items())):
        raise ValueError(
            "Prior MAP-02 provenance is missing or changed; preserve both files and use a new private output directory"
        )
    identity = output_identity(output)
    if (type(prior.get("outputBytes")) is not int or
            type(prior.get("outputRecords")) is not int or
            any(prior.get(key) != value for key, value in identity.items())):
        raise ValueError("Prior MAP-02 output or its record accounting changed; refusing overwrite")
