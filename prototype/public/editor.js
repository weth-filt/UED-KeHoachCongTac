import {
  getPlan,
  getMe,
  logout as apiLogout,
  createItem,
  downloadCsv,
  onDataChange,
} from './api-client.js';

const STATUS_LABELS = {
  PLANNED: 'Đã lên kế hoạch',
  IN_PROGRESS: 'Đang triển khai',
  COMPLETED: 'Hoàn thành',
  DELAYED: 'Chậm tiến độ',
};

const state = {
  user: null,
  plan: null,
};

const els = {
  editorMain: document.getElementById('editorMain'),
  userBadge: document.getElementById('userBadge'),
  themeToggle: document.getElementById('themeToggle'),
  exportCsvBtn: document.getElementById('exportCsvBtn'),
  logoutBtn: document.getElementById('logoutBtn'),
  scopeInfoBanner: document.getElementById('scopeInfoBanner'),
  itemForm: document.getElementById('itemForm'),
  fTitle: document.getElementById('fTitle'),
  fStartDate: document.getElementById('fStartDate'),
  fEndDate: document.getElementById('fEndDate'),
  computedPeriod: document.getElementById('computedPeriod'),
  fScope: document.getElementById('fScope'),
  fPriority: document.getElementById('fPriority'),
  fLeadUnit: document.getElementById('fLeadUnit'),
  fStatus: document.getElementById('fStatus'),
  fCoordUnits: document.getElementById('fCoordUnits'),
  fDescription: document.getElementById('fDescription'),
  fNotes: document.getElementById('fNotes'),
  fResult: document.getElementById('fResult'),
  previewConflicts: document.getElementById('previewConflicts'),
  itemFormError: document.getElementById('itemFormError'),
  listHeading: document.getElementById('listHeading'),
  editorSearchInput: document.getElementById('editorSearchInput'),
  editorItemsList: document.getElementById('editorItemsList'),
  toast: document.getElementById('toast'),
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

function datesOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart && aEnd && bStart && bEnd && aStart <= bEnd && bStart <= aEnd;
}

function quarterOfDate(iso) {
  const m = Number(String(iso || '').slice(5, 7));
  if (m >= 1 && m <= 3) return 1;
  if (m >= 4 && m <= 6) return 2;
  if (m >= 7 && m <= 9) return 3;
  return 4;
}

function findWeek(iso) {
  const weeks = state.plan?.weeks || [];
  return weeks.find((w) => iso >= w.startDate && iso <= w.endDate) || weeks[0];
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('ued-theme', theme);
  els.themeToggle.textContent = theme === 'dark' ? '☀️ Sáng' : '🌙 Tối';
}

function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => els.toast.classList.add('hidden'), 2800);
}

function unitMap() {
  return new Map((state.plan?.units || []).map((u) => [u.id, u]));
}

function allowedLeadUnits() {
  const units = state.plan?.units || [];
  if (state.user?.role === 'ADMIN' || state.user?.canEditAllUnits) return units;
  const set = new Set(state.user?.allowedUnitIds || []);
  return units.filter((u) => set.has(u.id));
}

function selectedCheckboxes(container, name) {
  return Array.from(container.querySelectorAll(`input[name="${name}"]:checked`)).map((el) => el.value);
}

function populateFormOptions() {
  els.fLeadUnit.innerHTML = allowedLeadUnits()
    .map((u) => `<option value="${escapeHtml(u.id)}">${escapeHtml(u.code)} — ${escapeHtml(u.name)}</option>`)
    .join('');

  els.fCoordUnits.innerHTML = (state.plan?.units || [])
    .map(
      (u) =>
        `<label class="coord-chip"><input type="checkbox" name="coordUnit" value="${escapeHtml(u.id)}" /> ${escapeHtml(u.code)}</label>`
    )
    .join('');

  const canSchool = state.user?.role === 'ADMIN' || state.user?.canWriteSchoolScope;
  const schoolOpt = els.fScope.querySelector('option[value="SCHOOL"]');
  if (schoolOpt) {
    schoolOpt.disabled = !canSchool;
    if (!canSchool && els.fScope.value === 'SCHOOL') els.fScope.value = 'UNIT';
  }
}

