import random
import store

DAYS  = ["MON", "TUE", "WED", "THU", "FRI"]
HOURS = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"]
MAX_PER_SLOT = 2


def _next_hour(hour):
    idx = HOURS.index(hour)
    return HOURS[idx + 1] if idx + 1 < len(HOURS) else None


def check(timetable, day, hour, course_code, venue_id, db):
    """
    Returns a list of violation strings. Empty list = valid placement.
    `timetable` may be a temporary slice (e.g. with one entry excluded for replace validation).
    """
    cmap = store.course_map(db)
    lmap = store.lecturer_map(db)
    vmap = store.venue_map(db)

    if course_code not in cmap:
        return [f"Unknown course: {course_code}"]

    course      = cmap[course_code]
    lecturer_id = course["lecturer_id"]
    level       = course["level"]

    existing   = [e for e in timetable if e["day"] == day and e["hour"] == hour]
    violations = []

    if len(existing) >= MAX_PER_SLOT:
        violations.append(f"Slot {day} {hour} is full (max {MAX_PER_SLOT} courses per slot).")
        return violations  # no point checking further

    for e in existing:
        ec = cmap.get(e["course_code"])
        if ec is None:
            continue

        if e["course_code"] == course_code:
            violations.append(f"{course_code} is already scheduled in this slot.")
            continue  # skip the other checks for this entry

        if ec["lecturer_id"] == lecturer_id:
            lname = lmap.get(lecturer_id, {}).get("name", lecturer_id)
            violations.append(
                f"Lecturer conflict: {lname} is already teaching {e['course_code']} at {day} {hour}."
            )

        if e["venue_id"] == venue_id:
            vname = vmap.get(venue_id, {}).get("name", venue_id)
            violations.append(f"Venue conflict: {vname} is already in use at {day} {hour}.")

        if ec["level"] == level:
            violations.append(
                f"Level conflict: L{level} already has {e['course_code']} in this slot."
            )

    return violations


# ── Generator helpers ──────────────────────────────────────────────────────────

def _two_hr_prob(course):
    return 0.5 if course["code"].startswith("CSC") and course["level"] == 400 else 0.25


def _appearances(course):
    """
    Returns a list of durations (1 or 2) summing to sessions_per_week.
    Each element is one visual appearance in the grid.
    """
    rem  = course["sessions_per_week"]
    prob = _two_hr_prob(course)
    out  = []
    while rem > 0:
        if rem >= 2 and random.random() < prob:
            out.append(2); rem -= 2
        else:
            out.append(1); rem -= 1
    return out


# ── Main generator ─────────────────────────────────────────────────────────────

def generate(db):
    """
    Builds a fresh timetable using forward-checking backtracking (light).
    Hard constraints: max 2/slot, no lecturer/venue/level double-booking.
    Soft goal: spread sessions evenly across days via randomised slot ordering.
    Returns a list of timetable entry dicts.
    """
    venue_ids = [v["id"] for v in db["venues"]]
    timetable = []
    skipped   = []

    # One work item per visual appearance of a course
    work = [(course, dur) for course in db["courses"] for dur in _appearances(course)]
    random.shuffle(work)

    for course, dur in work:
        placed = False

        # Flat shuffle of all (day, hour, venue) triples — gives even distribution
        slots = [(d, h, vid) for d in DAYS for h in HOURS for vid in venue_ids]
        random.shuffle(slots)

        for day, hour, vid in slots:
            if dur == 2:
                nxt = _next_hour(hour)
                if nxt is None:
                    continue
                if check(timetable, day, hour, course["code"], vid, db):
                    continue
                if check(timetable, day, nxt,  course["code"], vid, db):
                    continue
                timetable.append({"day": day, "hour": hour, "course_code": course["code"], "venue_id": vid})
                timetable.append({"day": day, "hour": nxt,  "course_code": course["code"], "venue_id": vid})
            else:
                if check(timetable, day, hour, course["code"], vid, db):
                    continue
                timetable.append({"day": day, "hour": hour, "course_code": course["code"], "venue_id": vid})

            placed = True
            break

        if not placed:
            skipped.append(f"{course['code']}({dur}h)")

    if skipped:
        print(f"[scheduler] Could not place: {', '.join(skipped)}")

    return timetable