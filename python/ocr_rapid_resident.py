"""
RapidOCR 常驻子进程。协议同 ocr_paddle_resident.py。
与 PaddleOCR 双引擎投票，提升识别准确率。
"""

import sys
import json
import base64
import io
import traceback
from pathlib import Path

MODEL_DIR = Path(__file__).parent.parent / "resources" / "models" / "rapidocr"

def load_engine():
    from rapidocr_onnxruntime import RapidOCR  # type: ignore[import]
    return RapidOCR(
        det_model_path=str(MODEL_DIR / "det.onnx"),
        rec_model_path=str(MODEL_DIR / "rec.onnx"),
    )

def run_ocr(engine, image_b64: str) -> list[dict]:
    image_bytes = base64.b64decode(image_b64)
    import numpy as np
    from PIL import Image
    img = np.array(Image.open(io.BytesIO(image_bytes)).convert("RGB"))
    result, _ = engine(img)
    if not result:
        return []
    return [
        {"text": item[1], "box": item[0], "score": round(float(item[2]), 4)}
        for item in result
    ]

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
