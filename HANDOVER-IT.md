# Tài Liệu Bàn Giao Hệ Thống — Phiếu Đề Xuất Thanh Toán (`phieu-thanh-toan`)

Tài liệu tóm tắt cấu trúc, cấu hình, phân quyền và dữ liệu để đội IT triển khai lên **Firebase (Firebase Hosting / Cloud Firestore / Cloud Functions hoặc backend Node.js)**.

---

## 1. Cấu trúc thư mục bàn giao

```text
phieu-thanh-toan/
├── frontend/                     # Giao diện tĩnh (HTML/JS thuần — đẩy trực tiếp lên Firebase Hosting)
│   ├── index.html                # Ứng dụng chính (lập phiếu, duyệt 6 bước, phân trang, đợt trình TT, chuông thông báo)
│   ├── advance-settlement.js     # Biểu mẫu & in "Giấy đề nghị thanh toán tạm ứng" (TTTU)
│   └── logo.jpg                  # Logo công ty dùng khi in phiếu
├── backend-phieu/                # Backend Node.js + Express + Mongoose
│   ├── server.js                 # Toàn bộ REST API, auth HMAC token, phân quyền, đồng bộ Google Drive
│   ├── export-mongo.js           # Script xuất toàn bộ dữ liệu MongoDB ra thư mục export-data/
│   ├── package.json              # Danh sách thư viện backend (chạy `npm install` khi cài đặt)
│   └── package-lock.json
├── export-data/                  # Dữ liệu xuất nguyên trạng từ MongoDB (JSON, giữ nguyên _id)
│   ├── manifest.json             # Tổng hợp số bản ghi và thời điểm xuất
│   ├── users.json                # Tài khoản & phân quyền (NHẠY CẢM — không commit lên Git)
│   ├── requests.json             # Phiếu đề xuất thanh toán & TTTU (đủ lịch sử sửa, duyệt, lập lệnh, thanh toán)
│   ├── payment-batches.json      # Các đợt trình thanh toán & mốc duyệt KTT/GĐ
│   ├── notifications.json        # Thông báo chuông trong hệ thống
│   └── departments.json          # Danh mục phòng ban chuẩn
└── HANDOVER-IT.md                # Tài liệu hướng dẫn này
```

> **Lưu ý triển khai Frontend trên Firebase Hosting:** đặt `"public": "frontend"` trong `firebase.json`. Trong `frontend/index.html` (biến `API_BASE_URL`), trỏ sang URL backend mới nếu thay đổi tên miền API.

---

## 2. Biến môi trường cần cấu hình (Backend)

> **Cảnh báo bảo mật:** File `.env` đã bị loại khỏi gói bàn giao. IT cần tự tạo biến môi trường trên môi trường chạy thật (Render / Cloud Run / Firebase Functions Secrets) với các khóa sau:

| Tên biến | Bắt buộc | Mô tả | Ví dụ định dạng |
|---|---|---|---|
| `MONGO_URI` | Có (nếu còn dùng MongoDB) | Chuỗi kết nối MongoDB Atlas | `mongodb+srv://<user>:<pass>@<cluster>/<db>` |
| `AUTH_SECRET` | **Có** | Khóa bí mật ký HMAC token đăng nhập (nên dài >= 32 ký tự ngẫu nhiên, giữ cố định để không mất phiên khi restart) | `<chuoi-hex-64-ky-tu>` |
| `GOOGLE_APPS_SCRIPT_URL` | Có (nếu giữ lưu file trên Drive) | URL Web App Google Apps Script nhận đồng bộ file chứng từ & sao lưu JSON | `https://script.google.com/macros/s/<id>/exec` |
| `ALLOWED_ORIGINS` | Khuyến nghị | Danh sách tên miền frontend được phép gọi API (phân tách bằng dấu phẩy) | `https://<project>.web.app,https://<project>.firebaseapp.com` |
| `NODE_ENV` | Khuyến nghị | Đặt `production` trên server thật (bật cờ `Secure` cho cookie và chặn `Origin: null`) | `production` |
| `PORT` | Tùy chọn | Cổng lắng nghe HTTP (mặc định `5000`) | `5000` |
| `DEFAULT_ADMIN_PASSWORD` | Tùy chọn | Chỉ dùng nếu muốn tự khởi tạo tài khoản `admin` khi DB trống | `<mat-khau-manh>` |
| `ALLOW_LEGACY_ACTOR` | Không | **Không bật** (mặc định `false`) để bắt buộc xác thực token trên mọi API | `false` |