function renderScopeBanner() {
  const units = unitMap();
  const allowedText =
    state.user.role === 'ADMIN' || state.user.canEditAllUnits
      ? 'Toàn trường (tất cả Phòng / Ban / Khoa)'
      : (state.user.allowedUnitIds || []).map((id) => units.get(id)?.name || id).join(', ');
  const schoolText =
    state.user.role === 'ADMIN' || state.user.canWriteSchoolScope
      ? 'Được ghi mục Cấp Trường'
      : 'Chỉ ghi mục Cấp Đơn vị';

  els.scopeInfoBanner.innerHTML = `
    <div>
      <strong>Phạm vi được phân cấp:</strong> ${escapeHtml(allowedText)} · ${escapeHtml(schoolText)}<br/>
      <span style="font-size:12.5px;">Giới hạn quyền: chỉ ghi thêm nội dung lịch trình theo Tuần / Tháng / Quý / Năm (không sửa/xóa lịch đã lưu).</span>
    </div>
    ${state.user.role === 'ADMIN' ? '<a class="btn btn-ghost btn-sm" href="/admin">Về Trang Admin</a>' : '<a class="btn btn-ghost btn-sm" href="/cong-khai">Xem Trang công khai</a>'}`;
}

function updateComputedPeriod() {
  const s = els.fStartDate.value;
  if (!s) {
    els.computedPeriod.textContent = 'Chọn ngày bắt đầu để hệ thống tự tính Tuần / Tháng / Quý.';
    return;
  }
  const w = findWeek(s);
  const m = s.slice(5, 7);
  const q = quarterOfDate(s);
  els.computedPeriod.textContent = `Tự động xếp vào: ${w ? w.label : '—'} · Tháng ${m}/2027 · Quý ${q}`;
  updatePreviewConflicts();
}

function updatePreviewConflicts() {
  const startDate = els.fStartDate.value;
  const endDate = els.fEndDate.value;
  if (!startDate || !endDate || startDate > endDate || !state.plan) {
    els.previewConflicts.classList.add('hidden');
    return;
  }

  const leadUnitId = els.fLeadUnit.value;
  const coords = selectedCheckboxes(els.fCoordUnits, 'coordUnit').filter((id) => id !== leadUnitId);
  const scope = els.fScope.value;
  const status = els.fStatus.value;
  const units = unitMap();
  const warnings = [];
  let hasHigh = false;

  if (status !== 'COMPLETED') {
    for (const h of state.plan.holidays) {
      if (datesOverlap(startDate, endDate, h.startDate, h.endDate)) {
        hasHigh = true;
        warnings.push(
          `Trùng ngày nghỉ lễ <strong>${escapeHtml(h.name)}</strong> (${escapeHtml(h.displayDate)})${h.isNew2027 ? ' — quy định mới 2027' : ''}.`
        );
      }
    }

    const myUnits = new Set([leadUnitId, ...coords]);
    for (const other of state.plan.items) {
      if (other.status === 'COMPLETED') continue;
      if (!datesOverlap(startDate, endDate, other.startDate, other.endDate)) continue;
      const otherUnits = [other.leadUnitId, ...(other.coordinatingUnitIds || [])];
      const shared = otherUnits.filter((id) => myUnits.has(id));
      if (shared.length > 0) {
        const names = [...new Set(shared)].map((id) => units.get(id)?.code || id).join(', ');
        warnings.push(`Trùng lịch đơn vị <strong>${escapeHtml(names)}</strong> với "${escapeHtml(other.title)}".`);
      }
      if (scope === 'SCHOOL' && other.scope === 'SCHOOL') {
        warnings.push(`Trùng ngày công tác cấp Trường với "${escapeHtml(other.title)}".`);
      }
    }
  }

  if (warnings.length === 0) {
    els.previewConflicts.classList.add('hidden');
    return;
  }

  els.previewConflicts.classList.toggle('has-high', hasHigh);
  els.previewConflicts.innerHTML = `<strong>⚠ Cảnh báo trước khi lưu:</strong><ul>${warnings.map((w) => `<li>${w}</li>`).join('')}</ul>`;
  els.previewConflicts.classList.remove('hidden');
}

