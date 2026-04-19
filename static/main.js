/* ── Generate — loading overlay ───────────────────────────────────────────── */
const genForm = document.getElementById('generate-form');
if (genForm) {
  genForm.addEventListener('submit', () => {
    const el = document.createElement('div');
    el.className = 'loading-overlay';
    el.innerHTML = `<div class="loading-spinner"></div>
                    <span class="loading-text">Generating schedule…</span>`;
    document.body.appendChild(el);
  });
}

/* ── Level tabs ───────────────────────────────────────────────────────────── */
let activeLevel = 'all';

document.querySelectorAll('.level-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.level-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    activeLevel = tab.dataset.level;
    applyFilter();

    const exportLink = document.getElementById('export-link');
    if (exportLink) exportLink.href = `/export?level=${activeLevel}`;
  });
});

function applyFilter() {
  document.querySelectorAll('.timetable-cell').forEach(cell => {
    const all = cell.querySelectorAll('.course-chip');
    let visible = 0;

    all.forEach(chip => {
      const show = activeLevel === 'all' || chip.dataset.level === activeLevel;
      chip.classList.toggle('hidden', !show);
      if (show) visible++;
    });

    const hasChips = all.length > 0;
    cell.classList.toggle('level-empty', hasChips && visible === 0);
    // Restore/remove the CSS empty-indicator correctly
    cell.classList.toggle('empty', !hasChips);
  });
}

/* ── Grid cell clicks ─────────────────────────────────────────────────────── */
document.querySelectorAll('.timetable-cell').forEach(cell => {
  cell.addEventListener('click', () => {
    const day  = cell.dataset.day;
    const hour = cell.dataset.hour;
    const all  = Array.from(cell.querySelectorAll('.course-chip'));
    const vis  = all.filter(c => !c.classList.contains('hidden'));
    openModal(day, hour, vis, all.length);
  });
});

/* ── Modal plumbing ───────────────────────────────────────────────────────── */
const overlay    = document.getElementById('modal-overlay');
const modalTitle = document.getElementById('modal-title');
const modalBody  = document.getElementById('modal-body');

const DAY_NAMES = {
  MON: 'Monday', TUE: 'Tuesday', WED: 'Wednesday', THU: 'Thursday', FRI: 'Friday'
};

function openModal(day, hour, visChips, totalCount) {
  if (!overlay) return;
  modalTitle.textContent = `${DAY_NAMES[day] || day} · ${hour}`;

  if (visChips.length > 0 || totalCount > 0) {
    renderOccupied(day, hour, visChips, totalCount);
  } else {
    renderPlace(day, hour, null);
  }

  overlay.classList.remove('hidden');
  document.body.classList.add('modal-open');
}

function closeModal() {
  if (overlay) overlay.classList.add('hidden');
  document.body.classList.remove('modal-open');
}

if (overlay) overlay.addEventListener('click', e => { if (e.target === overlay) closeModal(); });
const closeBtn = document.getElementById('modal-close');
if (closeBtn) closeBtn.addEventListener('click', closeModal);

