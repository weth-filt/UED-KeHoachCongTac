import { getPlan, downloadCsv, onDataChange } from './api-client.js';

const STATUS_SHORT = {
  PLANNED: 'Kế hoạch',
  IN_PROGRESS: 'Đang làm',
  COMPLETED: 'Xong',
  DELAYED: 'Chậm',
};

const STATUS_FULL = {
  PLANNED: 'Đã lên kế hoạch',
  IN_PROGRESS: 'Đang triển khai',
  COMPLETED: 'Hoàn thành',
  DELAYED: 'Chậm tiến độ',
};

const PRIORITY_LABELS = {
  HIGH: 'Cao',
  MEDIUM: 'Trung bình',
  LOW: 'Thấp',
};

const SEVERITY_LABELS = {
  HIGH: 'Cao',
  MEDIUM: 'Lưu ý',
  LOW: 'Sớm',
};

const QUARTERS = [
  { id: 1, title: 'Quý I (Tháng 1 – 3)', start: '2027-01-01', end: '2027-03-31' },
  { id: 2, title: 'Quý II (Tháng 4 – 6)', start: '2027-04-01', end: '2027-06-30' },
  { id: 3, title: 'Quý III (Tháng 7 – 9)', start: '2027-07-01', end: '2027-09-30' },
  { id: 4, title: 'Quý IV (Tháng 10 – 12)', start: '2027-10-01', end: '2027-12-31' },
];

const state = {
  plan: null,
  scopeMode: 'SCHOOL', // 'SCHOOL' | 'UNIT'
  selectedUnitId: '',
  view: 'week', // week | month | quarter | year
  selectedMonth: null,
  jumpWeek: null,
  alertsExpanded: false,
};

