'use strict';
/* =========================================================
   Sports Facility Booking - browser client (vanilla JS + Fetch)
   All data comes from the PHP JSON API. Nothing but one harmless
   preference (the facility type filter) is stored in the browser.
   Sections: 1 State, 2 Helpers, 3 API client, 4 Loaders (four states),
   5 Rendering, 6 Booking form, 7 Actions, 8 Maintenance, 9 Start-up
   ========================================================= */

/* ---------- 1. State ---------- */
const PREF_KEY = 'sfb.pref.typeFilter';   // the only thing kept in browser storage

const state = {
  user: null,            // null for guests, otherwise { role, email }
  csrf: '',              // CSRF token from the server (kept in memory only)
  config: null,          // today, openHour, closeHour, maxDuration, maxDaysAhead, approvalOverHours
  allFacilities: [],     // every facility (for selects and names)
  facilities: [],        // facilities matching the current filters (cards)
  totalFacilities: 0,
  types: [],
  bookings: [],
  blocks: [],
  editingId: null,       // id of the booking being edited
  pendingAction: null,   // action waiting for confirmation in the panel
  seq: { facilities: 0, schedule: 0, bookings: 0, blocks: 0 },   // stale-response guards
  liveSeq: 0
};

const $ = (id) => document.getElementById(id);

/* ---------- 2. Small helpers ---------- */
function pad(n) { return String(n).padStart(2, '0'); }
function hourOf(timeStr) { return parseInt(String(timeStr).split(':')[0], 10); }   // "10:00" -> 10
function hourLabel(h) { return pad(h) + ':00'; }
function money(n) { return Number(n).toFixed(2) + ' units'; }
// Pure date arithmetic on "YYYY-MM-DD" strings (the server decides what "today" is)
function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate());
}
function getFacility(id) { return state.allFacilities.find((f) => f.id === id); }
function isManager() { return !!state.user && state.user.role === 'Manager'; }
function isSignedIn() { return !!state.user; }
// Escape text before putting it into innerHTML (prevents HTML injection)
function escapeHtml(text) {
  const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(text).replace(/[&<>"']/g, (c) => map[c]);
}
function showMessage(text, kind) {
  const box = $('globalMessage');
  box.textContent = text;
  box.className = 'message ' + (kind || '');
}
function setFormMessage(text, kind) {
  $('formMessage').textContent = text;
  $('formMessage').className = 'message ' + (kind || '');
}
// Marks an element as busy (aria-busy) and disables it when it can be disabled
function setBusy(element, on) {
  if (!element) return;
  if (on) element.setAttribute('aria-busy', 'true'); else element.removeAttribute('aria-busy');
  if ('disabled' in element) element.disabled = on;
}
// CSS class names come from a whitelist, never from raw server text
const STATUS_CLASS = { Pending: 'status-pending', Approved: 'status-approved', Rejected: 'status-rejected',
                       Cancelled: 'status-cancelled', Completed: 'status-completed' };
const SLOT_CLASS = { Available: 'slot-available', Pending: 'slot-pending', Booked: 'slot-booked',
                     Maintenance: 'slot-maintenance', Past: 'slot-past' };
const SLOT_SYMBOL = { Pending: '◔', Booked: '✖', Maintenance: '⚒', Past: '–' };
function debounce(fn, ms) {
  let timer = null;
  return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); };
}

/* ---------- 3. API client ---------- */
class ApiError extends Error {
  constructor(status, message, fields, data) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.fields = fields || {};
    this.data = data || {};
  }
}

async function api(path, { method = 'GET', body = null } = {}, isRetry = false) {
  const headers = { Accept: 'application/json' };
  const init = { method, headers, credentials: 'same-origin' };
  if (body !== null) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  if (method !== 'GET') headers['X-CSRF-Token'] = state.csrf;

  let response;
  try {
    response = await fetch(path, init);
  } catch (error) {
    throw new ApiError(0, 'Cannot reach the server. Check that it is running, then retry.');
  }
  let data = null;
  try { data = await response.json(); } catch (error) { data = null; }
  if (!data || typeof data !== 'object') throw new ApiError(response.status, 'Unexpected server response.');

  if (!response.ok || data.ok === false) {
    // Token out of date (for example after the session expired): fetch a new one and try once more
    if (response.status === 403 && /csrf/i.test(String(data.error || '')) && !isRetry) {
      await loadSession();
      return api(path, { method, body }, true);
    }
    if (response.status === 401 && state.user) {   // the session ended on the server
      state.user = null;
      applyAuthUi();
    }
    throw new ApiError(response.status, String(data.error || 'Request failed.'), data.fields, data);
  }
  return data;
}

function takeSession(data) {
  state.csrf = data.csrf;
  state.user = data.user;
  state.config = data.config;
}
async function loadSession() { takeSession(await api('/api/session.php')); }
async function signIn(payload) { takeSession(await api('/api/session.php', { method: 'POST', body: payload })); }
async function signOut() { takeSession(await api('/api/session.php', { method: 'DELETE' })); }

