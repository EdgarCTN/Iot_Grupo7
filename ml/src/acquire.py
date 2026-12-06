"""Acquire pinned official files; never replace an existing original."""
import argparse
import hashlib
import json
import os
from datetime import datetime, timezone
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import Request, urlopen

ROOT = Path("data/evaluation/external")
CONFIG = Path("ml/configs/datasets.json")


def digest(path, algorithm="sha256"):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, algorithm).hexdigest()


def verify(path, spec):
    algorithm, expected = spec["checksum"].split(":")
    if path.stat().st_size != spec["size"] or digest(path, algorithm) != expected:
        raise ValueError(f"Original incompatible con el catálogo oficial: {path}")
    return digest(path)


def acquire(dataset, config, root):
    raw = root / dataset / "raw"
    metadata = raw.parent / "metadata"
    raw.mkdir(parents=True, exist_ok=True)
    metadata.mkdir(exist_ok=True)
    for spec in config["files"]:
        target = raw / spec["name"]
        receipt = metadata / (target.name + ".json")
        if not target.exists():
            request = Request(spec["url"], headers={"User-Agent": "AulaCO2-research/4"})
            with urlopen(request, timeout=45) as response:
                with NamedTemporaryFile(dir=raw, delete=False) as staging:
                    temporary = Path(staging.name)
                    remaining = spec["size"] + 1
                    try:
                        while remaining and (chunk := response.read(min(remaining, 65536))):
                            staging.write(chunk)
                            remaining -= len(chunk)
                        staging.close()
                        verify(temporary, spec)
                        os.link(temporary, target)
                    finally:
                        staging.close()
                        temporary.unlink()
            downloaded = datetime.now(timezone.utc).isoformat()
        else:
            downloaded = None
        sha = verify(target, spec)
        if receipt.exists():
            if json.loads(receipt.read_text(encoding="utf-8"))["sha256"] != sha:
                raise ValueError(f"Recibo inconsistente: {receipt}")
        else:
            provenance = {key: config[key] for key in ("doi", "version", "license", "reference")}
            with receipt.open("x", encoding="utf-8") as stream:
                json.dump(dict(spec, **provenance, sha256=sha, downloaded_at_utc=downloaded),
                          stream, ensure_ascii=False, indent=2)
        print(dataset, target.name, sha, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("datasets", nargs="*")
    parser.add_argument("--root", type=Path, default=ROOT)
    args = parser.parse_args()
    configs = json.loads(CONFIG.read_text(encoding="utf-8"))
    for name in args.datasets or configs:
        acquire(name, configs[name], args.root)