const els = {
  themeToggle: document.getElementById('themeToggle'),
  exportCsvBtn: document.getElementById('exportCsvBtn'),
  scopeSchoolBtn: document.getElementById('scopeSchoolBtn'),
  scopeUnitBtn: document.getElementById('scopeUnitBtn'),
  unitSelect: document.getElementById('unitSelect'),
  searchInput: document.getElementById('searchInput'),
  activeWeeksOnly: document.getElementById('activeWeeksOnly'),
  monthJumpRow: document.getElementById('monthJumpRow'),
  monthStrip: document.getElementById('monthStrip'),
  clearFiltersBtn: document.getElementById('clearFiltersBtn'),
  alertBanner: document.getElementById('alertBanner'),
  alertToggleBtn: document.getElementById('alertToggleBtn'),
  alertSummaryText: document.getElementById('alertSummaryText'),
  alertChevron: document.getElementById('alertChevron'),
  conflictsList: document.getElementById('conflictsList'),
  viewWeek: document.getElementById('viewWeek'),
  viewMonth: document.getElementById('viewMonth'),
  viewQuarter: document.getElementById('viewQuarter'),
  viewYear: document.getElementById('viewYear'),
  detailModal: document.getElementById('detailModal'),
  detailBadges: document.getElementById('detailBadges'),
  detailTitle: document.getElementById('detailTitle'),
  detailBody: document.getElementById('detailBody'),
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDateVi(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function formatShortDate(iso) {
  if (!iso) return '';
  const [, m, d] = iso.split('-');
  return `${d}/${m}`;
}

function formatShortRange(startIso, endIso) {
  if (!startIso || !endIso) return '';
  return startIso === endIso
    ? formatShortDate(startIso)
    : `${formatShortDate(startIso)}–${formatShortDate(endIso)}`;
}

function formatWeekRangeShort(week) {
  return `${formatShortDate(week.startDate)} – ${formatShortDate(week.endDate)}`;
}

function datesOverlap(aStart, aEnd, bStart, bEnd) {
  return Boolean(aStart && aEnd && bStart && bEnd && aStart <= bEnd && bStart <= aEnd);
}

function monthRange(month) {
  const mm = String(month).padStart(2, '0');
  const lastDay = new Date(Date.UTC(2027, month, 0)).getUTCDate();
  return { start: `2027-${mm}-01`, end: `2027-${mm}-${String(lastDay).padStart(2, '0')}` };
}

function quarterOfDate(iso) {
  const m = Number(String(iso || '').slice(5, 7));
  if (m <= 3) return 1;
  if (m <= 6) return 2;
  if (m <= 9) return 3;
  return 4;
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('ued-theme', theme);
  els.themeToggle.textContent = theme === 'dark' ? '☀️ Sáng' : '🌙 Tối';
}

function unitMap() {
  return new Map((state.plan?.units || []).map((u) => [u.id, u]));
}

function conflictedItemIds() {
  const set = new Set();
  for (const c of state.plan?.conflicts || []) {
    for (const id of c.itemIds || []) set.add(id);
  }
  return set;
}

function scopedItems() {
  const all = state.plan?.items || [];
  if (state.scopeMode === 'SCHOOL' || !state.selectedUnitId) return all;
  return all.filter(
    (item) =>
      item.leadUnitId === state.selectedUnitId ||
      (item.coordinatingUnitIds || []).includes(state.selectedUnitId)
  );
}

function filteredItems() {
  const q = els.searchInput.value.trim().toLowerCase();
  const units = unitMap();
  return scopedItems().filter((item) => {
    if (!q) return true;
    const lead = units.get(item.leadUnitId);
    const hay = `${item.title} ${item.notes} ${item.result} ${lead?.name || ''} ${lead?.code || ''} tuần ${item.weekNumber}`.toLowerCase();
    return hay.includes(q);
  });
}

function activeConflicts() {
  const ids = new Set(scopedItems().map((i) => i.id));
  return (state.plan?.conflicts || []).filter((c) => (c.itemIds || []).some((id) => ids.has(id)));
}

function weekHolidays(week) {
  return (state.plan?.holidays || []).filter((h) =>
    datesOverlap(h.startDate, h.endDate, week.startDate, week.endDate)
  );
}

function hasExtraFilter() {
  return Boolean(
    state.jumpWeek !== null ||
      state.selectedMonth !== null ||
      els.searchInput.value.trim() ||
      (state.scopeMode === 'UNIT' && state.selectedUnitId)
  );
}

function populateUnitSelect() {
  const units = state.plan?.units || [];
  const current = state.selectedUnitId;
  els.unitSelect.innerHTML =
    '<option value="">Tất cả đơn vị</option>' +
    units
      .map((u) => `<option value="${escapeHtml(u.id)}">${escapeHtml(u.code)} — ${escapeHtml(u.name)}</option>`)
      .join('');
  els.unitSelect.value = current;
}

function renderControls() {
  els.scopeSchoolBtn.classList.toggle('active', state.scopeMode === 'SCHOOL');
  els.scopeSchoolBtn.setAttribute('aria-pressed', String(state.scopeMode === 'SCHOOL'));
  els.scopeUnitBtn.classList.toggle('active', state.scopeMode === 'UNIT');
  els.scopeUnitBtn.setAttribute('aria-pressed', String(state.scopeMode === 'UNIT'));
  els.unitSelect.classList.toggle('hidden', state.scopeMode !== 'UNIT');

  const showMonthRow = state.view === 'week';
  els.monthJumpRow.classList.toggle('hidden', !showMonthRow);
  els.clearFiltersBtn.classList.toggle('hidden', !hasExtraFilter());

  if (!showMonthRow) return;

  const items = filteredItems();
  const pills = [
    `<button type="button" class="pill pill-sm ${state.selectedMonth === null && state.jumpWeek === null ? 'active' : ''}" data-month="all">Tất cả</button>`,
  ];
  for (let m = 1; m <= 12; m += 1) {
    const { start, end } = monthRange(m);
    const hasHoliday = state.plan.holidays.some((h) => datesOverlap(h.startDate, h.endDate, start, end));
    const hasItem = items.some((i) => datesOverlap(i.startDate, i.endDate, start, end));
    const dot = hasHoliday
      ? '<span class="pill-dot is-holiday"></span>'
      : hasItem
      ? '<span class="pill-dot"></span>'
      : '';
    pills.push(
      `<button type="button" class="pill pill-sm ${state.selectedMonth === m ? 'active' : ''}" data-month="${m}">T${m}${dot}</button>`
    );
  }
  els.monthStrip.innerHTML = pills.join('');
  els.monthStrip.querySelectorAll('[data-month]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.jumpWeek = null;
      state.selectedMonth = btn.dataset.month === 'all' ? null : Number(btn.dataset.month);
      render();
    });
  });
}