/* ---------- 4. Loaders with loading, success, empty and error states ---------- */
const REGIONS = {
  facilities: { status: 'facilityStatus', retry: 'facilityRetry', box: 'facilityList' },
  schedule:   { status: 'scheduleStatus', retry: 'scheduleRetry', box: 'scheduleList' },
  bookings:   { status: 'bookingStatus',  retry: 'bookingRetry',  box: 'tableWrap' },
  blocks:     { status: 'blockStatus',    retry: 'blockRetry',    box: 'blockList' }
};

// One helper for every region: Loading... -> render on success -> error banner with Retry on failure
async function runRegion(name, fetcher, render) {
  const region = REGIONS[name];
  const mySeq = ++state.seq[name];
  const status = $(region.status);
  const retry = $(region.retry);
  const box = $(region.box);
  status.className = 'state';
  status.textContent = '';
  const spinner = document.createElement('span');
  spinner.className = 'spinner';
  spinner.setAttribute('aria-hidden', 'true');
  status.appendChild(spinner);
  status.appendChild(document.createTextNode('Loading…'));
  retry.hidden = true;
  box.setAttribute('aria-busy', 'true');
  try {
    const data = await fetcher();
    if (mySeq !== state.seq[name]) return;        // a newer request replaced this one
    render(data);                                  // render also shows the region's empty message
    status.className = 'state';
    status.textContent = '';
  } catch (error) {
    if (mySeq !== state.seq[name]) return;
    status.className = 'state error-banner';
    status.textContent = error.message || 'Something went wrong.';
    retry.hidden = false;
  } finally {
    if (mySeq === state.seq[name]) box.removeAttribute('aria-busy');
  }
}

async function loadAllFacilities() {
  const data = await api('/api/facilities.php');
  state.allFacilities = data.facilities;
  state.types = data.types;
  fillFacilityControls();
}

function loadFacilities() {
  return runRegion('facilities', () => {
    const q = new URLSearchParams();
    if ($('typeFilter').value) q.set('type', $('typeFilter').value);
    const cap = Number($('capacityFilter').value);
    if (cap > 0) q.set('minCapacity', String(cap));
    const date = $('date').value;
    if (date) {
      q.set('date', date);
      if ($('availFilter').value === 'free') q.set('free', '1');
    }
    return api('/api/facilities.php' + (q.toString() ? '?' + q.toString() : ''));
  }, (data) => {
    state.facilities = data.facilities;
    state.totalFacilities = data.total;
    state.types = data.types;
    renderFacilities();
    renderSummary();
  });
}

function loadSchedule() {
  const facilityId = $('facility').value;
  const date = $('date').value;
  if (!facilityId || !date) {
    state.seq.schedule++;                          // drop any response still on its way
    $('scheduleHint').textContent = 'Choose a facility and a date to see its schedule.';
    $('scheduleList').replaceChildren();
    $('scheduleStatus').textContent = '';
    $('scheduleStatus').className = 'state';
    $('scheduleRetry').hidden = true;
    $('scheduleList').removeAttribute('aria-busy');
    return Promise.resolve();
  }
  return runRegion('schedule',
    () => api('/api/availability.php?' + new URLSearchParams({ facility: facilityId, date })),
    (data) => renderSchedule(data));
}

function loadBookings() {
  if (!isSignedIn()) {                             // guests have no bookings list
    state.seq.bookings++;
    state.bookings = [];
    $('bookingStatus').textContent = '';
    $('bookingStatus').className = 'state';
    $('bookingRetry').hidden = true;
    $('tableWrap').removeAttribute('aria-busy');
    renderBookings();
    renderSummary();
    return Promise.resolve();
  }
  return runRegion('bookings', () => api('/api/bookings.php'), (data) => {
    state.bookings = data.bookings;
    renderBookings();
    renderSummary();
  });
}

function loadBlocks() {
  if (!isManager()) {
    state.seq.blocks++;
    state.blocks = [];
    $('blockStatus').textContent = '';
    $('blockStatus').className = 'state';
    $('blockRetry').hidden = true;
    $('blockList').removeAttribute('aria-busy');
    renderBlocks();
    return Promise.resolve();
  }
  return runRegion('blocks', () => api('/api/maintenance.php'), (data) => {
    state.blocks = data.blocks;
    renderBlocks();
    renderSummary();
  });
}

function refreshAll() {
  return Promise.all([loadFacilities(), loadSchedule(), loadBookings(), loadBlocks()]);
}

/* ---------- 5. Rendering ---------- */
function renderFacilities() {
  const date = $('date').value;
  const selected = $('facility').value;
  $('facilityList').innerHTML = state.facilities.map((f) => {
    const free = f.freeSlots === null || f.freeSlots === undefined
      ? 'Pick a date to see free slots'
      : Number(f.freeSlots) + ' free slots on ' + escapeHtml(date);
    return '<article class="card' + (f.id === selected ? ' selected' : '') + '">' +
      '<h3>' + escapeHtml(f.name) + '</h3>' +
      '<dl><dt>Type</dt><dd>' + escapeHtml(f.type) + '</dd>' +
      '<dt>Capacity</dt><dd>' + Number(f.capacity) + '</dd>' +
      '<dt>Price</dt><dd>' + Number(f.pricePerHour) + ' units/hour</dd>' +
      '<dt>Status</dt><dd>' + escapeHtml(f.status) + '</dd></dl>' +
      '<p>' + free + '</p>' +
      '<button type="button" data-facility="' + escapeHtml(f.id) + '">View schedule' + (isSignedIn() ? ' and book' : '') + '</button></article>';
  }).join('');
  $('facilityEmpty').hidden = state.facilities.length > 0;
}

