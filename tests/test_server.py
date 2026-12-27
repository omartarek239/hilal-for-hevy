"""python tests/test_server.py   (standard library only, a few seconds)"""
import http.client, json, os, re, sys, unittest, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fake_hevy as fh

BASE = fh.start()
HOST = BASE.split("//")[1]
ROUTINE = {"title": "R", "notes": "n", "folder_id": 901, "exercises": [{"exercise_template_id": "AAAA00", "superset_id": None, "rest_seconds": 90, "sets": [{"type": "normal", "weight_kg": 60.5, "reps": 8, "rep_range": {"start": 6, "end": 8}}]}]}


def req(method, path, body=None, cookies="", headers=None):
    c = http.client.HTTPConnection(HOST, timeout=10)
    h = {"Cookie": cookies, **({"X-Hilal": "1"} if method == "POST" else {}), **(headers or {})}
    c.request(method, path, json.dumps(body) if body is not None else None, h)
    r = c.getresponse()
    raw = r.read()
    try:
        data = json.loads(raw)
    except ValueError:
        data = raw
    return r.status, data, r.headers


def sign_in():
    _, _, h = req("GET", "/api/login")
    state = h.get_all("Set-Cookie")[0].split(";")[0]
    q = urllib.parse.parse_qs(urllib.parse.urlparse(h["Location"]).query)
    s, _, h = req("GET", f"/api/callback?code=good&state={q['state'][0]}", cookies=state)
    assert s == 302 and h["Location"] == "/?connected=1", (s, h["Location"])
    return next(c for c in h.get_all("Set-Cookie") if c.startswith("hilal_t")), q