function renderAlertBanner() {
  const conflicts = activeConflicts();
  if (conflicts.length === 0) {
    els.alertBanner.classList.add('hidden');
    return;
  }

  const hasHigh = conflicts.some((c) => c.severity === 'HIGH');
  els.alertBanner.classList.remove('hidden');
  els.alertBanner.classList.toggle('has-high', hasHigh);
  els.alertSummaryText.textContent = `⚠ ${conflicts.length} lưu ý trùng ngày lễ / chồng chéo lịch`;
  els.alertToggleBtn.setAttribute('aria-expanded', String(state.alertsExpanded));
  els.alertChevron.textContent = state.alertsExpanded ? 'Ẩn' : 'Xem';
  els.conflictsList.classList.toggle('hidden', !state.alertsExpanded);

  els.conflictsList.innerHTML = conflicts
    .map(
      (c) => `
      <button type="button" class="conflict-row" data-jump-week="${escapeHtml(c.weekNumber)}">
        <span><strong>${escapeHtml(c.title)}</strong> <span class="muted">— ${escapeHtml(c.message)}</span></span>
        <span class="conflict-badge conflict-badge-${escapeHtml(c.severity)}">
          ${escapeHtml(SEVERITY_LABELS[c.severity] || c.severity)} · T${String(c.weekNumber).padStart(2, '0')}
        </span>
      </button>`
    )
    .join('');

  els.conflictsList.querySelectorAll('[data-jump-week]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedMonth = null;
      state.jumpWeek = Number(btn.dataset.jumpWeek);
      setActiveView('week');
      render();
      document.querySelector(`tr[data-week="${state.jumpWeek}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  });
}

function renderCompactItem(item, units, conflictSet) {
  const hasC = conflictSet.has(item.id);
  const lead = units.get(item.leadUnitId)?.code || item.leadUnitId;
  const coords = (item.coordinatingUnitIds || []).map((id) => units.get(id)?.code || id);
  const scopeTag = item.scope === 'SCHOOL' ? 'Cấp Trường · ' : '';
  const coordText = coords.length ? ` (phối hợp: ${coords.join(', ')})` : '';

  return `
    <div class="pub-item ${item.scope === 'UNIT' ? 'is-unit' : ''} ${hasC ? 'has-conflict' : ''}" data-item-id="${escapeHtml(item.id)}" tabindex="0" role="button">
      <div class="pub-item-line1">
        <span class="pub-item-title">${escapeHtml(item.title)}</span>
        <span class="pub-item-date">${formatShortRange(item.startDate, item.endDate)}</span>
        <span class="badge badge-xs badge-${escapeHtml(item.status)}">${escapeHtml(STATUS_SHORT[item.status] || item.status)}</span>
        ${hasC ? '<span class="pub-warn-dot" title="Có cảnh báo trùng lễ / chồng chéo">⚠</span>' : ''}
      </div>
      <div class="pub-item-line2">${escapeHtml(scopeTag + lead + coordText)}</div>
    </div>`;
}

function renderHolidayLine(holidays) {
  if (!holidays.length) return '';
  return holidays
    .map(
      (h) =>
        `<div class="pub-holiday-line">
          <span>Nghỉ lễ${h.isNew2027 ? ' mới 2027' : ''}: <strong>${escapeHtml(h.name)}</strong> (${escapeHtml(h.displayDate.replace('/2027', ''))})</span>
        </div>`
    )
    .join('');
}

function bindDetailClicks(container) {
  container.querySelectorAll('[data-item-id]').forEach((el) => {
    const open = () => openDetailModal(el.dataset.itemId);
    el.addEventListener('click', open);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });
  });
}

function renderWeekView() {
  const items = filteredItems();
  const units = unitMap();
  const conflictSet = conflictedItemIds();
  const onlyActive = els.activeWeeksOnly.checked;
  const q = els.searchInput.value.trim().toLowerCase();

  let weeks = state.plan.weeks;
  if (state.jumpWeek !== null) {
    weeks = weeks.filter((w) => w.weekNumber === state.jumpWeek);
  } else if (state.selectedMonth !== null) {
    const { start, end } = monthRange(state.selectedMonth);
    weeks = weeks.filter((w) => datesOverlap(w.startDate, w.endDate, start, end));
  }

  if (onlyActive) {
    weeks = weeks.filter((w) => weekHolidays(w).length > 0 || items.some((i) => i.weekNumber === w.weekNumber));
  } else if (q || (state.scopeMode === 'UNIT' && state.selectedUnitId)) {
    weeks = weeks.filter((w) => {
      if (items.some((i) => i.weekNumber === w.weekNumber)) return true;
      return Boolean(q && (w.label.toLowerCase().includes(q) || w.holidayNote.toLowerCase().includes(q)));
    });
  }

  if (weeks.length === 0) {
    els.viewWeek.innerHTML =
      '<div class="pub-empty">Không có lịch trình phù hợp. Thử bỏ chọn <strong>Chỉ tuần có lịch</strong> hoặc bấm <strong>Bỏ lọc</strong>.</div>';
    return;
  }

  const rows = weeks
    .map((w) => {
      const wItems = items.filter((i) => i.weekNumber === w.weekNumber);
      const wHolidays = weekHolidays(w);
      const isHighlighted = state.jumpWeek === w.weekNumber;

      const noteText = wItems
        .map((i) => [i.notes, i.result ? `KQ: ${i.result}` : ''].filter(Boolean).join(' · '))
        .filter(Boolean)
        .map((t) => `<div>${escapeHtml(t)}</div>`)
        .join('');

      return `
        <tr data-week="${w.weekNumber}" class="${isHighlighted ? 'row-highlighted' : ''}">
          <td class="pub-week-cell">
            <div class="pub-week-num">${escapeHtml(w.label)}</div>
            <div class="pub-week-range">${formatWeekRangeShort(w)}</div>
          </td>
          <td class="pub-main-cell">
            ${renderHolidayLine(wHolidays)}
            ${wItems.length ? `<div class="pub-item-list">${wItems.map((i) => renderCompactItem(i, units, conflictSet)).join('')}</div>` : ''}
            ${!wItems.length && !wHolidays.length ? '<span class="muted">—</span>' : ''}
          </td>
          <td class="pub-note-cell">${noteText}</td>
        </tr>`;
    })
    .join('');

  els.viewWeek.innerHTML = `
    <table class="plan-table pub-table">
      <thead>
        <tr>
          <th style="width:128px;">Tuần</th>
          <th>Lịch trình &amp; Đơn vị</th>
          <th style="width:200px;">Ghi chú</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;

  bindDetailClicks(els.viewWeek);
}

function renderMonthView() {
  const items = filteredItems();
  const units = unitMap();
  const conflictSet = conflictedItemIds();

  const cards = [];
  for (let m = 1; m <= 12; m += 1) {
    const { start, end } = monthRange(m);
    const mHolidays = state.plan.holidays.filter((h) => datesOverlap(h.startDate, h.endDate, start, end));
    const mItems = items.filter((i) => datesOverlap(i.startDate, i.endDate, start, end));

    cards.push(`
      <article class="period-card">
        <div class="period-head pub-period-head">
          <span>Tháng ${String(m).padStart(2, '0')}</span>
          <span class="period-count">${mItems.length}</span>
        </div>
        <div class="period-body pub-period-body">
          ${renderHolidayLine(mHolidays)}
          ${mItems.length ? mItems.map((i) => renderCompactItem(i, units, conflictSet)).join('') : '<span class="muted" style="font-size:13px;">Trống</span>'}
        </div>
      </article>`);
  }
  els.viewMonth.innerHTML = cards.join('');
  bindDetailClicks(els.viewMonth);
}

function renderQuarterView() {
  const items = filteredItems();
  const units = unitMap();
  const conflictSet = conflictedItemIds();

  els.viewQuarter.innerHTML = QUARTERS.map((q) => {
    const qHolidays = state.plan.holidays.filter((h) => datesOverlap(h.startDate, h.endDate, q.start, q.end));
    const qItems = items.filter((i) => datesOverlap(i.startDate, i.endDate, q.start, q.end));

    return `
      <article class="period-card">
        <div class="period-head pub-period-head is-quarter">
          <span>${escapeHtml(q.title)}</span>
          <span class="period-count">${qItems.length} việc</span>
        </div>
        <div class="period-body pub-period-body">
          ${renderHolidayLine(qHolidays)}
          ${qItems.length ? qItems.map((i) => renderCompactItem(i, units, conflictSet)).join('') : '<span class="muted" style="font-size:13px;">Chưa có công việc</span>'}
        </div>
      </article>`;
  }).join('');
  bindDetailClicks(els.viewQuarter);
}

function renderYearView() {
  const rows = state.plan.holidays
    .map(
      (h, idx) => `
      <tr>
        <td style="width:44px;">${idx + 1}</td>
        <td><strong>${escapeHtml(h.name)}</strong>${h.isNew2027 ? '<span class="badge-new-holiday">Mới 2027</span>' : ''}</td>
        <td style="white-space:nowrap;"><strong>${escapeHtml(h.displayDate)}</strong></td>
        <td style="white-space:nowrap;">${escapeHtml(h.dayOfWeek)}</td>
        <td class="muted">${escapeHtml(h.note)}</td>
      </tr>`
    )
    .join('');

  els.viewYear.innerHTML = `
    <div class="table-wrap">
      <table class="plan-table pub-table">
        <thead>
          <tr>
            <th>STT</th>
            <th>Dịp nghỉ lễ, Tết năm 2027</th>
            <th>Thời gian</th>
            <th>Thứ</th>
            <th>Ghi chú</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

function setActiveView(view) {
  state.view = view;
  document.querySelectorAll('.tab').forEach((tab) => {
    const active = tab.dataset.view === view;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  els.viewWeek.classList.toggle('hidden', view !== 'week');
  els.viewMonth.classList.toggle('hidden', view !== 'month');
  els.viewQuarter.classList.toggle('hidden', view !== 'quarter');
  els.viewYear.classList.toggle('hidden', view !== 'year');
}

function openDetailModal(id) {
  const item = state.plan.items.find((i) => i.id === id);
  if (!item) return;
  const units = unitMap();
  const lead = units.get(item.leadUnitId)?.name || item.leadUnitId;
  const coords = (item.coordinatingUnitIds || []).map((cid) => units.get(cid)?.name || cid);
  const itemConflicts = (state.plan.conflicts || []).filter((c) => (c.itemIds || []).includes(id));

  els.detailBadges.innerHTML = `
    <span class="badge ${item.scope === 'SCHOOL' ? 'badge-school' : 'badge-unit'}">
      ${item.scope === 'SCHOOL' ? 'Cấp Trường' : 'Đơn vị'}
    </span>
    <span class="badge badge-${escapeHtml(item.status)}">${escapeHtml(STATUS_FULL[item.status] || item.status)}</span>
    <span class="badge badge-unit">Ưu tiên: ${escapeHtml(PRIORITY_LABELS[item.priority] || item.priority)}</span>`;

  els.detailTitle.textContent = item.title;

  const conflictHtml = itemConflicts.length
    ? `<div class="detail-conflict-box">
        <strong>⚠ Lưu ý lịch trình:</strong>
        <ul style="margin:6px 0 0;padding-left:18px;">
          ${itemConflicts.map((c) => `<li>${escapeHtml(c.message)}</li>`).join('')}
        </ul>
      </div>`
    : '';

  els.detailBody.innerHTML = `
    ${conflictHtml}
    <div class="detail-row">
      <div class="detail-label">Thời gian</div>
      <div><strong>Tuần ${String(item.weekNumber).padStart(2, '0')} · Quý ${quarterOfDate(item.startDate)}</strong> (${formatDateVi(item.startDate)} – ${formatDateVi(item.endDate)})</div>
    </div>
    <div class="detail-row">
      <div class="detail-label">Đơn vị chủ trì</div>
      <div>${escapeHtml(lead)}</div>
    </div>
    <div class="detail-row">
      <div class="detail-label">Đơn vị phối hợp</div>
      <div>${coords.length ? escapeHtml(coords.join(', ')) : '<span class="muted">Không có</span>'}</div>
    </div>
    <div class="detail-row">
      <div class="detail-label">Mô tả</div>
      <div>${item.description ? escapeHtml(item.description) : '<span class="muted">Chưa cập nhật</span>'}</div>
    </div>
    <div class="detail-row">
      <div class="detail-label">Ghi chú</div>
      <div>${item.notes ? escapeHtml(item.notes) : '<span class="muted">Không có</span>'}</div>
    </div>
    <div class="detail-row">
      <div class="detail-label">Kết quả</div>
      <div>${item.result ? escapeHtml(item.result) : '<span class="muted">Chưa cập nhật</span>'}</div>
    </div>`;

  els.detailModal.classList.remove('hidden');
}

function render() {
  if (!state.plan) return;
  renderControls();
  renderAlertBanner();
  if (state.view === 'week') renderWeekView();
  if (state.view === 'month') renderMonthView();
  if (state.view === 'quarter') renderQuarterView();
  if (state.view === 'year') renderYearView();
}

function bindEvents() {
  els.themeToggle.addEventListener('click', () => {
    applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });
  els.exportCsvBtn.addEventListener('click', () => downloadCsv());

  els.scopeSchoolBtn.addEventListener('click', () => {
    state.scopeMode = 'SCHOOL';
    state.selectedUnitId = '';
    state.jumpWeek = null;
    render();
  });
  els.scopeUnitBtn.addEventListener('click', () => {
    state.scopeMode = 'UNIT';
    state.jumpWeek = null;
    render();
  });
  els.unitSelect.addEventListener('change', () => {
    state.selectedUnitId = els.unitSelect.value;
    state.jumpWeek = null;
    render();
  });

  els.alertToggleBtn.addEventListener('click', () => {
    state.alertsExpanded = !state.alertsExpanded;
    renderAlertBanner();
  });

  els.clearFiltersBtn.addEventListener('click', () => {
    state.jumpWeek = null;
    state.selectedMonth = null;
    els.searchInput.value = '';
    if (state.scopeMode === 'UNIT') {
      state.selectedUnitId = '';
      els.unitSelect.value = '';
    }
    render();
  });

  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      setActiveView(tab.dataset.view);
      render();
    });
  });

  els.searchInput.addEventListener('input', render);
  els.activeWeeksOnly.addEventListener('change', render);

  document.querySelectorAll('[data-close="detail"]').forEach((el) => {
    el.addEventListener('click', () => els.detailModal.classList.add('hidden'));
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') els.detailModal.classList.add('hidden');
  });
}

async function loadPlanAndRender() {
  try {
    state.plan = await getPlan();
    populateUnitSelect();
    render();
  } catch (err) {
    els.viewWeek.innerHTML = `<div class="pub-empty" style="color:#dc2626;">${escapeHtml(err.message)}</div>`;
  }
}

async function init() {
  applyTheme(localStorage.getItem('ued-theme') || 'light');
  bindEvents();
  onDataChange(loadPlanAndRender);
  await loadPlanAndRender();
}

init();