/* ── Occupied cell modal ──────────────────────────────────────────────────── */
function renderOccupied(day, hour, chips, totalCount) {
  let html = '';

  if (chips.length === 0 && totalCount > 0) {
    const noun = totalCount === 1 ? 'course' : 'courses';
    html += `<p class="slot-note">${totalCount} ${noun} from other level(s) occupy this slot.<br>
             Switch to <strong>All</strong> tab to view and edit them.</p>`;
  } else {
    html += '<div class="existing-entries">';
    chips.forEach(chip => {
      const code  = chip.dataset.course;
      const vid   = chip.dataset.venue;
      const level = chip.dataset.level;
      html += `
        <div class="entry-row level-${level}">
          <div class="entry-info">
            <span class="entry-code">${code}</span>
            <div class="entry-venue">${venueNameById(vid)}</div>
          </div>
          <div class="entry-actions">
            <button class="btn-replace" data-code="${code}" data-venue="${vid}">Replace</button>
            <button class="btn-delete"  data-code="${code}">Delete</button>
          </div>
        </div>`;
    });
    html += '</div>';
  }

  if (totalCount < 2) {
    html += `<button class="btn-add-another" id="btn-add-another">+ Add another course to this slot</button>`;
  }

  modalBody.innerHTML = html;

  modalBody.querySelectorAll('.btn-delete').forEach(btn => {
    btn.addEventListener('click', async () => {
      await doDelete(day, hour, btn.dataset.code);
      closeModal();
      location.reload();
    });
  });

  modalBody.querySelectorAll('.btn-replace').forEach(btn => {
    btn.addEventListener('click', () => {
      modalTitle.textContent = `Replace · ${DAY_NAMES[day]} ${hour}`;
      renderPlace(day, hour, { oldCode: btn.dataset.code, oldVenue: btn.dataset.venue });
    });
  });

  const addBtn = document.getElementById('btn-add-another');
  if (addBtn) {
    addBtn.addEventListener('click', () => {
      modalTitle.textContent = `Add · ${DAY_NAMES[day]} ${hour}`;
      renderPlace(day, hour, null);
    });
  }
}

/* ── Place / Replace form ─────────────────────────────────────────────────── */
function renderPlace(day, hour, replaceCtx) {
  const label = replaceCtx ? 'Replace' : 'Place';

  modalBody.innerHTML = `
    <div class="place-form">
      <div class="form-group">
        <label>Course</label>
        <select id="mc-course" class="form-select">
          <option value="">— select course —</option>
          ${courseOptions()}
        </select>
      </div>
      <div class="form-group">
        <label>Venue</label>
        <select id="mc-venue" class="form-select">
          <option value="">— select venue —</option>
          ${venueOptions()}
        </select>
      </div>
      <div id="mc-feedback" class="validation-feedback hidden"></div>
      <div class="modal-footer">
        <button id="mc-cancel"  class="btn-secondary">Cancel</button>
        <button id="mc-confirm" class="btn-primary" disabled>${label}</button>
      </div>
    </div>`;

  const courseEl  = document.getElementById('mc-course');
  const venueEl   = document.getElementById('mc-venue');
  const confirmBtn = document.getElementById('mc-confirm');

  if (replaceCtx) {
    courseEl.value = replaceCtx.oldCode;
    venueEl.value  = replaceCtx.oldVenue;
  }

  document.getElementById('mc-cancel').addEventListener('click', closeModal);

  let debounce;
  const onChange = () => {
    clearTimeout(debounce);
    confirmBtn.disabled = true;
    if (!courseEl.value || !venueEl.value) { setFeedback(null); return; }
    debounce = setTimeout(() => doValidate(day, hour, courseEl.value, venueEl.value, replaceCtx, confirmBtn), 280);
  };
  courseEl.addEventListener('change', onChange);
  venueEl.addEventListener('change',  onChange);

  confirmBtn.addEventListener('click', async () => {
    const ok = await doPlace(day, hour, courseEl.value, venueEl.value, replaceCtx);
    if (ok) { closeModal(); location.reload(); }
  });
}

/* ── AJAX helpers ─────────────────────────────────────────────────────────── */
async function doValidate(day, hour, courseCode, venueId, replaceCtx, confirmBtn) {
  const payload = { day, hour, course_code: courseCode, venue_id: venueId };
  if (replaceCtx) payload.exclude = { day, hour, course_code: replaceCtx.oldCode };

  try {
    const r    = await fetch('/api/validate', { method:'POST', headers:jsonHeaders(), body:JSON.stringify(payload) });
    const data = await r.json();
    if (data.valid) {
      setFeedback('valid', '✓ No conflicts detected.');
      confirmBtn.disabled = false;
    } else {
      setFeedback('invalid', data.violations.map(v => `<div>⚠ ${v}</div>`).join(''));
      confirmBtn.disabled = true;
    }
  } catch(e) { console.error('validate:', e); }
}

