"""Package a sealed experimental model and export portable Ridge parameters."""
import argparse
import ctypes
import json
import platform
import shutil
from pathlib import Path
from ctypes import wintypes

import joblib
import numpy as np
from threadpoolctl import threadpool_limits

from acquire import digest
from phase5_data import config, design, json_write, load_partition, predict_matrix, require, subset
from prepare import HORIZONS


def windows_working_set():
    if platform.system() != "Windows":
        return None

    class Memory(ctypes.Structure):
        _fields_ = [("size", wintypes.DWORD), ("faults", wintypes.DWORD),
                    ("peak_working_set", ctypes.c_size_t), ("working_set", ctypes.c_size_t),
                    *[(name, ctypes.c_size_t) for name in
                      ("peak_paged", "paged", "peak_nonpaged", "nonpaged", "pagefile", "peak_pagefile")]]

    kernel = ctypes.WinDLL("kernel32")
    kernel.GetCurrentProcess.restype = wintypes.HANDLE
    psapi = ctypes.WinDLL("psapi")
    psapi.GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.POINTER(Memory), wintypes.DWORD]
    memory = Memory()
    memory.size = ctypes.sizeof(memory)
    if psapi.GetProcessMemoryInfo(kernel.GetCurrentProcess(), ctypes.byref(memory), memory.size):
        return int(memory.working_set)
    return None


def package(development, output):
    path = development / "freeze.json"
    seal = json.loads(path.read_bytes())
    picked = next(x for x in seal["finalists"] if x["family"] == seal["research"])
    model = development / picked["path"]
    require(digest(model) == picked["sha256"], "Sealed model digest differs")
    before = windows_working_set()
    bundle = joblib.load(model)
    example = development / "example.json"
    require(digest(example) == seal["outputs"]["example.json"], "Sealed example digest differs")
    data = load_partition("bangladesh", "development", config())
    validation = subset(data, data[0].split.eq("validation"))
    x, valid, columns = design(validation[1], bundle["window"], bundle["suite"])
    require(columns == picked["columns"], "Model feature order differs")
    xs = x[valid]
    y = predict_matrix(bundle, xs)
    after = windows_working_set()
    verification = None
    output.mkdir(parents=True, exist_ok=False)
    shutil.copyfile(model, output / model.name)
    shutil.copyfile(example, output / "example.json")
    if bundle["family"] == "ridge":
        models, reconstructed = [], []
        for h, pipe in zip(HORIZONS, bundle["models"]):
            scale = pipe.named_steps["standardscaler"]
            model_ = pipe.named_steps["ridge"]
            models.append(dict(horizon_min=h, mean=scale.mean_.tolist(), scale=scale.scale_.tolist(),
                               weights=model_.coef_.tolist(), intercept=float(model_.intercept_)))
            reconstructed.append(np.maximum(0, (xs - scale.mean_) / scale.scale_ @ model_.coef_ + model_.intercept_))
        error = float(np.max(np.abs(y - np.column_stack(reconstructed))))
        require(error <= 1e-8, "Portable parameters do not reproduce serialized model")
        verification = dict(validation_rows=len(xs), max_abs_difference_ppm=error)
        json_write(output / "ridge_parameters.json", dict(version=bundle["version"], window_min=bundle["window"],
                   cadence_ms=300000, input_set=bundle["suite"], feature_order=columns,
                   formula="max(0, intercept + sum(weights * ((x - mean) / scale)))", models=models))
    json_write(output / "manifest.json", dict(version=bundle["version"], family=bundle["family"],
               selected=seal["selection"] == bundle["family"], training_id=digest(path), seed=seal["seed"],
               artifact_provenance=picked, horizons_min=list(HORIZONS), feature_order=columns,
               cadence_ms=300000, python=seal["python"], dependencies=seal["dependencies"],
               portable_check=verification, memory=dict(working_set_before_model_bytes=before, working_set_after_validation_bytes=after,
                   scope="full packaging process; second observation includes input tables and native libraries, not incremental model RAM"),
               script_sha256=digest(Path(__file__)),
               outputs={p.name: digest(p) for p in sorted(output.iterdir())}))
    print(bundle["family"], len(xs), "portable-check references", verification, "bytes", model.stat().st_size)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("development", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    with threadpool_limits(limits=1):
        package(args.development, args.output)
