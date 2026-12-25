import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeConflicts } from '../conflictEngine.mjs';
import { createAppServer } from '../server.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SOURCE_DATA = path.join(__dirname, '..', 'data', 'workplan-2027.json');

test('analyzeConflicts phát hiện đúng trùng ngày lễ mới 27/7 và 24/11', () => {
  const holidays = [
    { id: 'h-27-7', name: 'Ngày Thương binh - Liệt sĩ', startDate: '2027-07-27', endDate: '2027-07-27', displayDate: '27/07/2027', isNew2027: true },
    { id: 'h-24-11', name: 'Ngày Văn hóa Việt Nam', startDate: '2027-11-24', endDate: '2027-11-24', displayDate: '24/11/2027', isNew2027: true },
  ];
  const items = [
    { id: 'a', weekNumber: 31, startDate: '2027-07-26', endDate: '2027-07-28', title: 'Tập huấn', scope: 'UNIT', leadUnitId: 'pkt', coordinatingUnitIds: [], priority: 'MEDIUM', status: 'PLANNED' },
    { id: 'b', weekNumber: 48, startDate: '2027-11-24', endDate: '2027-11-25', title: 'Hội thảo', scope: 'SCHOOL', leadUnitId: 'pctsv', coordinatingUnitIds: [], priority: 'MEDIUM', status: 'PLANNED' },
    { id: 'c', weekNumber: 10, startDate: '2027-03-01', endDate: '2027-03-03', title: 'Việc bình thường', scope: 'UNIT', leadUnitId: 'pdt', coordinatingUnitIds: [], priority: 'MEDIUM', status: 'PLANNED' },
  ];

  const conflicts = analyzeConflicts(items, holidays, { referenceDate: '2027-01-01' });
  const holidayHits = conflicts.filter((c) => c.type === 'HOLIDAY_CONFLICT');
  assert.equal(holidayHits.length, 2);
  assert.ok(holidayHits.some((c) => c.holidayId === 'h-27-7' && c.severity === 'HIGH'));
  assert.ok(holidayHits.some((c) => c.holidayId === 'h-24-11' && c.severity === 'HIGH'));
});

test('analyzeConflicts phát hiện trùng đơn vị, dày sự kiện cấp Trường và cảnh báo cập rập', () => {
  const items = [
    { id: '1', weekNumber: 15, startDate: '2027-04-06', endDate: '2027-04-09', title: 'Sự kiện 1', scope: 'SCHOOL', leadUnitId: 'pkhcn', coordinatingUnitIds: ['pdt'], priority: 'HIGH', status: 'PLANNED' },
    { id: '2', weekNumber: 15, startDate: '2027-04-08', endDate: '2027-04-10', title: 'Sự kiện 2', scope: 'SCHOOL', leadUnitId: 'pdt', coordinatingUnitIds: [], priority: 'MEDIUM', status: 'PLANNED' },
    { id: '3', weekNumber: 15, startDate: '2027-04-11', endDate: '2027-04-11', title: 'Sự kiện 3', scope: 'SCHOOL', leadUnitId: 'bgh', coordinatingUnitIds: [], priority: 'LOW', status: 'PLANNED' },
  ];

  const conflicts = analyzeConflicts(items, [], {
    unitMap: new Map([['pdt', 'P.ĐT']]),
    referenceDate: '2027-04-02',
  });

  assert.ok(conflicts.some((c) => c.type === 'UNIT_OVERLAP' && c.unitIds.includes('pdt')));
  assert.ok(conflicts.some((c) => c.type === 'SCHOOL_CONGESTION'));
  assert.ok(conflicts.some((c) => c.type === 'SHORT_LEAD_TIME' && c.itemIds.includes('1')));
});

