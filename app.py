from flask import Flask, render_template, request, redirect, url_for, jsonify
import store
import scheduler

app = Flask(__name__)

DAYS  = scheduler.DAYS
HOURS = scheduler.HOURS


def _grid(timetable):
    """Build {day: {hour: [entry, ...]}} for template rendering."""
    g = {d: {h: [] for h in HOURS} for d in DAYS}
    for e in timetable:
        g[e["day"]][e["hour"]].append(e)
    return g


# Pages
@app.route("/")
def root():
    return redirect(url_for("index"))

@app.route("/timetable")
def index():
    db = store.load()
    return render_template("index.html",
        days=DAYS, hours=HOURS,
        grid=_grid(db["timetable"]),
        courses=db["courses"],
        venues=db["venues"],
        cmap=store.course_map(db),
        lmap=store.lecturer_map(db),
        vmap=store.venue_map(db))


@app.route("/admin")
def admin():
    db = store.load()
    return render_template("admin.html",
        courses=db["courses"],
        lecturers=db["lecturers"],
        venues=db["venues"],
        lmap=store.lecturer_map(db))


@app.route("/export")
def export():
    db  = store.load()
    lvl = request.args.get("level", "all")
    return render_template("export.html",
        days=DAYS, hours=HOURS,
        grid=_grid(db["timetable"]),
        cmap=store.course_map(db),
        lmap=store.lecturer_map(db),
        vmap=store.venue_map(db),
        level=lvl,
        level_int=int(lvl) if lvl != "all" else None,
        courses=db["courses"],
        venues=db["venues"])


# Entity CRUD 

@app.route("/admin/courses", methods=["POST"])
def admin_courses():
    db     = store.load()
    action = request.form["action"]
    code   = request.form.get("code", "").strip().upper()

    if action == "add":
        if code and not any(c["code"] == code for c in db["courses"]):
            db["courses"].append({
                "code":             code,
                "name":             request.form["name"].strip(),
                "level":            store.derive_level(code),
                "lecturer_id":      request.form["lecturer_id"],
                "sessions_per_week": int(request.form.get("sessions_per_week", 2)),
            })

    elif action == "edit":
        for c in db["courses"]:
            if c["code"] == code:
                c["name"]             = request.form["name"].strip()
                c["lecturer_id"]      = request.form["lecturer_id"]
                c["sessions_per_week"] = int(request.form.get("sessions_per_week", c["sessions_per_week"]))
                break

    elif action == "delete":
        db["courses"]   = [c for c in db["courses"]   if c["code"] != code]
        db["timetable"] = [e for e in db["timetable"] if e["course_code"] != code]

    store.save(db)
    return redirect(url_for("admin"))


def _selected_courses(form):
    return [c for c in [form.get("course1", ""), form.get("course2", "")] if c]


def _assign_courses(db, lid, course_codes):
    """Set lecturer_id on each selected course to point at this lecturer."""
    cset = set(course_codes)
    for course in db["courses"]:
        if course["code"] in cset:
            course["lecturer_id"] = lid


@app.route("/admin/lecturers", methods=["POST"])
def admin_lecturers():
    db     = store.load()
    action = request.form["action"]

    if action == "add":
        name = request.form["name"].strip()
        if name:
            taken    = {l["id"] for l in db["lecturers"]}
            lid      = f"l{len(db['lecturers']) + 1}"
            while lid in taken:
                lid += "x"
            selected = _selected_courses(request.form)
            db["lecturers"].append({"id": lid, "name": name, "course_codes": selected})
            _assign_courses(db, lid, selected)

    elif action == "edit":
        lid      = request.form["id"]
        selected = _selected_courses(request.form)
        for l in db["lecturers"]:
            if l["id"] == lid:
                l["name"]         = request.form["name"].strip()
                l["course_codes"] = selected
                break
        _assign_courses(db, lid, selected)

    elif action == "delete":
        lid = request.form["id"]
        db["lecturers"] = [l for l in db["lecturers"] if l["id"] != lid]

    store.save(db)
    return redirect(url_for("admin"))


@app.route("/admin/venues", methods=["POST"])
def admin_venues():
    db     = store.load()
    action = request.form["action"]

    if action == "add":
        name = request.form["name"].strip()
        if name:
            taken = {v["id"] for v in db["venues"]}
            vid   = f"v{len(db['venues']) + 1}"
            while vid in taken:
                vid += "x"
            db["venues"].append({"id": vid, "name": name})

    elif action == "edit":
        vid = request.form["id"]
        for v in db["venues"]:
            if v["id"] == vid:
                v["name"] = request.form["name"].strip()
                break

    elif action == "delete":
        vid             = request.form["id"]
        db["venues"]    = [v for v in db["venues"]    if v["id"] != vid]
        db["timetable"] = [e for e in db["timetable"] if e["venue_id"] != vid]

    store.save(db)
    return redirect(url_for("admin"))


# Scheduler 

@app.route("/generate", methods=["POST"])
def generate():
    db = store.load()
    db["timetable"] = scheduler.generate(db)
    store.save(db)
    return redirect(url_for("index"))


# AJAX 

@app.route("/api/validate", methods=["POST"])
def api_validate():
    data = request.get_json()
    db   = store.load()
    tt   = db["timetable"]

    # For replace: temporarily exclude the entry being replaced so it doesn't
    # cause false positives against itself
    if "exclude" in data:
        ex = data["exclude"]
        tt = [e for e in tt if not (
            e["day"]         == ex["day"] and
            e["hour"]        == ex["hour"] and
            e["course_code"] == ex["course_code"]
        )]

    violations = scheduler.check(
        tt, data["day"], data["hour"],
        data["course_code"], data["venue_id"], db
    )
    return jsonify({"valid": not violations, "violations": violations})


@app.route("/api/place", methods=["POST"])
def api_place():
    data   = request.get_json()
    db     = store.load()
    day, hour = data["day"], data["hour"]
    action = data.get("action", "place")

    if action == "delete":
        db["timetable"] = [
            e for e in db["timetable"]
            if not (e["day"] == day and e["hour"] == hour and e["course_code"] == data["course_code"])
        ]
        store.save(db)
        return jsonify({"ok": True})

    if action == "replace":
        db["timetable"] = [
            e for e in db["timetable"]
            if not (e["day"] == day and e["hour"] == hour and e["course_code"] == data["old_course_code"])
        ]

    violations = scheduler.check(db["timetable"], day, hour,
                                   data["course_code"], data["venue_id"], db)
    if violations:
        return jsonify({"ok": False, "violations": violations})

    db["timetable"].append({
        "day": day, "hour": hour,
        "course_code": data["course_code"],
        "venue_id":    data["venue_id"],
    })
    store.save(db)
    return jsonify({"ok": True})

@app.route('/passgen')
def passgen():
    return render_template('password_generator.html')

if __name__ == "__main__":
    app.run(debug=True)