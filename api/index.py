"""Hilal server: the OAuth exchange and a narrow bridge to the Hevy API. Standard library only.

Nothing is stored. The access token lives in an HttpOnly cookie in the user's own browser for up to an hour;
the refresh token is thrown away. Workouts and routines pass through memory and are never written or logged.
"""
import hmac, http.client, json, os, re, secrets, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler

API = os.environ.get("HEVY_API_BASE", "https://api.hevyapp.com")
SITE = os.environ.get("HEVY_SITE_BASE", "https://hevy.com")
SET_TYPES = {"warmup", "normal", "failure", "dropset"}
MAX_BODY = 200_000


class Bad(Exception):
    def __init__(self, status, code):
        self.status, self.code = status, code


def call(method, url, token=None, body=None, form=None):
    headers = {"Accept": "application/json", "User-Agent": "hilal-for-hevy"}
    data = None
    if token:
        headers["Authorization"] = "Bearer " + token
    if body is not None:
        data, headers["Content-Type"] = json.dumps(body).encode(), "application/json"
    if form is not None:
        data = urllib.parse.urlencode(form).encode()
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data, headers, method=method), timeout=12) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            code = json.loads(e.read()).get("error")
        except Exception:
            code = None
        if e.code == 401:
            raise Bad(401, "signed-out")
        if e.code == 429:
            raise Bad(429, "slow-down")
        if e.code == 403 and code == "routine-limit-exceeded":
            raise Bad(403, "routine-limit")
        raise Bad(502, "hevy-error")
    except (OSError, http.client.HTTPException, ValueError):
        raise Bad(502, "hevy-unreachable")


def paged(token, path, key, size, most):
    one = lambda p: call("GET", f"{API}/v1/{path}?page={p}&pageSize={size}", token)
    first = one(1)
    last = min(int(first.get("page_count") or 1), most)
    with ThreadPoolExecutor(6) as pool:
        rest = list(pool.map(one, range(2, last + 1)))
    return [x for page in [first, *rest] for x in page.get(key, [])]


# Titles Hilal gives to what it saves, as in i18n.js. Its own routines are never read back as the usual training.
OWN = re.compile(r"(Ramadan|After Eid|رمضان|بعد العيد) · |(Last ten nights|العشر الأواخر)$")


def own(x):
    return bool(OWN.match(x.get("title") or ""))


def recent_workouts(token, days=42):
    """Six weeks of ordinary training, counted back from the newest ordinary workout. Also says if one of Hilal's own was done lately."""
    since, resumed = None, False
    recent = datetime.now(timezone.utc) - timedelta(days=days)
    when = lambda w: datetime.fromisoformat(w["start_time"].replace("Z", "+00:00"))
    out = []
    for page in range(1, 9):
        d = call("GET", f"{API}/v1/workouts?page={page}&pageSize=10", token)
        rows = d.get("workouts", [])
        usual = [w for w in rows if not own(w)]
        resumed = resumed or any(own(w) and when(w) >= recent for w in rows)
        if usual and since is None:
            since = max(map(when, usual)) - timedelta(days=days + 1)
        out += [w for w in usual if when(w) >= since]
        if page >= int(d.get("page_count") or 1) or not rows or (since and min(map(when, rows)) < since):
            break
    return out, resumed