function renderSchedule(data) {
  const facility = data.facility;
  $('scheduleHint').textContent = facility.name + ' on ' + data.date + ' (' + hourLabel(state.config.openHour) +
    ' to ' + hourLabel(state.config.closeHour) + ').';
  $('scheduleList').innerHTML = data.slots.map((slot) => {
    const status = SLOT_CLASS[slot.status] ? slot.status : 'Past';
    let inner = '<span class="slot-time">' + escapeHtml(slot.label) + '</span>';
    if (status === 'Available') {
      inner += isSignedIn()
        ? '<button type="button" class="secondary" data-hour="' + Number(slot.hour) + '">✔ Available: pick</button>'
        : '<span>✔ Available</span>';
    } else {
      inner += '<span>' + SLOT_SYMBOL[status] + ' ' + status + '</span>';
    }
    return '<li class="slot ' + SLOT_CLASS[status] + '">' + inner + '</li>';
  }).join('');
}

function renderBookings() {
  const status = $('statusFilter').value;
  const date = $('dateFilter').value;
  const all = state.bookings;
  const list = all.filter((b) => (!status || b.status === status) && (!date || b.date === date))
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));

  $('tableWrap').hidden = list.length === 0;
  $('bookingEmpty').hidden = list.length > 0;
  if (list.length === 0) {
    $('bookingEmpty').textContent = all.length === 0
      ? (isManager() ? 'There are no bookings yet.' : 'You have no bookings yet.')
      : 'No bookings match your filters.';
  }

  $('bookingBody').innerHTML = list.map((b) => {
    const f = getFacility(b.facilityId);
    const end = hourOf(b.start) + Number(b.duration);
    const cost = b.status === 'Cancelled' ? 'Fee ' + money(b.fee) : money(b.cost);
    const who = escapeHtml(b.memberName) +
      (b.type === 'Team' ? ' (Team: ' + escapeHtml(b.teamName) + ', ' + Number(b.players) + ' players)' : '');
    const reason = b.reason ? '<span class="reason">Reason: ' + escapeHtml(b.reason) + '</span>' : '';
    const id = Number(b.id);
    let actions = '';
    if (!isManager()) {
      if (b.status === 'Pending') {
        actions += '<button type="button" class="secondary" data-action="edit" data-id="' + id + '">Change date/time</button>';
      }
      if ((b.status === 'Pending' || b.status === 'Approved') && b.cancellation && b.cancellation.allowed) {
        actions += '<button type="button" class="danger" data-action="cancel" data-id="' + id + '">Cancel</button>';
      }
    } else if (b.status === 'Pending') {
      actions += '<button type="button" data-action="approve" data-id="' + id + '">Approve</button>' +
                 '<button type="button" class="danger" data-action="reject" data-id="' + id + '">Reject</button>';
    }
    if (b.status === 'Cancelled' || b.status === 'Rejected' || b.status === 'Completed') {
      actions += '<button type="button" class="secondary" data-action="remove" data-id="' + id + '">Remove</button>';
    }
    return '<tr><td data-label="Facility">' + escapeHtml(f ? f.name : b.facilityId) + '</td>' +
      '<td data-label="Date">' + escapeHtml(b.date) + '</td>' +
      '<td data-label="Time">' + escapeHtml(b.start) + ' to ' + hourLabel(end) + '</td>' +
      '<td data-label="Member">' + who + '</td>' +
      '<td data-label="Status"><span class="status ' + (STATUS_CLASS[b.status] || '') + '">' + escapeHtml(b.status) + '</span>' + reason + '</td>' +
      '<td data-label="Cost">' + cost + '</td>' +
      '<td class="actions">' + (actions || '<span class="hint">No actions</span>') + '</td></tr>';
  }).join('');
}

function renderBlocks() {
  const sorted = state.blocks.slice().sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  $('blockEmpty').hidden = sorted.length > 0 || !isManager();
  $('blockList').innerHTML = sorted.map((bl) => {
    const f = getFacility(bl.facilityId);
    return '<li><span>' + escapeHtml(f ? f.name : bl.facilityId) + ': ' + escapeHtml(bl.date) + ', ' + escapeHtml(bl.start) +
      ' to ' + escapeHtml(bl.end) + ' (' + escapeHtml(bl.reason) + ')</span>' +
      '<button type="button" class="secondary" data-remove-block="' + Number(bl.id) + '">Remove</button></li>';
  }).join('');
}

