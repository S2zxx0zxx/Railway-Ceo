#!/usr/bin/env python3
"""Restore only the exact missing pinned resource to an isolated installed wheel.
Never modify the upstream checkout, fabricate a workbook, or replace conflicting bytes.
"""
import argparse
import hashlib
import json
import shutil
from pathlib import Path
import subprocess
import sysconfig

PIN = "aecad5e702403c3a39947e7668af54ebfaefddd5"
TREE = "d05bc45192ce2f2fafa5719df467db793419fa22"
REL = Path("resources/powertrains/reversible_energy_storages/Kokam_NMC_75Ah.xlsx")
BLOB = "33fbdf8f656ca47cabc88b4f6ee21c50a9f27bc5"
SIZE = 25350

def sha(data):
    return hashlib.sha256(data).hexdigest()

def git(root, *args):
    return subprocess.check_output(["git", "-C", str(root), *args], text=True).strip()

def require(ok, message):
    if not ok:
        raise ValueError(message)

def restore(source, target):
    data = source.read_bytes()
    require(len(data) == SIZE, "unexpected pinned workbook length")
    require(hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest() == BLOB, "pinned workbook blob mismatch")
    require(not target.is_symlink(), "refuse symlink target")
    if target.exists():
        require(target.read_bytes() == data, "installed resource differs from pinned bytes")
        state = "already-present-identical"
    else:
        target.parent.mkdir(parents=True, exist_ok=True)
        # Exclusive create: no overwrite of a racing or preexisting file.
        with target.open("xb") as output:
            output.write(data)
        state = "restored-pinned-resource"
    require(target.read_bytes() == data, "resource verification after recovery failed")
    return {"path": REL.as_posix(), "gitBlob": BLOB, "bytes": SIZE, "sha256": sha(data), "status": state}

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--checkout", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    args = p.parse_args()
    root = args.checkout.resolve()
    require(git(root, "rev-parse", "HEAD") == PIN and git(root, "rev-parse", "HEAD^{tree}") == TREE, "wrong upstream pin")
    require(not git(root, "status", "--porcelain", "--untracked-files=no"), "modified tracked source")
    import altrios
    import altrios.altrios_pyo3 as native
    installed = Path(altrios.package_root()).resolve()
    site = Path(sysconfig.get_paths()["platlib"]).resolve()
    require(installed.is_relative_to(site) and Path(native.__file__).resolve().is_relative_to(installed), "not isolated installed native package")
    target = installed / REL
    require(target.parent.resolve().is_relative_to(installed), "resource path escapes package")
    source = root / "python/altrios" / REL
    license_data = (root / "LICENSE.md").read_bytes()
    require(hashlib.sha1(b"blob " + str(len(license_data)).encode() + b"\0" + license_data).hexdigest() == "0421455a13bf647697101d20757f61d24e00edaf", "license blob mismatch")
    result = restore(source, target)
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "ALTRIOS-LICENSE.md").write_bytes(license_data)
    report = {"schemaVersion": 1, "commit": PIN, "tree": TREE, "resource": result, "nativeSha256": sha(Path(native.__file__).read_bytes()), "licenseSha256": sha(license_data), "scope": "isolated oracle only; no game asset redistribution"}
    (args.out / "resource-recovery.json").write_text(json.dumps(report, sort_keys=True, indent=2) + "\n")
    print("C27_RESOURCE_RECOVERY", json.dumps(report, sort_keys=True), flush=True)

if __name__ == "__main__":
    main()
