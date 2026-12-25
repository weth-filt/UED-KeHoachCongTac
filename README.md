# UED-KeHoachCongTac — Hệ thống Lập & Theo dõi Lịch Công tác Online 2027

Hệ thống gọn nhẹ, dễ nhìn dành cho **Trường Đại học Sư phạm – Đại học Đà Nẵng (UED)** nhằm theo dõi kế hoạch công tác năm 2027 theo **Tuần (53 tuần) / Tháng / Quý / Ngày lễ**, dựa trên file gốc `reference/Ke_hoach_theo_tuan_2027.xlsx`.

---

## 1. Đường dẫn trực tuyến & Kho mã nguồn

- **Trang xem công khai (tổng quan):** https://ued-kehoachcongtac.vercel.app/
- **Trang đăng nhập:** https://ued-kehoachcongtac.vercel.app/login
- **Trang Quản trị (Admin):** https://ued-kehoachcongtac.vercel.app/admin
- **Trang Cộng tác viên (Editor):** https://ued-kehoachcongtac.vercel.app/editor
- **GitHub Repository:** https://github.com/weth-filt/UED-KeHoachCongTac

> **Lưu ý:** Trang `/login` không hiển thị sẵn tài khoản mẫu như giao diện web thực tế. Đường dẫn cũ `/manage` tự động trỏ về `/login`.

---

## 2. Tài khoản kiểm thử mặc định

| Vai trò | Tên đăng nhập | Mật khẩu | Trang sau khi đăng nhập | Quyền hạn |
|---|---|---|---|---|
| **Admin** | `admin` | `admin123` | `/admin` | Toàn quyền: thêm/sửa/xóa toàn bộ lịch trình, tạo/tạm khóa/xóa tài khoản cộng tác, phân cấp Phòng/Ban/Khoa, thêm đơn vị mới. |
| **Cộng tác viên (mẫu)** | `editor` | `editor123` | `/editor` | Chỉ được **ghi thêm nội dung lịch trình** thuộc **Phòng Đào tạo (`P.ĐT`)** (có thể ghi mục Cấp Trường); không được sửa/xóa lịch đã lưu hay vào trang Admin. |

> *Khuyến nghị bảo mật:* Đây là tài khoản mẫu phục vụ trình diễn/kiểm thử. Khi vận hành chính thức trên CSDL thật, cần đổi mật khẩu mạnh và chuyển sang xác thực server/JWT.

---

## 3. Hướng dẫn sử dụng theo từng nhóm

### 3.1. Giảng viên, Cán bộ, Tiến sĩ, Thạc sĩ (Xem công khai)
1. Mở thẳng https://ued-kehoachcongtac.vercel.app/ (**không cần đăng nhập**).
2. Chọn phạm vi trên thanh công cụ: **`Toàn trường`** hoặc **`Phòng / Ban / Khoa`** (chọn đơn vị cụ thể ở ô thả xuống ngay bên cạnh).
3. Chuyển linh hoạt giữa 4 tab: **`Tuần`** · **`Tháng`** · **`Quý`** · **`Ngày lễ`** (hiển thị đủ 8 dịp nghỉ lễ 2027, nổi bật 2 ngày nghỉ mới **27/07** và **24/11**).
4. Mặc định hệ thống bật **`Chỉ tuần có lịch`** để gọn mắt, dễ đọc; bỏ tích nếu muốn xem đủ toàn bộ 53 tuần.
5. Bấm vào bất kỳ công việc nào để mở hộp thoại **xem chi tiết đầy đủ** (mô tả, đơn vị chủ trì/phối hợp, ghi chú, kết quả, cảnh báo trùng lễ nếu có).
6. Bấm **`Xuất Excel`** để tải file CSV (UTF-8 BOM) đúng 7 cột chuẩn như file gốc.

### 3.2. Quản trị viên (Admin)
1. Truy cập https://ued-kehoachcongtac.vercel.app/login → đăng nhập bằng tài khoản `admin`.
2. Hệ thống tự chuyển sang **`/admin`** với 3 tab:
   - **1. Quản lý Lịch trình:** thêm mới, chỉnh sửa, xóa mọi đầu việc; xem trước cảnh báo trùng ngày lễ/chồng chéo ngay khi chọn ngày.
   - **2. Tạo & Phân cấp Tài khoản:** tạo **1 hoặc nhiều tài khoản cộng tác**; chọn quyền ghi **Toàn trường** hoặc tích chọn cụ thể từng **Phòng / Ban / Khoa**; bật/tắt quyền ghi mục *Trọng tâm cấp Trường*; tạm khóa/mở khóa hoặc xóa tài khoản.
   - **3. Đơn vị & Ngày lễ 2027:** thêm Phòng/Ban/Trung tâm/Khoa mới và tra cứu 8 dịp nghỉ lễ nền.

