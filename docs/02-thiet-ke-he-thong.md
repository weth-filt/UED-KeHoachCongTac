# 02. Thiết kế hệ thống — UED-KeHoachCongTac

## 1. Kiến trúc tổng thể (2 trang độc lập)

```mermaid
flowchart LR
    PUB["Trang Công khai (/)\nKhông cần đăng nhập\nToàn trường & Phòng/Ban/Khoa\nTuần · Tháng · Quý · Năm"]
    MNG["Cổng Quản lý (/manage)\nAdmin & Tài khoản Cộng tác\nPhân cấp theo đơn vị"]
    API["Backend REST API (server.mjs)\nAuth scrypt · RBAC phân cấp"]
    CE["Conflict Engine\n(4 quy tắc cảnh báo)"]
    DB1[("workplan-2027.json\n53 tuần · 8 lễ · đơn vị · lịch")]
    DB2[("accounts.json\nadmin + các TK cộng tác")]

    PUB -->|"GET public / CSV"| API
    MNG -->|"Bearer Token + CRUD"| API
    API --> CE
    CE --> API
    API --> DB1
    API --> DB2
```

---

## 2. Cơ chế phân quyền thực sự ở Backend

| Vai trò | Truy cập `/` | `POST /api/items` (Ghi thêm lịch) | `PUT/DELETE /api/items/:id` | `/api/admin/*` (Tài khoản, Đơn vị) |
|---|---|---|---|---|
| **Khách xem (chưa login)** | Xem tự do | Bị chặn (`401`) | Bị chặn (`401`) | Bị chặn (`401`) |
| **Cộng tác (`EDITOR`)** | Xem tự do | **Được phép** trong đúng `allowedUnitIds` (hoặc `canEditAllUnits`) và đúng quyền `canWriteSchoolScope`; vượt quyền trả `403`. | Bị chặn (`403`) — *chỉ ghi thêm* | Bị chặn (`403`) |
| **Quản trị (`ADMIN`)** | Xem tự do | Toàn quyền | Toàn quyền | Toàn quyền (không xóa/khóa chính `admin` gốc) |

Mật khẩu được băm bằng `crypto.scryptSync` + salt ngẫu nhiên 16 byte và so sánh bằng `crypto.timingSafeEqual`; API tuyệt đối không trả `passwordHash` hoặc `salt`.

---

## 3. Thuật toán phát hiện chồng chéo & cập rập (`Conflict Engine`)

Hai khoảng ngày `[aStart, aEnd]` và `[bStart, bEnd]` giao nhau khi $a_{\text{start}} \le b_{\text{end}} \land b_{\text{start}} \le a_{\text{end}}$.

1. **`HOLIDAY_CONFLICT` (`HIGH` – Đỏ):** giao với bất kỳ dịp nghỉ lễ/Tết nào trong 8 dịp 2027 (nhấn mạnh `27/07` và `24/11`).
2. **`UNIT_OVERLAP` (`MEDIUM` – Cam):** cùng đơn vị chủ trì/phối hợp có ≥ 2 việc chưa hoàn thành giao ngày.
3. **`SCHOOL_CONGESTION` (`MEDIUM` – Cam):** ≥ 2 việc cấp Trường giao ngày, hoặc ≥ 3 việc cấp Trường trong cùng 1 tuần.
4. **`SHORT_LEAD_TIME` (`LOW` – Xanh):** việc ưu tiên `HIGH` chưa hoàn thành còn `< 7 ngày` đến ngày bắt đầu.

---

## 4. Danh sách API chính

### Công khai (không cần token)
- `GET /api/health`
- `GET /api/plan` — trả toàn bộ `units`, `holidays`, `weeks` (53 tuần), `items`, `conflicts`, `summary`.
- `GET /api/conflicts`
- `GET /api/export/csv` — tải file CSV UTF-8 BOM đúng 7 cột chuẩn `Ke_hoach_theo_tuan_2027.xlsx`.

### Xác thực
- `POST /api/auth/login` — `{ username, password }` → `{ token, user }`.
- `POST /api/auth/logout`
- `GET /api/auth/me`

### Lịch trình (cần token)
- `POST /api/items` — `ADMIN` hoặc `EDITOR` đúng phạm vi đơn vị & `scope`.
- `PUT /api/items/:id` — chỉ `ADMIN`.
- `DELETE /api/items/:id` — chỉ `ADMIN`.

### Quản trị (chỉ `ADMIN`)
- `GET /api/admin/accounts`
- `POST /api/admin/accounts` — tạo tài khoản cộng tác mới (`role: 'EDITOR'`, chọn `canEditAllUnits` / `allowedUnitIds` / `canWriteSchoolScope`).
- `PATCH /api/admin/accounts/:username` — khóa/mở khóa, đổi tên/mật khẩu/phạm vi.
- `DELETE /api/admin/accounts/:username`
- `POST /api/admin/units` — thêm Phòng/Ban/Trung tâm/Khoa mới.

---

## 5. Mô hình nâng cấp Production (từ bản Prototype)

Khi deploy chính thức cho Trường sử dụng lâu dài:
- Thay `workplan-2027.json` & `accounts.json` bằng **PostgreSQL 17 + Prisma** (đồng bộ với `UED KPI Management`) hoặc MongoDB.
- Thêm bảng `activity_logs` lưu lịch sử thao tác chi tiết (`CREATE`, `UPDATE`, `DELETE`, `ACCOUNT_CHANGE`).
- Chuyển token in-memory sang JWT/session HttpOnly cookie + HTTPS.