// Counts update live (dynamic results)
function renderSummary() {
  const count = (s) => state.bookings.filter((b) => b.status === s).length;
  let html = '<li>Facilities shown: ' + state.facilities.length + ' of ' + state.totalFacilities + '</li>';
  if (isSignedIn()) {
    html += '<li>' + (isManager() ? 'All bookings: ' : 'My bookings: ') + state.bookings.length + '</li>' +
      '<li>Pending: ' + count('Pending') + '</li><li>Approved: ' + count('Approved') + '</li>';
  }
  if (isManager()) html += '<li>Maintenance blocks: ' + state.blocks.length + '</li>';
  $('summaryList').innerHTML = html;
}

/* ---------- 6. Booking form: validation, live check, submit ---------- */
const BOOKING_FIELDS = ['memberName', 'email', 'facility', 'date', 'start', 'duration', 'type', 'teamName', 'players'];
// Server field name -> id of the input that shows the error
const BOOKING_FIELD_MAP = { facilityId: 'facility' };
const MAINT_FIELDS = ['mFacility', 'mDate', 'mStart', 'mEnd', 'mReason'];
const MAINT_FIELD_MAP = { facilityId: 'mFacility', date: 'mDate', start: 'mStart', end: 'mEnd', reason: 'mReason' };

function setError(id, message) {
  const span = $('err-' + id);
  if (span) span.textContent = message;
  const input = $(id);
  if (input) input.setAttribute('aria-invalid', message ? 'true' : 'false');
}
function clearErrors(ids) { ids.forEach((id) => setError(id, '')); }

// Shows server errors (error.fields) next to the inputs. Returns the id of the first input to focus.
function showFieldErrors(fields, map, knownIds) {
  let first = null;
  Object.keys(fields || {}).forEach((key) => {
    const id = map[key] || key;
    if (!knownIds.includes(id)) return;
    setError(id, String(fields[key]));
    if (!first) first = id;
  });
  return first;
}
function focusField(id) {
  const target = id === 'type' ? document.querySelector('input[name="bookingType"]') : $(id);
  if (target) target.focus();
}

// Turns browser validation (required, type, pattern, min, max) into a message next to the field
function fieldMessage(id) {
  const input = $(id);
  if (input.checkValidity()) return '';
  const v = input.validity;
  const isDate = input.type === 'date';
  if (v.valueMissing) return 'This field is required.';
  if (v.typeMismatch) return 'Enter a valid value, for example name@example.com.';
  if (v.patternMismatch) return input.title || 'Value is not in the expected format.';
  if (v.badInput) return 'Enter a valid value.';
  if (v.rangeUnderflow) return isDate ? 'The date cannot be in the past.' : 'The value must be at least ' + input.min + '.';
  if (v.rangeOverflow) return isDate ? 'Bookings are only possible in the next ' + state.config.maxDaysAhead + ' days.' : 'The value must be at most ' + input.max + '.';
  return input.validationMessage;
}

function readBookingForm() {
  return {
    memberName: $('memberName').value.trim(),
    email: $('email').value.trim(),
    facilityId: $('facility').value,
    date: $('date').value,
    start: $('start').value,
    duration: Number($('duration').value),
    type: document.querySelector('input[name="bookingType"]:checked').value,
    teamName: $('teamName').value.trim(),
    players: Number($('players').value) || 0
  };
}

// Browser-side checks are only a convenience: the server repeats and decides every rule
function validateBookingForm() {
  clearErrors(BOOKING_FIELDS);
  const data = readBookingForm();
  const problems = [];
  const bad = (id, message) => { setError(id, message); problems.push(id); };

  const toCheck = ['memberName', 'email', 'facility', 'date', 'start', 'duration'];
  if (data.type === 'Team') toCheck.push('teamName', 'players');
  toCheck.forEach((id) => { const m = fieldMessage(id); if (m) bad(id, m); });

  const facility = getFacility(data.facilityId);
  if (data.type === 'Team' && facility && data.players > facility.capacity && !problems.includes('players')) {
    bad('players', facility.name + ' holds at most ' + facility.capacity + ' players.');
  }
  if (!problems.includes('duration') && (data.duration < 1 || data.duration > state.config.maxDuration)) {
    bad('duration', 'Duration must be 1 to ' + state.config.maxDuration + ' hours.');
  }
  if (!problems.includes('start') && !problems.includes('duration') &&
      hourOf(data.start) + data.duration > state.config.closeHour) {
    bad('start', 'The booking must be inside opening hours (' + hourLabel(state.config.openHour) + ' to ' + hourLabel(state.config.closeHour) + ').');
  }
  return { ok: problems.length === 0, data, firstBad: problems[0] };
}

function updateCost() {
  const d = readBookingForm();
  const facility = getFacility(d.facilityId);
  $('costOutput').textContent = facility ? money(facility.pricePerHour * d.duration) : '—';
}

function clearLiveCheck() {
  $('liveCheck').textContent = '';
  $('liveCheck').className = 'live';
  $('suggestion').textContent = '';
}