function renderItems() {
  const units = unitMap();
  const q = els.editorSearchInput.value.trim().toLowerCase();
  const allowedSet = new Set(state.user?.allowedUnitIds || []);

  let items = [...state.plan.items].sort((a, b) => a.startDate.localeCompare(b.startDate));
  if (state.user.role !== 'ADMIN' && !state.user.canEditAllUnits) {
    items = items.filter((i) => allowedSet.has(i.leadUnitId) || (i.coordinatingUnitIds || []).some((id) => allowedSet.has(id)));
  }
  if (q) {
    items = items.filter((i) => {
      const lead = units.get(i.leadUnitId)?.name || '';
      return `${i.title} ${lead} tuần ${i.weekNumber}`.toLowerCase().includes(q);
    });
  }

  els.listHeading.textContent = `Lịch trình thuộc phạm vi của bạn (${items.length} việc)`;
  if (items.length === 0) {
    els.editorItemsList.innerHTML = '<div class="muted" style="padding:18px 0;">Chưa có công việc nào trong phạm vi này.</div>';
    return;
  }

  const conflictIds = new Set((state.plan.conflicts || []).flatMap((c) => c.itemIds || []));
  els.editorItemsList.innerHTML = items
    .map((item) => {
      const lead = units.get(item.leadUnitId)?.code || item.leadUnitId;
      const hasC = conflictIds.has(item.id);
      return `
        <div class="work-card ${item.scope === 'UNIT' ? 'is-unit' : ''} ${hasC ? 'has-conflict' : ''}" style="cursor:default;">
          <div class="work-card-title">${escapeHtml(item.title)}</div>
          <div class="badge-row">
            <span class="badge ${item.scope === 'SCHOOL' ? 'badge-school' : 'badge-unit'}">
              ${item.scope === 'SCHOOL' ? 'Cấp Trường' : 'Đơn vị'}
            </span>
            <span class="badge badge-${escapeHtml(item.status)}">${escapeHtml(STATUS_LABELS[item.status])}</span>
            <span class="muted" style="font-size:12px;">Tuần ${String(item.weekNumber).padStart(2, '0')} · Q${quarterOfDate(item.startDate)} (${formatDateVi(item.startDate)})</span>
            ${hasC ? '<span class="badge badge-DELAYED">⚠ Cảnh báo</span>' : ''}
          </div>
          <div class="work-meta">
            <strong>Chủ trì:</strong> ${escapeHtml(lead)} · Người ghi: ${escapeHtml(item.createdBy || '—')}
          </div>
        </div>`;
    })
    .join('');
}

async function refresh() {
  state.plan = await getPlan();
  populateFormOptions();
  renderScopeBanner();
  updateComputedPeriod();
  renderItems();
}

async function handleSave(e) {
  e.preventDefault();
  els.itemFormError.classList.add('hidden');
  const r = await createItem({
    title: els.fTitle.value.trim(),
    startDate: els.fStartDate.value,
    endDate: els.fEndDate.value,
    scope: els.fScope.value,
    priority: els.fPriority.value,
    leadUnitId: els.fLeadUnit.value,
    coordinatingUnitIds: selectedCheckboxes(els.fCoordUnits, 'coordUnit'),
    status: els.fStatus.value,
    description: els.fDescription.value.trim(),
    notes: els.fNotes.value.trim(),
    result: els.fResult.value.trim(),
  });
  if (!r.ok) {
    els.itemFormError.textContent = r.data.error || 'Không thể ghi lịch trình.';
    els.itemFormError.classList.remove('hidden');
    return;
  }
  els.itemForm.reset();
  els.fStartDate.value = '2027-03-10';
  els.fEndDate.value = '2027-03-12';
  state.plan = await getPlan();
  updateComputedPeriod();
  renderItems();
  showToast('Đã ghi thêm vào lịch trình.');
}

async function handleLogout() {
  await apiLogout();
  window.location.replace('/login');
}

function bindEvents() {
  els.themeToggle.addEventListener('click', () => {
    applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });
  els.exportCsvBtn.addEventListener('click', () => downloadCsv());
  els.logoutBtn.addEventListener('click', handleLogout);
  els.itemForm.addEventListener('submit', handleSave);
  els.editorSearchInput.addEventListener('input', renderItems);
  [els.fStartDate, els.fEndDate].forEach((el) => el.addEventListener('change', updateComputedPeriod));
  [els.fScope, els.fLeadUnit, els.fStatus].forEach((el) => el.addEventListener('change', updatePreviewConflicts));
  els.fCoordUnits.addEventListener('change', updatePreviewConflicts);
}

async function init() {
  applyTheme(localStorage.getItem('ued-theme') || 'light');
  const user = await getMe();
  if (!user) {
    window.location.replace('/login');
    return;
  }
  state.user = user;
  els.userBadge.textContent = `${user.role === 'ADMIN' ? 'Admin' : 'Cộng tác'} · ${user.username}`;
  els.editorMain.classList.remove('hidden');
  bindEvents();
  onDataChange(refresh);
  await refresh();
}

init();