def load(token):
    """Only what the planner needs reaches the browser: recent workouts, the routines behind them, muscle names."""
    with ThreadPoolExecutor(3) as pool:
        w = pool.submit(recent_workouts, token)
        r = pool.submit(paged, token, "routines", "routines", 10, 20)
        t = pool.submit(paged, token, "exercise_templates", "exercise_templates", 100, 12)
        (workouts, resumed), routines, templates = w.result(), r.result(), t.result()
    mine = {x["id"] for x in routines if own(x)}
    routines = [x for x in routines if x["id"] not in mine]
    workouts = [x for x in workouts if x.get("routine_id") not in mine]
    used = {x.get("routine_id") for x in workouts}
    routines = [x for x in routines if x["id"] in used] if workouts else routines[:7]  # nothing logged yet: plan from saved routines
    assisted = {x["id"] for x in templates if "assisted" in (x.get("type") or "")}  # there, more weight means more help
    pick = lambda s: {k: s.get(k) for k in ("type", "weight_kg", "reps", "rep_range", "distance_meters", "duration_seconds", "custom_metric")}
    slim = lambda x, *keys: {**{k: x.get(k) for k in ("id", "title", *keys)}, "exercises": [
        {**{k: e.get(k) for k in ("title", "exercise_template_id", "superset_id", "rest_seconds")},
         "assisted": e["exercise_template_id"] in assisted, "sets": [pick(s) for s in e["sets"]]}
        for e in x["exercises"]]}
    ids = {e["exercise_template_id"] for x in [*workouts, *routines] for e in x["exercises"]}
    return {"resumed": resumed, "workouts": [slim(x, "routine_id", "start_time", "end_time") for x in workouts],
            "routines": [slim(x) for x in routines],
            "muscles": {x["id"]: x.get("primary_muscle_group") or "other" for x in templates if x["id"] in ids}}


def number(v, top, whole=False):
    if v is None:
        return None
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not 0 <= v <= top:
        raise Bad(400, "bad-request")
    return int(v) if whole else v


def text(v, most):
    if not isinstance(v, str) or len(v) > most:
        raise Bad(400, "bad-request")
    return v


def clean_routine(r):
    """Rebuild the body field by field, so this endpoint can only ever create an ordinary routine."""
    try:
        if not 1 <= len(r["exercises"]) <= 40:
            raise Bad(400, "bad-request")
        exercises = []
        for e in r["exercises"]:
            if not re.fullmatch(r"[A-Za-z0-9-]{4,64}", e["exercise_template_id"]) or not 1 <= len(e["sets"]) <= 40:
                raise Bad(400, "bad-request")
            sets = []
            for s in e["sets"]:
                if s["type"] not in SET_TYPES:
                    raise Bad(400, "bad-request")
                o = {"type": s["type"], "weight_kg": number(s.get("weight_kg"), 2000), "reps": number(s.get("reps"), 1000, True),
                     "distance_meters": number(s.get("distance_meters"), 1e6, True),
                     "duration_seconds": number(s.get("duration_seconds"), 1e5, True), "custom_metric": number(s.get("custom_metric"), 1e6)}
                if s.get("rep_range"):
                    o["rep_range"] = {k: number(s["rep_range"][k], 1000, True) for k in ("start", "end")}
                sets.append(o)
            exercises.append({"exercise_template_id": e["exercise_template_id"], "superset_id": number(e.get("superset_id"), 1000, True),
                              "rest_seconds": number(e.get("rest_seconds"), 3600, True), "sets": sets})
        return {"title": text(r["title"], 120), "notes": text(r.get("notes") or "", 1000),
                "folder_id": number(r.get("folder_id"), 1e15, True), "exercises": exercises}
    except (KeyError, TypeError, AttributeError):
        raise Bad(400, "bad-request")