// Live availability check: asks the server (debounced), ignores answers that arrive out of order
async function runLiveCheck() {
  const d = readBookingForm();
  const mySeq = ++state.liveSeq;
  if (!isSignedIn() || !d.facilityId || !d.date || !d.start) { clearLiveCheck(); return; }
  const q = new URLSearchParams({ facility: d.facilityId, date: d.date, start: d.start, duration: String(d.duration) });
  if (state.editingId) q.set('ignore', String(state.editingId));
  try {
    const data = await api('/api/availability.php?' + q.toString());
    if (mySeq !== state.liveSeq) return;
    const check = data.check;
    clearLiveCheck();
    if (!check) return;
    $('liveCheck').textContent = check.message;
    $('liveCheck').className = 'live ' + (check.state === 'free' ? 'good' : 'bad');
    if (check.state === 'conflict') {
      $('suggestion').innerHTML = check.next
        ? 'Next available slot: ' + escapeHtml(check.next.date) + ' at ' + escapeHtml(check.next.start) +
          '. <button type="button" class="secondary" id="useSuggestion" data-date="' + escapeHtml(check.next.date) +
          '" data-start="' + escapeHtml(check.next.start) + '">Use this slot</button>'
        : 'No free slot of this length in the next ' + state.config.maxDaysAhead + ' days.';
    }
  } catch (error) {
    if (mySeq !== state.liveSeq) return;
    clearLiveCheck();
    $('liveCheck').textContent = error.message;
    $('liveCheck').className = 'live bad';
  }
}
const scheduleLiveCheck = debounce(runLiveCheck, 300);

function toggleTeamFields() {
  const isTeam = readBookingForm().type === 'Team';
  $('teamFields').hidden = !isTeam;
  $('teamName').required = isTeam;
  $('players').required = isTeam;
}

function onBookingFormChanged(event) {
  toggleTeamFields();
  updateCost();
  scheduleLiveCheck();
  if (event.type === 'change' && (event.target.id === 'facility' || event.target.id === 'date')) {
    loadSchedule();
    if (event.target.id === 'date') loadFacilities();     // free-slot counts depend on the date
  }
}

function resetBookingForm() {
  $('bookingForm').reset();
  state.editingId = null;
  clearErrors(BOOKING_FIELDS);
  clearLiveCheck();
  $('email').value = isSignedIn() && !isManager() ? state.user.email : '';
  $('facility').selectedIndex = 0;
  if (state.config) {
    $('date').value = addDays(state.config.today, 1);
    $('start').value = hourLabel(Math.min(10, state.config.closeHour - 1));
  }
  $('formTitle').textContent = 'New booking request';
  $('submitBtn').textContent = 'Request booking';
  $('cancelEditBtn').hidden = true;
  toggleTeamFields();
  updateCost();
  scheduleLiveCheck();
  loadSchedule();
}

async function handleBookingSubmit(event) {
  event.preventDefault();
  if ($('submitBtn').disabled) return;
  const result = validateBookingForm();
  if (!result.ok) {
    setFormMessage('Please fix the errors shown in the form.', 'bad');
    focusField(result.firstBad);
    return;
  }
  setFormMessage('', '');
  const editing = state.editingId;
  $('submitBtn').textContent = 'Saving…';
  setBusy($('submitBtn'), true);
  setBusy($('bookingForm'), true);
  try {
    const path = editing ? '/api/bookings.php?id=' + encodeURIComponent(editing) : '/api/bookings.php';
    const data = await api(path, { method: editing ? 'PUT' : 'POST', body: result.data });
    const status = data.booking.status;
    showMessage(editing
      ? 'Booking updated. Status: ' + status + '.'
      : (status === 'Pending' ? 'Request sent. Status: Pending manager approval.' : 'Booking confirmed. Status: Approved.'), 'good');
    resetBookingForm();
    await Promise.all([loadBookings(), loadSchedule(), loadFacilities()]);
  } catch (error) {
    if (error.status === 422) {
      const first = showFieldErrors(error.fields, BOOKING_FIELD_MAP, BOOKING_FIELDS);
      setFormMessage('Please fix the errors shown in the form.', 'bad');
      if (first) focusField(first);
    } else {
      showMessage(error.message, 'bad');         // 401, 403, 404, 409 and network errors
    }
  } finally {
    setBusy($('submitBtn'), false);
    setBusy($('bookingForm'), false);
    $('submitBtn').textContent = state.editingId ? 'Save changes' : 'Request booking';
  }
}

// Fill the form with an existing Pending booking so the member can change date/time
function startEdit(id) {
  const b = state.bookings.find((x) => Number(x.id) === id);
  if (!b || b.status !== 'Pending') return;
  state.editingId = id;
  $('memberName').value = b.memberName;
  $('email').value = b.email;
  $('facility').value = b.facilityId;
  $('date').value = b.date;
  $('start').value = b.start;
  $('duration').value = String(b.duration);
  document.querySelector('input[name="bookingType"][value="' + b.type + '"]').checked = true;
  $('teamName').value = b.teamName;
  $('players').value = b.players || '';
  $('formTitle').textContent = 'Change booking date or time';
  $('submitBtn').textContent = 'Save changes';
  $('cancelEditBtn').hidden = false;
  clearErrors(BOOKING_FIELDS);
  toggleTeamFields();
  updateCost();
  scheduleLiveCheck();
  loadSchedule();
  $('booking').scrollIntoView();
  $('date').focus();
}