---

## 3. Phân quyền theo Role & Luồng nghiệp vụ

### Danh sách Role (`users.role`)
| Role | Phạm vi xem phiếu | Quyền thao tác chính |
|---|---|---|
| `nhanvien` | Chỉ phiếu do mình lập | Lập phiếu mới; Sửa (bắt buộc lý do, reset về bước 1) khi phiếu đang Chờ duyệt/Từ chối và chưa chi/chưa vào đợt; Xóa mềm khi chưa ai duyệt và chưa chi/chưa vào đợt. |
| `tbp` | Toàn bộ phiếu trong phòng ban của mình | Duyệt bước 1 (Trưởng BP); Thu hồi bước duyệt của chính mình khi cấp sau chưa duyệt; Sửa/Xóa phiếu **do chính mình lập** theo đúng điều kiện như người lập. |
| `kt_thanhtoan` | Toàn công ty | Duyệt bước 2 (KT Thanh toán); Thu hồi bước duyệt của mình; **QUYỀN ĐỘC QUYỀN:** đánh dấu/bỏ đánh dấu **"🏦 Đã lập lệnh thanh toán"** (`isPaymentOrderCreated`), đánh dấu **"Đã thanh toán tiền"** (`isPaid`, `paidDate`) kể cả khi phiếu đang Chờ duyệt, **đánh dấu thanh toán / lập lệnh hàng loạt** (`POST /api/tickets/bulk-payment`), cập nhật **Xử lý sau duyệt** phiếu TTTU (`PUT /api/requests/:id/post-settlement`); tạo/sửa/xác nhận chi **Đợt trình thanh toán**. |
| `ktt` | Toàn công ty | Duyệt bước 3 (Kế toán trưởng); Thu hồi bước duyệt của mình; Xem, tạo, sửa, xác nhận chi và bấm **KTT duyệt đợt** trên Đợt trình thanh toán. |
| `pgd_sx` | Chỉ phiếu thuộc `Phòng Kỹ Thuật` | Duyệt bước 4A (PGĐ SX); Thu hồi bước duyệt của mình. |
| `giam_doc` | Toàn công ty | Duyệt bước cuối (Giám đốc → `5. Đã hoàn tất`); Thu hồi bước duyệt của mình; Xem, tạo, sửa và bấm **GĐ duyệt chi** trên Đợt trình thanh toán. |
| `admin` | Toàn công ty | Quản trị tài khoản (`/api/users`), sao lưu/khôi phục JSON, Thùng rác & xóa hẳn (`?hard=true`); Sửa/Xóa mềm phiếu (vẫn chặn xóa khi phiếu đã chi tiền hoặc đang trong đợt trình). **Không** có nút Thu hồi phê duyệt và **không** được gọi các API độc quyền của `kt_thanhtoan` (lập lệnh, đánh dấu thanh toán đơn/hàng loạt). |

### Luồng 6 bước phê duyệt
1. `Lập Phiếu` → `1. Chờ Trưởng Bộ phận duyệt`
2. `Trưởng BP` (hoặc `managerId` trực tiếp của người lập) → `2. Chờ KT Thanh toán`
3. `KT Thanh Toán` → `3. Chờ Kế toán trưởng`
4. `KT Trưởng` → `4. Chờ Phó GĐ` (chỉ áp dụng `Phòng Kỹ Thuật`) hoặc `4. Chờ Giám đốc` (các phòng khác)
5. `PGĐ SX` (nếu có) → `4. Chờ Giám đốc`
6. `Giám Đốc` → `5. Đã hoàn tất`