async function doPlace(day, hour, courseCode, venueId, replaceCtx) {
  const payload = { day, hour, course_code: courseCode, venue_id: venueId,
                    action: replaceCtx ? 'replace' : 'place' };
  if (replaceCtx) payload.old_course_code = replaceCtx.oldCode;
  try {
    const r = await fetch('/api/place', { method:'POST', headers:jsonHeaders(), body:JSON.stringify(payload) });
    return (await r.json()).ok;
  } catch(e) { console.error('place:', e); return false; }
}

async function doDelete(day, hour, courseCode) {
  try {
    await fetch('/api/place', {
      method: 'POST', headers: jsonHeaders(),
      body: JSON.stringify({ day, hour, course_code: courseCode, action: 'delete' })
    });
  } catch(e) { console.error('delete:', e); }
}

function setFeedback(state, html = '') {
  const fb = document.getElementById('mc-feedback');
  if (!fb) return;
  if (!state) { fb.className = 'validation-feedback hidden'; return; }
  fb.className = `validation-feedback ${state}`;
  fb.innerHTML = html;
}

function jsonHeaders() {
  return { 'Content-Type': 'application/json' };
}

/* ── Admin edit forms ─────────────────────────────────────────────────────── */
document.querySelectorAll('.btn-edit-course').forEach(btn => {
  btn.addEventListener('click', () => {
    const f = document.getElementById('edit-course-form');
    if (!f) return;
    document.getElementById('ec-code').value         = btn.dataset.code;
    document.getElementById('ec-code-display').value = btn.dataset.code;
    document.getElementById('ec-name').value          = btn.dataset.name;
    document.getElementById('ec-lecturer').value      = btn.dataset.lecturer;
    document.getElementById('ec-spw').value           = btn.dataset.spw;
    f.classList.remove('hidden');
    f.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
});

document.querySelectorAll('.btn-edit-lecturer').forEach(btn => {
  btn.addEventListener('click', () => {
    const f = document.getElementById('edit-lecturer-form');
    if (!f) return;
    const assigned = btn.dataset.courses ? btn.dataset.courses.split(',').filter(Boolean) : [];
    document.getElementById('el-id').value      = btn.dataset.id;
    document.getElementById('el-name').value    = btn.dataset.name;
    document.getElementById('el-course1').value = assigned[0] || '';
    document.getElementById('el-course2').value = assigned[1] || '';
    f.classList.remove('hidden');
    f.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
});

document.querySelectorAll('.btn-edit-venue').forEach(btn => {
  btn.addEventListener('click', () => {
    const f = document.getElementById('edit-venue-form');
    if (!f) return;
    document.getElementById('ev-id').value   = btn.dataset.id;
    document.getElementById('ev-name').value = btn.dataset.name;
    f.classList.remove('hidden');
    f.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
});

document.querySelectorAll('.btn-cancel-edit').forEach(btn => {
  btn.addEventListener('click', () => {
    const f = document.getElementById(btn.dataset.target);
    if (f) f.classList.add('hidden');
  });
});

/* ── Template data helpers ────────────────────────────────────────────────── */
function courseOptions() {
  if (typeof COURSE_DATA === 'undefined') return '';
  return [...COURSE_DATA]
    .sort((a, b) => a.level - b.level || a.code.localeCompare(b.code))
    .map(c => `<option value="${c.code}">[L${c.level}] ${c.code} — ${c.name}</option>`)
    .join('');
}

function venueOptions() {
  if (typeof VENUE_DATA === 'undefined') return '';
  return VENUE_DATA.map(v => `<option value="${v.id}">${v.name}</option>`).join('');
}

function venueNameById(vid) {
  if (typeof VENUE_DATA === 'undefined') return vid;
  return VENUE_DATA.find(v => v.id === vid)?.name ?? vid;
}