/* ---------- 7. Actions: cancel, approve, reject, remove (confirmation panel) ---------- */
function openPanel(action, title, text, items, needsReason, confirmLabel) {
  state.pendingAction = action;
  $('panelTitle').textContent = title;
  $('panelText').textContent = text;
  $('panelList').innerHTML = items.map((i) => '<li>' + escapeHtml(i) + '</li>').join('');
  $('reasonWrap').hidden = !needsReason;
  $('reasonInput').value = '';
  setError('reasonInput', '');
  $('panelError').textContent = '';
  $('panelConfirm').textContent = confirmLabel;
  setBusy($('panelConfirm'), false);
  setBusy($('panelBack'), false);
  $('actionPanel').hidden = false;
  $('actionPanel').focus();
}
function closePanel() { state.pendingAction = null; $('actionPanel').hidden = true; }

function describeBooking(b) {
  const f = getFacility(b.facilityId);
  return (f ? f.name : b.facilityId) + ', ' + b.date + ', ' + b.start + ' to ' + hourLabel(hourOf(b.start) + Number(b.duration));
}

function askCancel(b) {
  const info = b.cancellation;
  if (!info || !info.allowed) { showMessage('This booking has already started and cannot be cancelled.', 'bad'); return; }
  const text = info.fee > 0
    ? 'The start is within 24 hours, so a 50% fee applies: ' + money(info.fee) + '.'
    : 'More than 24 hours before the start: free cancellation (fee 0.00 units).';
  openPanel({ type: 'cancel', id: Number(b.id) }, 'Cancel this booking?', text, [describeBooking(b)], false, 'Confirm cancellation');
}

async function approveBooking(button, id) {
  setBusy(button, true);
  try {
    await api('/api/bookings.php?action=approve&id=' + id, { method: 'POST' });
    showMessage('Booking approved.', 'good');
    await Promise.all([loadBookings(), loadSchedule(), loadFacilities()]);
  } catch (error) {
    showMessage(error.message, 'bad');
  } finally {
    setBusy(button, false);
  }
}

function handleTableClick(event) {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const id = Number(button.dataset.id);
  const action = button.dataset.action;
  const b = state.bookings.find((x) => Number(x.id) === id);
  if (!b) return;
  if (action === 'edit') startEdit(id);
  if (action === 'cancel') askCancel(b);
  if (action === 'approve') approveBooking(button, id);
  if (action === 'reject') {
    openPanel({ type: 'reject', id }, 'Reject this booking?', 'Enter a reason. The member will see it.', [describeBooking(b)], true, 'Reject booking');
  }
  if (action === 'remove') {
    openPanel({ type: 'remove', id }, 'Remove this booking from the list?', 'This permanently deletes the finished booking.', [describeBooking(b)], false, 'Remove booking');
  }
}

async function confirmPanel() {
  const action = state.pendingAction;
  if (!action) return;
  $('panelError').textContent = '';
  setError('reasonInput', '');
  let reason = '';
  if (action.type === 'reject') {
    reason = $('reasonInput').value.trim();
    if (!reason) { setError('reasonInput', 'Please enter a reason.'); $('reasonInput').focus(); return; }
  }
  setBusy($('panelConfirm'), true);
  setBusy($('panelBack'), true);
  try {
    if (action.type === 'cancel') {
      const data = await api('/api/bookings.php?action=cancel&id=' + action.id, { method: 'POST' });
      showMessage('Booking cancelled. Fee: ' + money(data.booking.fee) + '.', 'good');
    } else if (action.type === 'reject') {
      await api('/api/bookings.php?action=reject&id=' + action.id, { method: 'POST', body: { reason } });
      showMessage('Booking rejected.', 'good');
    } else if (action.type === 'remove') {
      await api('/api/bookings.php?id=' + action.id, { method: 'DELETE' });
      showMessage('Booking removed.', 'good');
    } else if (action.type === 'maintenance') {
      const data = await api('/api/maintenance.php', { method: 'POST', body: Object.assign({}, action.block, { confirm: true }) });
      $('maintenanceForm').reset();
      showMessage('Maintenance block added. ' + Number(data.cancelled) + ' booking(s) cancelled.', 'good');
    }
    closePanel();
    await refreshAll();
  } catch (error) {
    if (error.status === 422 && error.fields && error.fields.reason && action.type === 'reject') {
      setError('reasonInput', String(error.fields.reason));
    } else {
      $('panelError').textContent = error.message;
    }
  } finally {
    setBusy($('panelConfirm'), false);
    setBusy($('panelBack'), false);
  }
}