### 3.3. Tài khoản Cộng tác (Editor do Admin tạo)
1. Truy cập https://ued-kehoachcongtac.vercel.app/login → đăng nhập bằng tài khoản được Admin cấp (ví dụ `editor`).
2. Hệ thống tự chuyển sang **`/editor`**.
3. Điền biểu mẫu **Ghi thêm nội dung lịch trình mới** — hệ thống tự xếp **Tuần / Tháng / Quý** theo ngày bắt đầu và cảnh báo nếu trùng ngày lễ hoặc chồng chéo đơn vị.
4. Theo dõi danh sách lịch trình thuộc phạm vi được phân cấp ngay bên phải. (Nếu cố tình sửa/xóa hoặc truy cập `/admin`, hệ thống sẽ chặn quyền.)

---

## 4. Chạy trên máy Local (Windows) & Kiểm thử

Yêu cầu: **Node.js >= 20** (không cần `npm install`).

```powershell
cd "D:\UED\UED-KeHoachCongTac"
node prototype/server.mjs
```

- Trang xem công khai: `http://127.0.0.1:3027/`
- Trang đăng nhập: `http://127.0.0.1:3027/login`
- Chạy kiểm thử tự động:

```powershell
cd "D:\UED\UED-KeHoachCongTac"
node --test prototype/tests/api.test.mjs
```

---

## 5. Cơ chế đồng bộ trên Vercel

Dự án cấu hình sẵn [vercel.json](vercel.json) (`outputDirectory: "prototype/public"` + rewrite `/login`, `/admin`, `/editor`, `/manage`) và tầng [api-client.js](prototype/public/api-client.js):
- **Chạy Local:** gọi REST API backend thật (`workplan-2027.json` + `accounts.json` mã hóa mật khẩu bằng `scrypt`).
- **Chạy Vercel (static):** tự nạp dữ liệu nền từ `prototype/public/seed-2027.json` vào `localStorage` của trình duyệt và **đồng bộ tức thời giữa các tab** `/`, `/admin`, `/editor` trên cùng trình duyệt.

*(Lưu ý: Vì bản Vercel hiện tại chạy dạng static demo, dữ liệu chỉnh sửa lưu theo từng trình duyệt; khi triển khai chính thức toàn trường cần gắn cơ sở dữ liệu tập trung như PostgreSQL/Supabase.)*

---

## 6. Cấu trúc thư mục & Tài liệu thiết kế

```text
D:\UED\UED-KeHoachCongTac\
├── README.md                              # Hướng dẫn sử dụng & tài khoản mẫu
├── vercel.json                            # Cấu hình deploy Vercel & rewrite 4 trang
├── package.json                           # Scripts chạy server & test
├── reference\
│   └── Ke_hoach_theo_tuan_2027.xlsx       # File Excel kế hoạch gốc 2027
├── docs\
│   ├── 01-phan-tich-yeu-cau.md            # Yêu cầu nghiệp vụ & phân tích Excel 2027
│   ├── 02-thiet-ke-he-thong.md            # Kiến trúc, RBAC, Conflict Engine & API
│   └── 03-ke-hoach-trien-khai.md          # Lộ trình triển khai & mẫu tin nhắn Zalo
└── prototype\
    ├── server.mjs                         # HTTP Server, Auth scrypt, RBAC & xuất CSV
    ├── conflictEngine.mjs                 # Kiểm tra 4 quy tắc trùng lễ / chồng chéo
    ├── data\
    │   └── workplan-2027.json             # 53 tuần, 8 lễ 2027, 10 đơn vị, 8 việc mẫu
    ├── public\
    │   ├── styles.css                     # Giao diện sáng/tối, gọn rõ dễ đọc
    │   ├── api-client.js                  # Hybrid API (Local Backend / Vercel localStorage)
    │   ├── seed-2027.json                 # Dữ liệu mẫu nạp lần đầu trên Vercel
    │   ├── index.html & public-view.js    # Trang Xem Công Khai (/)
    │   ├── login.html & login.js          # Trang Đăng nhập (/login)
    │   ├── admin.html & admin.js          # Trang Quản trị Admin (/admin)
    │   └── editor.html & editor.js        # Trang Cộng tác (/editor)
    └── tests\
        └── api.test.mjs                   # Kiểm thử đơn vị & phân quyền API
```