class Server(unittest.TestCase):
    def setUp(self):
        fh.STATE.update(folders=[], routines=[], limit=None, fail=None, calls=[])

    def test_sign_in_cookie_is_protected(self):
        c, q = sign_in()
        for part in ("HttpOnly", "SameSite=Lax", "Max-Age=3600", "Path=/api"):
            self.assertIn(part, c)
        self.assertNotIn("never-kept", c)
        self.assertTrue(q["redirect_uri"][0].endswith("/api/callback"))

    def test_secure_cookie_on_https(self):
        os.environ["APP_BASE_URL"] = "https://x.example/"
        try:
            _, _, h = req("GET", "/api/login", headers={"Host": "x.example"})
            self.assertIn("; Secure", h["Set-Cookie"])
            self.assertIn(urllib.parse.quote("https://x.example/api/callback", safe=""), h["Location"])
        finally:
            del os.environ["APP_BASE_URL"]

    def test_forged_state_is_refused(self):
        for cookie in ("", "hilal_s=other"):
            _, _, h = req("GET", "/api/callback?code=good&state=mine", cookies=cookie)
            self.assertEqual(h["Location"], "/?error=state")
        _, _, h = req("GET", "/api/callback?code=good&state=-")
        self.assertNotEqual(h["Location"], "/?connected=1", "a missing cookie must not match a guessable value")

    def test_declined_and_bad_code(self):
        self.assertEqual(req("GET", "/api/callback?error=access_denied")[2]["Location"], "/?error=declined")
        self.assertEqual(req("GET", "/api/callback?code=bad&state=s", cookies="hilal_s=s")[2]["Location"], "/?error=token")

    def test_data_is_trimmed(self):
        c = sign_in()[0].split(";")[0]
        s, d, h = req("GET", "/api/data", cookies=c)
        self.assertEqual(s, 200)
        self.assertEqual(len(d["workouts"]), 22)
        self.assertEqual({r["id"] for r in d["routines"]}, {"r0", "r1", "r2"})
        self.assertEqual(len(d["muscles"]), 15)
        helped = {e["exercise_template_id"] for r in [*d["routines"], *d["workouts"]] for e in r["exercises"] if e["assisted"]}
        self.assertEqual(helped, {i for i, m in d["muscles"].items() if m == "lats"}, "assisted exercises are marked")
        for private in ("private note", "secret", "rpe", "pinned"):
            self.assertNotIn(private, json.dumps(d))
        self.assertEqual(h["Cache-Control"], "no-store")
        self.assertLessEqual(sum("workouts" in x for x in fh.STATE["calls"]), 4)

    def test_long_break_and_new_account(self):
        c = sign_in()[0].split(";")[0]
        keep = list(fh.WORKOUTS)
        shift = lambda t: (fh.datetime.fromisoformat(t) - fh.timedelta(days=300)).isoformat()
        try:
            fh.WORKOUTS[:] = [{**w, "start_time": shift(w["start_time"]), "end_time": shift(w["end_time"])} for w in keep]
            d = req("GET", "/api/data", cookies=c)[1]
            self.assertIn(len(d["workouts"]), (21, 22))
            self.assertEqual({r["id"] for r in d["routines"]}, {"r0", "r1", "r2"})
            fh.WORKOUTS[:] = []
            d = req("GET", "/api/data", cookies=c)[1]
            self.assertEqual((d["workouts"], len(d["routines"])), ([], 7))
        finally:
            fh.WORKOUTS[:] = keep

    def test_own_routines_are_not_read_back(self):
        c = sign_in()[0].split(";")[0]
        with open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "i18n.js"), encoding="utf-8") as f:
            text = f.read()
        titles = [t.replace("${t}", "Push") for t in re.findall(r'(?:fast|back): t => `([^`]+)`|ten: \(\) => "([^"]+)"', text) for t in t if t]
        self.assertEqual(len(titles), 6, titles)
        keep, routines = list(fh.WORKOUTS), list(fh.ROUTINES)
        try:
            own = [{**keep[0], "id": f"h{i}", "title": t, "routine_id": f"hr{i}"} for i, t in enumerate(titles)]
            fh.WORKOUTS[:] = own + keep
            fh.ROUTINES[:] = [{**routines[0], "id": f"hr{i}", "title": t} for i, t in enumerate(titles)] + routines
            d = req("GET", "/api/data", cookies=c)[1]
            self.assertTrue(d["resumed"])
            old = "2020-01-01T10:00:00+00:00"
            fh.WORKOUTS[:] = [{**w, "start_time": old, "end_time": old} for w in own + keep[:5]]
            self.assertFalse(req("GET", "/api/data", cookies=c)[1]["resumed"], "last year's Ramadan does not hide a long break")
            fh.WORKOUTS[:] = own + keep
            d = req("GET", "/api/data", cookies=c)[1]
            self.assertEqual({r["id"] for r in d["routines"]}, {"r0", "r1", "r2"})
            self.assertFalse({w["title"] for w in d["workouts"]} & set(titles))
            fh.WORKOUTS[:] = []
            self.assertFalse({r["title"] for r in req("GET", "/api/data", cookies=c)[1]["routines"]} & set(titles))
        finally:
            fh.WORKOUTS[:], fh.ROUTINES[:] = keep, routines

    def test_dropped_connection(self):
        import socket, threading
        s = socket.create_server(("127.0.0.1", 0))
        threading.Thread(target=lambda: s.accept()[0].close(), daemon=True).start()
        with self.assertRaises(fh.dev.api.Bad) as e:
            fh.dev.api.call("GET", f"http://127.0.0.1:{s.getsockname()[1]}/")
        self.assertEqual(e.exception.code, "hevy-unreachable")

    def test_sign_in_moves_to_the_registered_address(self):
        os.environ["APP_BASE_URL"] = "https://x.example/"
        try:
            self.assertEqual(req("GET", "/api/login")[2]["Location"], "https://x.example/api/login")
        finally:
            del os.environ["APP_BASE_URL"]
        self.assertEqual(req("GET", "/api/login", headers={"Host": "copy.example"})[2]["Location"], "/?error=not-ready")

    def test_needs_sign_in(self):
        self.assertEqual(req("GET", "/api/data")[0], 401)
        s, d, h = req("GET", "/api/data", cookies="hilal_t=expired")
        self.assertEqual((s, d["error"]), (401, "signed-out"))
        self.assertIn("Max-Age=0", h["Set-Cookie"])

    def test_hevy_trouble(self):
        c = sign_in()[0].split(";")[0]
        for code, want in ((429, "slow-down"), (500, "hevy-error")):
            fh.STATE["fail"] = code
            self.assertEqual(req("GET", "/api/data", cookies=c)[1]["error"], want)

    def test_save(self):
        c = sign_in()[0].split(";")[0]
        s, d, _ = req("POST", "/api/folder", {"title": "Ramadan 2027"}, c)
        self.assertEqual((s, d["id"]), (201, 901))
        self.assertEqual(req("POST", "/api/routine", {**ROUTINE, "sneaky": 1}, c)[0], 201)
        saved = fh.STATE["routines"][0]
        self.assertEqual(set(saved), {"title", "notes", "folder_id", "exercises"})
        self.assertEqual(saved["exercises"][0]["sets"][0]["weight_kg"], 60.5)

    def test_free_limit(self):
        c = sign_in()[0].split(";")[0]
        fh.STATE["limit"] = 0
        self.assertEqual(req("POST", "/api/routine", ROUTINE, c)[1]["error"], "routine-limit")

    def test_bad_bodies(self):
        c = sign_in()[0].split(";")[0]
        ex = ROUTINE["exercises"][0]
        bad = [[], {}, {**ROUTINE, "exercises": []}, {**ROUTINE, "title": "x" * 200}, {**ROUTINE, "exercises": [{**ex, "exercise_template_id": "../x"}]},
               {**ROUTINE, "exercises": [{**ex, "sets": [{"type": "evil"}]}]}, {**ROUTINE, "exercises": [{**ex, "sets": [{"type": "normal", "reps": -1}]}]},
               {**ROUTINE, "exercises": [{**ex, "sets": [{"type": "normal", "reps": "5"}]}]}, {**ROUTINE, "exercises": [None]}]
        for b in bad:
            self.assertEqual(req("POST", "/api/routine", b, c)[0], 400, b)
        self.assertEqual(fh.STATE["routines"], [])

    def test_cross_site_post_is_refused(self):
        c = sign_in()[0].split(";")[0]
        self.assertEqual(req("POST", "/api/routine", ROUTINE, c, {"X-Hilal": "0"})[0], 403)

    def test_sign_out_and_unknown(self):
        self.assertIn("Max-Age=0", req("POST", "/api/logout", {})[2]["Set-Cookie"])
        self.assertEqual(req("GET", "/api/nope")[0], 404)

    def test_vercel_rewrite_path(self):
        self.assertEqual(req("GET", "/api/index?r=status")[1], {"ready": True, "signedIn": False})

    def test_dev_server_hides_dotfiles(self):
        self.assertEqual(req("GET", "/.env.example")[0], 404)


if __name__ == "__main__":
    unittest.main()
