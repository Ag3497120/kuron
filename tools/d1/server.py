"""kuron's fast mode: the local decision model (Liquid AI d1-3B) as a small server on this Mac.

It loads the model once and answers judgements about a state (noul, choice, score), the way kuron for Mac asks them
(lib/app/fast.js). It listens on 127.0.0.1 only, reads only the model's own files (offline), writes nothing, and calls
nothing outside. kuron for Mac starts it when the fast mode is on, with the Python that has the model's packages:

    ~/.kuron/d1/venv/bin/python -I tools/d1/server.py --port 4891 --model ~/.kuron/d1/models/d1-3B

GET /health -> {"ok": true, ...}    POST /ask {"state": {...}, "questions": {...}} -> {"answers": {...}, "usage": {...}, "ms": n}
"""
import argparse
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")

ap = argparse.ArgumentParser()
ap.add_argument("--port", type=int, default=4891)
ap.add_argument("--model", default=str(Path.home() / ".kuron/d1/models/d1-3B"))
ap.add_argument("--dtype", default=os.environ.get("D1_DTYPE", "bfloat16"))
args = ap.parse_args()

import torch  # noqa: E402
from transformers import AutoModel  # noqa: E402

device = "mps" if torch.backends.mps.is_available() else "cpu"
t0 = time.perf_counter()
model = AutoModel.from_pretrained(args.model, trust_remote_code=True, dtype=getattr(torch, args.dtype)).to(device)
loaded_ms = (time.perf_counter() - t0) * 1000
lock = threading.Lock()  # one judgement at a time on the GPU


def plain(o):
    return float(o) if hasattr(o, "__float__") else str(o)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def reply(self, code, obj):
        b = json.dumps(obj, ensure_ascii=False, default=plain).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        if self.path == "/health":
            return self.reply(200, {"ok": True, "model": Path(args.model).name, "device": device, "dtype": args.dtype, "loaded_ms": round(loaded_ms)})
        self.reply(404, {"error": "not found"})

    def do_POST(self):
        if self.path != "/ask":
            return self.reply(404, {"error": "not found"})
        try:
            n = int(self.headers.get("content-length") or 0)
            body = json.loads(self.rfile.read(n) or b"{}")
            state, questions = body.get("state"), body.get("questions")
            if not isinstance(state, dict) or not isinstance(questions, dict) or not questions:
                return self.reply(400, {"error": "state (an object) and questions (a non-empty object) are needed"})
            with lock:
                t = time.perf_counter()
                r = model.system_one(state, questions)
                if device == "mps":
                    torch.mps.synchronize()
                ms = (time.perf_counter() - t) * 1000
            self.reply(200, {"answers": r.get("answers", {}), "usage": r.get("usage", {}), "ms": round(ms)})
        except Exception as e:  # the host falls back to the event model
            self.reply(500, {"error": str(e)[:300]})


ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()
