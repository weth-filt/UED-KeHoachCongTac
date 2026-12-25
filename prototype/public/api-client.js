/**
 * Tầng giao tiếp API hybrid:
 * - Chạy Local (node prototype/server.mjs): gọi trực tiếp REST API backend thật.
 * - Chạy Vercel (Static deploy không có Node server): tự chuyển sang localStorage
 *   + seed-2027.json và đồng bộ tức thời giữa các tab (trang / và trang /manage).
 */

const PLAN_STORE_KEY = 'ued-workplan-store-v1';
const ACCOUNTS_STORE_KEY = 'ued-accounts-store-v1';
const SESSIONS_STORE_KEY = 'ued-sessions-store-v1';
const TOKEN_KEY = 'ued-manage-token';

const VALID_SCOPES = new Set(['SCHOOL', 'UNIT']);
const VALID_PRIORITIES = new Set(['HIGH', 'MEDIUM', 'LOW']);
const VALID_STATUSES = new Set(['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'DELAYED']);
const VALID_UNIT_TYPES = new Set(['OFFICE', 'DEPARTMENT', 'CENTER', 'FACULTY']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;

let detectedMode = null; // 'server' | 'local'

async function detectMode() {
  if (detectedMode) return detectedMode;
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    const ct = res.headers.get('content-type') || '';
    if (res.ok && ct.includes('application/json')) {
      const json = await res.json();
      if (json && json.ok === true) {
        detectedMode = 'server';
        return detectedMode;
      }
    }
  } catch {
    // Fallback to static localStorage mode on Vercel
  }
  detectedMode = 'local';
  return detectedMode;
}

export function isServerMode() {
  return detectedMode === 'server';
}

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

function authHeaders(token = getToken()) {
  const h = { 'Content-Type': 'application/json' };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

function datesOverlap(aStart, aEnd, bStart, bEnd) {
  return Boolean(aStart && aEnd && bStart && bEnd && aStart <= bEnd && bStart <= aEnd);
}

function diffDays(fromIso, toIso) {
  const from = Date.parse(`${fromIso}T00:00:00Z`);
  const to = Date.parse(`${toIso}T00:00:00Z`);
  if (Number.isNaN(from) || Number.isNaN(to)) return null;
  return Math.round((to - from) / 86_400_000);
}

function formatDateVi(iso) {
  if (!iso || typeof iso !== 'string') return '';
  const parts = iso.split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : iso;
}

function getInvolvedUnits(item) {
  const set = new Set();
  if (item.leadUnitId) set.add(item.leadUnitId);
  if (Array.isArray(item.coordinatingUnitIds)) {
    for (const id of item.coordinatingUnitIds) if (id) set.add(id);
  }
  return Array.from(set);
}

function analyzeConflictsLocal(items, holidays, unitMap) {
  const conflicts = [];
  const activeItems = (items || []).filter((item) => item.status !== 'COMPLETED');
  const refDate = new Date().toISOString().slice(0, 10);

  for (const item of activeItems) {
    for (const h of holidays || []) {
      if (datesOverlap(item.startDate, item.endDate, h.startDate, h.endDate)) {
        const newTag = h.isNew2027 ? ' (quy định nghỉ lễ mới 2027)' : '';
        conflicts.push({
          id: `holiday:${item.id}:${h.id}`,
          type: 'HOLIDAY_CONFLICT',
          severity: 'HIGH',
          weekNumber: item.weekNumber,
          itemIds: [item.id],
          holidayId: h.id,
          title: `Trùng ngày nghỉ lễ: ${h.name}`,
          message: `"${item.title}" (${formatDateVi(item.startDate)} – ${formatDateVi(item.endDate)}) giao với dịp ${h.name} (${h.displayDate})${newTag}.`,
        });
      }
    }
  }

  const schoolWeekCounts = new Map();
  for (const item of activeItems) {
    if (item.scope === 'SCHOOL') {
      const list = schoolWeekCounts.get(item.weekNumber) || [];
      list.push(item);
      schoolWeekCounts.set(item.weekNumber, list);
    }
  }

  const schoolOverlapPairs = new Set();
  for (let i = 0; i < activeItems.length; i += 1) {
    for (let j = i + 1; j < activeItems.length; j += 1) {
      const a = activeItems[i];
      const b = activeItems[j];
      if (!datesOverlap(a.startDate, a.endDate, b.startDate, b.endDate)) continue;

      const unitsA = new Set(getInvolvedUnits(a));
      const sharedUnits = getInvolvedUnits(b).filter((u) => unitsA.has(u));
      if (sharedUnits.length > 0) {
        const names = sharedUnits.map((id) => unitMap.get(id) || id).join(', ');
        conflicts.push({
          id: `unit:${a.id}:${b.id}`,
          type: 'UNIT_OVERLAP',
          severity: 'MEDIUM',
          weekNumber: Math.min(a.weekNumber || 99, b.weekNumber || 99),
          itemIds: [a.id, b.id],
          unitIds: sharedUnits,
          title: `Trùng lịch đơn vị: ${names}`,
          message: `Đơn vị ${names} đồng thời tham gia "${a.title}" và "${b.title}" trong khoảng ngày giao nhau.`,
        });
      }

      if (a.scope === 'SCHOOL' && b.scope === 'SCHOOL') {
        const pairKey = [a.id, b.id].sort().join(':');
        if (!schoolOverlapPairs.has(pairKey)) {
          schoolOverlapPairs.add(pairKey);
          conflicts.push({
            id: `school-overlap:${pairKey}`,
            type: 'SCHOOL_CONGESTION',
            severity: 'MEDIUM',
            weekNumber: Math.min(a.weekNumber || 99, b.weekNumber || 99),
            itemIds: [a.id, b.id],
            title: 'Dày sự kiện cấp Trường (trùng ngày)',
            message: `Hai trọng tâm cấp Trường "${a.title}" và "${b.title}" diễn ra giao ngày nhau — cần rà soát điều phối.`,
          });
        }
      }
    }
  }

  for (const [weekNumber, list] of schoolWeekCounts.entries()) {
    if (list.length >= 3) {
      conflicts.push({
        id: `school-week:${weekNumber}`,
        type: 'SCHOOL_CONGESTION',
        severity: 'MEDIUM',
        weekNumber,
        itemIds: list.map((x) => x.id),
        title: `Dày sự kiện cấp Trường (Tuần ${String(weekNumber).padStart(2, '0')})`,
        message: `Có ${list.length} công tác cấp Trường trong cùng Tuần ${String(weekNumber).padStart(2, '0')}.`,
      });
    }
  }

  for (const item of activeItems) {
    if (item.priority !== 'HIGH') continue;
    const days = diffDays(refDate, item.startDate);
    if (days !== null && days >= 0 && days < 7) {
      conflicts.push({
        id: `lead:${item.id}`,
        type: 'SHORT_LEAD_TIME',
        severity: 'LOW',
        weekNumber: item.weekNumber,
        itemIds: [item.id],
        title: 'Cảnh báo cập rập (< 7 ngày)',
        message: `"${item.title}" mức ưu tiên CAO chỉ còn ${days} ngày đến ngày bắt đầu (${formatDateVi(item.startDate)}).`,
      });
    }
  }

  const rank = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  conflicts.sort((a, b) => {
    const d = (rank[a.severity] ?? 9) - (rank[b.severity] ?? 9);
    return d !== 0 ? d : (a.weekNumber || 99) - (b.weekNumber || 99);
  });
  return conflicts;
}

function buildPlanPayload(data) {
  const unitMap = new Map(data.units.map((u) => [u.id, u.code]));
  const conflicts = analyzeConflictsLocal(data.items, data.holidays, unitMap);
  const statusCounts = { PLANNED: 0, IN_PROGRESS: 0, COMPLETED: 0, DELAYED: 0 };
  for (const item of data.items) {
    statusCounts[item.status] = (statusCounts[item.status] || 0) + 1;
  }
  return {
    meta: data.meta,
    units: data.units,
    holidays: data.holidays,
    weeks: data.weeks,
    items: data.items,
    conflicts,
    summary: {
      totalItems: data.items.length,
      totalWeeks: data.weeks.length,
      totalHolidays: data.holidays.length,
      schoolItemCount: data.items.filter((i) => i.scope === 'SCHOOL').length,
      unitItemCount: data.items.filter((i) => i.scope === 'UNIT').length,
      conflictCount: conflicts.length,
      highConflictCount: conflicts.filter((c) => c.severity === 'HIGH').length,
      statusCounts,
    },
  };
}

function randomId(prefix = 'id') {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${rand}`;
}

function findWeekNumber(startDate, weeks) {
  const match = weeks.find((w) => startDate >= w.startDate && startDate <= w.endDate);
  if (match) return match.weekNumber;
  if (!weeks.length) return 1;
  return startDate < weeks[0].startDate ? weeks[0].weekNumber : weeks[weeks.length - 1].weekNumber;
}

function slugifyUnitCode(code) {
  return String(code || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
}

async function loadLocalPlan() {
  const raw = localStorage.getItem(PLAN_STORE_KEY);
  if (raw) {
    try {
      return JSON.parse(raw);
    } catch {
      // Fall through to re-seed
    }
  }
  const res = await fetch('/seed-2027.json', { cache: 'no-store' });
  if (!res.ok) throw new Error('Không thể nạp dữ liệu mẫu seed-2027.json.');
  const seeded = await res.json();
  localStorage.setItem(PLAN_STORE_KEY, JSON.stringify(seeded));
  return seeded;
}

function saveLocalPlan(data) {
  localStorage.setItem(PLAN_STORE_KEY, JSON.stringify(data));
}

function sanitizeAccount(account) {
  if (!account) return null;
  return {
    username: account.username,
    displayName: account.displayName,
    role: account.role,
    canEditAllUnits: Boolean(account.canEditAllUnits),
    allowedUnitIds: Array.isArray(account.allowedUnitIds) ? account.allowedUnitIds : [],
    canWriteSchoolScope: Boolean(account.canWriteSchoolScope),
    isActive: account.isActive !== false,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
  };
}

function loadLocalAccounts() {
  const raw = localStorage.getItem(ACCOUNTS_STORE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // Re-seed below
    }
  }
  const now = new Date().toISOString();
  const seeded = [
    {
      username: 'admin',
      displayName: 'Quản trị viên (Admin)',
      role: 'ADMIN',
      password: 'admin123',
      canEditAllUnits: true,
      allowedUnitIds: [],
      canWriteSchoolScope: true,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      username: 'editor',
      displayName: 'Cộng tác viên Phòng Đào tạo',
      role: 'EDITOR',
      password: 'editor123',
      canEditAllUnits: false,
      allowedUnitIds: ['pdt'],
      canWriteSchoolScope: true,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
  ];
  localStorage.setItem(ACCOUNTS_STORE_KEY, JSON.stringify(seeded));
  return seeded;
}

function saveLocalAccounts(list) {
  localStorage.setItem(ACCOUNTS_STORE_KEY, JSON.stringify(list));
}

function loadLocalSessions() {
  try {
    return JSON.parse(localStorage.getItem(SESSIONS_STORE_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

function saveLocalSessions(map) {
  localStorage.setItem(SESSIONS_STORE_KEY, JSON.stringify(map));
}

function getLocalSessionAccount(token = getToken()) {
  if (!token) return null;
  const sessions = loadLocalSessions();
  const username = sessions[token];
  if (!username) return null;
  const acc = loadLocalAccounts().find((a) => a.username === username);
  if (!acc || acc.isActive === false) {
    delete sessions[token];
    saveLocalSessions(sessions);
    return null;
  }
  return acc;
}

function validateItem(input, data, account, existing = null) {
  const title = String(input.title ?? existing?.title ?? '').trim();
  if (title.length < 3 || title.length > 200) {
    return { error: 'Tên công việc phải từ 3 đến 200 ký tự.' };
  }
  const startDate = String(input.startDate ?? existing?.startDate ?? '').trim();
  const endDate = String(input.endDate ?? existing?.endDate ?? '').trim();
  if (!ISO_DATE_RE.test(startDate) || !ISO_DATE_RE.test(endDate)) {
    return { error: 'Ngày bắt đầu và kết thúc phải có định dạng YYYY-MM-DD.' };
  }
  if (startDate > endDate) {
    return { error: 'Ngày bắt đầu không được lớn hơn ngày kết thúc.' };
  }
  const validUnitIds = new Set(data.units.map((u) => u.id));
  const leadUnitId = String(input.leadUnitId ?? existing?.leadUnitId ?? '').trim();
  if (!validUnitIds.has(leadUnitId)) {
    return { error: 'Đơn vị chủ trì không hợp lệ.' };
  }
  const rawCoord = input.coordinatingUnitIds ?? existing?.coordinatingUnitIds ?? [];
  const coordinatingUnitIds = Array.isArray(rawCoord)
    ? Array.from(new Set(rawCoord.map((id) => String(id).trim()).filter((id) => id && id !== leadUnitId && validUnitIds.has(id))))
    : [];
  const scope = String(input.scope ?? existing?.scope ?? 'UNIT').toUpperCase();
  if (!VALID_SCOPES.has(scope)) return { error: 'Phạm vi không hợp lệ.' };
  const priority = String(input.priority ?? existing?.priority ?? 'MEDIUM').toUpperCase();
  if (!VALID_PRIORITIES.has(priority)) return { error: 'Mức ưu tiên không hợp lệ.' };
  const status = String(input.status ?? existing?.status ?? 'PLANNED').toUpperCase();
  if (!VALID_STATUSES.has(status)) return { error: 'Trạng thái không hợp lệ.' };

  return {
    value: {
      year: data.meta.year,
      weekNumber: findWeekNumber(startDate, data.weeks),
      startDate,
      endDate,
      title,
      description: String(input.description ?? existing?.description ?? '').trim(),
      scope,
      leadUnitId,
      coordinatingUnitIds,
      priority,
      status,
      notes: String(input.notes ?? existing?.notes ?? '').trim(),
      result: String(input.result ?? existing?.result ?? '').trim(),
      createdBy: existing?.createdBy || account?.displayName || 'Tài khoản Cộng tác',
      updatedBy: account?.username || '',
      updatedAt: new Date().toISOString(),
    },
  };
}

function csvEscape(value) {
  const s = String(value ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildCsvString(data) {
  const unitNameById = new Map(data.units.map((u) => [u.id, u.name]));
  const header = [
    'STT',
    'Tuần',
    'Thời gian (Thứ Hai – Chủ nhật)',
    'Ngày nghỉ lễ / sự kiện cần lưu ý',
    'Trọng tâm công tác cấp Trường',
    'Đơn vị chủ trì / phối hợp',
    'Ghi chú / kết quả',
  ];
  const lines = [header.map(csvEscape).join(',')];

  for (const w of data.weeks) {
    const weekItems = data.items.filter((i) => i.weekNumber === w.weekNumber);
    const titleCol = weekItems.map((i) => `[${i.scope === 'SCHOOL' ? 'Cấp Trường' : 'Đơn vị'}] ${i.title}`).join(' | ');
    const unitCol = weekItems
      .map((i) => {
        const lead = unitNameById.get(i.leadUnitId) || i.leadUnitId;
        const coords = (i.coordinatingUnitIds || []).map((id) => unitNameById.get(id) || id);
        return coords.length > 0 ? `Chủ trì: ${lead}; Phối hợp: ${coords.join(', ')}` : `Chủ trì: ${lead}`;
      })
      .join(' | ');
    const noteCol = weekItems
      .map((i) => [i.notes, i.result ? `Kết quả: ${i.result}` : ''].filter(Boolean).join(' - '))
      .filter(Boolean)
      .join(' | ');

    lines.push([w.stt, w.label, w.displayRange, w.holidayNote, titleCol, unitCol, noteCol].map(csvEscape).join(','));
  }

  return '\uFEFF' + lines.join('\r\n');
}

async function serverRequest(url, options = {}) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

// Public API exports
export async function getPlan() {
  const mode = await detectMode();
  if (mode === 'server') {
    const r = await serverRequest('/api/plan');
    if (!r.ok) throw new Error(r.data.error || 'Không thể tải dữ liệu kế hoạch.');
    return r.data;
  }
  return buildPlanPayload(await loadLocalPlan());
}

export async function getMe() {
  const mode = await detectMode();
  const token = getToken();
  if (!token) return null;
  if (mode === 'server') {
    const r = await serverRequest('/api/auth/me', { headers: authHeaders(token) });
    if (!r.ok || !r.data.user) {
      setToken('');
      return null;
    }
    return r.data.user;
  }
  const acc = getLocalSessionAccount(token);
  if (!acc) {
    setToken('');
    return null;
  }
  return sanitizeAccount(acc);
}

export async function login(username, password) {
  const mode = await detectMode();
  if (mode === 'server') {
    const r = await serverRequest('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    if (r.ok) setToken(r.data.token);
    return r;
  }

  const uname = String(username || '').trim().toLowerCase();
  const acc = loadLocalAccounts().find((a) => a.username === uname);
  if (!acc || acc.password !== String(password || '')) {
    return { ok: false, status: 401, data: { error: 'Sai tên đăng nhập hoặc mật khẩu.' } };
  }
  if (acc.isActive === false) {
    return { ok: false, status: 401, data: { error: 'Tài khoản này đang bị tạm khóa bởi Admin.' } };
  }
  const token = randomId('tok');
  const sessions = loadLocalSessions();
  sessions[token] = acc.username;
  saveLocalSessions(sessions);
  setToken(token);
  return { ok: true, status: 200, data: { token, user: sanitizeAccount(acc) } };
}

export async function logout() {
  const mode = await detectMode();
  const token = getToken();
  if (mode === 'server') {
    try {
      await fetch('/api/auth/logout', { method: 'POST', headers: authHeaders(token) });
    } catch {
      // ignore
    }
  } else if (token) {
    const sessions = loadLocalSessions();
    delete sessions[token];
    saveLocalSessions(sessions);
  }
  setToken('');
}

export async function createItem(payload) {
  const mode = await detectMode();
  if (mode === 'server') {
    return serverRequest('/api/items', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
  }
  const acc = getLocalSessionAccount();
  if (!acc) return { ok: false, status: 401, data: { error: 'Vui lòng đăng nhập tại Cổng Quản lý.' } };

  const data = await loadLocalPlan();
  const { value, error } = validateItem(payload, data, acc);
  if (error) return { ok: false, status: 400, data: { error } };

  if (acc.role === 'EDITOR') {
    if (!acc.canEditAllUnits && !(acc.allowedUnitIds || []).includes(value.leadUnitId)) {
      return { ok: false, status: 403, data: { error: 'Bạn chỉ được phép ghi thêm lịch trình cho các Phòng / Ban / Khoa đã phân cấp.' } };
    }
    if (value.scope === 'SCHOOL' && !acc.canWriteSchoolScope) {
      return { ok: false, status: 403, data: { error: 'Tài khoản chưa được cấp quyền ghi Trọng tâm cấp Trường.' } };
    }
  }

  const item = { id: randomId('wi'), ...value };
  data.items.push(item);
  saveLocalPlan(data);
  const plan = buildPlanPayload(data);
  return { ok: true, status: 201, data: { item, conflicts: plan.conflicts, summary: plan.summary } };
}

export async function updateItem(id, payload) {
  const mode = await detectMode();
  if (mode === 'server') {
    return serverRequest(`/api/items/${id}`, {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
  }
  const acc = getLocalSessionAccount();
  if (!acc) return { ok: false, status: 401, data: { error: 'Vui lòng đăng nhập.' } };
  if (acc.role !== 'ADMIN') {
    return { ok: false, status: 403, data: { error: 'Tài khoản cộng tác chỉ có quyền ghi thêm lịch trình.' } };
  }

  const data = await loadLocalPlan();
  const idx = data.items.findIndex((i) => i.id === id);
  if (idx === -1) return { ok: false, status: 404, data: { error: 'Không tìm thấy công việc.' } };
  const { value, error } = validateItem(payload, data, acc, data.items[idx]);
  if (error) return { ok: false, status: 400, data: { error } };

  data.items[idx] = { id, ...value };
  saveLocalPlan(data);
  const plan = buildPlanPayload(data);
  return { ok: true, status: 200, data: { item: data.items[idx], conflicts: plan.conflicts, summary: plan.summary } };
}

export async function deleteItem(id) {
  const mode = await detectMode();
  if (mode === 'server') {
    return serverRequest(`/api/items/${id}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
  }
  const acc = getLocalSessionAccount();
  if (!acc) return { ok: false, status: 401, data: { error: 'Vui lòng đăng nhập.' } };
  if (acc.role !== 'ADMIN') {
    return { ok: false, status: 403, data: { error: 'Tài khoản cộng tác chỉ có quyền ghi thêm lịch trình.' } };
  }

  const data = await loadLocalPlan();
  const next = data.items.filter((i) => i.id !== id);
  if (next.length === data.items.length) return { ok: false, status: 404, data: { error: 'Không tìm thấy công việc.' } };
  data.items = next;
  saveLocalPlan(data);
  const plan = buildPlanPayload(data);
  return { ok: true, status: 200, data: { deletedId: id, conflicts: plan.conflicts, summary: plan.summary } };
}

export async function getAccounts() {
  const mode = await detectMode();
  if (mode === 'server') {
    return serverRequest('/api/admin/accounts', { headers: authHeaders() });
  }
  const acc = getLocalSessionAccount();
  if (!acc) return { ok: false, status: 401, data: { error: 'Chưa đăng nhập.' } };
  if (acc.role !== 'ADMIN') return { ok: false, status: 403, data: { error: 'Chỉ Admin được phép truy cập.' } };
  return { ok: true, status: 200, data: { accounts: loadLocalAccounts().map(sanitizeAccount) } };
}

export async function createAccount(payload) {
  const mode = await detectMode();
  if (mode === 'server') {
    return serverRequest('/api/admin/accounts', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
  }
  const admin = getLocalSessionAccount();
  if (!admin || admin.role !== 'ADMIN') return { ok: false, status: 403, data: { error: 'Chỉ Admin được phép tạo tài khoản.' } };

  const username = String(payload.username || '').trim().toLowerCase();
  const displayName = String(payload.displayName || '').trim();
  const password = String(payload.password || '');
  if (!USERNAME_RE.test(username)) return { ok: false, status: 400, data: { error: 'Tên đăng nhập không hợp lệ (3–32 ký tự không dấu).' } };
  if (displayName.length < 2) return { ok: false, status: 400, data: { error: 'Tên hiển thị phải từ 2 ký tự.' } };
  if (password.length < 6) return { ok: false, status: 400, data: { error: 'Mật khẩu phải có ít nhất 6 ký tự.' } };

  const list = loadLocalAccounts();
  if (list.some((a) => a.username === username)) {
    return { ok: false, status: 409, data: { error: `Tài khoản "${username}" đã tồn tại.` } };
  }

  const data = await loadLocalPlan();
  const validUnits = new Set(data.units.map((u) => u.id));
  const canEditAllUnits = Boolean(payload.canEditAllUnits);
  const allowedUnitIds = canEditAllUnits
    ? []
    : Array.from(new Set((payload.allowedUnitIds || []).filter((id) => validUnits.has(id))));
  if (!canEditAllUnits && allowedUnitIds.length === 0) {
    return { ok: false, status: 400, data: { error: 'Vui lòng chọn ít nhất 1 Phòng / Ban / Khoa hoặc bật Toàn trường.' } };
  }

  const now = new Date().toISOString();
  const created = {
    username,
    displayName,
    role: 'EDITOR',
    password,
    canEditAllUnits,
    allowedUnitIds,
    canWriteSchoolScope: Boolean(payload.canWriteSchoolScope),
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
  list.push(created);
  saveLocalAccounts(list);
  return { ok: true, status: 201, data: { account: sanitizeAccount(created) } };
}

export async function updateAccount(username, payload) {
  const mode = await detectMode();
  if (mode === 'server') {
    return serverRequest(`/api/admin/accounts/${username}`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
  }
  const admin = getLocalSessionAccount();
  if (!admin || admin.role !== 'ADMIN') return { ok: false, status: 403, data: { error: 'Chỉ Admin được phép.' } };

  const list = loadLocalAccounts();
  const acc = list.find((a) => a.username === username.toLowerCase());
  if (!acc) return { ok: false, status: 404, data: { error: 'Không tìm thấy tài khoản.' } };
  if (acc.username === 'admin' && payload.isActive === false) {
    return { ok: false, status: 400, data: { error: 'Không thể khóa Admin gốc.' } };
  }
  if (typeof payload.isActive === 'boolean' && acc.role !== 'ADMIN') {
    acc.isActive = payload.isActive;
  }
  acc.updatedAt = new Date().toISOString();
  saveLocalAccounts(list);
  return { ok: true, status: 200, data: { account: sanitizeAccount(acc) } };
}

export async function deleteAccount(username) {
  const mode = await detectMode();
  if (mode === 'server') {
    return serverRequest(`/api/admin/accounts/${username}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
  }
  const admin = getLocalSessionAccount();
  if (!admin || admin.role !== 'ADMIN') return { ok: false, status: 403, data: { error: 'Chỉ Admin được phép.' } };
  if (username.toLowerCase() === 'admin') return { ok: false, status: 400, data: { error: 'Không thể xóa Admin gốc.' } };

  const list = loadLocalAccounts();
  const next = list.filter((a) => a.username !== username.toLowerCase());
  if (next.length === list.length) return { ok: false, status: 404, data: { error: 'Không tìm thấy tài khoản.' } };
  saveLocalAccounts(next);
  return { ok: true, status: 200, data: { deletedUsername: username } };
}

export async function createUnit(payload) {
  const mode = await detectMode();
  if (mode === 'server') {
    return serverRequest('/api/admin/units', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
  }
  const admin = getLocalSessionAccount();
  if (!admin || admin.role !== 'ADMIN') return { ok: false, status: 403, data: { error: 'Chỉ Admin được phép.' } };

  const code = String(payload.code || '').trim().toUpperCase();
  const name = String(payload.name || '').trim();
  const type = String(payload.type || 'DEPARTMENT').toUpperCase();
  if (code.length < 2 || code.length > 20) return { ok: false, status: 400, data: { error: 'Mã đơn vị từ 2 đến 20 ký tự.' } };
  if (name.length < 3 || name.length > 120) return { ok: false, status: 400, data: { error: 'Tên đơn vị từ 3 đến 120 ký tự.' } };
  if (!VALID_UNIT_TYPES.has(type)) return { ok: false, status: 400, data: { error: 'Loại đơn vị không hợp lệ.' } };

  const data = await loadLocalPlan();
  const id = slugifyUnitCode(code) || randomId('unit');
  if (data.units.some((u) => u.id === id || u.code.toUpperCase() === code)) {
    return { ok: false, status: 409, data: { error: `Đơn vị "${code}" đã tồn tại.` } };
  }
  const unit = { id, code, name, type };
  data.units.push(unit);
  saveLocalPlan(data);
  return { ok: true, status: 201, data: { unit, units: data.units } };
}

export async function downloadCsv() {
  const mode = await detectMode();
  if (mode === 'server') {
    window.location.href = '/api/export/csv';
    return;
  }
  const data = await loadLocalPlan();
  const csv = buildCsvString(data);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Ke_hoach_cong_tac_UED_${data.meta.year}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function onDataChange(callback) {
  window.addEventListener('storage', (e) => {
    if (e.key === PLAN_STORE_KEY || e.key === ACCOUNTS_STORE_KEY) {
      callback();
    }
  });
}