/* ---------- 8. Maintenance blocks (Manager) ---------- */
async function handleMaintenanceSubmit(event) {
  event.preventDefault();
  if (!isManager() || $('blockSubmit').disabled) return;
  clearErrors(MAINT_FIELDS);
  let firstBad = null;
  MAINT_FIELDS.forEach((id) => {
    const m = fieldMessage(id);
    if (m) { setError(id, m); if (!firstBad) firstBad = id; }
  });
  if (firstBad) { $(firstBad).focus(); return; }
  const block = { facilityId: $('mFacility').value, date: $('mDate').value, start: $('mStart').value,
                  end: $('mEnd').value, reason: $('mReason').value.trim() };
  setBusy($('blockSubmit'), true);
  try {
    const data = await api('/api/maintenance.php', { method: 'POST', body: block });
    $('maintenanceForm').reset();
    showMessage('Maintenance block added. ' + Number(data.cancelled) + ' booking(s) cancelled.', 'good');
    await Promise.all([loadBlocks(), loadBookings(), loadSchedule(), loadFacilities()]);
  } catch (error) {
    if (error.status === 409 && error.data && error.data.needsConfirmation) {
      const affected = Array.isArray(error.data.affected) ? error.data.affected : [];
      openPanel({ type: 'maintenance', block }, 'This block overlaps existing bookings',
        'If you continue, these bookings are cancelled with no fee. Choose "Go back" to abort.',
        affected.map((a) => a.memberName + ': ' + a.description + ' (' + a.status + ')'),
        false, 'Cancel bookings and add block');
    } else if (error.status === 422) {
      const first = showFieldErrors(error.fields, MAINT_FIELD_MAP, MAINT_FIELDS);
      if (first) $(first).focus();
    } else {
      showMessage(error.message, 'bad');
    }
  } finally {
    setBusy($('blockSubmit'), false);
  }
}

async function removeBlock(button) {
  const id = Number(button.dataset.removeBlock);
  setBusy(button, true);
  try {
    await api('/api/maintenance.php?id=' + id, { method: 'DELETE' });
    showMessage('Maintenance block removed.', 'good');
    await Promise.all([loadBlocks(), loadSchedule(), loadFacilities()]);
  } catch (error) {
    showMessage(error.message, 'bad');
    setBusy(button, false);
  }
}

/* ---------- 9. Sign-in, start-up and event listeners ---------- */
function fillHourOptions(select, from, to) {
  select.replaceChildren();
  for (let h = from; h <= to; h++) {
    const option = document.createElement('option');
    option.value = hourLabel(h);
    option.textContent = hourLabel(h);
    select.appendChild(option);
  }
}

function fillFacilityControls() {
  [$('facility'), $('mFacility')].forEach((select) => {
    const keep = select.value;
    select.replaceChildren();
    state.allFacilities.forEach((f) => {
      const option = document.createElement('option');
      option.value = f.id;
      option.textContent = f.name;
      select.appendChild(option);
    });
    if (keep && getFacility(keep)) select.value = keep;
  });
  const typeSelect = $('typeFilter');
  const keepType = typeSelect.value;
  typeSelect.replaceChildren();
  const all = document.createElement('option');
  all.value = '';
  all.textContent = 'All types';
  typeSelect.appendChild(all);
  state.types.forEach((t) => {
    const option = document.createElement('option');
    option.value = t;
    option.textContent = t;
    typeSelect.appendChild(option);
  });
  typeSelect.value = state.types.includes(keepType) ? keepType : '';
}

function setDateLimits() {
  const today = state.config.today;
  const last = addDays(today, state.config.maxDaysAhead);
  ['date', 'mDate'].forEach((id) => { $(id).min = today; $(id).max = last; });
  $('dateHint').textContent = 'Within the next ' + state.config.maxDaysAhead + ' days.';
}

// Preference: the facility type filter is the only thing stored in the browser
function readTypePreference() {
  try { return localStorage.getItem(PREF_KEY) || ''; } catch (error) { return ''; }
}
function saveTypePreference(value) {
  try { localStorage.setItem(PREF_KEY, value); } catch (error) { /* storage unavailable: ignore */ }
}

// Shows who is signed in and which parts of the page are visible
function applyAuthUi() {
  const user = state.user;
  document.body.dataset.role = user ? user.role : 'Guest';
  $('authStatus').textContent = user ? 'Signed in as ' + user.role + ' ' + user.email : 'Not signed in';
  $('signInControls').hidden = !!user;
  $('signOutBtn').hidden = !user;
  $('email').readOnly = !!user && user.role === 'Member';
  if (user && user.role === 'Member' && !state.editingId) $('email').value = user.email;
}

function toggleSignInFields() {
  const isManagerRole = $('roleSelect').value === 'Manager';
  $('emailField').hidden = isManagerRole;
  $('passcodeField').hidden = !isManagerRole;
  setError('currentEmail', '');
  setError('passcode', '');
}

async function afterAuthChange() {
  closePanel();
  applyAuthUi();
  resetBookingForm();
  setFormMessage('', '');
  await refreshAll();
}

async function handleSignIn(event) {
  event.preventDefault();
  if ($('signInBtn').disabled) return;
  clearErrors(['currentEmail', 'passcode']);
  const role = $('roleSelect').value;
  const payload = { role };
  if (role === 'Member') {
    const m = $('currentEmail').value.trim() === '' ? 'This field is required.' : fieldMessage('currentEmail');
    if (m) { setError('currentEmail', m); $('currentEmail').focus(); return; }
    payload.email = $('currentEmail').value.trim();
  } else {
    if (!$('passcode').value) { setError('passcode', 'Enter the manager passcode.'); $('passcode').focus(); return; }
    payload.passcode = $('passcode').value;
  }
  setBusy($('signInBtn'), true);
  try {
    await signIn(payload);
    $('passcode').value = '';
    await afterAuthChange();
    showMessage('Signed in as ' + state.user.role + ' ' + state.user.email + '.', 'good');
  } catch (error) {
    const first = showFieldErrors(error.fields, { email: 'currentEmail' }, ['currentEmail', 'passcode']);
    if (first) {
      $(first).focus();
    } else {
      setError(role === 'Manager' ? 'passcode' : 'currentEmail', error.message);   // for example 429 or no network
    }
  } finally {
    setBusy($('signInBtn'), false);
  }
}

