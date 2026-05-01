"""
运行：python python/setup_check.py
检查桌面端 Python 依赖是否就绪。
"""

import sys
import importlib
import subprocess
from pathlib import Path

REQUIRED = [
    ("paddleocr",   "paddleocr"),
    ("rapidocr_onnxruntime", "rapidocr-onnxruntime"),
    ("mss",         "mss"),
    ("pywinauto",   "pywinauto"),
    ("pynput",      "pynput"),
]

def check() -> int:
    print(f"Python: {sys.version}")
    errors = 0
    for module, pkg in REQUIRED:
        try:
            importlib.import_module(module)
            print(f"  ✓ {pkg}")
        except ImportError:
            print(f"  ✗ {pkg}  →  pip install {pkg}")
            errors += 1

    model_root = Path(__file__).parent.parent / "resources" / "models"
    for name in ("paddleocr", "rapidocr", "whisper"):
        path = model_root / name
        if path.exists() and any(path.iterdir()):
            print(f"  ✓ model/{name}")
        else:
            print(f"  ⚠ model/{name} not found (download separately)")

    if errors:
        print(f"\n{errors} package(s) missing. Install with:")
        print("  pip install -r python/requirements.txt")
    else:
        print("\nAll dependencies OK.")
    return errors

if __name__ == "__main__":
    sys.exit(check())
