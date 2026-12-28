"""Serve the static studio and same-origin, in-memory portrait inference."""

import argparse
import io
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import threading

from prediction import Predictor, PhotoError, np
from PIL import Image, UnidentifiedImageError

WEB = Path(__file__).resolve().parent / "dist"
LOCK = threading.Lock()
MAX_BYTES = 6 * 1024 * 1024


class Studio(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(WEB), **kwargs)

    def list_directory(self, path):
        self.send_error(404)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        super().end_headers()

    def log_message(self, *args):
        pass

    def result(self, status, data):
        payload = json.dumps(data, allow_nan=False, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        if self.path == "/api/status":
            return self.result(200, {"model": "GNM Head v4.0", "prediction": True})
        super().do_GET()

    def do_POST(self):
        if self.path != "/api/predict":
            return self.send_error(404)
        # Custom header requires a preflight for cross-origin browser requests.
        if self.headers.get("X-Forma") != "1" or self.headers.get("Sec-Fetch-Site") == "cross-site":
            return self.result(403, {"error": "Open the studio to create a character."})
        size = self.headers.get("Content-Length", "")
        if not size.isdecimal() or len(size) > 8 or not 0 < int(size) <= MAX_BYTES:
            return self.result(413, {"error": "Choose a smaller image."})
        if self.headers.get_content_type() != "image/jpeg":
            return self.result(415, {"error": "Expected a JPEG portrait."})
        self.connection.settimeout(30)
        try:
            with io.BytesIO(self.rfile.read(int(size))) as data:
                with Image.open(data, formats=["JPEG"]) as image:
                    w, h = image.size
                    if max(w, h) > 2048 or min(w, h) < 96:
                        raise PhotoError("Choose a larger, clear portrait photo.")
                    pixels = np.array(image.convert("RGB"))
        except (UnidentifiedImageError, OSError, Image.DecompressionBombError, ValueError):
            return self.result(
                400, {"error": "Upload a readable portrait at least 96 pixels wide and tall."}
            )
        if not LOCK.acquire(timeout=8):
            return self.result(
                503, {"error": "Already fitting a portrait. Please try again in a moment."}
            )
        try:
            fitted = self.server.predictor.predict(pixels)
        except PhotoError as error:
            return self.result(422, {"error": str(error)})
        except Exception as error:
            print("Prediction failed", type(error).__name__, flush=True)
            return self.result(
                500, {"error": "Could not fit this portrait. Try a clear front view."}
            )
        finally:
            LOCK.release()
        try:
            self.result(200, fitted)
        except (BrokenPipeError, ConnectionResetError):
            pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", default=3000, type=int)
    args = parser.parse_args()
    predictor = Predictor()
    with ThreadingHTTPServer((args.host, args.port), Studio) as server:
        server.predictor = predictor
        print(f"Forma with GNM Head Prediction on {args.host}:{args.port}", flush=True)
        server.serve_forever()
