# UED-KeHoachCongTac — Hệ thống Lập & Theo dõi Kế hoạch Công tác Online

Hệ thống gọn nhẹ, dễ nhìn dành cho **Trường Đại học Sư phạm – Đại học Đà Nẵng (UED)**, thiết kế theo đúng yêu cầu của **cô Thi Thanh Bình Lê** (file `reference/Ke_hoach_theo_tuan_2027.xlsx`) và thống nhất mô hình **2 trang độc lập + phân cấp tài khoản** của nhóm.

---

## 1. Mô hình 4 trang tách biệt rõ ràng

| Trang | Đường dẫn | Ai dùng? | Chức năng chính |
|---|---|---|---|
| **Trang Xem Công Khai** | `/` | Giảng viên, Cán bộ, Tiến sĩ, Thạc sĩ (**không cần đăng nhập**) | Chuyển nhanh giữa **Lịch chung Toàn trường** và **Lịch riêng từng Phòng / Ban / Khoa** (có tìm kiếm đơn vị). Xem theo **Tuần (53 tuần) · Tháng (12 tháng) · Quý (Q1–Q4) · Năm & Ngày lễ 2027**. Xem cảnh báo trùng lễ/chồng chéo, xem chi tiết chỉ đọc, xuất Excel (CSV). |
| **Trang Đăng nhập** | `/login` | Admin & Tài khoản Cộng tác | Đăng nhập xong **tự động điều hướng**: tài khoản `ADMIN` → `/admin`, tài khoản `EDITOR` → `/editor`. (`/manage` tự trỏ về `/login`.) |
| **Trang Quản trị Admin** | `/admin` | Chỉ `ADMIN` | Tạo/khóa/xóa 1 hoặc nhiều tài khoản cộng tác, phân cấp phạm vi Phòng/Ban/Khoa & quyền ghi cấp Trường, thêm đơn vị mới, thêm/sửa/xóa toàn bộ lịch trình. |
| **Trang Cộng tác viên** | `/editor` | `EDITOR` (do Admin tạo) | Chỉ được **ghi thêm nội dung lịch trình** (tự xếp Tuần / Tháng / Quý / Năm) đúng phạm vi Admin phân cấp; không sửa/xóa lịch đã lưu, không vào được khu vực Admin. |

---

## 2. Cấu trúc thư mục dự án

```text
D:\UED\UED-KeHoachCongTac\
├── README.md                              # Tổng quan & hướng dẫn chạy nhanh
├── reference\
│   └── Ke_hoach_theo_tuan_2027.xlsx       # File Excel kế hoạch gốc cô gửi (53 tuần + 8 dịp lễ)
├── docs\
│   ├── 01-phan-tich-yeu-cau.md            # Yêu cầu cô Bình, thống nhất của nhóm & phân tích Excel
│   ├── 02-thiet-ke-he-thong.md            # Kiến trúc 2 trang, phân quyền, ERD, Conflict Engine, API
│   └── 03-ke-hoach-trien-khai.md          # Lộ trình triển khai, phân công nhóm & mẫu tin nhắn Zalo
└── prototype\                             # Bản hoàn chỉnh chạy bằng Node.js thuần (không cần npm install)
    ├── server.mjs                         # HTTP Server, Auth scrypt, RBAC phân cấp, API & xuất CSV
    ├── conflictEngine.mjs                 # Engine cảnh báo trùng ngày lễ / chồng chéo / cập rập
    ├── data\
    │   ├── workplan-2027.json             # 53 tuần, 8 dịp lễ 2027, 10 đơn vị & 8 đầu việc mẫu
    │   └── accounts.json                  # Tự khởi tạo khi chạy (lưu hash scrypt, không lưu plaintext)
    ├── public\
    │   ├── styles.css                     # Design tokens UED Navy + Light/Dark mode thoáng, dễ nhìn
    │   ├── index.html                     # Trang 1: Xem lịch công khai (không cần đăng nhập)
    │   ├── public-view.js                 # Logic Toàn trường / Phòng-Ban-Khoa + Tuần/Tháng/Quý/Năm
    │   ├── manage.html                    # Trang 2: Cổng Quản lý (Admin & Tài khoản Cộng tác)
    │   └── manage.js                      # Logic đăng nhập, tạo & phân cấp tài khoản, ghi/sửa lịch
    └── tests\
        └── api.test.mjs                   # Unit test + Integration test toàn luồng phân cấp
```

---

## 3. Chạy ngay trên Windows (không cần `npm install`)

Yêu cầu: **Node.js >= 22** (máy đã có `v22.19.0`).

```powershell
cd "D:\UED\UED-KeHoachCongTac"
node prototype/server.mjs
```

Mở trình duyệt:
- **Trang Xem Công Khai (vào xem ngay):** http://127.0.0.1:3027/
- **Cổng Quản lý & Nhập Lịch:** http://127.0.0.1:3027/manage

**Tài khoản demo khởi tạo sẵn** (trong modal đăng nhập có nút điền nhanh):
- **Admin:** `admin` / `admin123` *(tạo & phân cấp tài khoản cộng tác, quản lý đơn vị, thêm/sửa/xóa toàn bộ lịch)*.
- **Cộng tác viên mẫu (Phòng Đào tạo):** `editor` / `editor123` *(chỉ ghi thêm lịch trình thuộc Phòng Đào tạo, không sửa/xóa)*.

### Chạy kiểm thử tự động

```powershell
cd "D:\UED\UED-KeHoachCongTac"
node --test prototype/tests/api.test.mjs
```

---

## 4. Deploy lên Vercel (kèm GitHub)

Dự án đã cấu hình sẵn [vercel.json](vercel.json) (`outputDirectory: "prototype/public"` + rewrite `/login`, `/admin`, `/editor`, `/manage`) và tầng [api-client.js](prototype/public/api-client.js) tự nhận diện môi trường:
- Khi chạy **Local** (`node prototype/server.mjs`): gọi REST API backend thật (`workplan-2027.json` + `accounts.json` hash `scrypt`).
- Khi chạy **Vercel** (static deploy): tự nạp dữ liệu mẫu từ `/seed-2027.json` vào `localStorage`, đầy đủ tạo & phân cấp tài khoản, cảnh báo chồng chéo, xuất CSV UTF-8 BOM và **đồng bộ tức thời giữa các tab** `/`, `/admin` và `/editor`.

Link kết nối 1 bước sau khi push GitHub:
- Import vào Vercel → chọn repo `weth-filt/UED-KeHoachCongTac` → bấm **Deploy** (không cần chỉnh build command hay env).

## 5. Tài liệu thiết kế & kế hoạch

- [01-phan-tich-yeu-cau.md](docs/01-phan-tich-yeu-cau.md)
- [02-thiet-ke-he-thong.md](docs/02-thiet-ke-he-thong.md)
- [03-ke-hoach-trien-khai.md](docs/03-ke-hoach-trien-khai.md)
