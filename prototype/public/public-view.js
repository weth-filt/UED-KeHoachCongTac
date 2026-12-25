import { getPlan, downloadCsv, onDataChange } from './api-client.js';

const STATUS_LABELS = {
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
  MEDIUM: 'Trung bình',
  LOW: 'Nhắc sớm',
};

const QUARTERS = [
  { id: 1, label: 'Q1', title: 'Quý I (Tháng 1 – 3)', start: '2027-01-01', end: '2027-03-31', months: [1, 2, 3] },
  { id: 2, label: 'Q2', title: 'Quý II (Tháng 4 – 6)', start: '2027-04-01', end: '2027-06-30', months: [4, 5, 6] },
  { id: 3, label: 'Q3', title: 'Quý III (Tháng 7 – 9)', start: '2027-07-01', end: '2027-09-30', months: [7, 8, 9] },
  { id: 4, label: 'Q4', title: 'Quý IV (Tháng 10 – 12)', start: '2027-10-01', end: '2027-12-31', months: [10, 11, 12] },
];

const state = {
  plan: null,
  scopeMode: 'SCHOOL', // 'SCHOOL' (Toàn trường) | 'UNIT' (Phòng/Ban/Khoa)
  selectedUnitId: '',  // '' = tất cả đơn vị
  view: 'week',        // week | month | quarter | year
  selectedQuarter: null,
  selectedMonth: null,
  jumpWeek: null,
  alertsExpanded: false,
};

const els = {
  themeToggle: document.getElementById('themeToggle'),
  exportCsvBtn: document.getElementById('exportCsvBtn'),
  scopeSchoolBtn: document.getElementById('scopeSchoolBtn'),
  scopeUnitBtn: document.getElementById('scopeUnitBtn'),
  scopeSchoolCount: document.getElementById('scopeSchoolCount'),
  scopeUnitCount: document.getElementById('scopeUnitCount'),
  unitPickerPanel: document.getElementById('unitPickerPanel'),
  unitSearchInput: document.getElementById('unitSearchInput'),
  unitChipGrid: document.getElementById('unitChipGrid'),
  kpiTotal: document.getElementById('kpiTotal'),
  kpiWeeksMeta: document.getElementById('kpiWeeksMeta'),
  kpiInProgress: document.getElementById('kpiInProgress'),
  kpiPlannedMeta: document.getElementById('kpiPlannedMeta'),
  kpiCompleted: document.getElementById('kpiCompleted'),
  kpiDelayedMeta: document.getElementById('kpiDelayedMeta'),
  kpiConflicts: document.getElementById('kpiConflicts'),
  kpiHighConflictsMeta: document.getElementById('kpiHighConflictsMeta'),
  alertBanner: document.getElementById('alertBanner'),
  alertToggleBtn: document.getElementById('alertToggleBtn'),
  alertSummaryText: document.getElementById('alertSummaryText'),
  alertChevron: document.getElementById('alertChevron'),
  conflictsList: document.getElementById('conflictsList'),
  clearFiltersBtn: document.getElementById('clearFiltersBtn'),
  quickJumpWrap: document.getElementById('quickJumpWrap'),
  quarterStrip: document.getElementById('quarterStrip'),
  monthStrip: document.getElementById('monthStrip'),
  searchInput: document.getElementById('searchInput'),
  statusFilter: document.getElementById('statusFilter'),
  activeWeeksOnly: document.getElementById('activeWeeksOnly'),
  viewWeek: document.getElementById('viewWeek'),
  viewMonth: document.getElementById('viewMonth'),
  viewQuarter: document.getElementById('viewQuarter'),
  viewYear: document.getElementById('viewYear'),
  syntheticNotice: document.getElementById('syntheticNotice'),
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

function formatShortRange(startIso, endIso) {
  if (!startIso || !endIso) return '';
  const [, sm, sd] = startIso.split('-');
  const [, em, ed] = endIso.split('-');
  return startIso === endIso ? `${sd}/${sm}` : `${sd}/${sm} – ${ed}/${em}`;
}

function datesOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart && aEnd && bStart && bEnd && aStart <= bEnd && bStart <= aEnd;
}

