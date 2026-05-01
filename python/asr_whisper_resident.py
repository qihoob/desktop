"""Whisper ASR resident process — JSON-RPC over stdio."""
import sys
import json
import base64
import tempfile
import os

try:
    import whisper as _whisper_lib
    _MODEL_DIR = os.environ.get('WHISPER_MODEL_DIR', './resources/models/whisper')
    _model = None

    def _get_model():
        global _model
        if _model is None:
            _model = _whisper_lib.load_model('small', download_root=_MODEL_DIR)
        return _model

    _AVAILABLE = True
except ImportError:
    _AVAILABLE = False


def handle(req: dict) -> dict:
    req_id = req.get('id', -1)

    if req.get('action') == 'selftest':
        return {'id': req_id, 'available': _AVAILABLE}

    if not _AVAILABLE:
        return {'id': req_id, 'error': 'openai-whisper not installed'}

    audio_b64 = req.get('audio_b64', '')
    if not audio_b64:
        return {'id': req_id, 'error': 'audio_b64 is required'}

    audio_bytes = base64.b64decode(audio_b64)
    language = req.get('language')

    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as f:
        f.write(audio_bytes)
        tmp_path = f.name

    try:
        opts = {'fp16': False}
        if language:
            opts['language'] = language
        result = _get_model().transcribe(tmp_path, **opts)
        return {
            'id': req_id,
            'text': result['text'].strip(),
            'language': result.get('language'),
        }
    finally:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass


if __name__ == '__main__':
    for raw_line in sys.stdin:
        raw_line = raw_line.strip()
        if not raw_line:
            continue
        try:
            req = json.loads(raw_line)
            resp = handle(req)
        except Exception as exc:  # noqa: BLE001
            resp = {'id': -1, 'error': str(exc)}
        print(json.dumps(resp, ensure_ascii=False), flush=True)
