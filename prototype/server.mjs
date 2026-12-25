import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { analyzeConflicts } from './conflictEngine.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_DATA_FILE = path.join(__dirname, 'data', 'workplan-2027.json');
const DEFAULT_ACCOUNTS_FILE = path.join(__dirname, 'data', 'accounts.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

const VALID_SCOPES = new Set(['SCHOOL', 'UNIT']);
const VALID_PRIORITIES = new Set(['HIGH', 'MEDIUM', 'LOW']);
const VALID_STATUSES = new Set(['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'DELAYED']);
const VALID_UNIT_TYPES = new Set(['OFFICE', 'DEPARTMENT', 'CENTER', 'FACULTY']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

async function readBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 1_048_576) {
      throw Object.assign(new Error('Dữ liệu gửi lên quá lớn'), { statusCode: 413 });
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw Object.assign(new Error('JSON không hợp lệ'), { statusCode: 400 });
  }
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { salt, passwordHash: hash };
}

function verifyPassword(password, account) {
  if (!account?.salt || !account?.passwordHash) return false;
  const candidate = crypto.scryptSync(String(password), account.salt, 64);
  const expected = Buffer.from(account.passwordHash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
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

function buildDefaultAccounts() {
  const now = new Date().toISOString();
  const adminCred = hashPassword(process.env.DEMO_ADMIN_PASSWORD || 'admin123');
  const editorCred = hashPassword(process.env.DEMO_EDITOR_PASSWORD || 'editor123');

  return {
    accounts: [
      {
        username: 'admin',
        displayName: 'Quản trị viên (Admin)',
        role: 'ADMIN',
        canEditAllUnits: true,
        allowedUnitIds: [],
        canWriteSchoolScope: true,
        isActive: true,
        ...adminCred,
        createdAt: now,
        updatedAt: now,
      },
      {
        username: 'editor',
        displayName: 'Cộng tác viên Phòng Đào tạo',
        role: 'EDITOR',
        canEditAllUnits: false,
        allowedUnitIds: ['pdt'],
        canWriteSchoolScope: true,
        isActive: true,
        ...editorCred,
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
}

function getBearerToken(req) {
  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function findWeekNumber(startDate, weeks) {
  const match = weeks.find((w) => startDate >= w.startDate && startDate <= w.endDate);
  if (match) return match.weekNumber;
  if (weeks.length === 0) return 1;
  if (startDate < weeks[0].startDate) return weeks[0].weekNumber;
  return weeks[weeks.length - 1].weekNumber;
}

function slugifyUnitCode(codeOrName) {
  return String(codeOrName || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
}

function validateItemInput(input, data, account, existing = null) {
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
    ? Array.from(
        new Set(
          rawCoord
            .map((id) => String(id).trim())
            .filter((id) => id && id !== leadUnitId && validUnitIds.has(id))
        )
      )
    : [];

  const scope = String(input.scope ?? existing?.scope ?? 'UNIT').toUpperCase();
  if (!VALID_SCOPES.has(scope)) {
    return { error: 'Phạm vi phải là SCHOOL hoặc UNIT.' };
  }

  const priority = String(input.priority ?? existing?.priority ?? 'MEDIUM').toUpperCase();
  if (!VALID_PRIORITIES.has(priority)) {
    return { error: 'Mức ưu tiên phải là HIGH, MEDIUM hoặc LOW.' };
  }

  const status = String(input.status ?? existing?.status ?? 'PLANNED').toUpperCase();
  if (!VALID_STATUSES.has(status)) {
    return { error: 'Trạng thái không hợp lệ.' };
  }

  const description = String(input.description ?? existing?.description ?? '').trim();
  const notes = String(input.notes ?? existing?.notes ?? '').trim();
  const result = String(input.result ?? existing?.result ?? '').trim();
  const createdBy =
    existing?.createdBy ||
    account?.displayName ||
    data.units.find((u) => u.id === leadUnitId)?.name ||
    'Tài khoản Cộng tác';

  return {
    value: {
      year: data.meta.year,
      weekNumber: findWeekNumber(startDate, data.weeks),
      startDate,
      endDate,
      title,
      description,
      scope,
      leadUnitId,
      coordinatingUnitIds,
      priority,
      status,
      notes,
      result,
      createdBy,
      updatedBy: account?.username || '',
      updatedAt: new Date().toISOString(),
    },
  };
}

function csvEscape(value) {
  const s = String(value ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function buildPlanResponse(data) {
  const unitMap = new Map(data.units.map((u) => [u.id, u.code]));
  const conflicts = analyzeConflicts(data.items, data.holidays, { unitMap });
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

function buildCsv(data) {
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
    const titleCol = weekItems
      .map((i) => `[${i.scope === 'SCHOOL' ? 'Cấp Trường' : 'Đơn vị'}] ${i.title}`)
      .join(' | ');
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

export function createAppServer({
  dataFile = DEFAULT_DATA_FILE,
  accountsFile = DEFAULT_ACCOUNTS_FILE,
} = {}) {
  const sessions = new Map(); // token -> username

  async function loadData() {
    const raw = await fs.readFile(dataFile, 'utf8');
    return JSON.parse(raw);
  }

  async function saveData(data) {
    await fs.writeFile(dataFile, JSON.stringify(data, null, 2), 'utf8');
  }

  async function loadAccountsStore() {
    try {
      const raw = await fs.readFile(accountsFile, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.accounts)) return parsed;
    } catch {
      // Auto-initialize default accounts store below
    }
    const seeded = buildDefaultAccounts();
    await fs.mkdir(path.dirname(accountsFile), { recursive: true });
    await fs.writeFile(accountsFile, JSON.stringify(seeded, null, 2), 'utf8');
    return seeded;
  }

  async function saveAccountsStore(store) {
    await fs.writeFile(accountsFile, JSON.stringify(store, null, 2), 'utf8');
  }

  async function getSessionAccount(req) {
    const token = getBearerToken(req);
    if (!token) return null;
    const username = sessions.get(token);
    if (!username) return null;
    const store = await loadAccountsStore();
    const account = store.accounts.find((a) => a.username === username);
    if (!account || account.isActive === false) {
      sessions.delete(token);
      return null;
    }
    return account;
  }

  async function requireAuth(req, res) {
    const account = await getSessionAccount(req);
    if (!account) {
      sendJson(res, 401, { error: 'Vui lòng đăng nhập tại Cổng Quản lý để thực hiện thao tác này.' });
      return null;
    }
    return account;
  }

  async function requireAdmin(req, res) {
    const account = await requireAuth(req, res);
    if (!account) return null;
    if (account.role !== 'ADMIN') {
      sendJson(res, 403, { error: 'Chức năng này chỉ dành cho tài khoản Admin.' });
      return null;
    }
    return account;
  }

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
      const pathname = decodeURIComponent(url.pathname);
      const method = req.method || 'GET';

      // Health
      if (pathname === '/api/health' && method === 'GET') {
        return sendJson(res, 200, { ok: true, service: 'ued-kehoach-prototype' });
      }

      // Auth
      if (pathname === '/api/auth/login' && method === 'POST') {
        const body = await readBody(req);
        const username = String(body.username || '').trim().toLowerCase();
        const password = String(body.password || '');
        const store = await loadAccountsStore();
        const account = store.accounts.find((a) => a.username === username);

        if (!account || !verifyPassword(password, account)) {
          return sendJson(res, 401, { error: 'Sai tên đăng nhập hoặc mật khẩu.' });
        }
        if (account.isActive === false) {
          return sendJson(res, 401, { error: 'Tài khoản này đang bị tạm khóa bởi Admin.' });
        }

        const token = crypto.randomBytes(24).toString('hex');
        sessions.set(token, account.username);
        return sendJson(res, 200, { token, user: sanitizeAccount(account) });
      }

      if (pathname === '/api/auth/logout' && method === 'POST') {
        const token = getBearerToken(req);
        if (token) sessions.delete(token);
        return sendJson(res, 200, { ok: true });
      }

      if (pathname === '/api/auth/me' && method === 'GET') {
        const account = await getSessionAccount(req);
        return sendJson(res, 200, { user: sanitizeAccount(account) });
      }

      // Public read endpoints
      if (pathname === '/api/plan' && method === 'GET') {
        const data = await loadData();
        return sendJson(res, 200, buildPlanResponse(data));
      }

      if (pathname === '/api/conflicts' && method === 'GET') {
        const data = await loadData();
        const unitMap = new Map(data.units.map((u) => [u.id, u.code]));
        const conflicts = analyzeConflicts(data.items, data.holidays, { unitMap });
        return sendJson(res, 200, { conflicts, total: conflicts.length });
      }

      if (pathname === '/api/export/csv' && method === 'GET') {
        const data = await loadData();
        const csv = buildCsv(data);
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="Ke_hoach_cong_tac_UED_${data.meta.year}.csv"`,
          'Cache-Control': 'no-store',
        });
        res.end(csv);
        return;
      }

      // Ghi thêm lịch trình: ADMIN hoặc EDITOR (EDITOR bị giới hạn theo phân cấp)
      if (pathname === '/api/items' && method === 'POST') {
        const account = await requireAuth(req, res);
        if (!account) return;

        const body = await readBody(req);
        const data = await loadData();
        const { value, error } = validateItemInput(body, data, account);
        if (error) return sendJson(res, 400, { error });

        if (account.role === 'EDITOR') {
          if (!account.canEditAllUnits && !(account.allowedUnitIds || []).includes(value.leadUnitId)) {
            return sendJson(res, 403, {
              error: 'Bạn chỉ được phép ghi thêm lịch trình cho các Phòng / Ban / Khoa đã được Admin phân cấp.',
            });
          }
          if (value.scope === 'SCHOOL' && !account.canWriteSchoolScope) {
            return sendJson(res, 403, {
              error: 'Tài khoản của bạn chưa được cấp quyền ghi Trọng tâm cấp Trường.',
            });
          }
        }

        const item = { id: `wi-${crypto.randomUUID().slice(0, 8)}`, ...value };
        data.items.push(item);
        await saveData(data);

        const plan = buildPlanResponse(data);
        return sendJson(res, 201, { item, conflicts: plan.conflicts, summary: plan.summary });
      }

      // Sửa / xóa lịch trình: chỉ ADMIN
      const itemMatch = pathname.match(/^\/api\/items\/([^/]+)$/);
      if (itemMatch && method === 'PUT') {
        const account = await requireAuth(req, res);
        if (!account) return;
        if (account.role !== 'ADMIN') {
          return sendJson(res, 403, {
            error: 'Tài khoản cộng tác chỉ có quyền ghi thêm lịch trình, không có quyền sửa nội dung đã lưu.',
          });
        }

        const itemId = itemMatch[1];
        const body = await readBody(req);
        const data = await loadData();
        const idx = data.items.findIndex((i) => i.id === itemId);
        if (idx === -1) return sendJson(res, 404, { error: 'Không tìm thấy công việc.' });

        const { value, error } = validateItemInput(body, data, account, data.items[idx]);
        if (error) return sendJson(res, 400, { error });

        data.items[idx] = { id: itemId, ...value };
        await saveData(data);

        const plan = buildPlanResponse(data);
        return sendJson(res, 200, { item: data.items[idx], conflicts: plan.conflicts, summary: plan.summary });
      }

      if (itemMatch && method === 'DELETE') {
        const account = await requireAuth(req, res);
        if (!account) return;
        if (account.role !== 'ADMIN') {
          return sendJson(res, 403, {
            error: 'Tài khoản cộng tác chỉ có quyền ghi thêm lịch trình, không có quyền xóa.',
          });
        }

        const itemId = itemMatch[1];
        const data = await loadData();
        const nextItems = data.items.filter((i) => i.id !== itemId);
        if (nextItems.length === data.items.length) {
          return sendJson(res, 404, { error: 'Không tìm thấy công việc để xóa.' });
        }
        data.items = nextItems;
        await saveData(data);

        const plan = buildPlanResponse(data);
        return sendJson(res, 200, { deletedId: itemId, conflicts: plan.conflicts, summary: plan.summary });
      }

      // Admin API: Quản lý tài khoản cộng tác
      if (pathname === '/api/admin/accounts' && method === 'GET') {
        const admin = await requireAdmin(req, res);
        if (!admin) return;
        const store = await loadAccountsStore();
        return sendJson(res, 200, { accounts: store.accounts.map(sanitizeAccount) });
      }

      if (pathname === '/api/admin/accounts' && method === 'POST') {
        const admin = await requireAdmin(req, res);
        if (!admin) return;

        const body = await readBody(req);
        const username = String(body.username || '').trim().toLowerCase();
        const displayName = String(body.displayName || '').trim();
        const password = String(body.password || '');

        if (!USERNAME_RE.test(username)) {
          return sendJson(res, 400, {
            error: 'Tên đăng nhập dài 3–32 ký tự, chỉ gồm chữ thường không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang.',
          });
        }
        if (displayName.length < 2 || displayName.length > 100) {
          return sendJson(res, 400, { error: 'Tên hiển thị phải từ 2 đến 100 ký tự.' });
        }
        if (password.length < 6) {
          return sendJson(res, 400, { error: 'Mật khẩu phải có ít nhất 6 ký tự.' });
        }

        const store = await loadAccountsStore();
        if (store.accounts.some((a) => a.username === username)) {
          return sendJson(res, 409, { error: `Tài khoản "${username}" đã tồn tại.` });
        }

        const data = await loadData();
        const validUnitIds = new Set(data.units.map((u) => u.id));
        const canEditAllUnits = Boolean(body.canEditAllUnits);
        const allowedUnitIds = canEditAllUnits
          ? []
          : Array.from(
              new Set(
                (Array.isArray(body.allowedUnitIds) ? body.allowedUnitIds : [])
                  .map((id) => String(id).trim())
                  .filter((id) => validUnitIds.has(id))
              )
            );

        if (!canEditAllUnits && allowedUnitIds.length === 0) {
          return sendJson(res, 400, {
            error: 'Vui lòng chọn ít nhất 1 Phòng / Ban / Khoa hoặc bật quyền Toàn trường.',
          });
        }

        const now = new Date().toISOString();
        const cred = hashPassword(password);
        const newAccount = {
          username,
          displayName,
          role: 'EDITOR',
          canEditAllUnits,
          allowedUnitIds,
          canWriteSchoolScope: Boolean(body.canWriteSchoolScope),
          isActive: true,
          ...cred,
          createdAt: now,
          updatedAt: now,
        };

        store.accounts.push(newAccount);
        await saveAccountsStore(store);
        return sendJson(res, 201, { account: sanitizeAccount(newAccount) });
      }

      const accMatch = pathname.match(/^\/api\/admin\/accounts\/([^/]+)$/);
      if (accMatch && method === 'PATCH') {
        const admin = await requireAdmin(req, res);
        if (!admin) return;

        const targetUsername = accMatch[1].toLowerCase();
        const body = await readBody(req);
        const store = await loadAccountsStore();
        const account = store.accounts.find((a) => a.username === targetUsername);
        if (!account) return sendJson(res, 404, { error: 'Không tìm thấy tài khoản.' });

        if (account.username === 'admin' && body.isActive === false) {
          return sendJson(res, 400, { error: 'Không thể khóa tài khoản Admin gốc.' });
        }

        if (typeof body.displayName === 'string' && body.displayName.trim().length >= 2) {
          account.displayName = body.displayName.trim().slice(0, 100);
        }

        if (account.role !== 'ADMIN') {
          const data = await loadData();
          const validUnitIds = new Set(data.units.map((u) => u.id));

          if (typeof body.canEditAllUnits === 'boolean') {
            account.canEditAllUnits = body.canEditAllUnits;
          }
          if (Array.isArray(body.allowedUnitIds)) {
            account.allowedUnitIds = Array.from(
              new Set(body.allowedUnitIds.map((id) => String(id).trim()).filter((id) => validUnitIds.has(id)))
            );
          }
          if (!account.canEditAllUnits && account.allowedUnitIds.length === 0) {
            return sendJson(res, 400, {
              error: 'Cần chọn ít nhất 1 Phòng / Ban / Khoa hoặc bật quyền Toàn trường.',
            });
          }
          if (typeof body.canWriteSchoolScope === 'boolean') {
            account.canWriteSchoolScope = body.canWriteSchoolScope;
          }
          if (typeof body.isActive === 'boolean') {
            account.isActive = body.isActive;
          }
        }

        if (typeof body.password === 'string' && body.password.length > 0) {
          if (body.password.length < 6) {
            return sendJson(res, 400, { error: 'Mật khẩu mới phải có ít nhất 6 ký tự.' });
          }
          Object.assign(account, hashPassword(body.password));
        }

        account.updatedAt = new Date().toISOString();
        await saveAccountsStore(store);

        if (account.isActive === false) {
          for (const [token, uname] of sessions.entries()) {
            if (uname === account.username) sessions.delete(token);
          }
        }

        return sendJson(res, 200, { account: sanitizeAccount(account) });
      }

      if (accMatch && method === 'DELETE') {
        const admin = await requireAdmin(req, res);
        if (!admin) return;

        const targetUsername = accMatch[1].toLowerCase();
        if (targetUsername === 'admin') {
          return sendJson(res, 400, { error: 'Không thể xóa tài khoản Admin gốc.' });
        }

        const store = await loadAccountsStore();
        const nextAccounts = store.accounts.filter((a) => a.username !== targetUsername);
        if (nextAccounts.length === store.accounts.length) {
          return sendJson(res, 404, { error: 'Không tìm thấy tài khoản để xóa.' });
        }

        store.accounts = nextAccounts;
        await saveAccountsStore(store);

        for (const [token, uname] of sessions.entries()) {
          if (uname === targetUsername) sessions.delete(token);
        }

        return sendJson(res, 200, { deletedUsername: targetUsername });
      }

      // Admin API: Thêm đơn vị (Phòng / Ban / Trung tâm / Khoa)
      if (pathname === '/api/admin/units' && method === 'POST') {
        const admin = await requireAdmin(req, res);
        if (!admin) return;

        const body = await readBody(req);
        const code = String(body.code || '').trim().toUpperCase();
        const name = String(body.name || '').trim();
        const type = String(body.type || 'DEPARTMENT').toUpperCase();

        if (code.length < 2 || code.length > 20) {
          return sendJson(res, 400, { error: 'Mã đơn vị phải từ 2 đến 20 ký tự.' });
        }
        if (name.length < 3 || name.length > 120) {
          return sendJson(res, 400, { error: 'Tên đơn vị phải từ 3 đến 120 ký tự.' });
        }
        if (!VALID_UNIT_TYPES.has(type)) {
          return sendJson(res, 400, { error: 'Loại đơn vị không hợp lệ.' });
        }

        const data = await loadData();
        const id = slugifyUnitCode(code) || `unit-${crypto.randomUUID().slice(0, 6)}`;
        if (data.units.some((u) => u.id === id || u.code.toUpperCase() === code)) {
          return sendJson(res, 409, { error: `Đơn vị "${code}" đã tồn tại.` });
        }

        const unit = { id, code, name, type };
        data.units.push(unit);
        await saveData(data);
        return sendJson(res, 201, { unit, units: data.units });
      }

      // Static routes (4 trang tách biệt: /, /login, /admin, /editor; /manage tương thích ngược -> /login)
      let safePath = pathname;
      if (pathname === '/' || pathname === '/cong-khai' || pathname === '/cong-khai/') safePath = '/index.html';
      else if (pathname === '/login' || pathname === '/login/' || pathname === '/manage' || pathname === '/manage/') {
        safePath = '/login.html';
      } else if (pathname === '/admin' || pathname === '/admin/') {
        safePath = '/admin.html';
      } else if (pathname === '/editor' || pathname === '/editor/') {
        safePath = '/editor.html';
      }

      const resolved = path.normalize(path.join(PUBLIC_DIR, safePath));
      if (!resolved.startsWith(PUBLIC_DIR)) {
        return sendJson(res, 403, { error: 'Truy cập bị từ chối.' });
      }

      try {
        const content = await fs.readFile(resolved);
        const ext = path.extname(resolved).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        res.end(content);
      } catch {
        return sendJson(res, 404, { error: 'Không tìm thấy tài nguyên.' });
      }
    } catch (err) {
      const status = err?.statusCode || 500;
      const message = status >= 500 ? 'Lỗi máy chủ nội bộ.' : err.message;
      return sendJson(res, status, { error: message });
    }
  });
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  const port = Number(process.env.PORT || 3027);
  const server = createAppServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`Trang Công khai (GV/CB/TS/ThS): http://127.0.0.1:${port}/`);
    console.log(`Trang Đăng nhập:                http://127.0.0.1:${port}/login`);
    console.log(`Trang Admin:                    http://127.0.0.1:${port}/admin`);
    console.log(`Trang Cộng tác:                 http://127.0.0.1:${port}/editor`);
    console.log('Tài khoản demo: admin / admin123 | editor / editor123');
  });
}