function monthRange(month) {
  const mm = String(month).padStart(2, '0');
  const lastDay = new Date(Date.UTC(2027, month, 0)).getUTCDate();
  return {
    start: `2027-${mm}-01`,
    end: `2027-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

function quarterOfDate(iso) {
  const m = Number(String(iso || '').slice(5, 7));
  if (m >= 1 && m <= 3) return 1;
  if (m >= 4 && m <= 6) return 2;
  if (m >= 7 && m <= 9) return 3;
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
  if (state.scopeMode === 'SCHOOL') {
    return all;
  }
  if (!state.selectedUnitId) return all;
  return all.filter(
    (item) =>
      item.leadUnitId === state.selectedUnitId ||
      (item.coordinatingUnitIds || []).includes(state.selectedUnitId)
  );
}

function filteredItems() {
  const q = els.searchInput.value.trim().toLowerCase();
  const status = els.statusFilter.value;
  const units = unitMap();

  return scopedItems().filter((item) => {
    if (status && item.status !== status) return false;
    if (q) {
      const lead = units.get(item.leadUnitId);
      const hay = `${item.title} ${item.description} ${item.notes} ${item.result} ${lead?.name || ''} ${lead?.code || ''} tuần ${item.weekNumber}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function activeConflicts() {
  const ids = new Set(scopedItems().map((i) => i.id));
  return (state.plan?.conflicts || []).filter((c) => (c.itemIds || []).some((id) => ids.has(id)));
}

function hasAnyFilter() {
  return Boolean(
    state.jumpWeek !== null ||
      state.selectedMonth !== null ||
      state.selectedQuarter !== null ||
      els.searchInput.value.trim() ||
      els.statusFilter.value ||
      els.activeWeeksOnly.checked ||
      (state.scopeMode === 'UNIT' && state.selectedUnitId)
  );
}

function renderScopeSwitcher() {
  const allItems = state.plan.items;
  els.scopeSchoolBtn.classList.toggle('active', state.scopeMode === 'SCHOOL');
  els.scopeSchoolBtn.setAttribute('aria-pressed', String(state.scopeMode === 'SCHOOL'));
  els.scopeUnitBtn.classList.toggle('active', state.scopeMode === 'UNIT');
  els.scopeUnitBtn.setAttribute('aria-pressed', String(state.scopeMode === 'UNIT'));

  els.scopeSchoolCount.textContent = `${allItems.length} việc`;
  els.scopeUnitCount.textContent = `${state.plan.units.length} đơn vị`;
  els.unitPickerPanel.classList.toggle('hidden', state.scopeMode !== 'UNIT');

  if (state.scopeMode !== 'UNIT') return;

  const unitQ = els.unitSearchInput.value.trim().toLowerCase();
  const chips = [
    `<button type="button" class="unit-chip ${!state.selectedUnitId ? 'active' : ''}" data-unit-id="">
      Tất cả đơn vị <span class="unit-chip-count">${allItems.length}</span>
    </button>`,
  ];

  for (const u of state.plan.units) {
    if (unitQ && !`${u.code} ${u.name}`.toLowerCase().includes(unitQ)) continue;
    const count = allItems.filter(
      (i) => i.leadUnitId === u.id || (i.coordinatingUnitIds || []).includes(u.id)
    ).length;
    chips.push(
      `<button type="button" class="unit-chip ${state.selectedUnitId === u.id ? 'active' : ''}" data-unit-id="${escapeHtml(u.id)}">
        <span>${escapeHtml(u.code)}</span>
        <span>· ${escapeHtml(u.name)}</span>
        <span class="unit-chip-count">${count}</span>
      </button>`
    );
  }

  els.unitChipGrid.innerHTML = chips.join('');
  els.unitChipGrid.querySelectorAll('[data-unit-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedUnitId = btn.dataset.unitId;
      state.jumpWeek = null;
      render();
    });
  });
}

