"""Local server: python dev.py [port]. Serves the page and the same /api handler that runs in production."""
import importlib.util, os, sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("hilal_api", os.path.join(HERE, "api", "index.py"))
api = importlib.util.module_from_spec(spec)
spec.loader.exec_module(api)


class Dev(api.handler, SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        SimpleHTTPRequestHandler.__init__(self, *a, directory=HERE, **k)

    def do_GET(self):
        if self.path.startswith("/api/"):
            return api.handler.do_GET(self)
        if any(p.startswith(".") for p in self.path.split("/") if p):
            return self.send_error(404)
        return SimpleHTTPRequestHandler.do_GET(self)

    def end_headers(self):
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 5178
    print(f"http://localhost:{port}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), Dev).serve_forever()
