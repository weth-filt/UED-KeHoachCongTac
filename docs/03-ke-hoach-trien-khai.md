# 03. Kế hoạch triển khai & Báo cáo cô Bình — UED-KeHoachCongTac

## 1. Lộ trình triển khai

```mermaid
flowchart LR
    S1["Bước 1 (Hoàn tất)\nBản hoàn chỉnh local\n2 trang + Phân cấp + 53 tuần"]
    S2["Bước 2 (Ngày 1-2)\nGửi cô xem demo &\nchốt danh sách đơn vị"]
    S3["Bước 3 (Ngày 3-4)\nGắn CSDL thật (PostgreSQL)\n& lưu nhật ký chỉnh sửa"]
    S4["Bước 4 (Ngày 5-6)\nDeploy online (HTTPS)\n& bàn giao tài khoản"]

    S1 --> S2 --> S3 --> S4
```

| Giai đoạn | Nội dung chính | Kết quả |
|---|---|---|
| **Bước 1 (Đã xong)** | Xây dựng 2 trang độc lập (`/` xem công khai + `/manage` quản lý), 4 góc nhìn **Tuần / Tháng / Quý / Năm**, lọc **Toàn trường / Phòng-Ban-Khoa**, Admin tạo & phân cấp nhiều tài khoản cộng tác (giới hạn chỉ ghi thêm), cảnh báo trùng lễ & chồng chéo, xuất CSV 7 cột, test tự động pass. | Chạy được ngay tại `localhost:3027`. |
| **Bước 2** | Trình diễn 2 trang cho cô Bình và Tiến góp ý, chốt danh sách đầy đủ các Phòng / Trung tâm / Khoa của UED. | Danh mục đơn vị chính thức & phản hồi giao diện. |
| **Bước 3** | Chuyển lưu trữ từ file JSON sang PostgreSQL/Prisma (hoặc MongoDB), thêm bảng `activity_logs`, import/export `.xlsx`. | Bản Production sẵn sàng vận hành thật. |
| **Bước 4** | Deploy online có HTTPS, tạo tài khoản `admin` và các tài khoản cộng tác theo danh sách cô duyệt, viết hướng dẫn 1 trang. | Đường dẫn chính thức gửi toàn trường. |

---

## 2. Gợi ý phân công nhóm 3 thành viên

- **Quân:** Backend, phân quyền Admin/Cộng tác, CSDL thật, xuất/nhập Excel & deploy.
- **Tiến:** Góp ý UX, làm việc với cô chốt danh mục Phòng/Ban/Khoa & hướng dẫn sử dụng.
- **Thành viên 3:** Kiểm thử toàn bộ các luồng (công khai, cộng tác vượt quyền, trùng lễ 27/7 & 24/11), chuẩn bị ảnh chụp/demo gửi cô.

---

## 3. Mẫu tin nhắn báo cáo gửi cô Bình (Zalo)

> Dạ thưa cô Bình, em xin gửi cô phương án và bản chạy thử **Hệ thống Lịch Kế hoạch Công tác Online 2027** bám sát file `Ke_hoach_theo_tuan_2027.xlsx` cô gửi ạ:
>
> 1. **Tách riêng 2 trang gọn, dễ dùng:**
>    - **Trang xem công khai:** mọi người vào xem **luôn, không cần đăng nhập**. Có 2 mục lớn là **Lịch chung Toàn trường** và **Lịch riêng từng Phòng / Ban / Khoa** (có ô tìm kiếm đơn vị), xem linh hoạt theo **Tuần (53 tuần) · Tháng · Quý (Q1–Q4) · Năm & 8 dịp nghỉ lễ** (đánh dấu rõ 2 ngày nghỉ mới **27/7** và **24/11**).
>    - **Cổng quản lý:** chỉ **Admin** và **tài khoản cộng tác** do Admin tạo mới đăng nhập. Admin phân cấp từng tài khoản phụ trách đúng Phòng/Ban/Khoa nào và giới hạn **chỉ ghi thêm nội dung lịch trình** (không sửa/xóa lịch người khác).
> 2. **Tiện ích hỗ trợ tránh chồng chéo & cập rập:**
>    - Tự động cảnh báo khi lịch trùng ngày nghỉ lễ, trùng đơn vị cùng thời điểm hoặc dồn nhiều sự kiện cấp Trường trong 1 tuần (xem trước ngay khi nhập).
>    - Có nút **Xuất Excel (CSV)** đúng 7 cột mẫu của cô.
>
> Hiện nhóm đã hoàn thiện bản chạy thử đầy đủ cả 2 trang để cô xem trước giao diện. Cô cho tụi em xin góp ý thêm về danh sách các Phòng/Ban/Khoa và nhu cầu quyền của tài khoản Admin để nhóm hoàn thiện bản đưa lên online ạ!