function renderSummary() {
  const items = scopedItems();
  const conflicts = activeConflicts();
  const counts = { PLANNED: 0, IN_PROGRESS: 0, COMPLETED: 0, DELAYED: 0 };
  for (const i of items) counts[i.status] = (counts[i.status] || 0) + 1;

  els.syntheticNotice.textContent = state.plan.meta.syntheticNotice || '';
  els.kpiTotal.textContent = items.length;
  els.kpiWeeksMeta.textContent = `${state.plan.summary.totalWeeks} tuần · ${state.plan.summary.totalHolidays} dịp nghỉ lễ`;
  els.kpiInProgress.textContent = counts.IN_PROGRESS;
  els.kpiPlannedMeta.textContent = `${counts.PLANNED} việc đã lên kế hoạch`;
  els.kpiCompleted.textContent = counts.COMPLETED;
  els.kpiDelayedMeta.textContent = `${counts.DELAYED} việc chậm tiến độ`;
  els.kpiConflicts.textContent = conflicts.length;
  els.kpiHighConflictsMeta.textContent = `${conflicts.filter((c) => c.severity === 'HIGH').length} việc trùng ngày lễ`;
}

function renderAlertBanner() {
  const conflicts = activeConflicts();
  if (conflicts.length === 0) {
    els.alertBanner.classList.add('hidden');
    return;
  }

  const holidayCount = conflicts.filter((c) => c.type === 'HOLIDAY_CONFLICT').length;
  const otherCount = conflicts.length - holidayCount;
  els.alertBanner.classList.remove('hidden');
  els.alertBanner.classList.toggle('has-high', holidayCount > 0);

  const parts = [];
  if (holidayCount > 0) parts.push(`${holidayCount} trùng ngày nghỉ lễ`);
  if (otherCount > 0) parts.push(`${otherCount} chồng chéo / nhắc sớm`);
  els.alertSummaryText.textContent = `⚠ Có ${conflicts.length} cảnh báo lịch trình (${parts.join(', ')})`;

  els.alertToggleBtn.setAttribute('aria-expanded', String(state.alertsExpanded));
  els.alertChevron.textContent = state.alertsExpanded ? 'Thu gọn ▴' : 'Xem chi tiết ▾';
  els.conflictsList.classList.toggle('hidden', !state.alertsExpanded);

  els.conflictsList.innerHTML = conflicts
    .map(
      (c) => `
      <button type="button" class="conflict-row" data-jump-week="${escapeHtml(c.weekNumber)}">
        <div>
          <strong>${escapeHtml(c.title)}</strong>
          <span class="muted"> — ${escapeHtml(c.message)}</span>
        </div>
        <span class="conflict-badge conflict-badge-${escapeHtml(c.severity)}">
          ${escapeHtml(SEVERITY_LABELS[c.severity] || c.severity)} · Tuần ${String(c.weekNumber).padStart(2, '0')}
        </span>
      </button>`
    )
    .join('');

  els.conflictsList.querySelectorAll('[data-jump-week]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedMonth = null;
      state.selectedQuarter = null;
      state.jumpWeek = Number(btn.dataset.jumpWeek);
      setActiveView('week');
      render();
      const target = document.querySelector(`tr[data-week="${state.jumpWeek}"]`);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  });
}

function renderQuickJump() {
  const show = state.view === 'week';
  els.quickJumpWrap.classList.toggle('hidden', !show);
  if (!show) return;

  const items = filteredItems();

  els.quarterStrip.innerHTML =
    `<button type="button" class="pill ${!state.selectedQuarter && !state.selectedMonth && !state.jumpWeek ? 'active' : ''}" data-q="all">Tất cả</button>` +
    QUARTERS.map(
      (q) =>
        `<button type="button" class="pill ${state.selectedQuarter === q.id ? 'active' : ''}" data-q="${q.id}">${q.label}</button>`
    ).join('');

  els.monthStrip.innerHTML = Array.from({ length: 12 }, (_, idx) => {
    const m = idx + 1;
    const { start, end } = monthRange(m);
    const hasHoliday = state.plan.holidays.some((h) => datesOverlap(h.startDate, h.endDate, start, end));
    const hasItem = items.some((i) => datesOverlap(i.startDate, i.endDate, start, end));
    const dot = hasHoliday
      ? '<span class="pill-dot is-holiday" title="Có ngày nghỉ lễ"></span>'
      : hasItem
      ? '<span class="pill-dot" title="Có công việc"></span>'
      : '';
    return `<button type="button" class="pill ${state.selectedMonth === m ? 'active' : ''}" data-month="${m}">T${m}${dot}</button>`;
  }).join('');

  els.quarterStrip.querySelectorAll('[data-q]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.jumpWeek = null;
      state.selectedMonth = null;
      state.selectedQuarter = btn.dataset.q === 'all' ? null : Number(btn.dataset.q);
      render();
    });
  });

  els.monthStrip.querySelectorAll('[data-month]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.jumpWeek = null;
      state.selectedQuarter = null;
      state.selectedMonth = Number(btn.dataset.month);
      render();
    });
  });
}