> **Lưu ý quan trọng:** Các thao tác `Đã lập lệnh`, `Đã thanh toán` (đơn lẻ & hàng loạt), `Đợt trình thanh toán` và `Xử lý sau duyệt` **tuyệt đối không ghi đè `status` hay các mốc duyệt (`*ApprovedAt`)**, để các cấp còn lại vẫn tiếp tục duyệt bình thường cho các phiếu chi gấp.

---

## 4. Lưu ý dữ liệu & chuyển đổi sang Cloud Firestore

- **Bảo toàn ID & trường dữ liệu:** Mỗi file trong `export-data/` giữ nguyên `_id` dạng chuỗi; khi import sang Cloud Firestore, nên dùng chính `_id` làm Document ID để không đứt liên kết giữa `requests`, `payment-batches` (`items[].requestId`) và `notifications` (`requestId`).
- **Các trường quan trọng trên mỗi phiếu (`requests.json`):**
  - Trạng thái & mốc duyệt: `status`, `submittedAt`, `tbpApprovedAt`, `ktApprovedAt`, `kttApprovedAt`, `pgdApprovedAt`, `gdApprovedAt`, `approvalTrail`, `revision`.
  - Lịch sử sửa: `editHistory` (mảng chứa `editedAt`, `editedBy`, `actorId`, `actorUsername`, `roleAtTime`, `reason`, `previousStatus`, `before`).
  - Tiêu đề chung phiếu TTTU: `generalTitle` (phiếu cũ có thể rỗng → UI tự fallback về `title`).
  - Thanh toán & chống chi trùng: `isPaid`, `paidStatus`, `paidDate`, `paidAmount`, `paymentBatchId`, `isPaymentOrderCreated`, `paymentOrderDate`, `paymentOrderNote`, `paymentOrderBy`.
  - Xử lý sau duyệt TTTU: `postSettlementType`, `postSettlementDate`, `postSettlementNote`, `postSettlementUpdatedBy`.
- **Mật khẩu trong `users.json`:** Hỗ trợ đồng thời mật khẩu băm `scrypt$<salt>$<hash>` và mật khẩu cũ (plaintext sẽ tự động nâng cấp sang `scrypt` ở lần đăng nhập kế tiếp). **Không** đưa `export-data/users.json` lên kho mã nguồn công khai.

---

## 5. Lưu ý về File đính kèm

- **Lưu trữ chính trên Google Drive:** Khi người dùng tạo/sửa phiếu có đính kèm ảnh/PDF, backend đẩy file lên Google Drive qua `GOOGLE_APPS_SCRIPT_URL` theo cấu trúc thư mục `Năm / Tháng / Bộ phận / Mã phiếu`, sau đó ghi lại `fileId` và `viewUrl` vào mảng `details[].attachments` (hoặc `attachments`) trong DB; dữ liệu base64 bị lọc bỏ trước khi lưu DB để nhẹ dữ liệu.
- **Hiển thị trên Frontend:**
  - Ảnh Google Drive: ưu tiên `https://drive.google.com/uc?export=view&id={fileId}`, tự fallback sang `thumbnail` rồi `iframe /file/d/{fileId}/preview`.
  - Tải về máy: dùng `https://drive.google.com/uc?export=download&id={fileId}` (mở tab mới `rel="noopener noreferrer"`).
- **API `/api/upload` cục bộ:** Chỉ nhận các định dạng chứng từ (`.jpg/.jpeg/.png/.gif/.webp/.bmp/.pdf/.doc/.docx/.xls/.xlsx/.csv/.txt`), tối đa `20MB/file`. Nếu IT chuyển toàn bộ sang Firebase, có thể giữ nguyên các link Google Drive cũ (không cần di chuyển file cũ) và cấu hình upload file mới vào **Firebase Storage**.
