import json
import os

_DB = os.path.join(os.path.dirname(__file__), "db.json")


def load():
    with open(_DB) as f:
        return json.load(f)


def save(db):
    with open(_DB, "w") as f:
        json.dump(db, f, indent=2)


def course_map(db):
    return {c["code"]: c for c in db["courses"]}


def lecturer_map(db):
    return {l["id"]: l for l in db["lecturers"]}


def venue_map(db):
    return {v["id"]: v for v in db["venues"]}


def derive_level(code):
    digits = "".join(ch for ch in code if ch.isdigit())
    if not digits:
        return 100
    n = int(digits)
    if n < 200: return 100
    if n < 300: return 200
    if n < 400: return 300
    return 400