function renderWorkCard(item, units, conflictSet) {
  const hasC = conflictSet.has(item.id);
  const lead = units.get(item.leadUnitId)?.code || item.leadUnitId;
  const coords = (item.coordinatingUnitIds || []).map((id) => units.get(id)?.code || id);

  return `
    <div class="work-card ${item.scope === 'UNIT' ? 'is-unit' : ''} ${hasC ? 'has-conflict' : ''}" data-item-id="${escapeHtml(item.id)}" tabindex="0" role="button">
      <div class="work-card-title">${escapeHtml(item.title)}</div>
      <div class="badge-row">
        <span class="badge ${item.scope === 'SCHOOL' ? 'badge-school' : 'badge-unit'}">
          ${item.scope === 'SCHOOL' ? 'Cấp Trường' : 'Cấp Đơn vị'}
        </span>
        <span class="badge badge-${escapeHtml(item.status)}">${escapeHtml(STATUS_LABELS[item.status] || item.status)}</span>
        <span class="muted" style="font-size:12px;">${formatShortRange(item.startDate, item.endDate)} · Q${quarterOfDate(item.startDate)}</span>
        ${hasC ? '<span class="badge badge-DELAYED">⚠ Cảnh báo</span>' : ''}
      </div>
      <div class="work-meta">
        <strong>Chủ trì:</strong> ${escapeHtml(lead)}${
          coords.length ? ` · <strong>Phối hợp:</strong> ${escapeHtml(coords.join(', '))}` : ''
        }
      </div>
    </div>`;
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
  } else if (state.selectedQuarter !== null) {
    const qInfo = QUARTERS.find((x) => x.id === state.selectedQuarter);
    if (qInfo) weeks = weeks.filter((w) => datesOverlap(w.startDate, w.endDate, qInfo.start, qInfo.end));
  }

  if (onlyActive) {
    weeks = weeks.filter((w) => w.holidayNote || items.some((i) => i.weekNumber === w.weekNumber));
  } else if (q || els.statusFilter.value || (state.scopeMode === 'UNIT' && state.selectedUnitId)) {
    weeks = weeks.filter((w) => {
      const hasItem = items.some((i) => i.weekNumber === w.weekNumber);
      if (hasItem) return true;
      if (q && !els.statusFilter.value && (w.label.toLowerCase().includes(q) || w.holidayNote.toLowerCase().includes(q))) {
        return true;
      }
      return false;
    });
  }

  if (weeks.length === 0) {
    els.viewWeek.innerHTML =
      '<div style="padding:36px;text-align:center;" class="muted">Không có lịch trình nào khớp bộ lọc hiện tại.</div>';
    return;
  }

  const rows = weeks
    .map((w) => {
      const weekItems = items.filter((i) => i.weekNumber === w.weekNumber);
      const isEdge = w.weekNumber === 1 || w.weekNumber === state.plan.weeks.length;
      const isHighlighted = state.jumpWeek === w.weekNumber;
      const hasNewHoliday = w.holidayNote.includes('27/7') || w.holidayNote.includes('24/11');

      const holidayHtml = w.holidayNote
        ? `<div class="holiday-box">${escapeHtml(w.holidayNote)}${
            hasNewHoliday ? '<span class="badge-new-holiday">Nghỉ mới 2027</span>' : ''
          }</div>`
        : '<span class="empty-cell">—</span>';

      const cardsHtml = weekItems.length
        ? `<div class="work-list">${weekItems.map((i) => renderWorkCard(i, units, conflictSet)).join('')}</div>`
        : '<span class="empty-cell">Chưa có công việc</span>';

      const noteHtml = weekItems
        .map((i) => {
          const parts = [];
          if (i.notes) parts.push(escapeHtml(i.notes));
          if (i.result) parts.push(`<strong>Kết quả:</strong> ${escapeHtml(i.result)}`);
          return parts.length ? `<div style="margin-bottom:8px;">${parts.join('<br/>')}</div>` : '';
        })
        .filter(Boolean)
        .join('');

      return `
        <tr data-week="${w.weekNumber}" class="${isEdge ? 'row-edge' : ''} ${isHighlighted ? 'row-highlighted' : ''}">
          <td class="week-cell" style="width:185px;">
            <div class="week-title">${escapeHtml(w.label)}</div>
            <div class="week-range">${escapeHtml(w.displayRange)}</div>
          </td>
          <td style="width:240px;">${holidayHtml}</td>
          <td>${cardsHtml}</td>
          <td style="width:210px;">${noteHtml || '<span class="empty-cell">—</span>'}</td>
        </tr>`;
    })
    .join('');

  els.viewWeek.innerHTML = `
    <table class="plan-table">
      <thead>
        <tr>
          <th style="width:185px;">Tuần &amp; Thời gian</th>
          <th style="width:240px;">Ngày nghỉ lễ / Lưu ý</th>
          <th>Trọng tâm công tác &amp; Đơn vị phụ trách</th>
          <th style="width:210px;">Ghi chú / Kết quả</th>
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
    const monthHolidays = state.plan.holidays.filter((h) => datesOverlap(h.startDate, h.endDate, start, end));
    const monthItems = items.filter((i) => datesOverlap(i.startDate, i.endDate, start, end));

    cards.push(`
      <article class="period-card">
        <div class="period-head">
          <span>Tháng ${String(m).padStart(2, '0')}/2027</span>
          <span class="period-count">${monthItems.length} việc</span>
        </div>
        <div class="period-body">
          ${monthHolidays
            .map(
              (h) =>
                `<div class="month-holiday"><strong>${escapeHtml(h.name)}</strong> (${escapeHtml(h.displayDate)})${
                  h.isNew2027 ? ' <span class="badge-new-holiday">Mới 2027</span>' : ''
                }</div>`
            )
            .join('')}
          ${
            monthItems.length
              ? monthItems.map((i) => renderWorkCard(i, units, conflictSet)).join('')
              : '<div class="muted" style="font-size:13px;">Chưa có công việc trong tháng này.</div>'
          }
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
        <div class="period-head is-quarter">
          <span>${escapeHtml(q.title)}</span>
          <span class="period-count">${qItems.length} việc</span>
        </div>
        <div class="period-body">
          ${qHolidays
            .map(
              (h) =>
                `<div class="month-holiday"><strong>${escapeHtml(h.name)}</strong> (${escapeHtml(h.displayDate)})${
                  h.isNew2027 ? ' <span class="badge-new-holiday">Mới 2027</span>' : ''
                }</div>`
            )
            .join('')}
          ${
            qItems.length
              ? qItems.map((i) => renderWorkCard(i, units, conflictSet)).join('')
              : '<div class="muted" style="font-size:13.5px;">Chưa có công việc trong quý này.</div>'
          }
        </div>
      </article>`;
  }).join('');

  bindDetailClicks(els.viewQuarter);
}

function renderYearView() {
  const items = filteredItems();

  const qHtml = QUARTERS.map((q) => {
    const qItems = items.filter((i) => datesOverlap(i.startDate, i.endDate, q.start, q.end));
    const schoolCount = qItems.filter((i) => i.scope === 'SCHOOL').length;
    const doneCount = qItems.filter((i) => i.status === 'COMPLETED').length;
    const qHolidays = state.plan.holidays.filter((h) => datesOverlap(h.startDate, h.endDate, q.start, q.end));
    return `
      <div class="quarter-mini">
        <h3>${escapeHtml(q.title)}</h3>
        <div><strong>${qItems.length}</strong> đầu việc (${schoolCount} cấp Trường · ${doneCount} hoàn thành)</div>
        <div class="muted" style="font-size:12.5px;margin-top:4px;">
          Dịp lễ: ${qHolidays.length ? qHolidays.map((h) => escapeHtml(h.name)).join(', ') : 'Không có'}
        </div>
      </div>`;
  }).join('');

  const hRows = state.plan.holidays
    .map(
      (h, idx) => `
      <tr>
        <td style="width:48px;">${idx + 1}</td>
        <td><strong>${escapeHtml(h.name)}</strong>${h.isNew2027 ? '<span class="badge-new-holiday">Mới 2027</span>' : ''}</td>
        <td><div class="holiday-box" style="padding:5px 8px;">${escapeHtml(h.displayDate)}</div></td>
        <td style="white-space:nowrap;">${escapeHtml(h.dayOfWeek)}</td>
        <td>${escapeHtml(h.note)}</td>
      </tr>`
    )
    .join('');

  const notesHtml = (state.plan.meta.notes || []).map((n) => `<li>${escapeHtml(n)}</li>`).join('');

  els.viewYear.innerHTML = `
    <article class="panel year-card">
      <h2>Tổng hợp 4 Quý năm 2027</h2>
      <div class="quarter-mini-grid">${qHtml}</div>
      <h2 style="margin-top:18px;">Lưu ý khi lập kế hoạch (từ Excel gốc)</h2>
      <ul class="note-list">${notesHtml}</ul>
    </article>
    <article class="panel year-card table-wrap">
      <h2>8 dịp nghỉ lễ, Tết năm 2027</h2>
      <table class="plan-table" style="min-width:520px;">
        <thead>
          <tr>
            <th>STT</th>
            <th>Dịp nghỉ / ngày lễ</th>
            <th>Thời gian</th>
            <th>Thứ</th>
            <th>Ghi chú</th>
          </tr>
        </thead>
        <tbody>${hRows}</tbody>
      </table>
    </article>`;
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
      ${item.scope === 'SCHOOL' ? 'Cấp Trường' : 'Cấp Đơn vị'}
    </span>
    <span class="badge badge-${escapeHtml(item.status)}">${escapeHtml(STATUS_LABELS[item.status] || item.status)}</span>
    <span class="badge badge-unit">Ưu tiên: ${escapeHtml(PRIORITY_LABELS[item.priority] || item.priority)}</span>`;

  els.detailTitle.textContent = item.title;

  const conflictHtml = itemConflicts.length
    ? `<div class="detail-conflict-box">
        <strong>⚠ Lưu ý / Cảnh báo lịch trình:</strong>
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
  renderScopeSwitcher();
  renderSummary();
  renderAlertBanner();
  renderQuickJump();
  els.clearFiltersBtn.classList.toggle('hidden', !hasAnyFilter());

  if (state.view === 'week') renderWeekView();
  if (state.view === 'month') renderMonthView();
  if (state.view === 'quarter') renderQuarterView();
  if (state.view === 'year') renderYearView();
}

function bindEvents() {
  els.themeToggle.addEventListener('click', () => {
    applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });
  els.exportCsvBtn?.addEventListener('click', () => downloadCsv());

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

  els.unitSearchInput.addEventListener('input', renderScopeSwitcher);

  els.alertToggleBtn.addEventListener('click', () => {
    state.alertsExpanded = !state.alertsExpanded;
    renderAlertBanner();
  });

  els.clearFiltersBtn.addEventListener('click', () => {
    state.jumpWeek = null;
    state.selectedMonth = null;
    state.selectedQuarter = null;
    els.searchInput.value = '';
    els.statusFilter.value = '';
    els.activeWeeksOnly.checked = false;
    if (state.scopeMode === 'UNIT') state.selectedUnitId = '';
    render();
  });

  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      setActiveView(tab.dataset.view);
      render();
    });
  });

  els.searchInput.addEventListener('input', render);
  els.statusFilter.addEventListener('change', render);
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
    render();
  } catch (err) {
    els.viewWeek.innerHTML = `<div style="padding:28px;color:#dc2626;">${escapeHtml(err.message)}</div>`;
  }
}

async function init() {
  applyTheme(localStorage.getItem('ued-theme') || 'light');
  bindEvents();
  onDataChange(loadPlanAndRender);
  await loadPlanAndRender();
}

init();
