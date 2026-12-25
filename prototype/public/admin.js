import {
  getPlan,
  getMe,
  logout as apiLogout,
  createItem,
  updateItem,
  deleteItem,
  getAccounts,
  createAccount,
  updateAccount,
  deleteAccount,
  createUnit,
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
  accounts: [],
  editingItemId: null,
};

const els = {
  adminMain: document.getElementById('adminMain'),
  userBadge: document.getElementById('userBadge'),
  themeToggle: document.getElementById('themeToggle'),
  exportCsvBtn: document.getElementById('exportCsvBtn'),
  logoutBtn: document.getElementById('logoutBtn'),
  panelSchedule: document.getElementById('panelSchedule'),
  panelAccounts: document.getElementById('panelAccounts'),
  panelUnits: document.getElementById('panelUnits'),
  itemFormHeading: document.getElementById('itemFormHeading'),
  cancelEditBtn: document.getElementById('cancelEditBtn'),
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
  submitItemBtn: document.getElementById('submitItemBtn'),
  listHeading: document.getElementById('listHeading'),
  manageSearchInput: document.getElementById('manageSearchInput'),
  manageItemsList: document.getElementById('manageItemsList'),
  accountForm: document.getElementById('accountForm'),
  aUsername: document.getElementById('aUsername'),
  aPassword: document.getElementById('aPassword'),
  aDisplayName: document.getElementById('aDisplayName'),
  aAllUnits: document.getElementById('aAllUnits'),
  aUnitsWrap: document.getElementById('aUnitsWrap'),
  aAllowedUnits: document.getElementById('aAllowedUnits'),
  aSchoolScope: document.getElementById('aSchoolScope'),
  accountFormError: document.getElementById('accountFormError'),
  accountsList: document.getElementById('accountsList'),
  unitForm: document.getElementById('unitForm'),
  uCode: document.getElementById('uCode'),
  uName: document.getElementById('uName'),
  uType: document.getElementById('uType'),
  unitFormError: document.getElementById('unitFormError'),
  adminHolidaysList: document.getElementById('adminHolidaysList'),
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

function selectedCheckboxes(container, name) {
  return Array.from(container.querySelectorAll(`input[name="${name}"]:checked`)).map((el) => el.value);
}

function setCheckboxes(container, name, ids) {
  const set = new Set(ids || []);
  container.querySelectorAll(`input[name="${name}"]`).forEach((el) => {
    el.checked = set.has(el.value);
  });
}

function populateFormOptions() {
  const units = state.plan?.units || [];
  els.fLeadUnit.innerHTML = units
    .map((u) => `<option value="${escapeHtml(u.id)}">${escapeHtml(u.code)} — ${escapeHtml(u.name)}</option>`)
    .join('');

  els.fCoordUnits.innerHTML = units
    .map(
      (u) =>
        `<label class="coord-chip"><input type="checkbox" name="coordUnit" value="${escapeHtml(u.id)}" /> ${escapeHtml(u.code)}</label>`
    )
    .join('');

  els.aAllowedUnits.innerHTML = units
    .map(
      (u) =>
        `<label class="coord-chip"><input type="checkbox" name="allowUnit" value="${escapeHtml(u.id)}" /> ${escapeHtml(u.code)}</label>`
    )
    .join('');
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
      if (other.id === state.editingItemId || other.status === 'COMPLETED') continue;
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

function resetItemForm() {
  state.editingItemId = null;
  els.itemFormHeading.textContent = 'Thêm nội dung lịch trình';
  els.submitItemBtn.textContent = '+ Ghi vào lịch trình';
  els.cancelEditBtn.classList.add('hidden');
  els.fTitle.value = '';
  els.fStartDate.value = '2027-03-10';
  els.fEndDate.value = '2027-03-12';
  els.fPriority.value = 'MEDIUM';
  els.fStatus.value = 'PLANNED';
  els.fScope.value = 'UNIT';
  els.fDescription.value = '';
  els.fNotes.value = '';
  els.fResult.value = '';
  els.itemFormError.classList.add('hidden');
  setCheckboxes(els.fCoordUnits, 'coordUnit', []);
  updateComputedPeriod();
}

function startEditItem(id) {
  const item = state.plan.items.find((i) => i.id === id);
  if (!item) return;

  state.editingItemId = id;
  els.itemFormHeading.textContent = `Sửa lịch trình (Tuần ${String(item.weekNumber).padStart(2, '0')})`;
  els.submitItemBtn.textContent = 'Lưu cập nhật';
  els.cancelEditBtn.classList.remove('hidden');
  els.fTitle.value = item.title;
  els.fStartDate.value = item.startDate;
  els.fEndDate.value = item.endDate;
  els.fScope.value = item.scope;
  els.fPriority.value = item.priority;
  els.fLeadUnit.value = item.leadUnitId;
  els.fStatus.value = item.status;
  els.fDescription.value = item.description || '';
  els.fNotes.value = item.notes || '';
  els.fResult.value = item.result || '';
  setCheckboxes(els.fCoordUnits, 'coordUnit', item.coordinatingUnitIds);
  els.itemFormError.classList.add('hidden');
  updateComputedPeriod();
  els.fTitle.focus();
}

function renderManageItems() {
  const units = unitMap();
  const q = els.manageSearchInput.value.trim().toLowerCase();
  let items = [...state.plan.items].sort((a, b) => a.startDate.localeCompare(b.startDate));
  if (q) {
    items = items.filter((i) => {
      const lead = units.get(i.leadUnitId)?.name || '';
      return `${i.title} ${lead} tuần ${i.weekNumber}`.toLowerCase().includes(q);
    });
  }

  els.listHeading.textContent = `Toàn bộ lịch trình (${items.length} việc)`;
  if (items.length === 0) {
    els.manageItemsList.innerHTML = '<div class="muted" style="padding:18px 0;">Chưa có công việc nào khớp bộ lọc.</div>';
    return;
  }

  const conflictIds = new Set((state.plan.conflicts || []).flatMap((c) => c.itemIds || []));
  els.manageItemsList.innerHTML = items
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
          <div class="account-actions" style="margin-top:8px;">
            <button class="btn btn-ghost btn-sm" type="button" data-edit="${escapeHtml(item.id)}">Sửa</button>
            <button class="btn btn-danger btn-sm" type="button" data-del="${escapeHtml(item.id)}">Xóa</button>
          </div>
        </div>`;
    })
    .join('');

  els.manageItemsList.querySelectorAll('[data-edit]').forEach((btn) => {
    btn.addEventListener('click', () => startEditItem(btn.dataset.edit));
  });
  els.manageItemsList.querySelectorAll('[data-del]').forEach((btn) => {
    btn.addEventListener('click', () => handleDeleteItem(btn.dataset.del));
  });
}

function renderAccounts() {
  const units = unitMap();
  els.accountsList.innerHTML = state.accounts
    .map((acc) => {
      const scopeText =
        acc.role === 'ADMIN'
          ? 'Toàn quyền quản trị hệ thống'
          : acc.canEditAllUnits
          ? 'Toàn trường (tất cả đơn vị)'
          : (acc.allowedUnitIds || []).map((id) => units.get(id)?.code || id).join(', ') || 'Chưa gán';

      const controls =
        acc.username === 'admin'
          ? '<span class="badge badge-school">Admin gốc</span>'
          : `<div class="account-actions">
              <button class="btn btn-ghost btn-sm" type="button" data-toggle-active="${escapeHtml(acc.username)}" data-next="${acc.isActive ? 'false' : 'true'}">
                ${acc.isActive ? 'Tạm khóa' : 'Mở khóa'}
              </button>
              <button class="btn btn-danger btn-sm" type="button" data-del-acc="${escapeHtml(acc.username)}">
                Xóa
              </button>
            </div>`;

      return `
        <div class="account-card">
          <div class="account-head">
            <div>
              <strong>${escapeHtml(acc.displayName)}</strong>
              <span class="muted"> · <code>${escapeHtml(acc.username)}</code></span>
            </div>
            <div class="badge-row">
              <span class="badge ${acc.role === 'ADMIN' ? 'badge-IN_PROGRESS' : 'badge-unit'}">
                ${acc.role === 'ADMIN' ? 'ADMIN' : 'CỘNG TÁC'}
              </span>
              <span class="badge ${acc.isActive ? 'badge-COMPLETED' : 'badge-DELAYED'}">
                ${acc.isActive ? 'Đang hoạt động' : 'Đã khóa'}
              </span>
            </div>
          </div>
          <div style="font-size:13px;" class="muted">
            Phạm vi đơn vị: <strong style="color:var(--text);">${escapeHtml(scopeText)}</strong>
            ${acc.role !== 'ADMIN' ? ` · Cấp Trường: <strong>${acc.canWriteSchoolScope ? 'Có' : 'Không'}</strong>` : ''}
          </div>
          ${controls}
        </div>`;
    })
    .join('');

  els.accountsList.querySelectorAll('[data-toggle-active]').forEach((btn) => {
    btn.addEventListener('click', () => handleToggleAccount(btn.dataset.toggleActive, btn.dataset.next === 'true'));
  });
  els.accountsList.querySelectorAll('[data-del-acc]').forEach((btn) => {
    btn.addEventListener('click', () => handleDeleteAccount(btn.dataset.delAcc));
  });
}

function renderAdminHolidays() {
  els.adminHolidaysList.innerHTML = state.plan.holidays
    .map(
      (h) => `
      <div class="holiday-box">
        <strong>${escapeHtml(h.name)}</strong> (${escapeHtml(h.displayDate)} · ${escapeHtml(h.dayOfWeek)})
        ${h.isNew2027 ? '<span class="badge-new-holiday">Nghỉ mới 2027</span>' : ''}
        <div style="font-size:12.5px;margin-top:3px;">${escapeHtml(h.note)}</div>
      </div>`
    )
    .join('');
}

function setManageTab(tab) {
  document.querySelectorAll('[data-mtab]').forEach((btn) => {
    const active = btn.dataset.mtab === tab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  els.panelSchedule.classList.toggle('hidden', tab !== 'schedule');
  els.panelAccounts.classList.toggle('hidden', tab !== 'accounts');
  els.panelUnits.classList.toggle('hidden', tab !== 'units');
}

async function refreshAll() {
  state.plan = await getPlan();
  const accRes = await getAccounts();
  if (accRes.ok) state.accounts = accRes.data.accounts || [];
  populateFormOptions();
  updateComputedPeriod();
  renderManageItems();
  renderAccounts();
  renderAdminHolidays();
}

async function handleSaveItem(e) {
  e.preventDefault();
  els.itemFormError.classList.add('hidden');
  const payload = {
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
  };

  const isEdit = Boolean(state.editingItemId);
  const r = isEdit ? await updateItem(state.editingItemId, payload) : await createItem(payload);
  if (!r.ok) {
    els.itemFormError.textContent = r.data.error || 'Không thể lưu lịch trình.';
    els.itemFormError.classList.remove('hidden');
    return;
  }

  state.plan = await getPlan();
  resetItemForm();
  renderManageItems();
  showToast(isEdit ? 'Đã cập nhật lịch trình.' : 'Đã thêm vào lịch trình.');
}

async function handleDeleteItem(id) {
  if (!confirm('Bạn có chắc muốn xóa đầu việc này?')) return;
  const r = await deleteItem(id);
  if (!r.ok) return showToast(r.data.error || 'Không thể xóa.');
  state.plan = await getPlan();
  if (state.editingItemId === id) resetItemForm();
  renderManageItems();
  showToast('Đã xóa đầu việc.');
}

async function handleCreateAccount(e) {
  e.preventDefault();
  els.accountFormError.classList.add('hidden');
  const r = await createAccount({
    username: els.aUsername.value.trim(),
    password: els.aPassword.value,
    displayName: els.aDisplayName.value.trim(),
    canEditAllUnits: els.aAllUnits.checked,
    allowedUnitIds: selectedCheckboxes(els.aAllowedUnits, 'allowUnit'),
    canWriteSchoolScope: els.aSchoolScope.checked,
  });
  if (!r.ok) {
    els.accountFormError.textContent = r.data.error || 'Không thể tạo tài khoản.';
    els.accountFormError.classList.remove('hidden');
    return;
  }
  els.accountForm.reset();
  els.aUnitsWrap.classList.remove('hidden');
  const accRes = await getAccounts();
  if (accRes.ok) state.accounts = accRes.data.accounts || [];
  renderAccounts();
  showToast(`Đã tạo tài khoản "${r.data.account.username}".`);
}

async function handleToggleAccount(username, isActive) {
  const r = await updateAccount(username, { isActive });
  if (!r.ok) return showToast(r.data.error || 'Không thể cập nhật tài khoản.');
  const accRes = await getAccounts();
  if (accRes.ok) state.accounts = accRes.data.accounts || [];
  renderAccounts();
  showToast(isActive ? `Đã mở khóa "${username}".` : `Đã tạm khóa "${username}".`);
}

async function handleDeleteAccount(username) {
  if (!confirm(`Xóa tài khoản "${username}"?`)) return;
  const r = await deleteAccount(username);
  if (!r.ok) return showToast(r.data.error || 'Không thể xóa tài khoản.');
  const accRes = await getAccounts();
  if (accRes.ok) state.accounts = accRes.data.accounts || [];
  renderAccounts();
  showToast(`Đã xóa tài khoản "${username}".`);
}

async function handleCreateUnit(e) {
  e.preventDefault();
  els.unitFormError.classList.add('hidden');
  const r = await createUnit({
    code: els.uCode.value.trim(),
    name: els.uName.value.trim(),
    type: els.uType.value,
  });
  if (!r.ok) {
    els.unitFormError.textContent = r.data.error || 'Không thể thêm đơn vị.';
    els.unitFormError.classList.remove('hidden');
    return;
  }
  els.unitForm.reset();
  state.plan = await getPlan();
  populateFormOptions();
  showToast(`Đã thêm đơn vị ${r.data.unit.code}.`);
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

  document.querySelectorAll('[data-mtab]').forEach((btn) => {
    btn.addEventListener('click', () => setManageTab(btn.dataset.mtab));
  });

  els.itemForm.addEventListener('submit', handleSaveItem);
  els.cancelEditBtn.addEventListener('click', resetItemForm);
  els.manageSearchInput.addEventListener('input', renderManageItems);
  [els.fStartDate, els.fEndDate].forEach((el) => el.addEventListener('change', updateComputedPeriod));
  [els.fScope, els.fLeadUnit, els.fStatus].forEach((el) => el.addEventListener('change', updatePreviewConflicts));
  els.fCoordUnits.addEventListener('change', updatePreviewConflicts);

  els.aAllUnits.addEventListener('change', () => {
    els.aUnitsWrap.classList.toggle('hidden', els.aAllUnits.checked);
  });
  els.accountForm.addEventListener('submit', handleCreateAccount);
  els.unitForm.addEventListener('submit', handleCreateUnit);
}

async function init() {
  applyTheme(localStorage.getItem('ued-theme') || 'light');
  const user = await getMe();
  if (!user) {
    window.location.replace('/login');
    return;
  }
  if (user.role !== 'ADMIN') {
    window.location.replace('/editor');
    return;
  }
  state.user = user;
  els.userBadge.textContent = `Admin · ${user.username}`;
  els.adminMain.classList.remove('hidden');
  bindEvents();
  onDataChange(refreshAll);
  await refreshAll();
}

init();
