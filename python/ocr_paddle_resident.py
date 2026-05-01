"""
PaddleOCR 常驻子进程。由 TS 主进程通过 stdio JSON-RPC 调用。
协议：每行一个 JSON 请求/响应。

请求：{"id": 1, "image_b64": "<base64>"}
响应：{"id": 1, "results": [{"text": "...", "box": [...], "score": 0.99}]}
错误：{"id": 1, "error": "..."}
"""

import sys
import json
import base64
import io
import traceback
from pathlib import Path

MODEL_DIR = Path(__file__).parent.parent / "resources" / "models" / "paddleocr"

def load_engine():
    from paddleocr import PaddleOCR  # type: ignore[import]
    return PaddleOCR(use_angle_cls=True, lang="ch", model_dir=str(MODEL_DIR), show_log=False)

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
    engine = load_engine()
    print(json.dumps({"ready": True}), flush=True)
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
            results = run_ocr(engine, req["image_b64"])
            print(json.dumps({"id": req["id"], "results": results}), flush=True)
        except Exception:
            req_id = json.loads(line).get("id") if line else None
            print(json.dumps({"id": req_id, "error": traceback.format_exc()}), flush=True)

if __name__ == "__main__":
    main()
