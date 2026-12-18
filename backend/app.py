"""FastAPI transport and SQLite persistence for the observation classroom."""

import asyncio
import base64
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import sqlite3
import subprocess
import time
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, Response

ROOT = Path(__file__).resolve().parents[1]
WORKER = ROOT / "backend/agent-worker.mjs"
PUBLIC = ROOT / "public"
DIRECT = bool(os.environ.get("OPENAI_API_KEY"))
TEACHER_KEY = os.environ.get("TEACHER_KEY", "")
SECURE_COOKIE = bool(os.environ.get("RAILWAY_ENVIRONMENT"))
DATA = Path(os.environ.get("DATA_DIR", "data"))
DATA.mkdir(parents=True, exist_ok=True)
DB_PATH = DATA / "records.sqlite"
logger = logging.getLogger(__name__)

metadata = json.loads(subprocess.check_output(
    ["node", WORKER], input=b'{"operation":"metadata"}', timeout=10
))
ORGANISMS = {key: {"media": "photo", **entry} for key, entry in metadata["organisms"].items()}
TYPES = metadata["observationTypes"]
GUIDE_VERSION = metadata["practiceGuideVersion"]
FILES = {"/": "index.html", "/instructor": "instructor.html"}
FILES.update({f"/{name}": name for name in (
    "app.js", "instructor.js", "observation-types.js", "style.css", "organisms.js"
)})
for identifier, entry in ORGANISMS.items():
    if entry["media"] != "video":
        FILES[f"/{identifier}.jpg"] = f"{identifier}.jpg"
    if entry["media"] != "photo" and not entry.get("youtubeId"):
        FILES[f"/{identifier}.mp4"] = f"{identifier}.mp4"

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
active = set()


@contextmanager
def database():
    db = sqlite3.connect(DB_PATH, timeout=5)
    db.row_factory = sqlite3.Row
    try:
        with db:
            yield db
    finally:
        db.close()


with database() as db:
    db.executescript((ROOT / "backend/schema.sql").read_text())


def one(sql, *params):
    with database() as db:
        return db.execute(sql, params).fetchone()


def all_rows(sql, *params):
    with database() as db:
        return db.execute(sql, params).fetchall()


def write(sql, *params):
    with database() as db:
        return db.execute(sql, params).rowcount


