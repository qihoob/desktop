"""
PaddleOCR 常驻子进程。由 TS 主进程通过 stdio JSON-RPC 调用。
协议：每行一个 JSON 请求/响应。

请求：{"id": 1, "image_b64": "<base64>"}
响应：{"id": 1, "results": [{"text": "...", "box": [...], "score": 0.99}]}
错误：{"id": 1, "error": "..."}

模型首次使用时会自动下载到 model_dir（约 100MB），
下载期间进程保持常驻，请求会排队等待。
"""

import sys
import json
import base64
import io
import os
import traceback
from pathlib import Path

MODEL_DIR = Path(__file__).parent.parent / "resources" / "models" / "paddleocr"

def _safe_model_dir() -> Path:
    """Return a model directory whose path contains no non-ASCII characters.
    PaddleOCR's C++ inference engine cannot open files with Chinese / non-ASCII
    in the path. If the project path is clean we use it directly; otherwise we
    copy/mirror to a safe location under the user's home directory.
    """
    try:
        str(MODEL_DIR).encode("ascii")
    except UnicodeEncodeError:
        safe = Path.home() / "ocr_models" / "paddleocr"
        if not safe.exists():
            import shutil
            shutil.copytree(str(MODEL_DIR), str(safe))
        return safe
    return MODEL_DIR


def load_engine():
    model_root = _safe_model_dir()
    det_dir = str(model_root / "det")
    rec_dir = str(model_root / "rec")
    cls_dir = str(model_root / "cls")

    # Ensure model_dir exists so PaddleOCR writes downloaded models there
    os.makedirs(str(MODEL_DIR), exist_ok=True)
    from paddleocr import PaddleOCR  # type: ignore[import]
    return PaddleOCR(
        use_angle_cls=True,
        lang="ch",
        det_model_dir=det_dir,
        rec_model_dir=rec_dir,
        cls_model_dir=cls_dir,
        show_log=False,
    )

def run_ocr(engine, image_b64: str) -> list[dict]:
    image_bytes = base64.b64decode(image_b64)
    import numpy as np
    from PIL import Image
    img = np.array(Image.open(io.BytesIO(image_bytes)).convert("RGB"))
    raw = engine.ocr(img, cls=True)
    results = []
    for line in (raw or []):
        for item in (line or []):
            box, (text, score) = item
            results.append({"text": text, "box": box, "score": round(score, 4)})
    return results

def main() -> None:
    engine = None
    load_error = None

    try:
        engine = load_engine()
    except Exception:
        load_error = traceback.format_exc()

    status = {"ready": True, "engine": "paddle", "ok": load_error is None}
    if load_error:
        status["error"] = load_error
    print(json.dumps(status), flush=True)

    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except Exception:
            print(json.dumps({"id": None, "error": "invalid json"}), flush=True)
            continue

        if engine is None:
            print(json.dumps({"id": req.get("id"), "error": load_error or "engine not loaded"}), flush=True)
            continue

        try:
            results = run_ocr(engine, req["image_b64"])
            print(json.dumps({"id": req["id"], "results": results}), flush=True)
        except Exception:
            print(json.dumps({"id": req.get("id"), "error": traceback.format_exc()}), flush=True)

if __name__ == "__main__":
    main()
