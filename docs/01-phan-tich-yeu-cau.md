# 01. Phân tích yêu cầu — Hệ thống Kế hoạch Công tác Online UED

## 1. Bối cảnh & yêu cầu đã chốt

### 1.1. Yêu cầu từ cô Thi Thanh Bình Lê (`THỰC TẬP CÔ BÌNH`)
> *"tạo 1 bảng kế hoạch online, các phòng/trung tâm cập nhật, để cùng theo dõi... Có nhìn thấy tổng thể và chủ động triển khai, phối hợp. Nhằm tránh sự chồng chéo, cập rập"*  
> *"các bạn cho cô phương án triển khai hiệu quả"*

### 1.2. Thống nhất thiết kế từ nhóm (Quân & Nguyễn Văn Tiến)
1. **Tách rõ 2 trang / giao diện riêng biệt:**
   - **Trang Xem Công Khai (`/`):** giống trang công khai dễ truy cập, **vào là xem được luôn, không cần đăng nhập hay đăng ký**. Có chỗ chọn & tìm kiếm **lịch kế hoạch riêng của từng Phòng / Ban / Khoa** và mục **Lịch chung Toàn trường**.
   - **Cổng Quản lý & Nhập Lịch (`/manage`):** nơi đăng nhập dành riêng cho **Admin** và **Tài khoản Cộng tác** do Admin tạo.
2. **Mô hình phân cấp tài khoản gọn nhẹ:**
   - **Admin (`ADMIN`):** tạo **1 hoặc nhiều tài khoản cộng tác** và phân cấp phạm vi đơn vị (Toàn trường hoặc từng Phòng/Ban/Khoa cụ thể), kiểm soát quyền ghi mục *Trọng tâm cấp Trường*, quản lý đơn vị, và thêm/sửa/xóa toàn bộ lịch trình.
   - **Tài khoản Cộng tác (`EDITOR`):** bị **giới hạn chỉ ghi thêm nội dung lịch trình** theo **Tuần / Tháng / Quý / Năm** trong đúng phạm vi được phân cấp (không sửa/xóa lịch của người khác, không vào được khu vực quản trị).

---

## 2. Phân tích dữ liệu nền (`reference/Ke_hoach_theo_tuan_2027.xlsx`)

### 2.1. Sheet 1: `Ke hoach theo tuan`
- **Khung thời gian:** `01/01/2027 – 31/12/2027` (Tuần từ **Thứ Hai – Chủ nhật**, tuần đầu/cuối giao với `2026` / `2028`).
- **Tổng số dòng:** **53 tuần** (`Tuần 01`: `28/12/2026 – 03/01/2027` đến `Tuần 53`: `27/12/2027 – 02/01/2028`).
- **7 cột chuẩn khi xuất Excel/CSV:** `STT`, `Tuần`, `Thời gian (Thứ Hai – Chủ nhật)`, `Ngày nghỉ lễ / sự kiện cần lưu ý`, `Trọng tâm công tác cấp Trường`, `Đơn vị chủ trì / phối hợp`, `Ghi chú / kết quả`.

### 2.2. Sheet 2: `Ngay nghi le` (8 dịp nghỉ lễ, Tết năm 2027)

| STT | Dịp nghỉ / ngày lễ | Thời gian | Thứ | Quy định mới 2027 |
|---:|---|---|---|---|
| 1 | Tết Dương lịch | `01/01/2027` | Thứ Sáu | Không |
| 2 | Tết Nguyên đán | `04–10/02/2027` | Thứ Năm – Thứ Tư | Không (07 ngày liên tục) |
| 3 | Giỗ Tổ Hùng Vương | `16/04/2027` | Thứ Sáu | Không |
| 4 | Ngày Giải phóng miền Nam | `30/04/2027` | Thứ Sáu | Không |
| 5 | Ngày Quốc tế Lao động | `01/05/2027` | Thứ Bảy | Không (nghỉ bù `03/05`) |
| 6 | Ngày Thương binh - Liệt sĩ | `27/07/2027` | Thứ Ba | **Có (nghỉ mới 2027)** |
| 7 | Quốc khánh | `02–03/09/2027` | Thứ Năm – Thứ Sáu | Không |
| 8 | Ngày Văn hóa Việt Nam | `24/11/2027` | Thứ Tư | **Có (nghỉ mới 2027)** |

### 2.3. Bốn lưu ý lập kế hoạch từ file Excel
1. Tuần đầu và cuối năm có thể chứa ngày của năm `2026` hoặc `2028`.
2. Khoảng nghỉ Tết và Quốc khánh theo lịch khối cơ quan nhà nước, đơn vị sự nghiệp công lập.
3. Hai ngày nghỉ mới **27/7** và **24/11** phải được hệ thống **đánh dấu nổi bật & cảnh báo đỏ** nếu xếp trùng lịch.
4. Khi ban hành chính thức cần đối chiếu văn bản hướng dẫn của cơ quan có thẩm quyền và lịch năm học, tuyển sinh, thi kết thúc học phần.

---

## 3. Phân định phạm vi: Bản hiện tại vs Mở rộng (V2)

| Hạng mục | Đã hoàn thiện trong bản hiện tại (`prototype/`) | Mở rộng V2 (khi deploy chính thức) |
|---|---|---|
| Trang xem công khai (`/`) | Không cần login; tách rõ **Toàn trường** vs **Phòng / Ban / Khoa**; tìm nhanh đơn vị; **4 góc nhìn: Tuần / Tháng / Quý / Năm & Lễ**. | Thêm chế độ Timeline/Gantt, chia sẻ link lọc sẵn từng Phòng/Khoa. |
| Cổng Quản lý (`/manage`) | Đăng nhập tách riêng; mật khẩu băm `scrypt`; **Admin tạo & phân cấp nhiều tài khoản cộng tác** (chọn đơn vị, khóa/mở khóa, xóa); `EDITOR` chỉ ghi thêm lịch trình. | Đổi mật khẩu cá nhân, khôi phục mật khẩu qua email, JWT cookie HttpOnly + PostgreSQL/MongoDB. |
| Cảnh báo chồng chéo | 4 quy tắc tự động (`HOLIDAY_CONFLICT`, `UNIT_OVERLAP`, `SCHOOL_CONGESTION`, `SHORT_LEAD_TIME`) + xem trước khi lưu. | Tự gợi ý tuần trống phù hợp + gửi nhắc lịch email/Zalo OA. |
| Xuất dữ liệu | Xuất CSV **UTF-8 BOM** đúng 7 cột chuẩn Excel gốc. | Import ngược từ file `.xlsx`, xuất `.xlsx` có tô màu ngày lễ giống bản gốc. |