class handler(BaseHTTPRequestHandler):
    server_version, sys_version = "hilal", ""

    def log_message(self, *a):  # request lines can carry OAuth codes
        pass

    # ---- helpers
    def route(self):
        u = urllib.parse.urlparse(self.path)
        q = {k: v[0] for k, v in urllib.parse.parse_qs(u.query).items()}
        return u.path.rsplit("/", 1)[-1] if u.path != "/api/index" else q.get("r", ""), q

    def cookie(self, name):
        try:
            c = SimpleCookie(self.headers.get("Cookie", "")).get(name)
        except Exception:
            return None
        return c.value if c else None

    def origin(self):
        base = os.environ.get("APP_BASE_URL")
        return base.rstrip("/") if base else "http://" + self.headers.get("Host", "localhost")

    def set_cookie(self, name, value, age):
        secure = "; Secure" if self.origin().startswith("https") else ""
        return ("Set-Cookie", f"{name}={value}; Path=/api; HttpOnly; SameSite=Lax; Max-Age={age}{secure}")

    def reply(self, status, body=None, headers=()):
        data = json.dumps(body if body is not None else {}).encode()
        self.send_response(status)
        for k, v in [("Content-Type", "application/json"), ("Cache-Control", "no-store"), ("Content-Length", str(len(data))), *headers]:
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def go(self, url, *cookies):
        self.reply(302, {}, [("Location", url), *cookies])

    def token(self):
        t = self.cookie("hilal_t")
        if not t:
            raise Bad(401, "signed-out")
        return urllib.parse.unquote(t)

    def run(self, fn):
        try:
            fn()
        except Bad as e:
            drop = [self.set_cookie("hilal_t", "", 0)] if e.status == 401 else []
            self.reply(e.status, {"error": e.code}, drop)

    # ---- routes
    def do_GET(self):
        self.run(self.get)

    def do_POST(self):
        self.run(self.post)

    def get(self):
        route, q = self.route()
        cid, sec = os.environ.get("HEVY_CLIENT_ID"), os.environ.get("HEVY_CLIENT_SECRET")
        redirect = self.origin() + "/api/callback"
        base, host = os.environ.get("APP_BASE_URL"), self.headers.get("Host", "")
        ready = bool(cid and sec and (base or re.match(r"(localhost|127\.0\.0\.1)(:|$)", host)))
        if route == "status":
            return self.reply(200, {"ready": ready, "signedIn": bool(self.cookie("hilal_t"))})
        if route == "login":
            if not ready:
                return self.go("/?error=not-ready")
            if base and urllib.parse.urlparse(base).netloc != host and "://localhost" not in base:
                return self.go(base.rstrip("/") + "/api/login")  # the sign-in cookie has to live on the registered address
            state = secrets.token_urlsafe(24)
            return self.go(SITE + "/oauth/authorize?" + urllib.parse.urlencode({"client_id": cid, "redirect_uri": redirect, "state": state}),
                           self.set_cookie("hilal_s", state, 600))
        if route == "callback":
            clear = self.set_cookie("hilal_s", "", 0)
            if q.get("error"):
                return self.go("/?error=declined", clear)
            mine = self.cookie("hilal_s")
            if not q.get("code") or not mine or not hmac.compare_digest(q.get("state", "").encode(), mine.encode()):
                return self.go("/?error=state", clear)
            try:
                t = call("POST", SITE + "/api/token", form={"grant_type": "authorization_code", "code": q["code"], "client_id": cid,
                                                            "client_secret": sec, "redirect_uri": redirect})
                value = urllib.parse.quote(t["access_token"], safe="")
            except (Bad, KeyError):
                return self.go("/?error=token", clear)
            return self.go("/?connected=1", clear, self.set_cookie("hilal_t", value, min(int(t.get("expires_in") or 3600), 3600)))
        if route == "data":
            return self.reply(200, load(self.token()))
        raise Bad(404, "not-found")

    def post(self):
        route, _ = self.route()
        size = int(self.headers.get("Content-Length") or 0)
        if not 0 <= size <= MAX_BODY:
            raise Bad(413, "too-large")
        raw = self.rfile.read(size)  # read before any refusal, or the refusal may be lost with the connection
        if self.headers.get("X-Hilal") != "1":  # a custom header cannot be sent cross-site without CORS
            raise Bad(403, "forbidden")
        if route == "logout":
            return self.reply(200, {}, [self.set_cookie("hilal_t", "", 0)])
        try:
            body = json.loads(raw)
        except ValueError:
            raise Bad(400, "bad-request")
        if not isinstance(body, dict):
            raise Bad(400, "bad-request")
        if route == "folder":
            d = call("POST", API + "/v1/routine_folders", self.token(), {"routine_folder": {"title": text(body.get("title"), 80)}})
            return self.reply(201, {"id": (d.get("routine_folder") or d).get("id")})
        if route == "routine":
            call("POST", API + "/v1/routines", self.token(), {"routine": clean_routine(body)})
            return self.reply(201, {"ok": True})
        raise Bad(404, "not-found")