test('analyzeConflicts không báo giả khi công việc tách ngày và đã hoàn thành', () => {
  const holidays = [
    { id: 'h-27-7', name: '27/7', startDate: '2027-07-27', endDate: '2027-07-27', displayDate: '27/07/2027', isNew2027: true },
  ];
  const items = [
    { id: '1', weekNumber: 2, startDate: '2027-01-05', endDate: '2027-01-06', title: 'Việc A', scope: 'UNIT', leadUnitId: 'pdt', coordinatingUnitIds: [], priority: 'MEDIUM', status: 'PLANNED' },
    { id: '2', weekNumber: 2, startDate: '2027-01-07', endDate: '2027-01-08', title: 'Việc B', scope: 'UNIT', leadUnitId: 'pdt', coordinatingUnitIds: [], priority: 'MEDIUM', status: 'PLANNED' },
    { id: '3', weekNumber: 31, startDate: '2027-07-27', endDate: '2027-07-27', title: 'Đã xong', scope: 'SCHOOL', leadUnitId: 'pkt', coordinatingUnitIds: [], priority: 'HIGH', status: 'COMPLETED' },
  ];

  const conflicts = analyzeConflicts(items, holidays, { referenceDate: '2026-12-25' });
  assert.equal(conflicts.length, 0);
});

async function login(baseUrl, username, password) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  return { status: res.status, data: await res.json() };
}