async function handleSignOut() {
  setBusy($('signOutBtn'), true);
  try {
    await signOut();
    await afterAuthChange();
    showMessage('You have been signed out.', 'good');
  } catch (error) {
    showMessage(error.message, 'bad');
  } finally {
    setBusy($('signOutBtn'), false);
  }
}

// Loads the session, config and all facilities, then sets up the controls that depend on them
async function startUp() {
  try {
    await loadSession();
    setDateLimits();
    fillHourOptions($('start'), state.config.openHour, state.config.closeHour - 1);
    fillHourOptions($('mStart'), state.config.openHour, state.config.closeHour - 1);
    fillHourOptions($('mEnd'), state.config.openHour + 1, state.config.closeHour);
    await loadAllFacilities();
    const pref = readTypePreference();
    if (pref && state.types.includes(pref)) $('typeFilter').value = pref;
    applyAuthUi();
    resetBookingForm();
    return true;
  } catch (error) {
    state.config = null;                           // not ready: the Retry button will try again
    showMessage(error.message, 'bad');
    return false;
  }
}

function attachListeners() {
  // Sign-in and sign-out
  $('roleSelect').addEventListener('change', toggleSignInFields);
  $('authForm').addEventListener('submit', handleSignIn);
  $('signOutBtn').addEventListener('click', handleSignOut);

  // Retry buttons of the four regions
  document.querySelectorAll('button.retry').forEach((button) => {
    button.addEventListener('click', async () => {
      const wasReady = !!state.config;
      if (!wasReady && !(await startUp())) {
        $(REGIONS[button.dataset.region].status).textContent = 'Still cannot reach the server.';
        return;
      }
      showMessage('', '');
      const loaders = { facilities: loadFacilities, schedule: loadSchedule, bookings: loadBookings, blocks: loadBlocks };
      if (wasReady) await loaders[button.dataset.region](); else await refreshAll();
    });
  });

  // Facility filters
  const reloadFacilities = () => loadFacilities();
  $('typeFilter').addEventListener('change', () => { saveTypePreference($('typeFilter').value); reloadFacilities(); });
  $('capacityFilter').addEventListener('input', debounce(reloadFacilities, 300));
  $('availFilter').addEventListener('change', reloadFacilities);
  $('clearFilters').addEventListener('click', () => {
    $('typeFilter').value = ''; $('capacityFilter').value = ''; $('availFilter').value = '';
    saveTypePreference('');
    reloadFacilities();
  });
  ['statusFilter', 'dateFilter'].forEach((id) => $(id).addEventListener('input', renderBookings));
  $('clearBookingFilters').addEventListener('click', () => {
    $('statusFilter').value = ''; $('dateFilter').value = '';
    renderBookings();
  });

  // Booking form
  $('bookingForm').addEventListener('input', onBookingFormChanged);
  $('bookingForm').addEventListener('change', onBookingFormChanged);
  $('bookingForm').addEventListener('submit', handleBookingSubmit);
  $('cancelEditBtn').addEventListener('click', () => { resetBookingForm(); setFormMessage('Editing stopped.', ''); });
  $('suggestion').addEventListener('click', (event) => {
    const button = event.target.closest('#useSuggestion');
    if (!button) return;
    $('date').value = button.dataset.date;
    $('start').value = button.dataset.start;
    updateCost();
    scheduleLiveCheck();
    loadSchedule();
    loadFacilities();
    $('start').focus();
  });

  // Facility cards and schedule slots (event delegation)
  $('facilityList').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-facility]');
    if (!button) return;
    $('facility').value = button.dataset.facility;
    updateCost();
    scheduleLiveCheck();
    loadSchedule();
    renderFacilities();
    $('booking').scrollIntoView();
    if (isSignedIn()) $('facility').focus(); else $('h-sched').focus();
  });
  $('scheduleList').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-hour]');
    if (!button) return;
    $('start').value = hourLabel(Number(button.dataset.hour));
    updateCost();
    scheduleLiveCheck();
    $('start').focus();
  });

  // Bookings table, confirmation panel, maintenance
  $('bookingBody').addEventListener('click', handleTableClick);
  $('panelConfirm').addEventListener('click', confirmPanel);
  $('panelBack').addEventListener('click', closePanel);
  $('maintenanceForm').addEventListener('submit', handleMaintenanceSubmit);
  $('blockList').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-remove-block]');
    if (button && isManager()) removeBlock(button);
  });
}

async function init() {
  attachListeners();
  toggleSignInFields();
  applyAuthUi();
  await startUp();
  await refreshAll();
}

init();