def dump(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def token_hash(value):
    return hashlib.sha256(value.encode()).hexdigest()


def now_ms():
    return int(time.time() * 1000)


def stamp():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def cookie(response, name, value, max_age):
    response.set_cookie(name, value, max_age=max_age, httponly=True,
                        secure=SECURE_COOKIE, samesite="strict")
    return response


def valid_cookie(request, name, pattern):
    value = request.cookies.get(name, "")
    return value if re.fullmatch(pattern, value) else None


def learner(request):
    token = valid_cookie(request, "learner", r"[\da-f]{64}")
    return one("""SELECT learners.student,login FROM learner_sessions JOIN learners USING(student)
                  WHERE token_hash=? AND expires>?""", token_hash(token), now_ms()) if token else None


def student(request):
    account = learner(request)
    if account:
        return account["student"], None
    observer = valid_cookie(request, "observer", r"[\da-f-]{36}")
    if observer and not one("SELECT 1 FROM learners WHERE student=?", observer):
        return observer, None
    observer = str(uuid4())
    return observer, observer


def profile(account):
    if not account:
        return {"learner": None}
    activities = {}
    for row in all_rows("""SELECT id,organism,finished FROM observation_sessions
                           WHERE student=? ORDER BY rowid DESC""", account["student"]):
        activities.setdefault(row["organism"], {"id": row["id"], "finished": bool(row["finished"])})
    recent = one("""SELECT json_extract(input,'$.organism') AS organism FROM records WHERE student=?
                    AND mode IN ('initial','guide','coach','help','report')
                    ORDER BY date DESC,rowid DESC LIMIT 1""", account["student"])
    result = {"login": account["login"], "activities": activities}
    if recent:
        result["recentOrganism"] = recent["organism"]
    return {"learner": result}


def response(value, status=200):
    return JSONResponse(value, status, headers={"Cache-Control": "no-store"})


def error(message, status=400):
    return response({"error": message}, status)


async def body(request):
    data = bytearray()
    async for chunk in request.stream():
        data.extend(chunk)
        if len(data) > 25000:
            raise ValueError("Request too large")
    obj = json.loads(data)
    if not isinstance(obj, dict):
        raise ValueError("Expected an object")
    return obj


@app.middleware("http")
async def security_headers(request, call_next):
    result = await call_next(request)
    result.headers["X-Content-Type-Options"] = "nosniff"
    result.headers["Content-Security-Policy"] = (
        "default-src 'self'; object-src 'none'; frame-src https://www.youtube.com; "
        "frame-ancestors 'none'; base-uri 'none'"
    )
    if request.url.path.startswith("/api/") and "Cache-Control" not in result.headers:
        result.headers["Cache-Control"] = "no-store"
    return result


@app.get("/health")
def health():
    return response({"ok": True})


@app.get("/api/status")
def status():
    return response({"direct": DIRECT, "teacher": bool(TEACHER_KEY)})


@app.get("/api/learner")
def get_learner(request: Request):
    return response(profile(learner(request)))


@app.post("/api/learner")
async def update_learner(request: Request):
    try:
        raw = await body(request)
    except ValueError:
        return error("입력 형식을 확인해 주세요.")
    action = raw.get("action")
    if action == "logout":
        token = valid_cookie(request, "learner", r"[\da-f]{64}")
        if token:
            write("DELETE FROM learner_sessions WHERE token_hash=?", token_hash(token))
        return cookie(response({"ok": True}), "learner", "", 0)
    login = as_text(raw.get("login")).lower()
    if not re.fullmatch(r"[a-z0-9_-]{3,32}", login):
        return error("학생 ID는 영문, 숫자, 밑줄, 하이픈으로 3~32자 입력해 주세요.")
    account = one("SELECT student,login FROM learners WHERE login=?", login)
    if action == "register":
        if learner(request):
            return error("새 계정을 만들려면 먼저 로그아웃해 주세요.", 409)
        identifier = str(uuid4())
        observer = valid_cookie(request, "observer", r"[\da-f-]{36}")
        try:
            with database() as db:
                db.execute("INSERT INTO learners (student,login,code_hash) VALUES (?,?,'')", (identifier, login))
                if observer and not db.execute("SELECT 1 FROM learners WHERE student=?", (observer,)).fetchone():
                    db.execute("UPDATE records SET student=? WHERE student=?", (identifier, observer))
                    db.execute("UPDATE observation_sessions SET student=? WHERE student=?", (identifier, observer))
        except sqlite3.IntegrityError:
            return error("이미 사용 중인 학생 ID입니다.", 409)
        account = {"student": identifier, "login": login}
    elif action != "login" or not account:
        return error("등록된 학생 ID를 입력해 주세요.", 401)
    token = secrets.token_hex(32)
    age = 30 * 86400
    with database() as db:
        db.execute("DELETE FROM learner_sessions WHERE expires<=?", (now_ms(),))
        db.execute("INSERT INTO learner_sessions VALUES (?,?,?)",
                   (token_hash(token), account["student"], now_ms() + age * 1000))
    return cookie(response(profile(account)), "learner", token, age)


@app.api_route("/api/teacher", methods=["GET", "POST"])
async def teacher(request: Request):
    supplied = request.headers.get("authorization", "").encode()
    if not TEACHER_KEY or not hmac.compare_digest(supplied, f"Bearer {TEACHER_KEY}".encode()):
        return error("교수자 키를 확인해 주세요.", 401)
    if request.method == "GET":
        rows = all_rows("SELECT id,student,date,mode,input,output FROM records ORDER BY date DESC,rowid DESC LIMIT 200")
        return response([dict(row) | parse_record(row) for row in rows])
    try:
        raw = await body(request)
    except ValueError:
        return error("평가 내용을 확인해 주세요.")
    identifier, rating, comment = (raw.get(key) for key in ("id", "rating", "comment"))
    if not isinstance(identifier, str) or rating not in ("적절", "수정 필요", "부적절") or not isinstance(comment, str) or len(comment) > 1500:
        return error("평가 내용을 확인해 주세요.")
    updated = write("UPDATE records SET review=? WHERE id=?", dump({"rating": rating, "comment": comment}), identifier)
    return response({"ok": bool(updated)}, 200 if updated else 404)


async def invoke(operation, **payload):
    proc = await asyncio.create_subprocess_exec(
        "node", WORKER, stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE
    )
    try:
        output, stderr = await asyncio.wait_for(proc.communicate(dump(
            {"operation": operation, **payload}
        ).encode()), timeout=155)
    finally:
        if proc.returncode is None:
            proc.kill()
            await proc.wait()
    if proc.returncode:
        raise RuntimeError(stderr.decode(errors="replace").strip() or "Observation worker failed")
    return json.loads(output)


def as_text(value):
    return value.strip() if isinstance(value, str) else ""


def as_dict(value):
    return value if isinstance(value, dict) else {}


def second_for(entry, value):
    return value if type(value) is int and 0 <= value <= entry.get("maxSecond", -1) else None


def scene_for(entry, second):
    if second is None:
        return None
    chapter = next((c for c in reversed(entry.get("chapters", [])) if c["start"] <= second), None)
    if not chapter:
        return {"videoSecond": second}
    return {"chapter": chapter["title"], "playbackTime": f"{second // 60}:{second % 60:02}",
            "videoSecond": second, "chapterSecond": second - chapter["start"]}


@app.get("/api/scene-frame")
async def scene_frame(organism: str = "", second: str = ""):
    entry = ORGANISMS.get(organism, {})
    value = second_for(entry, int(second)) if re.fullmatch(r"[0-9]{1,8}", second) else None
    if value is None or entry.get("media") != "video" or entry.get("youtubeId"):
        return error("장면을 찾을 수 없습니다.", 404)
    try:
        image = await invoke("frame", material=organism, sceneSecond=value)
        return Response(base64.b64decode(image), media_type="image/jpeg",
                        headers={"Cache-Control": "public, max-age=3600"})
    except (ValueError, RuntimeError, TimeoutError):
        return error("장면을 불러오지 못했습니다.", 404)


def validated_rows(entry, raw, text):
    if not isinstance(raw, list):
        return None
    rows = []
    for value in raw:
        value = as_dict(value)
        claim, seconds = as_text(value.get("text")), value.get("seconds")
        if not claim or not isinstance(seconds, list) or len(seconds) > 2:
            return None
        if any(second_for(entry, s) is None or entry["media"] != "video" or entry.get("youtubeId") for s in seconds):
            return None
        rows.append({"text": claim, "seconds": list(dict.fromkeys(seconds))})
    return rows if "\n".join(row["text"] for row in rows) == text else None


def rows_for(records, text):
    return records if records is not None else [
        {"text": line.strip(), "seconds": []} for line in text.splitlines() if line.strip()
    ]


async def check_scenes(material, records):
    entry = ORGANISMS[material]
    if records is None or entry["media"] != "video" or entry.get("youtubeId"):
        return None
    findings = [dict(row, index=i, status="unavailable" if row["seconds"] else "unattached", detail="")
                for i, row in enumerate(records)]
    groups = []
    for row in findings:
        seconds = set(row["seconds"])
        if not DIRECT or not seconds:
            continue
        if groups and len(groups[-1][0]) < 6 and len(groups[-1][1] | seconds) <= 3:
            groups[-1][0].append(row)
            groups[-1][1].update(seconds)
        else:
            groups.append(([row], seconds))

    async def review(group):
        batch, seconds = group
        try:
            reviewed = await invoke("reviewScenes", material=material, seconds=sorted(seconds), data={
                "subject": entry["title"],
                "records": [{key: row[key] for key in ("index", "text", "seconds")} for row in batch]
            })
            by_index = {item["index"]: item for item in reviewed}
            for row in batch:
                item = by_index.get(row["index"], {})
                if item.get("status") in ("supported", "unclear", "needs-scenes"):
                    row.update(status=item["status"], detail=as_text(item.get("detail"))[:350])
        except (RuntimeError, TimeoutError, ValueError):
            logger.exception("Observation scene review failed")

    for offset in range(0, len(groups), 3):
        await asyncio.gather(*(review(group) for group in groups[offset:offset + 3]))
    return findings


def parse_record(row):
    return {"id": row["id"], "input": json.loads(row["input"]), "output": json.loads(row["output"])} if row else None


def record(db, identifier, owner, mode, inputs, output):
    db.execute("INSERT INTO records (id,student,date,mode,input,output) VALUES (?,?,?,?,?,?)",
               (identifier, owner, stamp(), mode, dump(inputs), dump(output)))


def get_record(identifier, owner):
    return parse_record(one("SELECT id,input,output FROM records WHERE id=? AND student=?", identifier, owner))


PRACTICE_HISTORY = """SELECT id,input,output FROM records WHERE student=?
    AND mode IN ('guide','coach','help') AND json_extract(input,'$.activity')=?
    AND json_extract(input,'$.practiceType') IS NOT NULL"""


def latest_practice(owner, activity, kind):
    return parse_record(one(PRACTICE_HISTORY + """ AND mode!='help' AND json_extract(input,'$.practiceType')=?
                            ORDER BY date DESC,rowid DESC LIMIT 1""", owner, activity, kind))


def learning(owner, activity):
    def summarize(row):
        item = parse_record(row)
        inputs, output = item["input"], item["output"]
        return {"subject": ORGANISMS.get(inputs["organism"], {}).get("name"),
                "type": TYPES.get(inputs["practiceType"], {}).get("label"),
                "observation": as_text(inputs.get("notes"))[:350], "studentQuestion": as_text(inputs.get("help"))[:550],
                "reply": as_text(output.get("text"))[:650], "difficulty": output.get("difficulty"),
                "achieved": (["type"] if output.get("typeAchievement") else []) +
                [axis for axis, goal in output.get("goals", {}).items() if goal.get("achieved")]}
    recent = all_rows(PRACTICE_HISTORY + " ORDER BY date DESC,rowid DESC LIMIT 8", owner, activity)
    earlier = all_rows("""SELECT id,input,output FROM records WHERE student=? AND mode IN ('coach','help')
                          AND json_extract(input,'$.practiceType') IS NOT NULL AND json_extract(input,'$.activity')!=?
                          ORDER BY date DESC,rowid DESC LIMIT 5""", owner, activity)
    return {"recent": [summarize(row) for row in reversed(recent)],
            "earlierTopics": [summarize(row) for row in reversed(earlier)]}


DIAGNOSIS = re.compile(r"객관도|관찰\s*수준|수준\s*[12]|관찰\s*유형\s*[·:：]|"
                       r"(?:정량|정성|비교|부분|전체|시간\s*의존적)\s*관찰(?:로|에\s*해당)|"
                       r"[0-3]\s*(?:점|단계)\s*(?:→|에서|로\s*판정)")


def summary(text):
    return " ".join(line for line in re.split(r"(?<=[.!?。])\s+|\n+", text or "")
                    if not DIAGNOSIS.search(line)).strip()


def public_practice(item):
    identifier, inputs, output = (item[key] for key in ("id", "input", "output"))
    scene = {"scene": inputs["scene"]} if inputs.get("scene") is not None else {}
    if inputs.get("help"):
        return {"id": identifier, "help": inputs["help"], "text": output["text"], **scene}
    goals = output.get("goals") or {}
    evidence = {axis: goals.get(axis, {}).get("achieved") for axis in ("objectivity", "depth")}
    evidence = {"type": output.get("typeAchievement"), **evidence}
    achieved = [axis for axis, value in evidence.items() if value]
    status = output.get("status")
    legacy_axis = (output.get("learningGoal") or {}).get("dimension")
    if not goals and status == "met" and legacy_axis in ("objectivity", "depth"):
        achieved.append(legacy_axis)
    opening = (output.get("text") or "").split("\n", 1)[0]
    anchor = re.fullmatch(r"자유 관찰 · “.*”", opening)
    feedback = output.get("feedback")
    if feedback is None:
        feedback = opening if anchor else summary(re.sub(r"[^.!?？]+[?？]", "", opening))
    if not re.fullmatch(r"자유 관찰 · “.*”", feedback):
        feedback = summary(feedback)
    question = output.get("question")
    if question is None:
        questions = [re.sub(r"^(객관도|관찰 수준)\s*·\s*", "", q.strip())
                     for q in re.findall(r"[^.!?？\n]+[?？]", output.get("text") or "")]
        question = next((q for q in reversed(questions) if not DIAGNOSIS.search(q)), "")
    if inputs.get("practiceType") == "part" and status == "ready" and not (output.get("spatialCoverage") or output.get("typeProgress")):
        question = "전체 모습이나 더 살펴보고 싶은 한 부분을 골라 직접 본 특징을 관찰 문장으로 적어 볼까요?"
    closing = ("이 유형의 관찰 목표를 모두 달성했어요. 다음 관찰 유형을 시도해 보세요." if status == "met"
               else summary(question) or "자료를 다시 살펴보고 지금 직접 확인한 내용을 관찰 문장으로 적어 볼까요?")
    return {"id": identifier, "text": "\n\n".join(filter(None, (feedback, output.get("transition"), closing))),
            "status": status, "goalCount": len(achieved) or int(not goals and status == "met"),
            "achievedGoals": achieved,
            "goalEvidence": {axis: {"text": value["text"], "summary": summary(value.get("summary"))}
                             for axis, value in evidence.items() if value and value.get("text")},
            "canContinue": output.get("canContinue") is True, **scene,
            **{key: inputs[key] for key in ("notes", "parts", "records") if key in inputs},
            **{key: output[key] for key in ("typeProgress", "nextGoal", "sceneChecks") if key in output}}


def public_report(output, first, later=()):
    def public_rating(row):
        return {"text": row["text"], "objectivity": row.get("objectivity"),
                "depth": row.get("depth"), "types": row.get("types") or []}
    report = output.get("report") or {}
    initial = [public_rating(row) for row in report.get("first", rows_for(None, first))]
    submissions = [(turn["type"], turn["ratings"]) for turn in report["later"]] if "later" in report else later
    return {"first": [row["text"] for row in initial], "firstRatings": initial,
            "later": [{"label": label, "notes": [row["text"] for row in rows],
                       "ratings": [public_rating(row) for row in rows]} for label, rows in submissions],
            "changes": [{"before": row["before"], "after": row["after"], "explanation": summary(row["explanation"])}
                        for row in report.get("changes", [])], "next": [], "limits": summary(report.get("limits"))}


def get_session(activity, owner):
    return one("SELECT * FROM observation_sessions WHERE id=? AND student=?", activity, owner)


def history(owner, activity):
    return [parse_record(row) for row in all_rows(PRACTICE_HISTORY + " ORDER BY date,rowid", owner, activity)]


def checks(activity):
    return {row["kind"]: row["notes"] for row in all_rows(
        "SELECT kind,notes FROM observation_checks WHERE activity=?", activity
    )}


@app.get("/api/activity")
def get_activity(request: Request, id: str = ""):
    owner, observer = student(request)
    session = get_session(id, owner)
    if not session:
        result = error("관찰 활동을 찾을 수 없습니다.", 404)
    else:
        initial = get_record(id, owner) or {"input": {}, "output": {}}
        saved = get_record(session["latest_turn"], owner)
        saved_input = saved["input"] if saved else {}
        scene = saved_input.get("scene") or initial["input"].get("scene") or {}
        saved_checks = checks(id)
        draft = saved_checks.pop("draft", "")
        value = {"id": id, "first": session["first"], "latest": session["latest"] if session["finished"] else draft or session["latest"],
                 "finished": bool(session["finished"]), "checks": saved_checks, "practices": {}, "practiceHistory": {}}
        if scene:
            value["sceneSecond"] = scene.get("videoSecond")
        if "records" in initial["input"]:
            value["firstRecords"] = initial["input"]["records"]
        if "sceneChecks" in initial["output"]:
            value["firstSceneChecks"] = initial["output"]["sceneChecks"]
        if saved:
            value.update(media=saved_input.get("media"), marks=saved_input.get("marks") or {"a": None, "b": None})
        for item in history(owner, id):
            kind = item["input"]["practiceType"]
            turn = public_practice(item)
            value["practiceHistory"].setdefault(kind, []).append(turn)
            current = session["finished"] or item["output"].get("guideVersion") == GUIDE_VERSION
            if current or item["input"].get("help"):
                value["practiceType"] = kind
            if current and not item["input"].get("help"):
                value["practices"][kind] = turn
        if session["finished"]:
            report = one("""SELECT output FROM records WHERE student=? AND mode='report'
                            AND json_extract(input,'$.activity')=? ORDER BY date DESC,rowid DESC LIMIT 1""", owner, id)
            if report:
                fallback = [(TYPES.get(kind, {}).get("label", kind), rows_for(turn.get("records"), turn["notes"]))
                            for kind, turns in value["practiceHistory"].items() for turn in turns if turn.get("notes")]
                value["report"] = public_report(json.loads(report["output"]), session["first"], fallback)
        result = response(value)
    return cookie(result, "observer", observer, 31536000) if observer else result


async def start(owner, raw):
    material, first = as_text(raw.get("organism")), as_text(raw.get("first"))
    if material not in ORGANISMS or not first or len(first) > 1500:
        return error("관찰 대상과 첫 기록을 확인해 주세요.")
    entry = ORGANISMS[material]
    records = validated_rows(entry, raw.get("records"), first)
    if "records" in raw and records is None:
        return error("각 관찰 문장에 붙인 장면을 확인해 주세요.")
    scene_checks = await check_scenes(material, records)
    identifier = str(uuid4())
    second = second_for(entry, raw.get("sceneSecond"))
    inputs = {"organism": material, "first": first, "notes": "", "activity": identifier, "records": records}
    if entry.get("chapters") and second is not None:
        inputs["scene"] = scene_for(entry, second)
    output = {"origin": "independent", "text": "첫 관찰 기록을 저장했어요.", "sources": []}
    if scene_checks is not None:
        output["sceneChecks"] = scene_checks
    with database() as db:
        db.execute("INSERT INTO observation_sessions (id,student,organism,first,latest) VALUES (?,?,?,?,?)",
                   (identifier, owner, material, first, first))
        record(db, identifier, owner, "initial", inputs, output)
    result = {"id": identifier, "first": first, "latest": first, "firstRecords": records}
    if scene_checks is not None:
        result["firstSceneChecks"] = scene_checks
    return response(result, 201)


def write_check(session, raw):
    kind, value = raw.get("kind"), raw.get("value")
    if kind == "reflection":
        entry = as_dict(value)
        key, judgment, reason = entry.get("record"), entry.get("judgment"), as_text(entry.get("reason"))
        if not (session["finished"] and isinstance(key, str) and re.fullmatch(r"(first|later)-\d+(?:-\d+)?", key)
                and judgment in ("verifiable", "partial", "inference") and 0 < len(reason) <= 650):
            return error("점검할 관찰 문장, 판단, 근거를 확인해 주세요.")
        notes = dump({"record": key, "judgment": judgment, "reason": reason})
    else:
        if session["finished"]:
            return error("이미 마친 관찰 활동입니다.", 409)
        if session["id"] in active:
            return error("앞 요청을 처리하고 있어요.", 409)
        if kind not in ("draft", "evidence", "pattern") or not isinstance(value, str) or len(value) > (2500 if kind == "draft" else 650):
            return error("검토 기록을 확인해 주세요.")
        notes = value.strip()
    write("""INSERT INTO observation_checks (activity,kind,notes) VALUES (?,?,?)
             ON CONFLICT(activity,kind) DO UPDATE SET notes=excluded.notes""", session["id"], kind, notes)
    return response({"ok": True})


async def initial_ratings(session, initial):
    material, entry = session["organism"], ORGANISMS[session["organism"]]
    original = initial or {"input": {}, "output": {}}
    if "ratings" in original["output"]:
        return original["output"]["ratings"]
    result = await invoke("diagnoseRecords", **({"material": material, "media": "photo"} if entry["media"] == "photo" else {}),
                          data={"subject": entry["title"], "media": entry["media"],
                                "rows": rows_for(original["input"].get("records"), session["first"]),
                                "sceneEvidence": original["output"].get("sceneChecks")})
    ratings = result["result"] if entry["media"] == "photo" else result
    if initial:
        write("UPDATE records SET output=? WHERE id=? AND student=?",
              dump(original["output"] | {"ratings": ratings}), session["id"], session["student"])
    return ratings


def comparison_scenes(entry, initial, first):
    attached = next((row for row in initial.get("records") or [] if len(row["seconds"]) == 2), None)
    if attached:
        return {**attached, "source": "attached"}
    pattern = r"(?<![\d.])(?:(\d{1,3}):([0-5]\d)(?![\d.])|(?:(\d{1,3})\s*분\s*)?(\d{1,4})\s*초)"
    for text in first.splitlines():
        times = list(dict.fromkeys(60 * int(m or km or 0) + int(s or ks) for m, s, km, ks in re.findall(pattern, text)))
        if len(times) == 2 and all(second_for(entry, t) is not None for t in times):
            return {"text": text.strip(), "seconds": times, "source": "mentioned"}
    return None


def marks_for(entry, raw):
    marks = as_dict(raw.get("marks"))
    return {key: second_for(entry, marks.get(key)) for key in ("a", "b")} if entry["media"] == "video" else None


async def practice(session, raw):
    material, owner, activity = (session[key] for key in ("organism", "student", "id"))
    entry = ORGANISMS[material]
    kind, media = as_text(raw.get("type")), entry["media"]
    parts = {key: as_text(as_dict(raw.get("parts")).get(key)) for key in ("whole", "part")} if kind == "part" and raw.get("parts") else None
    notes = as_text(raw.get("notes")) or "\n".join(filter(None, (parts or {}).values()))
    help_text = as_text(raw.get("help"))
    if "help" in raw and (not help_text or len(help_text) > 1000 or notes or "records" in raw):
        return error("질문을 1,000자 이내로 적어 주세요.")
    if kind not in TYPES or len(notes) > 2500 or (TYPES[kind].get("media") == "video" and media != "video"):
        return error("이 관찰에 필요한 자료와 기록을 확인해 주세요.")
    records = validated_rows(entry, raw.get("records"), notes)
    if "records" in raw and records is None:
        return error("각 관찰 문장에 붙인 장면을 확인해 주세요.")
    last = latest_practice(owner, activity, kind)
    if last and last["output"].get("guideVersion") != GUIDE_VERSION:
        last = None
    if last and not notes and not help_text:
        return response(public_practice(last))
    if not DIRECT:
        return error("AI 코치를 준비 중이에요.", 503)
    if raw.get("previousId") != (last["id"] if last else None) or ((notes or help_text) and not last):
        return error("먼저 이 관찰의 질문을 확인해 주세요. 필요하면 화면을 새로 고쳐 주세요.", 409)

    identifier = str(uuid4())
    second = second_for(entry, raw.get("sceneSecond"))
    scene = scene_for(entry, second)
    context = learning(owner, activity)
    prior = last["output"] if last else {}
    inputs = {"activity": activity, "organism": material, "first": session["first"], "notes": notes,
              "practiceType": kind, "media": media}
    if scene is not None:
        inputs["scene"] = scene
    common = {"type": kind, "subject": entry["title"], "first": session["first"], "media": media,
              "learning": context, "scene": scene}
    if help_text:
        outcome = await invoke("help", material=material, media=media, sceneSecond=second,
                               marks={"a": second}, data=common | {
                                   "help": help_text, "goals": prior.get("goals"),
                                   "typeAchievement": prior.get("typeAchievement"), "previousQuestion": prior.get("question")
                               })
        inputs["help"] = help_text
        mode = "help"
    else:
        uses_time = kind in ("time", "temporal")
        paired = [row for row in records if len(row["seconds"]) == 2] if records is not None and uses_time else None
        marks = marks_for(entry, raw)
        if records is not None and media == "video" and not entry.get("youtubeId"):
            if uses_time:
                seconds = (paired or [row for row in records if row["seconds"]] or [{"seconds": []}])[0]["seconds"]
            else:
                seconds = list(dict.fromkeys(s for row in records for s in row["seconds"]))[:2]
            marks = dict(zip(("a", "b"), [*seconds, None, None]))
        marked = {key: scene_for(entry, value) for key, value in marks.items()} if entry.get("chapters") and marks else None
        initial = get_record(activity, owner) or {"input": {}, "output": {}}
        baseline_comparison = comparison_scenes(entry, initial["input"], session["first"]) if kind == "time" and not notes and not entry.get("youtubeId") else None
        preview = dict(zip(("a", "b"), baseline_comparison["seconds"])) if baseline_comparison else marks
        scenes, ratings = await asyncio.gather(check_scenes(material, records), initial_ratings(session, initial))
        other_focuses = []
        if not notes:
            for other, config in TYPES.items():
                other_turn = latest_practice(owner, activity, other) if other != kind else None
                if other_turn and (focus := other_turn["output"].get("observationFocus")):
                    other_focuses.append({"type": config["label"], "focus": focus})
        coverage = prior.get("spatialCoverage")
        if kind == "part" and last and not coverage:
            older = [r for turn in reversed(history(owner, activity)) if turn["input"]["practiceType"] == kind
                     for r in turn["output"].get("ratings", [])]
            coverage = {}
            for scope, label in (("whole", "전체"), ("part", "부분")):
                evidence = next((r for r in older if (r.get("objectivity") or 0) >= 1 and label in r.get("types", [])), None)
                if evidence:
                    coverage[scope] = evidence["text"]
        fields = ("text", "question", "goals", "typeAchievement", "typeProgress", "assessment",
                  "questionRule", "questionEvidence", "quantitativeFallback")
        previous = ({key: prior[key] for key in fields if key in prior} | {"notes": last["input"].get("notes")}) if last else None
        data = common | {"notes": notes, "rows": rows_for(records, notes), "previous": previous,
                         "canAttachScenes": not entry.get("youtubeId"), "marks": marks, "markedScenes": marked,
                         "otherFocuses": other_focuses, "initialRatings": ratings, "spatialCoverage": coverage}
        optional = {"sceneEvidence": scenes, "firstSceneEvidence": initial["output"].get("sceneChecks"),
                    "firstScene": initial["input"].get("scene"), "pairedRecords": paired, "firstComparison": baseline_comparison}
        data.update({key: value for key, value in optional.items() if value is not None})
        outcome = await invoke("practice", material=material, media=media, marks=preview,
                               sceneSecond=second, onlyPair=uses_time, data=data)
        if scenes is not None:
            outcome["result"]["sceneChecks"] = scenes
        inputs.update({key: value for key, value in {"parts": parts, "marks": marks, "markedScenes": marked,
                                                      "records": records}.items() if value is not None})
        mode = "coach" if notes else "guide"
    inputs["visualEvidence"] = outcome["sources"]
    output = outcome["result"]
    with database() as db:
        record(db, identifier, owner, mode, inputs, output)
        if mode == "coach":
            db.execute("UPDATE observation_sessions SET latest=?,latest_turn=? WHERE id=? AND student=? AND finished=0",
                       (notes, identifier, activity, owner))
    return response(public_practice({"id": identifier, "input": inputs, "output": output}))


async def make_report(session, raw):
    owner, activity, material = (session[key] for key in ("student", "id", "organism"))
    entry = ORGANISMS[material]
    turns = [item for item in history(owner, activity) if item["input"].get("notes")]
    if not turns and (legacy := get_record(session["latest_turn"], owner)) and legacy["input"].get("notes"):
        turns.append(legacy)
    first_ratings = await initial_ratings(session, get_record(activity, owner))

    async def report_turn(item):
        inputs, output = item["input"], item["output"]
        ratings = output.get("ratings")
        if ratings is None:
            ratings = await invoke("diagnoseRecords", data={
                "subject": entry["title"], "media": entry["media"],
                "rows": rows_for(inputs.get("records"), inputs["notes"]), "sceneEvidence": output.get("sceneChecks")
            })
        return {"type": TYPES.get(inputs.get("practiceType"), {}).get("label", "다시 관찰"),
                "notes": inputs["notes"], "ratings": ratings,
                "goals": output.get("goals") or {}, "sceneChecks": output.get("sceneChecks")}

    later = []
    for offset in range(0, len(turns), 2):
        later.extend(await asyncio.gather(*(report_turn(item) for item in turns[offset:offset + 2])))
    output = await invoke("report", data={"subject": entry["name"], "firstRatings": first_ratings, "later": later})
    identifier = str(uuid4())
    report = public_report(output, session["first"])
    inputs = {"activity": activity, "organism": material, "first": session["first"], "media": entry["media"],
              "marks": marks_for(entry, raw), "notes": "\n\n".join(f'{t["type"]}\n{t["notes"]}' for t in later),
              "checks": {key: value for key, value in checks(activity).items() if key not in ("draft", "reflection") and value}}
    with database() as db:
        db.execute("UPDATE observation_sessions SET finished=1 WHERE id=? AND student=? AND finished=0", (activity, owner))
        record(db, identifier, owner, "report", inputs, output)
    return response({"id": identifier, "report": report})


async def legacy_coach(session, raw):
    activity, owner, material = (session[key] for key in ("id", "student", "organism"))
    entry = ORGANISMS[material]
    notes = as_text(raw.get("notes"))
    if not notes or len(notes) > 2500:
        return error("관찰 기록을 확인해 주세요.")
    if raw.get("previousId") != session["latest_turn"]:
        return error("새로 고침하여 가장 최근 관찰을 다시 열어 주세요.", 409)
    saved = get_record(session["latest_turn"], owner)
    prior = saved["output"] if saved else None
    recent = all_rows("""SELECT output FROM records WHERE student=? AND mode='coach'
                         AND json_extract(input,'$.activity')!=? AND json_extract(output,'$.origin')='openai'
                         ORDER BY date DESC LIMIT 6""", owner, activity)
    examples = [json.loads(row["output"]) for row in recent]
    marks = marks_for(entry, raw)
    outcome = await invoke("coach", material=material, media=entry["media"], marks=marks,
                           sceneSecond=second_for(entry, raw.get("sceneSecond")), data={
                               "first": session["first"], "observation": notes, "subject": entry["title"],
                               "media": entry["media"], "marks": marks,
                               "history": [{"goal": t.get("previousGoal"), "evidence": t["evidence"][:150]}
                                           for t in examples if t.get("progress") == "met" and t.get("evidence")][:3],
                               "checks": {key: value for key, value in checks(activity).items()
                                          if value and key not in ("draft", "reflection")},
                               "previous": ({key: prior.get(key) for key in ("goal", "attempts", "question")}
                                            | {"observation": session["latest"]}) if prior else None
                           })
    identifier = str(uuid4())
    output = outcome["result"]
    with database() as db:
        record(db, identifier, owner, "coach", {
            "activity": activity, "organism": material, "first": session["first"], "notes": notes,
            "media": entry["media"], "marks": marks, "visualEvidence": outcome["sources"]
        }, output)
        db.execute("UPDATE observation_sessions SET latest=?,latest_turn=? WHERE id=? AND student=? AND finished=0",
                   (notes, identifier, activity, owner))
        db.execute("DELETE FROM observation_checks WHERE activity=? AND kind='draft'", (activity,))
    return response({"id": identifier, "text": summary(output["text"]), "progress": output["progress"]})


@app.post("/api/start")
@app.post("/api/work")
@app.post("/api/practice")
@app.post("/api/report")
@app.post("/api/coach")
async def activity_write(request: Request):
    owner, observer = student(request)
    try:
        raw = await body(request)
    except ValueError:
        result = error("입력 형식을 확인해 주세요.")
    else:
        result = await run_activity(owner, request.url.path.rsplit("/", 1)[-1], raw)
    return cookie(result, "observer", observer, 31536000) if observer else result


async def run_activity(owner, operation, raw):
    if operation == "start":
        return await start(owner, raw)
    activity = as_text(raw.get("activity"))
    session = get_session(activity, owner)
    if not session:
        return error("처음 관찰 기록을 먼저 제출해 주세요.", 404)
    if operation == "work":
        return write_check(session, raw)
    if session["finished"]:
        return error("이미 마친 관찰 활동입니다.", 409)
    if activity in active:
        return error("앞 요청을 처리하고 있어요.", 409)
    if not DIRECT and operation != "practice":
        return error("AI 코치 설정을 준비 중이에요. 관찰 기록은 작성할 수 있어요.", 503)
    handlers = {"practice": practice, "report": make_report, "coach": legacy_coach}
    messages = {"practice": "AI 안내를 받지 못했어요. 잠시 후 다시 시도해 주세요.",
                "report": "AI 보고서를 만들지 못했어요. 관찰 기록을 유지했으니 다시 시도해 주세요.",
                "coach": "AI 질문을 만들지 못했어요. 작성한 기록을 확인하고 다시 시도해 주세요."}
    active.add(activity)
    try:
        return await handlers[operation](session, raw)
    except (RuntimeError, TimeoutError, ValueError):
        logger.exception("Observation operation failed")
        return error(messages[operation], 502)
    finally:
        active.discard(activity)


@app.get("/{path:path}")
def static(request: Request, path: str):
    route = "/" + path
    name = FILES.get(route)
    if not name:
        return error("주소를 확인해 주세요.", 404)
    file = PUBLIC / name
    if not file.is_file():
        return error("파일을 찾을 수 없습니다.", 404)
    result = FileResponse(file)
    if route in ("/", "/instructor", "/instructor.js", "/style.css"):
        result.headers["Cache-Control"] = "no-cache"
    if route == "/":
        _, observer = student(request)
        if observer:
            cookie(result, "observer", observer, 31536000)
    return result