test('HTTP API: 2 trang độc lập, công khai xem, Admin tạo & phân cấp tài khoản cộng tác, giới hạn chỉ ghi thêm', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ued-plan-test-'));
  const tmpData = path.join(tmpDir, 'workplan-2027.json');
  const tmpAccounts = path.join(tmpDir, 'accounts.json');
  await fs.copyFile(SOURCE_DATA, tmpData);

  const server = createAppServer({ dataFile: tmpData, accountsFile: tmpAccounts });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Các trang web tách biệt và API đọc đều truy cập công khai (không cần đăng nhập)
    for (const route of ['/', '/login', '/admin', '/editor', '/manage']) {
      const r = await fetch(`${baseUrl}${route}`);
      assert.equal(r.status, 200, `Route ${route} phải trả về 200`);
    }

    const planRes = await fetch(`${baseUrl}/api/plan`);
    assert.equal(planRes.status, 200);
    const plan = await planRes.json();
    assert.equal(plan.weeks.length, 53);
    assert.equal(plan.holidays.length, 8);
    assert.ok(plan.conflicts.length >= 3);

    // Không đăng nhập thì không được ghi thêm lịch
    const unauthPost = await fetch(`${baseUrl}/api/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Thử ghi không login',
        startDate: '2027-03-10',
        endDate: '2027-03-12',
        leadUnitId: 'pdt',
      }),
    });
    assert.equal(unauthPost.status, 401);

    // 2. Đăng nhập sai -> 401; Admin đăng nhập đúng -> 200
    const badLogin = await login(baseUrl, 'admin', 'sai-mat-khau');
    assert.equal(badLogin.status, 401);

    const adminLogin = await login(baseUrl, 'admin', 'admin123');
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.data.user.role, 'ADMIN');
    const adminAuth = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminLogin.data.token}`,
    };

    // Admin tạo tài khoản cộng tác ctv_khcn chỉ phân cấp cho pkhcn, không được ghi cấp Trường
    const createAccRes = await fetch(`${baseUrl}/api/admin/accounts`, {
      method: 'POST',
      headers: adminAuth,
      body: JSON.stringify({
        username: 'ctv_khcn',
        password: 'password123',
        displayName: 'Cộng tác viên Phòng KHCN',
        canEditAllUnits: false,
        allowedUnitIds: ['pkhcn'],
        canWriteSchoolScope: false,
      }),
    });
    assert.equal(createAccRes.status, 201);
    const createdAcc = await createAccRes.json();
    assert.equal(createdAcc.account.role, 'EDITOR');
    assert.equal('passwordHash' in createdAcc.account, false, 'Không được lộ passwordHash');

    // 3. Cộng tác viên ctv_khcn đăng nhập và kiểm tra giới hạn quyền
    const ctvLogin = await login(baseUrl, 'ctv_khcn', 'password123');
    assert.equal(ctvLogin.status, 200);
    const ctvAuth = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${ctvLogin.data.token}`,
    };

    // Ghi đúng đơn vị pkhcn, scope UNIT -> 201
    const okPost = await fetch(`${baseUrl}/api/items`, {
      method: 'POST',
      headers: ctvAuth,
      body: JSON.stringify({
        title: 'Họp triển khai đề tài KHCN quý II',
        startDate: '2027-04-19',
        endDate: '2027-04-20',
        scope: 'UNIT',
        leadUnitId: 'pkhcn',
        priority: 'MEDIUM',
        status: 'PLANNED',
      }),
    });
    assert.equal(okPost.status, 201);
    const ctvItem = (await okPost.json()).item;
    assert.equal(ctvItem.weekNumber, 17);

    // Ghi sai đơn vị (pdt) -> 403
    const wrongUnitPost = await fetch(`${baseUrl}/api/items`, {
      method: 'POST',
      headers: ctvAuth,
      body: JSON.stringify({
        title: 'Thử ghi sai đơn vị',
        startDate: '2027-04-19',
        endDate: '2027-04-20',
        scope: 'UNIT',
        leadUnitId: 'pdt',
      }),
    });
    assert.equal(wrongUnitPost.status, 403);

    // Ghi sai phạm vi SCHOOL -> 403
    const wrongScopePost = await fetch(`${baseUrl}/api/items`, {
      method: 'POST',
      headers: ctvAuth,
      body: JSON.stringify({
        title: 'Thử ghi cấp Trường',
        startDate: '2027-04-19',
        endDate: '2027-04-20',
        scope: 'SCHOOL',
        leadUnitId: 'pkhcn',
      }),
    });
    assert.equal(wrongScopePost.status, 403);

    // Thử sửa / xóa / quản trị tài khoản -> đều bị 403
    const ctvPut = await fetch(`${baseUrl}/api/items/${ctvItem.id}`, {
      method: 'PUT',
      headers: ctvAuth,
      body: JSON.stringify({ status: 'COMPLETED' }),
    });
    assert.equal(ctvPut.status, 403);

    const ctvDel = await fetch(`${baseUrl}/api/items/${ctvItem.id}`, {
      method: 'DELETE',
      headers: ctvAuth,
    });
    assert.equal(ctvDel.status, 403);

    const ctvAdminList = await fetch(`${baseUrl}/api/admin/accounts`, { headers: ctvAuth });
    assert.equal(ctvAdminList.status, 403);

    // 4. Admin tạm khóa ctv_khcn -> không đăng nhập lại được
    const lockRes = await fetch(`${baseUrl}/api/admin/accounts/ctv_khcn`, {
      method: 'PATCH',
      headers: adminAuth,
      body: JSON.stringify({ isActive: false }),
    });
    assert.equal(lockRes.status, 200);
    const lockedLogin = await login(baseUrl, 'ctv_khcn', 'password123');
    assert.equal(lockedLogin.status, 401);

    // 5. Admin sửa, xuất CSV chuẩn 7 cột UTF-8 BOM và xóa công việc
    const adminPut = await fetch(`${baseUrl}/api/items/${ctvItem.id}`, {
      method: 'PUT',
      headers: adminAuth,
      body: JSON.stringify({ status: 'COMPLETED', result: 'Đã xong' }),
    });
    assert.equal(adminPut.status, 200);

    const csvRes = await fetch(`${baseUrl}/api/export/csv`);
    assert.equal(csvRes.status, 200);
    const csvBuf = Buffer.from(await csvRes.arrayBuffer());
    assert.deepEqual([...csvBuf.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    const csvText = csvBuf.subarray(3).toString('utf8');
    assert.ok(csvText.startsWith('STT,Tuần,'));
    assert.ok(csvText.includes('Họp triển khai đề tài KHCN quý II'));
    assert.ok(csvText.includes('Tuần 53'));

    const adminDel = await fetch(`${baseUrl}/api/items/${ctvItem.id}`, {
      method: 'DELETE',
      headers: adminAuth,
    });
    assert.equal(adminDel.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
