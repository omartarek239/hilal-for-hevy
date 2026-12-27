"""A stand-in for Hevy: OAuth, the read endpoints and the create endpoints, with the same shapes and limits.

python tests/fake_hevy.py          starts it with Hilal in front, at http://127.0.0.1:5179, for trying the whole flow by hand
python tests/fake_hevy.py --real   same, on port 5180, with reads from your own account (HEVY_API_KEY). Saves still go nowhere.
"""
import importlib.util, json, os, sys, threading, urllib.parse, urllib.request
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
STATE = {"folders": [], "routines": [], "limit": None, "fail": None, "calls": [], "real": None}


def sets(n, **k):
    return [{"index": i, "type": "normal", "weight_kg": 60, "reps": 10, "distance_meters": None, "duration_seconds": None, "custom_metric": None, "rpe": 8, **k} for i in range(n)]


def exercise(tid, n, **k):
    return {"index": 0, "title": "Exercise " + tid, "notes": "private note", "pinned_notes": [{"x": 1}], "exercise_template_id": tid, "superset_id": None, "rest_seconds": 90, "sets": sets(n), **k}


ROUTINES = [{"id": f"r{i}", "title": f"Day {i}", "folder_id": 1, "exercises": [exercise(f"AAAA{i}{j}", 3) for j in range(5)]} for i in range(23)]
NOW = datetime.now(timezone.utc)
WORKOUTS = [{"id": f"w{i}", "title": f"Day {i % 3}", "routine_id": f"r{i % 3}", "description": "secret", "start_time": (NOW - timedelta(days=2 * i + 1)).isoformat(),
             "end_time": (NOW - timedelta(days=2 * i + 1) + timedelta(minutes=60)).isoformat(), "exercises": ROUTINES[i % 3]["exercises"]} for i in range(60)]
TEMPLATES = [{"id": f"AAAA{i}{j}", "title": "x", "type": "bodyweight_assisted" if j == 1 else "weight_reps", "primary_muscle_group": ["chest", "lats", "biceps", "triceps", "quadriceps"][j]} for i in range(23) for j in range(5)]


class Fake(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def out(self, status, body, **headers):
        d = json.dumps(body).encode()
        self.send_response(status)
        for k, v in {"Content-Type": "application/json", "Content-Length": str(len(d)), **headers}.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(d)

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = {k: v[0] for k, v in urllib.parse.parse_qs(u.query).items()}
        STATE["calls"].append(self.path)
        if u.path == "/oauth/authorize":
            return self.out(302, {}, Location=q["redirect_uri"] + "?" + urllib.parse.urlencode({"code": "good", "state": q["state"]}))
        if self.headers.get("Authorization") != "Bearer tok/en+1":
            return self.out(401, {"error": "unauthorized"})
        if STATE["fail"]:
            return self.out(STATE["fail"], {})
        if STATE["real"]:
            r = urllib.request.Request("https://api.hevyapp.com" + self.path, headers={"api-key": STATE["real"]})
            with urllib.request.urlopen(r, timeout=20) as x:
                return self.out(200, json.load(x))
        name = u.path.rsplit("/", 1)[-1]
        rows = {"workouts": WORKOUTS, "routines": ROUTINES, "exercise_templates": TEMPLATES}[name]
        n, p = int(q["pageSize"]), int(q["page"])
        if n > (100 if name == "exercise_templates" else 10):
            return self.out(400, {"error": "pageSize"})
        self.out(200, {"page": p, "page_count": -(-len(rows) // n), name: rows[(p - 1) * n:p * n]})

    def do_POST(self):
        raw = self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode()
        if self.path == "/api/token":
            f = dict(urllib.parse.parse_qsl(raw))
            ok = f.get("code") == "good" and f.get("client_id") == "cid" and f.get("client_secret") == "shh"
            return self.out(200, {"access_token": "tok/en+1", "expires_in": 3600, "refresh_token": "never-kept"}) if ok else self.out(400, {"error": "invalid_grant"})
        if self.headers.get("Authorization") != "Bearer tok/en+1":
            return self.out(401, {})
        b = json.loads(raw)
        if self.path == "/v1/routine_folders":
            STATE["folders"].append(b["routine_folder"]["title"])
            return self.out(201, {"routine_folder": {"id": 900 + len(STATE["folders"]), "title": "x"}})
        if self.path == "/v1/routines":
            if STATE["limit"] is not None and len(STATE["routines"]) >= STATE["limit"]:
                return self.out(403, {"error": "routine-limit-exceeded"})
            STATE["routines"].append(b["routine"])
            return self.out(201, {"routine": b["routine"]})
        self.out(404, {})


def serve(cls, port=0):
    s = ThreadingHTTPServer(("127.0.0.1", port), cls)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s, f"http://127.0.0.1:{s.server_address[1]}"  # not "localhost": Windows tries IPv6 first, 2 s per connection


def start(port=0):
    global dev
    _, base = serve(Fake)
    os.environ.update(HEVY_API_BASE=base, HEVY_SITE_BASE=base, HEVY_CLIENT_ID="cid", HEVY_CLIENT_SECRET="shh")
    os.environ.pop("APP_BASE_URL", None)
    spec = importlib.util.spec_from_file_location("hilal_dev", os.path.join(HERE, "..", "dev.py"))
    dev = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(dev)
    return serve(dev.Dev, port)[1]


if __name__ == "__main__":
    if "--real" in sys.argv:
        STATE["real"] = os.environ["HEVY_API_KEY"]
    print(start(5180 if STATE["real"] else 5179), flush=True)
    threading.Event().wait()
