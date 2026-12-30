require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const app = express();
const DEFAULT_ALLOWED_ORIGINS = [
  'https://phieu-thanh-toan.vercel.app',
  'https://nguyenthilethuan1-stack.github.io',
  'http://localhost:5500',
  'http://127.0.0.1:5500',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5000',
  'http://127.0.0.1:5000'
];
const envOriginsRaw = process.env.ALLOWED_ORIGINS || process.env.CORS_ORIGINS || '';
const ALLOWED_ORIGINS = new Set([
  ...DEFAULT_ALLOWED_ORIGINS,
  ...String(envOriginsRaw).split(',').map((s) => s.trim()).filter(Boolean)
]);
const IS_PROD = process.env.NODE_ENV === 'production';
const VERCEL_PREVIEW_RE = /^https:\/\/phieu-thanh-toan(-[a-z0-9-]+)?\.vercel\.app$/i;
app.use(cors({
  origin(origin, callback) {
    if (!origin || ALLOWED_ORIGINS.has(origin) || VERCEL_PREVIEW_RE.test(origin) || (!IS_PROD && origin === 'null')) {
      return callback(null, true);
    }
    return callback(new Error('Origin không được phép truy cập API!'));
  },
  credentials: true,
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  next();
});
app.use(express.json({ limit: '200mb' }));
app.use(express.urlencoded({ limit: '200mb', extended: true }));
const APPS_SCRIPT_URL = String(process.env.GOOGLE_APPS_SCRIPT_URL || '').trim();
if (!APPS_SCRIPT_URL) {
  console.warn('⚠️ Chưa cấu hình GOOGLE_APPS_SCRIPT_URL: tính năng đồng bộ file và sao lưu Google Drive sẽ bị bỏ qua.');
}

function getVietnamYearMonth(dateInput) {
  const parsed = dateInput ? new Date(dateInput) : new Date();
  const safeDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;

  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit'
  });

  const parts = formatter.formatToParts(safeDate);
  const nowParts = formatter.formatToParts(new Date());

  const year =
    parts.find((p) => p.type === 'year')?.value ||
    nowParts.find((p) => p.type === 'year')?.value;
  const month =
    parts.find((p) => p.type === 'month')?.value ||
    nowParts.find((p) => p.type === 'month')?.value;

  return { year, month };
}
const BACKUP_DRIVE_FOLDER = process.env.BACKUP_DRIVE_FOLDER || 'Sao_luu_he_thong';
const AUTO_BACKUP_COOLDOWN_MS = 15 * 60 * 1000; // Giãn cách 15 phút
let lastAutoBackupAt = 0;
let isBackupRunning = false;

function getVietnamDateAndTime(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(date);

  const getVal = (type, fallback = '00') =>
    parts.find((p) => p.type === type)?.value || fallback;

  const y = getVal('year', '0000');
  const m = getVal('month', '01');
  const d = getVal('day', '01');
  const hh = getVal('hour', '00');
  const mm = getVal('minute', '00');

  return {
    dateStr: `${y}-${m}-${d}`,
    dateTimeStr: `${y}-${m}-${d}_${hh}-${mm}`
  };
}

function buildBackupFileName(reason = 'auto', date = new Date()) {
  const { dateStr, dateTimeStr } = getVietnamDateAndTime(date);
  if (reason === 'manual') {
    return `backup-phieu-manual-${dateTimeStr}.json`;
  }
  return `backup-phieu-auto-${dateStr}.json`;
}

async function pushBackupSnapshotToDrive(reason = 'auto', { force = false } = {}) {
  if (!APPS_SCRIPT_URL) {
    return { ok: false, skipped: true, error: 'Chưa cấu hình GOOGLE_APPS_SCRIPT_URL' };
  }

  const isManual = reason === 'manual' || force === true;
  const now = Date.now();

  if (!isManual && now - lastAutoBackupAt < AUTO_BACKUP_COOLDOWN_MS) {
    const remainingSec = Math.ceil((AUTO_BACKUP_COOLDOWN_MS - (now - lastAutoBackupAt)) / 1000);
    return { ok: true, skipped: true, reason: `cooldown_${remainingSec}s` };
  }

  if (isBackupRunning) {
    return { ok: true, skipped: true, reason: 'already_running' };
  }

  isBackupRunning = true;
  try {
    const allRequests = await PaymentRequest.find({}).lean();
    const fileName = buildBackupFileName(isManual ? 'manual' : 'auto', new Date());

    const backupObj = {
      schemaVersion: 1,
      backupType: isManual ? 'manual' : 'auto',
      createdAt: new Date().toISOString(),
      reason,
      total: allRequests.length,
      requests: allRequests
    };

    const base64Data = Buffer.from(JSON.stringify(backupObj, null, 2), 'utf8').toString('base64');

    const payload = {
      fileName,
      mimeType: 'application/json',
      base64Data,
      year: 'Backup',
      month: BACKUP_DRIVE_FOLDER,
      department: BACKUP_DRIVE_FOLDER,
      requestCode: BACKUP_DRIVE_FOLDER,
      requestFolderName: BACKUP_DRIVE_FOLDER,
      yearFolderName: 'Backup',
      monthFolderName: BACKUP_DRIVE_FOLDER,
      deptFolderName: BACKUP_DRIVE_FOLDER,
      isBackup: true,
      backupType: isManual ? 'manual' : 'auto',
      overwriteSameName: !isManual
    };

    const res = await fetch(APPS_SCRIPT_URL, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });

    const text = await res.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch (_) {
      parsed = { raw: text };
    }

    if (!res.ok || parsed?.success === false) {
      console.error('[BackupDrive] Lỗi đẩy file sao lưu:', {
        status: res.status,
        fileName,
        preview: text.slice(0, 300)
      });
      return { ok: false, error: parsed?.error || `HTTP ${res.status}`, fileName };
    }

    if (!isManual) {
      lastAutoBackupAt = Date.now();
    }

    console.log('[BackupDrive] Đã sao lưu lên Drive:', fileName, '-> thư mục:', BACKUP_DRIVE_FOLDER);
    return { ok: true, fileName, total: allRequests.length, data: parsed };
  } catch (err) {
    console.error('[BackupDrive] Ngoại lệ khi sao lưu:', err?.message || err);
    return { ok: false, error: err?.message || 'Lỗi không xác định' };
  } finally {
    isBackupRunning = false;
  }
}

function scheduleAutoBackupOnChange(reason = 'change') {
  setImmediate(() => {
    pushBackupSnapshotToDrive(reason, { force: false }).catch((err) => {
      console.error('[BackupDrive] Lỗi gọi ngầm:', err?.message || err);
    });
  });
}

function extractBase64Payload(rawData) {
  if (!rawData || typeof rawData !== 'string') return '';
  const commaIdx = rawData.indexOf(',');
  return commaIdx >= 0 ? rawData.slice(commaIdx + 1).trim() : rawData.trim();
}

async function syncDriveAttachmentsInBackground(requestDoc, driveAttachments = []) {
  if (!APPS_SCRIPT_URL || !Array.isArray(driveAttachments) || driveAttachments.length === 0) {
    return;
  }

  const refDate =
    requestDoc?.details?.[0]?.docDate ||
    requestDoc?.createdAt ||
    requestDoc?.updatedAt ||
    new Date();
  const { year, month } = getVietnamYearMonth(refDate);
  const department =
    requestDoc?.department ||
    requestDoc?.dept ||
    requestDoc?.departmentName ||
    requestDoc?.boPhan ||
    'Chua_phan_loai';

  for (const item of driveAttachments) {
    try {
      const base64Data = extractBase64Payload(
        item?.dataUrl || item?.data || item?.base64 || ''
      );
      if (!base64Data) continue;

      const fileName =
        item?.originalName ||
        item?.fileName ||
        item?.name ||
        `chung-tu-${Date.now()}`;
      const mimeType =
        item?.mimeType ||
        item?.type ||
        'application/octet-stream';
      const cleanCode = String(requestDoc?.requestCode || '')
        .replace(/[\\/:*?"<>|]/g, '-')
        .trim();
      const requestFolderName = cleanCode || 'Chua_co_so_phieu';

      const payload = {
        fileName,
        mimeType,
        base64Data,
        year,
        month,
        department,
        requestCode: requestDoc?.requestCode || '',
        requestFolderName,
        yearFolderName: year,
        monthFolderName: month,
        deptFolderName: department,
        requestId: String(requestDoc?._id || requestDoc?.id || '')
      };

      const res = await fetch(APPS_SCRIPT_URL, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload)
      });

      const text = await res.text();
      let result = null;
      try {
        result = JSON.parse(text);
      } catch (_) {
        result = { raw: text };
      }

      if (!res.ok || result?.success === false || result?.raw) {
        console.error('[DriveSync] Phản hồi lỗi hoặc không phải JSON từ Apps Script:', {
          status: res.status,
          fileName,
          preview: text.slice(0, 300)
        });
        continue;
      }

      console.log(
        '[DriveSync] Đã đẩy file:',
        result?.fileName || fileName,
        '->',
        result?.folderPath || `${year}/${month}/${department}`
      );

      const drivePayload = result?.data || result?.file || result || {};
      const fileId =
        drivePayload.fileId ||
        drivePayload.id ||
        result?.fileId ||
        '';
      const viewUrl =
        drivePayload.viewUrl ||
        drivePayload.url ||
        drivePayload.webViewLink ||
        drivePayload.driveUrl ||
        result?.viewUrl ||
        (fileId ? `https://drive.google.com/file/d/${fileId}/view` : '');

      console.log('[DriveSync] Thông tin file nhận được:', { fileId, viewUrl });

      const reqId = requestDoc?._id || requestDoc?.id;
      const rawTarget = String(result?.fileName || fileName || '').trim();
      const rawOriginal = String(item?.originalName || item?.fileName || item?.name || '').trim();
      const normTarget = rawTarget.toLowerCase();
      const normOriginal = rawOriginal.toLowerCase();
      const targetRowIndex =
        Number.isInteger(Number(item?.rowIndex)) && Number(item?.rowIndex) >= 0
          ? Number(item.rowIndex)
          : -1;

      if (reqId && (fileId || viewUrl)) {
        const doc = await PaymentRequest.findById(reqId);
        if (!doc) {
          console.warn('[DriveSync] Không tìm thấy phiếu trong MongoDB để cập nhật:', reqId);
          continue;
        }

        let changed = false;
        const applyToList = (arr) => {
          if (!Array.isArray(arr) || arr.length === 0) return false;
          let matchedInList = false;

          for (const att of arr) {
            if (!att) continue;
            const attName = String(att.name || att.fileName || att.originalName || '').trim().toLowerCase();
            if (!attName) continue;

            const isExactMatch =
              (normTarget && attName === normTarget) ||
              (normOriginal && attName === normOriginal);

            const isPartialMatch =
              !isExactMatch &&
              ((normTarget && (attName.includes(normTarget) || normTarget.includes(attName))) ||
                (normOriginal && (attName.includes(normOriginal) || normOriginal.includes(attName))));

            if (isExactMatch || isPartialMatch) {
              if (fileId) {
                att.fileId = fileId;
                changed = true;
              }
              if (viewUrl) {
                att.viewUrl = viewUrl;
                changed = true;
              }
              matchedInList = true;
            }
          }

          return matchedInList;
        };

        if (Array.isArray(doc.details)) {
          if (targetRowIndex >= 0 && targetRowIndex < doc.details.length) {
            const hitTargetRow = applyToList(doc.details[targetRowIndex]?.attachments);
            if (!hitTargetRow) {
              for (const detail of doc.details) {
                applyToList(detail?.attachments);
              }
            }
          } else {
            for (const detail of doc.details) {
              applyToList(detail?.attachments);
            }
          }
        }

        applyToList(doc.attachments);

        if (changed) {
          doc.markModified('attachments');
          doc.markModified('details');
          await doc.save();
          if (typeof scheduleAutoBackupOnChange === 'function') {
            scheduleAutoBackupOnChange('drive-sync');
          }
          console.log('[DriveSync] Đã lưu fileId/viewUrl vào MongoDB:', { reqId: String(reqId), fileId });
        } else {
          console.warn('[DriveSync] Không khớp attachment nào để cập nhật:', {
            reqId: String(reqId),
            targetName: rawTarget || rawOriginal
          });
        }
      }
    } catch (err) {
      console.error('[DriveSync] Ngoại lệ khi đồng bộ file:', err?.message || err);
    }
  }
}

// --- CẤU HÌNH THƯ MỤC UPLOAD VẬT LÝ ---
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, 'uploads/');
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const originalName = Buffer.from(file.originalname, 'latin1').toString('utf8');
    cb(null, uniqueSuffix + '-' + originalName);
  }
});
const ALLOWED_UPLOAD_EXTS = new Set([
  '.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.csv', '.txt'
]);
const upload = multer({
  storage: storage,
  limits: { fileSize: 20 * 1024 * 1024, files: 20 },
  fileFilter: function (req, file, cb) {
    const ext = path.extname(String(file.originalname || '')).toLowerCase();
    if (!ALLOWED_UPLOAD_EXTS.has(ext)) {
      return cb(new Error(`Định dạng file "${ext || 'không xác định'}" không được phép tải lên! Chỉ hỗ trợ ảnh, PDF, Word, Excel, CSV, TXT.`));
    }
    cb(null, true);
  }
});

// Cho phép truy cập công khai thư mục uploads qua đường dẫn tĩnh HTTP (không cho chạy HTML/script)
app.use('/uploads', express.static(path.join(__dirname, 'uploads'), {
  setHeaders(res, filePath) {
    const ext = path.extname(filePath).toLowerCase();
    if (!['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.pdf'].includes(ext)) {
      res.setHeader('Content-Disposition', 'attachment');
    }
  }
}));

// Chuỗi kết nối MongoDB Atlas
const MONGO_URI = process.env.MONGO_URI;

mongoose.connect(MONGO_URI)
  .then(() => {
    console.log('✅ Đã kết nối MongoDB Atlas thành công!');
    fixOldRequests();
  })
  .catch(err => console.error('❌ Lỗi kết nối MongoDB Atlas:', err));

function departmentPrefix(department) {
  const deptLower = (department || '').toLowerCase();
  if (deptLower.includes('hành chính') || deptLower.includes('hc')) return 'HC';
  if (deptLower.includes('kỹ thuật') || deptLower.includes('kt')) return 'KT';
  if (deptLower.includes('kế toán') || deptLower.includes('tckt')) return 'TCKT';
  if (deptLower.includes('kinh doanh') || deptLower.includes('kd')) return 'KD';
  if (deptLower.includes('ban giám đốc') || deptLower.includes('bgđ') || deptLower.includes('bgd')) return 'BGD';
  return 'PT';
}

function yearMonthInVietnam(date = new Date()) {
  const parsed = date ? new Date(date) : new Date();
  const safeDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;

  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit'
  });

  const parts = formatter.formatToParts(safeDate);
  const nowParts = formatter.formatToParts(new Date());

  const year =
    parts.find((part) => part.type === 'year')?.value ||
    nowParts.find((part) => part.type === 'year')?.value;
  const month =
    parts.find((part) => part.type === 'month')?.value ||
    nowParts.find((part) => part.type === 'month')?.value;

  return `${year}${month}`;
}

function isGeneratedRequestCode(code) {
  return /^[A-Z]+-\d{6}-\d{2,}$/.test(String(code || '').trim());
}

async function allocateNextRequestCode(department, date = new Date()) {
  const prefix = departmentPrefix(department);
  const dateCode = yearMonthInVietnam(date);
  const pattern = new RegExp(`^${prefix}-${dateCode}-(\\d+)$`);
  const existing = await PaymentRequest.find({ requestCode: pattern }).select('requestCode');
  let max = 0;
  existing.forEach(item => {
    const match = String(item.requestCode).match(pattern);
    if (match) max = Math.max(max, parseInt(match[1], 10) || 0);
  });
  return `${prefix}-${dateCode}-${String(max + 1).padStart(2, '0')}`;
}

async function resolveRequestCode(department, preferredCode) {
  const preferred = String(preferredCode || '').trim();
  if (isGeneratedRequestCode(preferred)) {
    const taken = await PaymentRequest.findOne({ requestCode: preferred }).select('_id');
    if (!taken) return preferred;
  }
  return allocateNextRequestCode(department);
}

async function fixOldRequests() {
  try {
    const requests = await PaymentRequest.find({
      $or: [
        { requestCode: { $exists: false } },
        { requestCode: null },
        { requestCode: '' }
      ]
    }).sort({ submittedAt: 1, createdAt: 1, _id: 1 });

    for (const req of requests) {
      const dateObj = req.submittedAt || req.createdAt || new Date();
      req.requestCode = await allocateNextRequestCode(req.department, dateObj);
      await req.save();
    }
  } catch (e) {
    console.log('Fix old requests error:', e);
  }
}

const STANDARD_DEPARTMENTS = [
  'Phòng Kỹ Thuật',
  'Phòng Kế Toán',
  'Phòng Hành Chính - Nhân Sự',
  'Phòng Kinh Doanh',
  'Ban Giám Đốc',
];

// --- SCHEMAS ---
const userSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  fullName: { type: String, required: true },
  department: { type: String, default: 'Chung' },
  role: {
    type: String,
    required: true,
    enum: ['nhanvien', 'tbp', 'kt_thanhtoan', 'ktt', 'pgd_sx', 'giam_doc', 'admin']
  },
  managerId: { type: String, default: '' },
  zaloPhone: { type: String, default: '' }
});
const User = mongoose.model('User', userSchema);

const paymentDetailSchema = new mongoose.Schema({
  docNo: { type: String, default: '' },
  docDate: { type: String, default: '' },
  desc: { type: String, default: '' },
  amount: { type: Number, default: 0 },
  note: { type: String, default: '' },
  attachments: [{
    name: { type: String, default: '' },
    data: { type: String, default: '' },
    fileId: { type: String, default: '' },
    viewUrl: { type: String, default: '' }
  }]
}, { _id: false });

const attachmentSchema = new mongoose.Schema({
  name: { type: String, default: '' },
  data: { type: String, default: '' },
  fileId: { type: String, default: '' },
  viewUrl: { type: String, default: '' }
}, { _id: false });

const paymentRequestSchema = new mongoose.Schema({
  requestCode: { type: String, default: '' },
  title: { type: String, required: true },
  generalTitle: { type: String, default: '' },
  amount: { type: Number, required: true },
  costType: { type: String, required: true },
  department: { type: String, required: true },
  supplierName: { type: String, required: true },
  bankAccount: { type: String, required: true },
  description: { type: String },
  details: [paymentDetailSchema],
  attachments: [attachmentSchema],
  status: { type: String, default: '1. Chờ Trưởng Bộ phận duyệt' },
  isPaid: { type: Boolean, default: false },
  paidStatus: { type: String, default: 'Chờ thanh toán' },
  paidDate: { type: String, default: '' },
  comment: { type: String, default: '' },
  rejectReason: { type: String, default: '' },
  createdBy: { type: String, required: true },
  submittedAt: { type: Date, default: Date.now },
  tbpApprovedAt: { type: Date, default: null },
  ktApprovedAt: { type: Date, default: null },
  kttApprovedAt: { type: Date, default: null },
  pgdApprovedAt: { type: Date, default: null },
  gdApprovedAt: { type: Date, default: null },
  isDeleted: { type: Boolean, default: false },
  deletedAt: { type: Date, default: null },
  deletedBy: { type: String, default: null },
  paidAmount: { type: Number, default: 0 },
  paymentBatchId: { type: String, default: '' },
  editHistory: { type: [mongoose.Schema.Types.Mixed], default: [] },
  approvalTrail: { type: [mongoose.Schema.Types.Mixed], default: [] },
  revision: { type: Number, default: 0 },
  postSettlementType: { type: String, default: '' },
  postSettlementDate: { type: String, default: '' },
  postSettlementNote: { type: String, default: '' },
  postSettlementUpdatedBy: { type: String, default: '' },
  isPaymentOrderCreated: { type: Boolean, default: false },
  paymentOrderDate: { type: String, default: '' },
  paymentOrderNote: { type: String, default: '' },
  paymentOrderBy: { type: String, default: '' }
});
const PaymentRequest = mongoose.model('PaymentRequest', paymentRequestSchema);
function normalizeVnPhone(phone = '') {
  const digits = String(phone).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('84')) return digits;
  if (digits.startsWith('0')) return '84' + digits.slice(1);
  return '84' + digits;
}
function sanitizeAttachmentsForMongo(attachments) {
  if (!Array.isArray(attachments)) return [];
  return attachments.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const { data, dataUrl, base64, base64Data, ...lightMeta } = item;
    return lightMeta;
  });
}
function stripBase64FromDetailsForMongo(details) {
  if (!Array.isArray(details)) return [];
  return details.map((row) => {
    if (!row || typeof row !== 'object') return row;
    return {
      ...row,
      attachments: sanitizeAttachmentsForMongo(row.attachments),
    };
  });
}

// Giữ lại fileId/viewUrl đã đồng bộ trong MongoDB khi client gửi bản cũ chưa kịp refresh
function buildExistingDriveMetaMap(existingDoc) {
  const map = new Map();
  const collect = (list) => {
    if (!Array.isArray(list)) return;
    for (const att of list) {
      if (!att || typeof att !== 'object') continue;
      const key = String(att.name || att.fileName || att.originalName || '').trim().toLowerCase();
      if (!key) continue;
      const fileId = String(att.fileId || '').trim();
      const viewUrl = String(att.viewUrl || '').trim();
      if (fileId || viewUrl) {
        map.set(key, { fileId, viewUrl });
      }
    }
  };
  if (Array.isArray(existingDoc?.editHistory)) {
    for (const h of existingDoc.editHistory) {
      collect(h?.before?.attachments);
      if (Array.isArray(h?.before?.details)) {
        for (const d of h.before.details) collect(d?.attachments);
      }
    }
  }
  collect(existingDoc?.attachments);
  if (Array.isArray(existingDoc?.details)) {
    for (const d of existingDoc.details) collect(d?.attachments);
  }
  return map;
}

function mergePreservedDriveMeta(attList, rawAttList, metaMap) {
  if (!Array.isArray(attList)) return [];
  return attList.map((att, idx) => {
    if (!att || typeof att !== 'object') return att;
    const raw = Array.isArray(rawAttList) ? rawAttList[idx] : null;
    const hasNewUpload = Boolean(raw && (raw.dataUrl || raw.data || raw.base64));
    if (hasNewUpload || att.fileId || att.viewUrl) return att;
    const key = String(att.name || att.fileName || att.originalName || '').trim().toLowerCase();
    const prev = key ? metaMap.get(key) : null;
    if (!prev) return att;
    return {
      ...att,
      fileId: prev.fileId || '',
      viewUrl: prev.viewUrl || ''
    };
  });
}
// --- THÔNG BÁO ---
const notificationSchema = new mongoose.Schema({
  recipientUsername: { type: String, default: '' }, // rỗng => gửi theo role (phiếu cũ chưa có approvalTrail)
  recipientRole: { type: String, default: '' },
  recipientDepartment: { type: String, default: '' },
  type: { type: String, default: 'request_edited' },
  requestId: { type: String, default: '' },
  requestCode: { type: String, default: '' },
  message: { type: String, default: '' },
  byName: { type: String, default: '' },
  reason: { type: String, default: '' },
  readBy: { type: [String], default: [] },
  createdAt: { type: Date, default: Date.now }
});
const Notification = mongoose.model('Notification', notificationSchema);

const LEVEL_ROLE = { tbp: 'tbp', kt: 'kt_thanhtoan', ktt: 'ktt', pgd: 'pgd_sx', gd: 'giam_doc' };
const LEVEL_LABEL = { tbp: 'Trưởng BP', kt: 'KT Thanh toán', ktt: 'KT Trưởng', pgd: 'PGĐ SX', gd: 'Giám đốc' };
const LEVEL_FIELD = { tbp: 'tbpApprovedAt', kt: 'ktApprovedAt', ktt: 'kttApprovedAt', pgd: 'pgdApprovedAt', gd: 'gdApprovedAt' };

// Các cấp đã duyệt sẽ bị reset khi phiếu được sửa (trừ chính người đang sửa)
function collectApproversToReset(doc, editor) {
  const trail = Array.isArray(doc.approvalTrail) ? doc.approvalTrail : [];
  const editorName = normKey(editor && editor.username);
  const out = [];
  for (const level of Object.keys(LEVEL_FIELD)) {
    if (!doc[LEVEL_FIELD[level]]) continue;
    const last = [...trail].reverse().find((t) => t && t.level === level && t.action === 'approve');
    const username = normKey(last && last.actorUsername);
    if (username && username === editorName) continue;
    out.push({ level, username });
  }
  return out;
}

async function notifyApproversRequestEdited(doc, approvers, editor, reason) {
  if (!approvers.length) return;
  const byName = (editor && (editor.fullName || editor.username)) || '';
  const docs = approvers.map((a) => ({
    recipientUsername: a.username,
    recipientRole: a.username ? '' : LEVEL_ROLE[a.level],
    recipientDepartment: !a.username && a.level === 'tbp' ? String(doc.department || '').toLowerCase() : '',
    type: 'request_edited',
    requestId: String(doc._id),
    requestCode: doc.requestCode || '',
    message: `Phiếu ${doc.requestCode || ''} bạn (${LEVEL_LABEL[a.level]}) đã duyệt vừa được ${byName} sửa; tiến trình duyệt đã quay về bước đầu.`,
    byName,
    reason
  }));
  await Notification.insertMany(docs);
}

function notificationFilterForUser(user) {
  const username = normKey(user.username);
  return {
    $or: [
      { recipientUsername: username },
      { recipientUsername: '', recipientRole: normKey(user.role) }
    ]
  };
}

function notificationVisibleToUser(n, user) {
  if (n.recipientUsername) return true;
  if (!n.recipientDepartment) return true;
  return String(user.department || '').trim().toLowerCase() === n.recipientDepartment;
}

app.get('/api/notifications', requireAuth, async (req, res) => {
  try {
    const list = await Notification.find(notificationFilterForUser(req.user)).sort({ createdAt: -1 }).limit(100).lean();
    const me = normKey(req.user.username);
    const items = list
      .filter((n) => notificationVisibleToUser(n, req.user))
      .slice(0, 50)
      .map((n) => ({ ...n, unread: !(n.readBy || []).includes(me) }));
    res.json({ unread: items.filter((n) => n.unread).length, items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/notifications/read', requireAuth, async (req, res) => {
  try {
    const filter = notificationFilterForUser(req.user);
    const id = req.body && req.body.id;
    const query = id && mongoose.Types.ObjectId.isValid(String(id)) ? { $and: [filter, { _id: id }] } : filter;
    await Notification.updateMany(query, { $addToSet: { readBy: normKey(req.user.username) } });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- QUYỀN SỬA / XÓA PHIẾU ---
function normKey(v) {
  return String(v || '').trim().toLowerCase();
}

// --- XÁC THỰC (token ký HMAC, gửi qua Bearer hoặc cookie HttpOnly) ---
const AUTH_SECRET = process.env.AUTH_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.AUTH_SECRET) {
  console.warn('⚠️ Chưa cấu hình AUTH_SECRET: token sẽ mất hiệu lực mỗi lần restart server.');
}
const AUTH_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const AUTH_COOKIE_NAME = 'auth_token';
const ALLOW_LEGACY_ACTOR = String(process.env.ALLOW_LEGACY_ACTOR || '').toLowerCase() === 'true';

function b64url(buf) {
  return Buffer.from(buf).toString('base64url');
}

function signAuthToken(userId) {
  const payload = b64url(JSON.stringify({ uid: String(userId), exp: Date.now() + AUTH_TOKEN_TTL_MS }));
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAuthToken(token) {
  const [payload, sig] = String(token || '').split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.uid || !data.exp || data.exp < Date.now()) return null;
    return data;
  } catch (_) {
    return null;
  }
}

function extractToken(req) {
  const header = String(req.headers.authorization || '');
  if (/^bearer /i.test(header)) return header.slice(7).trim();
  const cookies = String(req.headers.cookie || '').split(';');
  for (const c of cookies) {
    const idx = c.indexOf('=');
    if (idx > 0 && c.slice(0, idx).trim() === AUTH_COOKIE_NAME) {
      return decodeURIComponent(c.slice(idx + 1).trim());
    }
  }
  return '';
}

// Nạp user từ token + DB (role lấy từ DB, không tin client)
async function loadUserFromToken(req) {
  const data = verifyAuthToken(extractToken(req));
  if (!data || !mongoose.Types.ObjectId.isValid(data.uid)) return null;
  const u = await User.findById(data.uid).select('username fullName role department').lean();
  if (!u) return null;
  return { id: String(u._id), username: u.username, fullName: u.fullName, role: u.role, department: u.department, legacy: false };
}

async function requireAuth(req, res, next) {
  try {
    const user = await loadUserFromToken(req);
    if (!user) return res.status(401).json({ error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn, vui lòng đăng nhập lại!' });
    req.user = user;
    next();
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

// Như requireAuth, nhưng khi ALLOW_LEGACY_ACTOR=true và không có token thì cho phép dùng actor* do client gửi (cơ chế cũ)
async function requireAuthOrLegacy(req, res, next) {
  try {
    const user = await loadUserFromToken(req);
    if (user) {
      req.user = user;
      return next();
    }
    if (ALLOW_LEGACY_ACTOR) {
      const src = { ...(req.query || {}), ...(req.body || {}) };
      const username = String(src.actorUsername || src.username || '').trim();
      const role = String(src.actorRole || src.userRole || src.role || '').trim();
      const fullName = String(src.actorName || src.userName || '').trim();
      if (username || fullName || role) {
        req.user = { id: String(src.userId || ''), username, fullName, role, department: '', legacy: true };
        return next();
      }
    }
    return res.status(401).json({ error: 'Vui lòng đăng nhập để thực hiện thao tác này!' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

function getActor(user = {}) {
  return {
    id: user.id || '',
    username: normKey(user.username),
    fullName: normKey(user.fullName),
    role: normKey(user.role)
  };
}

function isRequestCreator(doc, actor) {
  const creator = normKey(doc.createdBy);
  if (!creator) return false;
  return creator === actor.username || creator === actor.fullName;
}

function hasAnyApprovalAfterCreation(doc) {
  if (doc.tbpApprovedAt || doc.ktApprovedAt || doc.kttApprovedAt || doc.pgdApprovedAt || doc.gdApprovedAt) return true;
  const status = String(doc.status || '');
  if (/(2\. chờ|3\. chờ|4\. chờ|hoàn tất|đã thanh toán)/i.test(status)) return true;
  if (/từ chối/i.test(status) && /(kế toán|ktt|phó giám đốc|pgd|giám đốc)/i.test(status)) return true;
  return false;
}

function isPaidOrInBatch(doc) {
  if (Number(doc.paidAmount || 0) > 0) return 'Phiếu đã chi tiền, không thể thực hiện!';
  if (doc.paidStatus === 'Đã thanh toán') return 'Phiếu đã thanh toán, không thể thực hiện!';
  if (doc.paymentBatchId || doc.batchId || doc.paymentBatch) return 'Phiếu đã nằm trong đợt trình thanh toán, không thể thực hiện!';
  return '';
}

function checkEditPermission(doc, actor) {
  const isAdmin = actor.role === 'admin';
  if (!isAdmin && !isRequestCreator(doc, actor)) {
    return { ok: false, code: 403, error: 'Chỉ người lập phiếu hoặc admin mới được sửa phiếu!' };
  }
  const status = String(doc.status || '');
  const rejected = /từ chối/i.test(status);
  const pending = /(1\. chờ|2\. chờ|3\. chờ|4\. chờ)/i.test(status) || !status;
  if (!rejected && !pending) {
    return { ok: false, code: 400, error: 'Phiếu đã hoàn tất hoặc không còn ở trạng thái Chờ duyệt/Từ chối, không thể chỉnh sửa! Hãy thu hồi phê duyệt trước.' };
  }
  const blocked = isPaidOrInBatch(doc);
  if (blocked) return { ok: false, code: 400, error: blocked };
  return { ok: true };
}

function checkDeletePermission(doc, actor) {
  const isAdmin = actor.role === 'admin';
  if (!isAdmin && !isRequestCreator(doc, actor)) {
    return { ok: false, code: 403, error: 'Chỉ người lập phiếu hoặc admin mới được xóa phiếu!' };
  }
  if (!isAdmin && hasAnyApprovalAfterCreation(doc)) {
    return { ok: false, code: 400, error: 'Phiếu đã có người duyệt sau bước lập, không thể xóa!' };
  }
  const blocked = isPaidOrInBatch(doc);
  if (blocked) return { ok: false, code: 400, error: blocked };
  return { ok: true };
}

// --- API HỆ THỐNG ---
app.get('/api/departments', (req, res) => {
  res.json(STANDARD_DEPARTMENTS);
});

app.get('/api/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

app.post('/api/logout', (req, res) => {
  res.setHeader('Set-Cookie', `${AUTH_COOKIE_NAME}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`);
  res.json({ success: true });
});

function requireAdmin(req, res, next) {
  if (normKey(req.user && req.user.role) !== 'admin') {
    return res.status(403).json({ error: 'Chỉ quản trị viên (admin) mới có quyền thực hiện thao tác này!' });
  }
  next();
}

// --- BĂM MẬT KHẨU (scrypt, tương thích ngược mật khẩu cũ) ---
function isHashedPassword(stored) {
  return typeof stored === 'string' && stored.startsWith('scrypt$') && stored.split('$').length === 3;
}

function hashPassword(plain) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(plain), salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(plain, stored) {
  if (typeof plain !== 'string' || typeof stored !== 'string' || !stored) {
    return { matched: false, needsUpgrade: false };
  }
  if (isHashedPassword(stored)) {
    const [, salt, expectedHex] = stored.split('$');
    try {
      const derived = crypto.scryptSync(plain, salt, 64);
      const expected = Buffer.from(expectedHex, 'hex');
      if (derived.length !== expected.length) return { matched: false, needsUpgrade: false };
      return { matched: crypto.timingSafeEqual(derived, expected), needsUpgrade: false };
    } catch (_) {
      return { matched: false, needsUpgrade: false };
    }
  }
  // Mật khẩu dạng cũ (plaintext): so sánh an toàn và đánh dấu tự nâng cấp lên scrypt sau khi đăng nhập thành công
  const a = Buffer.from(plain, 'utf8');
  const b = Buffer.from(stored, 'utf8');
  const matched = a.length === b.length && crypto.timingSafeEqual(a, b);
  return { matched, needsUpgrade: matched };
}

// --- GIỚI HẠN SỐ LẦN ĐĂNG NHẬP SAI (Rate Limit /api/login) ---
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILS_PER_ACCOUNT = 5;
const LOGIN_MAX_FAILS_PER_IP = 20;
const loginFailByKey = new Map();
const loginFailByIp = new Map();

function getClientIp(req) {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xff || req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
}

function pruneFailList(map, key, now) {
  const arr = (map.get(key) || []).filter((ts) => now - ts < LOGIN_WINDOW_MS);
  if (arr.length) map.set(key, arr);
  else map.delete(key);
  return arr;
}

function checkLoginRateLimit(ip, usernameLower) {
  const now = Date.now();
  const accKey = `${ip}::${usernameLower}`;
  const accFails = pruneFailList(loginFailByKey, accKey, now);
  if (accFails.length >= LOGIN_MAX_FAILS_PER_ACCOUNT) {
    const waitMin = Math.max(1, Math.ceil((LOGIN_WINDOW_MS - (now - accFails[0])) / 60000));
    return { blocked: true, error: `Bạn đã nhập sai mật khẩu quá ${LOGIN_MAX_FAILS_PER_ACCOUNT} lần. Vui lòng thử lại sau ${waitMin} phút!` };
  }
  const ipFails = pruneFailList(loginFailByIp, ip, now);
  if (ipFails.length >= LOGIN_MAX_FAILS_PER_IP) {
    const waitMin = Math.max(1, Math.ceil((LOGIN_WINDOW_MS - (now - ipFails[0])) / 60000));
    return { blocked: true, error: `Quá nhiều lần đăng nhập thất bại từ thiết bị này. Vui lòng thử lại sau ${waitMin} phút!` };
  }
  return { blocked: false };
}

function recordLoginFailure(ip, usernameLower) {
  const now = Date.now();
  const accKey = `${ip}::${usernameLower}`;
  if (loginFailByKey.size > 5000) loginFailByKey.clear();
  if (loginFailByIp.size > 5000) loginFailByIp.clear();
  const accArr = pruneFailList(loginFailByKey, accKey, now);
  accArr.push(now);
  loginFailByKey.set(accKey, accArr);
  const ipArr = pruneFailList(loginFailByIp, ip, now);
  ipArr.push(now);
  loginFailByIp.set(ip, ipArr);
}

function clearLoginFailures(ip, usernameLower) {
  loginFailByKey.delete(`${ip}::${usernameLower}`);
}

app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
      return res.status(400).json({ error: 'Tên đăng nhập và mật khẩu không hợp lệ!' });
    }
    const cleanUsername = username.trim();
    const ip = getClientIp(req);
    const rate = checkLoginRateLimit(ip, cleanUsername.toLowerCase());
    if (rate.blocked) {
      return res.status(429).json({ error: rate.error });
    }

    const user = await User.findOne({ username: cleanUsername });
    const check = user ? verifyPassword(password, user.password) : { matched: false, needsUpgrade: false };
    if (user && check.matched) {
      clearLoginFailures(ip, cleanUsername.toLowerCase());
      if (check.needsUpgrade) {
        user.password = hashPassword(password);
        await user.save();
      }
      const token = signAuthToken(user._id);
      const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
      res.setHeader(
        'Set-Cookie',
        `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; Max-Age=${Math.floor(AUTH_TOKEN_TTL_MS / 1000)}; SameSite=Lax${secure}`
      );
      const { password: _pw, ...safeUser } = user.toObject();
      res.json({ success: true, token, user: safeUser });
    } else {
      recordLoginFailure(ip, cleanUsername.toLowerCase());
      res.status(401).json({ error: 'Tên đăng nhập hoặc mật khẩu không đúng!' });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/users', requireAuth, async (req, res) => {
  try {
    const isAdmin = normKey(req.user.role) === 'admin';
    const fields = isAdmin ? '-password' : 'username fullName department role managerId';
    const users = await User.find().select(fields).lean();
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/users', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { username, password, fullName, department, role, managerId, zaloPhone } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
      return res.status(400).json({ error: 'Tên đăng nhập và mật khẩu không hợp lệ!' });
    }
    const existing = await User.findOne({ username: username.trim() });
    if (existing) {
      return res.status(400).json({ error: 'Tên đăng nhập đã tồn tại!' });
    }
    const newUser = new User({
      username: username.trim(),
      password: hashPassword(password),
      fullName,
      department,
      role,
      managerId,
      zaloPhone: normalizeVnPhone(zaloPhone || '')
    });
    await newUser.save();
    const { password: _pw, ...safeUser } = newUser.toObject();
    res.status(201).json({ message: 'Tạo tài khoản thành công!', user: safeUser });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/users/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    await User.findByIdAndDelete(req.params.id);
    res.json({ message: 'Xóa tài khoản thành công!' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/users/:username/change-password', requireAuth, async (req, res) => {
  try {
    const { username } = req.params;
    const isAdmin = normKey(req.user.role) === 'admin';
    if (!isAdmin && normKey(req.user.username) !== normKey(username)) {
      return res.status(403).json({ error: 'Bạn chỉ được đổi mật khẩu của chính mình!' });
    }
    const { oldPassword, newPassword } = req.body || {};
    if (typeof oldPassword !== 'string' || typeof newPassword !== 'string' || !newPassword) {
      return res.status(400).json({ error: 'Mật khẩu không hợp lệ!' });
    }
    const user = await User.findOne({ username: String(username) });
    if (!user) {
      return res.status(404).json({ error: 'Không tìm thấy người dùng!' });
    }
    if (!verifyPassword(oldPassword, user.password).matched) {
      return res.status(400).json({ error: 'Mật khẩu cũ không chính xác!' });
    }
    user.password = hashPassword(newPassword);
    await user.save();
    res.json({ message: 'Đổi mật khẩu thành công!' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

function normalizeInvoiceNo(raw) {
  return String(raw || '').trim().replace(/\s+/g, ' ').toUpperCase();
}

function isIgnorableInvoiceNo(norm) {
  if (!norm) return true;
  if (/^[-–—_.\/\\]+$/.test(norm)) return true;
  if (/^(KHONG|KHÔNG|KO|K CO|K CÓ|N\/A|NONE|NULL)$/.test(norm)) return true;
  // Bỏ qua mã mục tự sinh của biểu mẫu Giấy đề nghị thanh toán tạm ứng (I.1, I.2, II.1, III.1, TU-1...)
  if (/^(I\.1|I\.2|II\.\d+|III\.1|III\.2|TU-\d+)$/i.test(norm)) return true;
  return false;
}

function normalizeCompareText(raw) {
  return String(raw || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

async function checkDuplicateRequest({ payload, excludeId = null, forceSave = false }) {
  const details = Array.isArray(payload.details) ? payload.details : [];
  const incomingDocs = [];
  const seenInCurrent = new Map();

  // 1a. Kiểm tra trùng Số hóa đơn giữa các dòng trong CÙNG 1 phiếu (chặn cứng)
  for (let i = 0; i < details.length; i++) {
    const rawDoc = String(details[i]?.docNo || '').trim();
    const normDoc = normalizeInvoiceNo(rawDoc);
    if (isIgnorableInvoiceNo(normDoc)) continue;
    if (seenInCurrent.has(normDoc)) {
      const firstIdx = seenInCurrent.get(normDoc);
      return {
        status: 409,
        body: {
          error: `Số hóa đơn/chứng từ "${rawDoc}" bị nhập trùng ở dòng ${firstIdx + 1} và dòng ${i + 1} trong cùng phiếu!`,
          duplicateType: 'HARD_INVOICE',
          duplicates: [{
            invoiceNo: rawDoc,
            requestCode: `Trong cùng phiếu (dòng ${firstIdx + 1} & dòng ${i + 1})`,
            submittedAt: new Date(),
            createdBy: payload.createdBy || '',
            amount: Number(details[i]?.amount || 0)
          }]
        }
      };
    }
    seenInCurrent.set(normDoc, i);
    incomingDocs.push({ raw: rawDoc, norm: normDoc });
  }

  // Truy vấn các phiếu đang hiệu lực (bỏ qua chính phiếu đang sửa, bỏ qua Thùng rác và phiếu đã Từ chối)
  const baseFilter = {
    isDeleted: { $ne: true },
    status: { $not: /từ chối/i }
  };
  if (excludeId) {
    baseFilter._id = { $ne: excludeId };
  }

  // 1b. Kiểm tra trùng Số hóa đơn giữa các phiếu (chặn cứng)
  if (incomingDocs.length > 0) {
    const existingDocs = await PaymentRequest.find(baseFilter)
      .select('requestCode title generalTitle amount supplierName createdBy submittedAt details.docNo details.amount')
      .lean();

    const hardMatches = [];
    const matchedKeys = new Set();
    for (const ex of existingDocs) {
      const exDetails = Array.isArray(ex.details) ? ex.details : [];
      for (const d of exDetails) {
        const exNorm = normalizeInvoiceNo(d?.docNo);
        if (isIgnorableInvoiceNo(exNorm)) continue;
        const hit = incomingDocs.find((inc) => inc.norm === exNorm);
        if (hit) {
          const uniq = `${ex._id}_${exNorm}`;
          if (!matchedKeys.has(uniq)) {
            matchedKeys.add(uniq);
            hardMatches.push({
              invoiceNo: hit.raw,
              requestCode: ex.requestCode || String(ex._id),
              submittedAt: ex.submittedAt || null,
              createdBy: ex.createdBy || '',
              amount: Number(ex.amount || 0)
            });
          }
        }
      }
    }

    if (hardMatches.length > 0) {
      const first = hardMatches[0];
      return {
        status: 409,
        body: {
          error: `Trùng Số hóa đơn "${first.invoiceNo}" với phiếu ${first.requestCode}! Không thể lưu phiếu.`,
          duplicateType: 'HARD_INVOICE',
          duplicates: hardMatches
        }
      };
    }
  }

  // 2. Cảnh báo mềm: trùng (Số tiền + Nhà cung cấp) hoặc (Số tiền + Nội dung) trong 30 ngày gần nhất
  const incomingAmount = Number(payload.amount || 0);
  if (!forceSave && incomingAmount > 0) {
    const incomingSupplier = normalizeCompareText(payload.supplierName);
    const incomingContent = normalizeCompareText(payload.generalTitle || payload.title);
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const recentDocs = await PaymentRequest.find({
      ...baseFilter,
      amount: incomingAmount,
      submittedAt: { $gte: thirtyDaysAgo }
    })
      .select('requestCode title generalTitle amount supplierName createdBy submittedAt')
      .sort({ submittedAt: -1 })
      .limit(20)
      .lean();

    const warnings = [];
    for (const ex of recentDocs) {
      const exSupplier = normalizeCompareText(ex.supplierName);
      const exContent = normalizeCompareText(ex.generalTitle || ex.title);
      const sameSupplier = Boolean(incomingSupplier && exSupplier && incomingSupplier === exSupplier);
      const sameContent = Boolean(incomingContent && exContent && incomingContent === exContent);
      if (sameSupplier || sameContent) {
        const reasons = [];
        if (sameSupplier) reasons.push('Số tiền + Nhà cung cấp/Người thụ hưởng');
        if (sameContent) reasons.push('Số tiền + Nội dung');
        warnings.push({
          reason: 'Trùng ' + reasons.join(' & '),
          requestCode: ex.requestCode || String(ex._id),
          submittedAt: ex.submittedAt || null,
          createdBy: ex.createdBy || '',
          amount: Number(ex.amount || 0),
          supplierName: ex.supplierName || '',
          title: ex.generalTitle || ex.title || ''
        });
      }
    }

    if (warnings.length > 0) {
      return {
        status: 409,
        body: {
          error: 'Phát hiện phiếu nghi ngờ trùng dữ liệu trong 30 ngày gần nhất!',
          duplicateType: 'SOFT_WARNING',
          canForceSave: true,
          warnings
        }
      };
    }
  }

  return null;
}

app.post('/api/requests', requireAuth, async (req, res) => {
  try {
    const {
      title, generalTitle, amount, costType, department, supplierName, bankAccount,
      description, details, attachments, driveAttachments, createdBy, requestCode: preferredCode,
      forceSave
    } = req.body;

    const dupResult = await checkDuplicateRequest({
      payload: { title, generalTitle, amount, supplierName, details, createdBy },
      excludeId: null,
      forceSave: Boolean(forceSave)
    });
    if (dupResult) {
      return res.status(dupResult.status).json(dupResult.body);
    }

    let requestCode = await resolveRequestCode(department, preferredCode);
    let savedRequest = null;

    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const newRequest = new PaymentRequest({
          requestCode,
          title,
          generalTitle: String(generalTitle || '').trim(),
          amount, costType, department, supplierName, bankAccount, description,
          details: stripBase64FromDetailsForMongo(details || []),
          attachments: sanitizeAttachmentsForMongo(attachments || []),
          createdBy,
          status: '1. Chờ Trưởng Bộ phận duyệt'
        });
        savedRequest = await newRequest.save();
        break;
      } catch (saveErr) {
        if (saveErr && saveErr.code === 11000) {
          requestCode = await allocateNextRequestCode(department);
          continue;
        }
        throw saveErr;
      }
    }

    if (!savedRequest) {
      return res.status(409).json({ error: 'Không thể cấp số phiếu duy nhất, vui lòng thử lại!' });
    }
    const filesToSync = Array.isArray(driveAttachments) ? driveAttachments : [];
    if (filesToSync.length > 0) {
      setImmediate(() => {
        syncDriveAttachmentsInBackground(savedRequest, filesToSync);
      });
    }

    scheduleAutoBackupOnChange('create');
    res.status(201).json({ message: 'Tạo phiếu thành công!', request: savedRequest });
  } catch (err) {
    console.error('Lỗi khi tạo phiếu:', err);
    res.status(500).json({ error: err.message });
  }
});

// Xử lý sau duyệt (chi bổ sung / nộp lại / bù trừ): không sửa nội dung phiếu, không reset phê duyệt
app.put('/api/requests/:id/post-settlement', requireAuthOrLegacy, async (req, res) => {
  try {
    const role = normKey(req.user.role);
    if (role !== 'kt_thanhtoan' && role !== 'admin') {
      return res.status(403).json({ error: 'Chỉ Kế toán thanh toán hoặc admin mới được cập nhật xử lý sau duyệt!' });
    }
    const doc = await PaymentRequest.findById(req.params.id);
    if (!doc || doc.isDeleted) {
      return res.status(404).json({ error: 'Không tìm thấy phiếu thanh toán!' });
    }
    const status = String(doc.status || '');
    if (/từ chối/i.test(status) || !/(hoàn tất|đã thanh toán|đã quyết toán|5\.)/i.test(status)) {
      return res.status(400).json({ error: 'Chỉ xử lý sau duyệt được với phiếu đã duyệt xong!' });
    }
    const type = String(req.body.type || '').trim();
    if (!/^[a-z_]{2,40}$/.test(type)) {
      return res.status(400).json({ error: 'Trạng thái xử lý sau duyệt không hợp lệ!' });
    }
    const summaryLine = String(req.body.summaryLine || '').trim();
    const baseDesc = String(doc.description || '')
      .split(' | ')
      .filter((part) => !part.trim().startsWith('Xử lý sau duyệt:'))
      .join(' | ');
    doc.postSettlementType = type;
    doc.postSettlementDate = String(req.body.date || '').trim();
    doc.postSettlementNote = String(req.body.note || '').trim();
    doc.postSettlementUpdatedBy = req.user.fullName || req.user.username || '';
    if (summaryLine) {
      doc.description = baseDesc ? `${baseDesc} | Xử lý sau duyệt: ${summaryLine}` : `Xử lý sau duyệt: ${summaryLine}`;
    }
    await doc.save();
    scheduleAutoBackupOnChange('post-settlement');
    res.json({ message: 'Đã cập nhật xử lý sau duyệt!', request: doc });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/requests/:id', requireAuthOrLegacy, async (req, res) => {
  try {
    const {
      title, generalTitle, amount, costType, department, supplierName, bankAccount,
      description, details, attachments
    } = req.body;
    const existingRequest = await PaymentRequest.findById(req.params.id).lean();
    if (!existingRequest) {
      return res.status(404).json({ error: 'Không tìm thấy phiếu thanh toán!' });
    }
    const actor = getActor(req.user);
    const perm = checkEditPermission(existingRequest, actor);
    if (!perm.ok) {
      return res.status(perm.code).json({ error: perm.error });
    }
    const editReason = String(req.body.editReason || '').trim();
    if (!editReason) {
      return res.status(400).json({ error: 'Vui lòng nhập lý do sửa phiếu!' });
    }
    const dupResult = await checkDuplicateRequest({
      payload: {
        title,
        generalTitle,
        amount,
        supplierName,
        details,
        createdBy: existingRequest.createdBy || req.user.fullName || ''
      },
      excludeId: existingRequest._id,
      forceSave: Boolean(req.body.forceSave)
    });
    if (dupResult) {
      return res.status(dupResult.status).json(dupResult.body);
    }
    const existingDriveMeta = buildExistingDriveMetaMap(existingRequest);
    const cleanedDetails = Array.isArray(details)
      ? stripBase64FromDetailsForMongo(details).map((row, rIdx) => ({
        ...row,
        attachments: mergePreservedDriveMeta(
          row.attachments,
          Array.isArray(details[rIdx]?.attachments) ? details[rIdx].attachments : [],
          existingDriveMeta
        )
      }))
      : details;
    const cleanedAttachments = mergePreservedDriveMeta(
      sanitizeAttachmentsForMongo(attachments || []),
      Array.isArray(attachments) ? attachments : [],
      existingDriveMeta
    );

    // So sánh tổng tiền và từng dòng số tiền (ép kiểu Number chuẩn)
    const oldTotalAmount = Number(existingRequest.amount || 0);
    const newTotalAmount = Number(amount || 0);
    const oldLineAmounts = (Array.isArray(existingRequest.details) ? existingRequest.details : []).map((d) => Number(d?.amount || 0));
    const newLineAmounts = (Array.isArray(cleanedDetails) ? cleanedDetails : []).map((d) => Number(d?.amount || 0));
    let amountChanged = oldTotalAmount !== newTotalAmount || oldLineAmounts.length !== newLineAmounts.length;
    if (!amountChanged) {
      for (let i = 0; i < oldLineAmounts.length; i++) {
        if (oldLineAmounts[i] !== newLineAmounts[i]) {
          amountChanged = true;
          break;
        }
      }
    }
    const isCurrentlyRejected = /từ chối/i.test(String(existingRequest.status || ''));
    const shouldResetApproval = amountChanged || isCurrentlyRejected;

    const resetApprovers = shouldResetApproval ? collectApproversToReset(existingRequest, req.user) : [];
    const currentRevision = Number(existingRequest.revision || 0);
    const nextRevision = shouldResetApproval ? currentRevision + 1 : currentRevision;

    const historyEntry = {
      revision: nextRevision,
      amountChanged,
      approvalReset: shouldResetApproval,
      resetLevels: resetApprovers.map((a) => a.level),
      resetApprovers,
      editedAt: new Date(),
      editedBy: req.user.fullName || req.user.username || '',
      editedByUsername: req.user.username || '',
      actorId: req.user.id || '',
      actorUsername: req.user.username || '',
      roleAtTime: req.user.role || '',
      viaLegacyActor: Boolean(req.user.legacy),
      reason: editReason,
      previousStatus: existingRequest.status || '',
      before: {
        title: existingRequest.title,
        generalTitle: existingRequest.generalTitle || '',
        amount: existingRequest.amount,
        costType: existingRequest.costType,
        department: existingRequest.department,
        supplierName: existingRequest.supplierName,
        bankAccount: existingRequest.bankAccount,
        description: existingRequest.description,
        details: stripBase64FromDetailsForMongo(existingRequest.details || []),
        attachments: sanitizeAttachmentsForMongo(existingRequest.attachments || [])
      }
    };

    const setFields = {
      title,
      ...(generalTitle !== undefined ? { generalTitle: String(generalTitle || '').trim() } : {}),
      amount: newTotalAmount,
      costType, department, supplierName, bankAccount, description,
      details: cleanedDetails,
      attachments: cleanedAttachments
    };

    if (shouldResetApproval) {
      Object.assign(setFields, {
        status: '1. Chờ Trưởng Bộ phận duyệt',
        rejectReason: '',
        comment: '',
        tbpApprovedAt: null,
        ktApprovedAt: null,
        kttApprovedAt: null,
        pgdApprovedAt: null,
        gdApprovedAt: null
      });
    }

    const updateOps = {
      $set: setFields,
      $push: { editHistory: historyEntry }
    };
    if (shouldResetApproval) {
      updateOps.$inc = { revision: 1 };
    }

    // Giữ nguyên mã phiếu & người lập; chỉ reset tiến trình duyệt nếu thay đổi số tiền (hoặc phiếu đang bị từ chối)
    const updatedRequest = await PaymentRequest.findOneAndUpdate(
      { _id: req.params.id, status: existingRequest.status },
      updateOps,
      { new: true }
    );
    if (!updatedRequest) {
      return res.status(409).json({ error: 'Phiếu vừa thay đổi trạng thái, vui lòng tải lại rồi thử lại!' });
    }
    if (shouldResetApproval && resetApprovers.length > 0) {
      await notifyApproversRequestEdited(updatedRequest, resetApprovers, req.user, editReason).catch((e) => {
        console.error('[Notify] Lỗi tạo thông báo:', e && e.message);
      });
    }
    const filesToSync = [];
    const seenSyncKeys = new Set();
    const pushUniqueSyncFile = (item, fallbackRowIdx = -1) => {
      if (!item || typeof item !== 'object') return;
      const rawData = item.dataUrl || item.data || item.base64 || '';
      if (!rawData || typeof rawData !== 'string') return;
      const fname = String(item.originalName || item.fileName || item.name || '').trim().toLowerCase();
      const rowIdx = Number.isInteger(Number(item.rowIndex)) && Number(item.rowIndex) >= 0
        ? Number(item.rowIndex)
        : fallbackRowIdx;
      const dedupKey = `${rowIdx}::${fname}::${rawData.length}`;
      if (seenSyncKeys.has(dedupKey)) return;
      seenSyncKeys.add(dedupKey);
      filesToSync.push(rowIdx >= 0 && item.rowIndex === undefined ? { ...item, rowIndex: rowIdx } : item);
    };
    if (Array.isArray(req.body?.driveAttachments)) {
      for (const att of req.body.driveAttachments) {
        pushUniqueSyncFile(att);
      }
    }
    if (Array.isArray(req.body?.details)) {
      req.body.details.forEach((row, rIdx) => {
        if (Array.isArray(row?.attachments)) {
          for (const att of row.attachments) {
            pushUniqueSyncFile(att, rIdx);
          }
        }
      });
    }
    if (filesToSync.length > 0 && updatedRequest) {
      const requestForSync = {
        ...(updatedRequest.toObject ? updatedRequest.toObject() : updatedRequest),
        requestCode: updatedRequest.requestCode || existingRequest.requestCode || ''
      };
      setImmediate(() => {
        syncDriveAttachmentsInBackground(requestForSync, filesToSync);
      });
    }
    scheduleAutoBackupOnChange('update');
    const msg = amountChanged
      ? 'Cập nhật phiếu thành công (đã reset tiến trình duyệt về bước đầu do thay đổi số tiền)!'
      : (isCurrentlyRejected
        ? 'Cập nhật phiếu thành công (đã gửi duyệt lại từ bước đầu)!'
        : 'Cập nhật nội dung phiếu thành công (số tiền không đổi, giữ nguyên tiến trình duyệt)!');
    res.json({ message: msg, amountChanged, approvalReset: shouldResetApproval, request: updatedRequest });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/requests', requireAuth, async (req, res) => {
  try {
    const { status, departmentFilter, onlyDeleted } = req.query;
    // Luôn lấy danh tính và role từ token/DB (req.user), không tin query từ client
    const role = normKey(req.user.role);
    const department = String(req.user.department || '').trim();
    const username = String(req.user.username || '').trim();
    const fullName = String(req.user.fullName || '').trim();
    let query = {};

    if (onlyDeleted === 'true') {
      query.isDeleted = true;
      if (role !== 'admin') {
        query.createdBy = { $in: [fullName, username].filter(Boolean) };
      }
    } else {
      query.isDeleted = { $ne: true };
    }

    if (role === 'nhanvien') {
      query.createdBy = { $in: [fullName, username].filter(Boolean) };
    } else if (role === 'tbp') {
      if (department) {
        const escapedDept = department.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        query.department = { $regex: new RegExp('^' + escapedDept + '$', 'i') };
      } else {
        query.department = 'KHÔNG_CÓ_BỘ_PHẬN';
      }
    }

    if (departmentFilter && typeof departmentFilter === 'string' && role !== 'tbp') {
      query.department = departmentFilter;
    }

    if (status) {
      const s = String(status).trim().toLowerCase();
      if (s.includes('chờ duyệt')) {
        query.status = { $not: /hoàn tất|từ chối/i };
      } else if (s.includes('chờ thanh toán')) {
        query.status = /hoàn tất/i;
        query.paidStatus = { $ne: 'Đã thanh toán' };
      } else if (s.includes('đã thanh toán')) {
        query.paidStatus = 'Đã thanh toán';
      } else if (s.includes('từ chối')) {
        query.status = { $regex: 'từ chối', $options: 'i' };
      }
    }

    const requests = await PaymentRequest.find(query).sort({ submittedAt: -1, createdAt: -1 }).lean();
    res.json(requests);
  } catch (err) {
    console.error('Lỗi API requests:', err);
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/users/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { username, password, fullName, department, role, managerId, zaloPhone } = req.body;
    const updateData = {};

    if (username !== undefined) updateData.username = username;
    if (password && typeof password === 'string') updateData.password = hashPassword(password);
    if (fullName !== undefined) updateData.fullName = fullName;
    if (department !== undefined) updateData.department = department;
    if (role !== undefined) updateData.role = role;
    if (managerId !== undefined) updateData.managerId = managerId;
    if (zaloPhone !== undefined) updateData.zaloPhone = normalizeVnPhone(zaloPhone);

    const updatedUser = await User.findByIdAndUpdate(
      req.params.id,
      updateData,
      { new: true }
    ).select('-password');

    if (!updatedUser) {
      return res.status(404).json({ error: 'Không tìm thấy tài khoản!' });
    }

    res.json({ message: 'Cập nhật tài khoản thành công!', user: updatedUser });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/requests/:id/paid-status', requireAuthOrLegacy, async (req, res) => {
  try {
    if (normKey(req.user && req.user.role) !== 'kt_thanhtoan') {
      return res.status(403).json({ error: 'Chỉ tài khoản Kế toán thanh toán (KT_THANHTOAN) mới có quyền cập nhật trạng thái thanh toán!' });
    }
    const existing = await PaymentRequest.findById(req.params.id);
    if (!existing || existing.isDeleted) {
      return res.status(404).json({ error: 'Không tìm thấy phiếu thanh toán!' });
    }
    const isPaid = req.body.isPaid !== undefined
      ? Boolean(req.body.isPaid)
      : req.body.paidStatus === 'Đã thanh toán';
    const paidStatus = isPaid ? 'Đã thanh toán' : 'Chờ thanh toán';
    const paidDate = isPaid
      ? (String(req.body.paidDate || '').trim() || getVietnamDateAndTime().dateStr)
      : '';

    // Không sửa status hay các mốc duyệt để 6 bước phê duyệt vẫn tiếp tục bình thường
    existing.isPaid = isPaid;
    existing.paidStatus = paidStatus;
    existing.paidDate = paidDate;
    await existing.save();

    scheduleAutoBackupOnChange('paid-status');
    res.json({ message: 'Cập nhật trạng thái thanh toán thành công!', request: existing });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Đánh dấu / bỏ đánh dấu "Đã lập lệnh thanh toán" (CHỈ duy nhất role KT_THANHTOAN)
async function handlePaymentOrderUpdate(req, res) {
  try {
    if (normKey(req.user && req.user.role) !== 'kt_thanhtoan') {
      return res.status(403).json({ error: 'Chỉ tài khoản Kế toán thanh toán (KT_THANHTOAN) mới có quyền đánh dấu lập lệnh thanh toán!' });
    }
    const doc = await PaymentRequest.findById(req.params.id);
    if (!doc || doc.isDeleted) {
      return res.status(404).json({ error: 'Không tìm thấy phiếu thanh toán!' });
    }
    const marked = Boolean(req.body && req.body.isPaymentOrderCreated);
    if (marked) {
      doc.isPaymentOrderCreated = true;
      doc.paymentOrderDate = String(req.body.paymentOrderDate || '').trim() || getVietnamDateAndTime().dateStr;
      doc.paymentOrderNote = String(req.body.paymentOrderNote || '').trim();
      doc.paymentOrderBy = req.user.fullName || req.user.username || '';
    } else {
      doc.isPaymentOrderCreated = false;
      doc.paymentOrderDate = '';
      doc.paymentOrderNote = '';
      doc.paymentOrderBy = '';
    }
    await doc.save();
    scheduleAutoBackupOnChange('payment-order');
    res.json({
      message: marked ? 'Đã đánh dấu lập lệnh thanh toán!' : 'Đã bỏ đánh dấu lập lệnh thanh toán!',
      request: doc
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

app.patch('/api/requests/:id/payment-order', requireAuthOrLegacy, handlePaymentOrderUpdate);
app.post('/api/requests/:id/payment-order', requireAuthOrLegacy, handlePaymentOrderUpdate);
app.patch('đc/api/tickets/:id/payment-order', requireAuthOrLegacy, handlePaymentOrderUpdate);
app.post('/api/tickets/:id/payment-order', requireAuthOrLegacy, handlePaymentOrderUpdate);

// Đánh dấu "Đã thanh toán" / "Đã lập lệnh" hàng loạt (CHỈ duy nhất role KT_THANHTOAN)
async function handleBulkPayment(req, res) {
  try {
    if (normKey(req.user && req.user.role) !== 'kt_thanhtoan') {
      return res.status(403).json({ error: 'Chỉ tài khoản Kế toán thanh toán (KT_THANHTOAN) mới có quyền thao tác hàng loạt!' });
    }
    const rawIds = Array.isArray(req.body?.ticketIds)
      ? req.body.ticketIds
      : (Array.isArray(req.body?.requestIds) ? req.body.requestIds : []);
    const uniqueIds = [...new Set(rawIds.map((x) => String(x || '').trim()).filter(Boolean))];
    if (uniqueIds.length === 0) {
      return res.status(400).json({ error: 'Vui lòng chọn ít nhất một phiếu!' });
    }

    const mode = String(req.body?.mode || 'paid').trim().toLowerCase();
    const todayStr = getVietnamDateAndTime().dateStr;
    const isPaid = req.body?.isPaid !== undefined ? Boolean(req.body.isPaid) : true;
    const paidDate = isPaid ? (String(req.body?.paidDate || '').trim() || todayStr) : '';
    const isPaymentOrderCreated = req.body?.isPaymentOrderCreated !== undefined ? Boolean(req.body.isPaymentOrderCreated) : true;
    const paymentOrderDate = isPaymentOrderCreated
      ? (String(req.body?.paymentOrderDate || req.body?.paidDate || '').trim() || todayStr)
      : '';
    const paymentOrderNote = String(req.body?.paymentOrderNote || '').trim();
    const actorDisplay = req.user.fullName || req.user.username || '';

    const succeeded = [];
    const failed = [];

    for (const id of uniqueIds) {
      if (!mongoose.Types.ObjectId.isValid(id)) {
        failed.push({ id, error: 'ID phiếu không hợp lệ' });
        continue;
      }
      try {
        const doc = await PaymentRequest.findById(id);
        if (!doc || doc.isDeleted) {
          failed.push({ id, error: 'Không tìm thấy phiếu' });
          continue;
        }
        // Giữ nguyên status và 6 bước phê duyệt hiện tại
        if (mode === 'payment_order') {
          doc.isPaymentOrderCreated = isPaymentOrderCreated;
          doc.paymentOrderDate = isPaymentOrderCreated ? paymentOrderDate : '';
          doc.paymentOrderNote = isPaymentOrderCreated ? paymentOrderNote : '';
          doc.paymentOrderBy = isPaymentOrderCreated ? actorDisplay : '';
        } else {
          doc.isPaid = isPaid;
          doc.paidStatus = isPaid ? 'Đã thanh toán' : 'Chờ thanh toán';
          doc.paidDate = paidDate;
        }
        await doc.save();
        succeeded.push({ id: String(doc._id), requestCode: doc.requestCode || '' });
      } catch (itemErr) {
        failed.push({ id, error: itemErr?.message || 'Lỗi cập nhật phiếu' });
      }
    }

    if (succeeded.length > 0) {
      scheduleAutoBackupOnChange(mode === 'payment_order' ? 'bulk-payment-order' : 'bulk-payment');
    }

    const actionLabel = mode === 'payment_order'
      ? (isPaymentOrderCreated ? 'đánh dấu Đã lập lệnh' : 'bỏ đánh dấu Đã lập lệnh')
      : (isPaid ? 'đánh dấu Đã thanh toán' : 'bỏ đánh dấu Đã thanh toán');

    res.json({
      message: `Đã ${actionLabel} thành công ${succeeded.length}/${uniqueIds.length} phiếu${failed.length ? ` (${failed.length} phiếu lỗi)` : ''}!`,
      succeeded,
      failed,
      updatedCount: succeeded.length,
      failedCount: failed.length
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

app.post('/api/tickets/bulk-payment', requireAuthOrLegacy, handleBulkPayment);
app.post('/api/requests/bulk-payment', requireAuthOrLegacy, handleBulkPayment);
// Lấy số phiếu tiếp theo theo phòng ban + tháng hiện tại trên toàn bộ database (không lọc theo user)
app.get('/api/next-request-code', requireAuth, async (req, res) => {
  try {
    const department = String(req.query.department || '').trim();
    const nextCode = await allocateNextRequestCode(department);
    res.json({ requestCode: nextCode });
  } catch (err) {
    console.error('Lỗi lấy số phiếu kế tiếp:', err);
    res.status(500).json({ error: 'Không thể lấy số phiếu kế tiếp!' });
  }
});

// --- API DUYỆT PHIẾU ĐÃ ĐƯỢC VÁ LỖI CHẶN VƯỢT CẤP & CHỐNG TRÙNG LẶP ---
app.put('/api/requests/:id/approve', requireAuthOrLegacy, async (req, res) => {
  try {
    const { id } = req.params;
    const { action, comment } = req.body;
    const userRole = req.user.role;
    const username = req.user.username;
    const userName = req.user.fullName;
    const reqDoc = await PaymentRequest.findById(id);
    if (!reqDoc) {
      return res.status(404).json({ error: 'Không tìm thấy phiếu thanh toán!' });
    }

    if (req.body.revision !== undefined && req.body.revision !== null && Number(req.body.revision) !== Number(reqDoc.revision || 0)) {
      return res.status(409).json({ error: 'Phiếu vừa được người lập sửa lại sau khi bạn mở. Vui lòng tải lại để xem nội dung mới trước khi duyệt!' });
    }

    const now = new Date();
    let currentStatus = reqDoc.status || '';
    let isKyThuat = (reqDoc.department || '').toLowerCase().includes('kỹ thuật');
    const roleNorm = String(userRole || '').trim().toLowerCase();
    const approverUsername = String(username || userName || '').trim().toLowerCase();

    const creatorKey = String(reqDoc.createdBy || '').trim();
    const escapedCreatorKey = creatorKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const creatorUser = creatorKey
      ? await User.findOne({
        $or: [
          { username: new RegExp(`^${escapedCreatorKey}$`, 'i') },
          { fullName: new RegExp(`^${escapedCreatorKey}$`, 'i') }
        ]
      }).select('managerId username fullName').lean()
      : null;

    const managerUsername = String(creatorUser?.managerId || '').trim().toLowerCase();
    const isDirectManager = Boolean(
      approverUsername &&
      managerUsername &&
      approverUsername === managerUsername
    );

    if (action === 'approve') {
      // Kiểm tra nghiêm ngặt phân quyền tuần tự chống vượt cấp
      if (currentStatus.includes('1. Chờ Trưởng Bộ phận') || !currentStatus) {
        if (roleNorm !== 'admin' && roleNorm !== 'tbp' && !isDirectManager) {
          return res.status(400).json({ error: 'Phiếu chưa được Trưởng Bộ phận duyệt, bạn không có quyền duyệt bước này!' });
        }
        reqDoc.status = '2. Chờ KT Thanh toán';
        reqDoc.tbpApprovedAt = now;
      } else if (currentStatus.includes('2. Chờ KT Thanh toán')) {
        if (roleNorm && roleNorm !== 'kt_thanhtoan' && !roleNorm.includes('thanhtoan') && roleNorm !== 'admin') {
          return res.status(400).json({ error: 'Chưa đến lượt Kế toán thanh toán duyệt!' });
        }
        reqDoc.status = '3. Chờ Kế toán trưởng';
        reqDoc.ktApprovedAt = now;
      } else if (currentStatus.includes('3. Chờ Kế toán trưởng')) {
        if (roleNorm && roleNorm !== 'ktt' && roleNorm !== 'kt_truong' && !roleNorm.includes('ke_toan_truong') && roleNorm !== 'admin') {
          return res.status(400).json({ error: 'Chưa đến lượt Kế toán trưởng duyệt!' });
        }
        reqDoc.status = isKyThuat ? '4. Chờ Phó GĐ' : '4. Chờ Giám đốc';
        reqDoc.kttApprovedAt = now;
      } else if (currentStatus.includes('4. Chờ Phó GĐ')) {
        if (roleNorm && roleNorm !== 'pgd_sx' && roleNorm !== 'pgdsx' && !roleNorm.includes('pgd') && roleNorm !== 'admin') {
          return res.status(400).json({ error: 'Chưa đến lượt Phó GĐ sản xuất duyệt!' });
        }
        reqDoc.status = '4. Chờ Giám đốc';
        reqDoc.pgdApprovedAt = now;
      } else if (currentStatus.includes('4. Chờ Giám đốc')) {
        if (roleNorm && roleNorm !== 'giam_doc' && !roleNorm.includes('giamdoc') && roleNorm !== 'admin') {
          return res.status(400).json({ error: 'Chưa đến lượt Giám đốc duyệt!' });
        }
        reqDoc.status = '5. Đã hoàn tất';
        reqDoc.gdApprovedAt = now;
      } else {
        return res.status(400).json({ error: 'Phiếu không ở trạng thái chờ duyệt hợp lệ!' });
      }

      reqDoc.approvalTrail.push({
        action: 'approve',
        level: getApprovalLevelFromStatus(currentStatus, isKyThuat),
        actorId: req.user.id || '',
        actorUsername: req.user.username || '',
        roleAtTime: req.user.role || '',
        at: now
      });
      if (comment) reqDoc.comment = comment;
    } else if (action === 'reject') {
      // Nhận diện chức vụ người từ chối để lưu trạng thái minh bạch
      let roleTitle = isDirectManager ? 'Cấp quản lý' : 'Người duyệt';
      if (roleNorm === 'tbp' || roleNorm.includes('truong_bo_phan')) roleTitle = 'Trưởng Bộ Phận';
      else if (roleNorm === 'kt_thanhtoan' || roleNorm.includes('thanhtoan')) roleTitle = 'Kế Toán Thanh Toán';
      else if (roleNorm === 'ktt' || roleNorm === 'kt_truong' || roleNorm.includes('ke_toan_truong')) roleTitle = 'Kế Toán Trưởng';
      else if (roleNorm === 'pgd_sx' || roleNorm.includes('pgd')) roleTitle = 'Phó Giám Đốc';
      else if (roleNorm === 'giam_doc') roleTitle = 'Giám Đốc';
      else if (roleNorm === 'admin') roleTitle = 'Admin';

      reqDoc.status = `Đã từ chối (${roleTitle})`;
      reqDoc.rejectReason = comment || '';
      if (comment) reqDoc.comment = comment;
    } else {
      return res.status(400).json({ error: 'Hành động phê duyệt không hợp lệ!' });
    }

    await reqDoc.save();
    scheduleAutoBackupOnChange('approve');
    res.json({ message: 'Xử lý phiếu thành công!', request: reqDoc });
  } catch (err) {
    console.error('Lỗi server khi duyệt:', err);
    res.status(500).json({ error: 'Lỗi máy chủ: ' + err.message });
  }
});

// --- THU HỒI PHÊ DUYỆT ---
// Mỗi cấp duyệt được map với: trạng thái phiếu ngay sau khi cấp đó duyệt, trạng thái lùi về, mốc cần xóa
function getApprovalLevelFromStatus(statusBefore, isKyThuat) {
  const s = String(statusBefore || '');
  if (s.includes('2. Chờ KT Thanh toán')) return 'kt';
  if (s.includes('3. Chờ Kế toán trưởng')) return 'ktt';
  if (s.includes('4. Chờ Phó GĐ')) return 'pgd';
  if (s.includes('4. Chờ Giám đốc')) return 'gd';
  return 'tbp';
}

// Từ trạng thái hiện tại => cấp vừa duyệt (có thể thu hồi), trạng thái lùi về và mốc cần xóa
function getRevokeInfo(doc) {
  const s = String(doc.status || '');
  const isKyThuat = String(doc.department || '').toLowerCase().includes('kỹ thuật');
  if (/từ chối/i.test(s)) return null;
  if (s.includes('2. Chờ KT Thanh toán')) {
    return { level: 'tbp', prevStatus: '1. Chờ Trưởng Bộ phận duyệt', field: 'tbpApprovedAt' };
  }
  if (s.includes('3. Chờ Kế toán trưởng')) {
    return { level: 'kt', prevStatus: '2. Chờ KT Thanh toán', field: 'ktApprovedAt' };
  }
  if (s.includes('4. Chờ Phó GĐ')) {
    return { level: 'ktt', prevStatus: '3. Chờ Kế toán trưởng', field: 'kttApprovedAt' };
  }
  if (s.includes('4. Chờ Giám đốc')) {
    return isKyThuat
      ? { level: 'pgd', prevStatus: '4. Chờ Phó GĐ', field: 'pgdApprovedAt' }
      : { level: 'ktt', prevStatus: '3. Chờ Kế toán trưởng', field: 'kttApprovedAt' };
  }
  if (s.includes('5. Đã hoàn tất')) {
    return { level: 'gd', prevStatus: '4. Chờ Giám đốc', field: 'gdApprovedAt' };
  }
  return null;
}

const REVOKE_ROLES_BY_LEVEL = {
  tbp: ['tbp'],
  kt: ['kt_thanhtoan'],
  ktt: ['ktt', 'kt_truong'],
  pgd: ['pgd_sx', 'pgdsx'],
  gd: ['giam_doc']
};

app.put('/api/requests/:id/revoke-approval', requireAuthOrLegacy, async (req, res) => {
  try {
    const doc = await PaymentRequest.findById(req.params.id).lean();
    if (!doc || doc.isDeleted) {
      return res.status(404).json({ error: 'Không tìm thấy phiếu thanh toán!' });
    }
    const reason = String(req.body.reason || '').trim();
    if (!reason) {
      return res.status(400).json({ error: 'Vui lòng nhập lý do thu hồi phê duyệt!' });
    }
    const info = getRevokeInfo(doc);
    if (!info) {
      return res.status(400).json({ error: 'Phiếu không có cấp duyệt nào có thể thu hồi!' });
    }
    const blocked = isPaidOrInBatch(doc);
    if (blocked) {
      return res.status(400).json({ error: 'Phiếu đã chi tiền, đã thanh toán hoặc nằm trong đợt trình, không thể thu hồi phê duyệt!' });
    }

    const roleNorm = normKey(req.user.role);
    const usernameNorm = normKey(req.user.username);
    if (roleNorm === 'admin') {
      return res.status(403).json({ error: 'Tài khoản admin không thực hiện thu hồi phê duyệt; chỉ cấp đã duyệt phiếu mới được thu hồi!' });
    }
    let allowed = REVOKE_ROLES_BY_LEVEL[info.level].includes(roleNorm);
    if (!allowed && info.level === 'tbp') {
      // Quản lý trực tiếp của người lập
      const creatorKey = String(doc.createdBy || '').trim();
      const esc = creatorKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const creatorUser = creatorKey
        ? await User.findOne({ $or: [{ username: new RegExp(`^${esc}$`, 'i') }, { fullName: new RegExp(`^${esc}$`, 'i') }] }).select('managerId').lean()
        : null;
      allowed = normKey(creatorUser && creatorUser.managerId) === usernameNorm;
    }
    if (!allowed) {
      return res.status(403).json({ error: 'Bạn không phải cấp vừa duyệt phiếu này nên không thể thu hồi!' });
    }
    // Nếu có ghi nhận người duyệt thì phải đúng người đã duyệt
    const trail = Array.isArray(doc.approvalTrail) ? doc.approvalTrail : [];
    const lastForLevel = [...trail].reverse().find((t) => t && t.level === info.level);
    if (lastForLevel && lastForLevel.action === 'approve' && normKey(lastForLevel.actorUsername) && normKey(lastForLevel.actorUsername) !== usernameNorm) {
      return res.status(403).json({ error: 'Chỉ người đã duyệt ở cấp này mới được thu hồi phê duyệt!' });
    }

    // Chỉ thu hồi khi trạng thái chưa đổi trong lúc xử lý (tránh cấp sau vừa duyệt)
    const updated = await PaymentRequest.findOneAndUpdate(
      { _id: doc._id, status: doc.status },
      {
        $set: { status: info.prevStatus, [info.field]: null, rejectReason: '' },
        $push: {
          approvalTrail: {
            action: 'revoke',
            level: info.level,
            reason,
            actorId: req.user.id || '',
            actorUsername: req.user.username || '',
            roleAtTime: req.user.role || '',
            viaLegacyActor: Boolean(req.user.legacy),
            statusBefore: doc.status,
            at: new Date()
          }
        }
      },
      { new: true }
    );
    if (!updated) {
      return res.status(409).json({ error: 'Trạng thái phiếu vừa thay đổi (cấp sau đã xử lý), không thể thu hồi!' });
    }
    scheduleAutoBackupOnChange('revoke-approval');
    res.json({ message: 'Đã thu hồi phê duyệt, phiếu quay về bước trước!', request: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// API Upload file lẻ trả về đường dẫn URL công khai (lọc định dạng & giới hạn 20MB/file)
app.post('/api/upload', requireAuth, (req, res) => {
  upload.array('files')(req, res, (uploadErr) => {
    if (uploadErr) {
      return res.status(400).json({ error: uploadErr.message || 'File tải lên không hợp lệ!' });
    }
    try {
      if (!req.files || req.files.length === 0) {
        return res.status(400).json({ error: 'Không có file nào được tải lên!' });
      }
      const fileUrls = req.files.map(file => {
        const baseUrl = `${req.protocol}://${req.get('host')}`;
        return {
          name: Buffer.from(file.originalname, 'latin1').toString('utf8'),
          data: `${baseUrl}/uploads/${file.filename}`
        };
      });
      res.json({ success: true, files: fileUrls });
    } catch (err) {
      console.error('Lỗi upload file:', err);
      res.status(500).json({ error: err.message });
    }
  });
});

app.delete('/api/requests/:id', requireAuthOrLegacy, async (req, res) => {
  try {
    if (req.query.hard === 'true' && normKey(req.user.role) !== 'admin') {
      return res.status(403).json({ error: 'Chỉ admin mới được xóa hẳn phiếu!' });
    }
    if (req.query.hard !== 'true') {
      const target = await PaymentRequest.findById(req.params.id).lean();
      if (!target) {
        return res.status(404).json({ error: 'Không tìm thấy phiếu cần xóa!' });
      }
      const perm = checkDeletePermission(target, getActor(req.user));
      if (!perm.ok) {
        return res.status(perm.code).json({ error: perm.error });
      }
    }
    if (req.query.hard === 'true') {
      const deletedHard = await PaymentRequest.findByIdAndDelete(req.params.id);
      if (!deletedHard) {
        return res.status(404).json({ error: 'Không tìm thấy phiếu cần xóa hẳn!' });
      }
      scheduleAutoBackupOnChange('delete-hard');
      return res.json({ message: 'Đã xóa hẳn phiếu khỏi hệ thống!' });
    }

    const deletedBy = req.user.username || req.user.fullName || 'admin';
    const updated = await PaymentRequest.findByIdAndUpdate(
      req.params.id,
      {
        isDeleted: true,
        deletedAt: new Date(),
        deletedBy
      },
      { new: true }
    );
    if (!updated) {
      return res.status(404).json({ error: 'Không tìm thấy phiếu cần xóa!' });
    }
    scheduleAutoBackupOnChange('delete-soft');
    res.json({ message: 'Đã chuyển phiếu vào thùng rác!', request: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// API Sao lưu tay lên Google Drive (dành cho admin)
app.post('/api/backup/drive', requireAuth, requireAdmin, async (req, res) => {
  try {
    const result = await pushBackupSnapshotToDrive('manual', { force: true });
    if (!result.ok) {
      return res.status(500).json({ error: result.error || 'Không thể sao lưu lên Google Drive!' });
    }
    res.json({
      message: `Đã sao lưu (${result.total ?? 0} phiếu) lên thư mục "${BACKUP_DRIVE_FOLDER}" trên Google Drive: ${result.fileName}`,
      fileName: result.fileName
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// API Khôi phục dữ liệu từ bản sao lưu JSON (upsert theo _id để tránh trùng lặp)
app.post('/api/requests/restore-backup', requireAuth, requireAdmin, async (req, res) => {
  try {
    const rawList = Array.isArray(req.body) ? req.body : req.body?.requests;
    if (!Array.isArray(rawList) || rawList.length === 0) {
      return res.status(400).json({ error: 'File sao lưu không có danh sách phiếu hợp lệ!' });
    }

    const ops = [];
    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const { _id, __v, ...docFields } = item;
      if (!docFields || Object.keys(docFields).length === 0) continue;

      if (_id && mongoose.Types.ObjectId.isValid(String(_id))) {
        ops.push({
          updateOne: {
            filter: { _id: new mongoose.Types.ObjectId(String(_id)) },
            update: { $set: docFields },
            upsert: true
          }
        });
      } else {
        ops.push({ insertOne: { document: docFields } });
      }
    }

    if (ops.length === 0) {
      return res.status(400).json({ error: 'Không tìm thấy bản ghi phiếu hợp lệ trong file sao lưu!' });
    }

    const result = await PaymentRequest.bulkWrite(ops, { ordered: false });
    scheduleAutoBackupOnChange('after-restore');

    res.json({
      message: 'Khôi phục dữ liệu từ bản sao lưu thành công!',
      matched: result.matchedCount || 0,
      upserted: result.upsertedCount || 0,
      inserted: result.insertedCount || 0
    });
  } catch (err) {
    console.error('[RestoreBackup] Lỗi khôi phục:', err);
    res.status(500).json({ error: err.message });
  }
});

// --- ĐỢT TRÌNH THANH TOÁN ---
const BATCH_VIEW_ROLES = ['kt_thanhtoan', 'ktt', 'giam_doc', 'admin'];
const BATCH_PAY_ROLES = ['kt_thanhtoan', 'ktt', 'admin'];

const paymentBatchSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true },
  title: { type: String, default: '' },
  note: { type: String, default: '' },
  status: { type: String, default: 'Đã trình' }, // Đã trình | Đã chi | Đã hủy
  createdBy: {
    id: { type: String, default: '' },
    username: { type: String, default: '' },
    fullName: { type: String, default: '' },
    roleAtTime: { type: String, default: '' }
  },
  items: [{
    requestId: { type: String, required: true },
    requestCode: { type: String, default: '' },
    content: { type: String, default: '' },
    requester: { type: String, default: '' },
    beneficiary: { type: String, default: '' },
    total: { type: Number, default: 0 },
    payAmount: { type: Number, default: 0 },
    originalPayAmount: { type: Number, default: null },
    remain: { type: Number, default: 0 },
    approved: { type: Boolean, default: true },
    approvalHistory: { type: [mongoose.Schema.Types.Mixed], default: [] },
    note: { type: String, default: '' }
  }],
  paidAt: { type: Date, default: null },
  paidBy: { type: String, default: '' },
  kttApprovedAt: { type: Date, default: null },
  kttApprovedBy: { type: String, default: '' },
  gdApprovedAt: { type: Date, default: null },
  gdApprovedBy: { type: String, default: '' },
  approvalComment: { type: String, default: '' },
  approvalLogs: { type: [mongoose.Schema.Types.Mixed], default: [] },
  createdAt: { type: Date, default: Date.now }
});
const PaymentBatch = mongoose.model('PaymentBatch', paymentBatchSchema);

async function notifyBatchEvent(batch, roles, message, actor, reason = '') {
  try {
    const byName = (actor && (actor.fullName || actor.username)) || '';
    const actorRole = normKey(actor && actor.role);
    const uniqueRoles = [...new Set((roles || []).map(normKey).filter((r) => r && r !== actorRole))];
    if (!uniqueRoles.length) return;
    const docs = uniqueRoles.map((r) => ({
      recipientUsername: '',
      recipientRole: r,
      recipientDepartment: '',
      type: 'payment_batch',
      requestId: String(batch._id),
      requestCode: batch.code || '',
      message,
      byName,
      reason: String(reason || '')
    }));
    await Notification.insertMany(docs);
  } catch (e) {
    console.error('[NotifyBatch] Lỗi tạo thông báo:', e && e.message);
  }
}

function requireBatchRole(roles) {
  return (req, res, next) => {
    if (!roles.includes(normKey(req.user && req.user.role))) {
      return res.status(403).json({ error: 'Bạn không có quyền thực hiện thao tác với đợt trình thanh toán!' });
    }
    next();
  };
}

const NO_BATCH_FILTER = {
  $or: [{ paymentBatchId: '' }, { paymentBatchId: null }, { paymentBatchId: { $exists: false } }]
};

async function allocateBatchCode() {
  const prefix = `DT-${yearMonthInVietnam()}-`;
  const existing = await PaymentBatch.find({ code: new RegExp(`^${prefix}\\d+$`) }).select('code').lean();
  let max = 0;
  existing.forEach((b) => { max = Math.max(max, parseInt(b.code.slice(prefix.length), 10) || 0); });
  return `${prefix}${String(max + 1).padStart(2, '0')}`;
}

const NOT_PAID_OR_ORDER_FILTER = {
  isPaid: { $ne: true },
  paidStatus: { $ne: 'Đã thanh toán' },
  paymentStatus: { $ne: 'paid' },
  isPaymentOrderCreated: { $ne: true },
  paymentOrderCreated: { $ne: true }
};

function isAdvanceSettlementDoc(doc) {
  if (!doc) return false;
  const details = Array.isArray(doc.details) ? doc.details : [];
  if (details.some((d) => /^(I\.1|I\.2|III\.1|III\.2)$/i.test(String(d?.docNo || '').trim()))) {
    return true;
  }
  return /^thanh toán tạm ứng/i.test(String(doc.title || '').trim());
}

// Với phiếu Thanh toán tạm ứng (TTTU): chỉ lấy số tiền chi bổ sung (dòng III.2). Nếu phải thu lại (III.1 > 0) hoặc chi bổ sung <= 0 thì KHÔNG lấy vào đợt trình thanh toán.
function getBatchPayableInfo(doc) {
  if (!doc) return { isAdvanceSettlement: false, payableTotal: 0, refundAmount: 0, blockReason: '' };
  if (!isAdvanceSettlementDoc(doc)) {
    return {
      isAdvanceSettlement: false,
      payableTotal: Math.max(0, Number(doc.amount || 0)),
      refundAmount: 0,
      blockReason: ''
    };
  }
  const details = Array.isArray(doc.details) ? doc.details : [];
  const rowRefund = details.find((d) => String(d?.docNo || '').trim().toUpperCase() === 'III.1');
  const rowAddPay = details.find((d) => String(d?.docNo || '').trim().toUpperCase() === 'III.2');
  const refundAmount = Math.max(0, Number(rowRefund?.amount || 0));
  const addPayAmount = Math.max(0, Number(rowAddPay?.amount || 0));

  if (addPayAmount <= 0) {
    const reason = refundAmount > 0
      ? `TTTU phải thu lại ${refundAmount.toLocaleString('vi-VN')} VNĐ, không chi thêm`
      : 'TTTU không có số tiền chi bổ sung';
    return { isAdvanceSettlement: true, payableTotal: 0, refundAmount, blockReason: reason };
  }
  return { isAdvanceSettlement: true, payableTotal: addPayAmount, refundAmount: 0, blockReason: '' };
}

function getVoucherBlockReasonForBatch(doc) {
  if (!doc) return '';
  const isPaid = Boolean(doc.isPaid || doc.paidStatus === 'Đã thanh toán' || String(doc.paymentStatus || '').toLowerCase() === 'paid');
  if (isPaid) return 'Đã thanh toán';
  const isOrder = Boolean(doc.isPaymentOrderCreated || doc.paymentOrderCreated);
  if (isOrder) return 'Đã lập lệnh';
  const payInfo = getBatchPayableInfo(doc);
  if (payInfo.blockReason) return payInfo.blockReason;
  return '';
}

function formatVoucherProgressLabel(doc) {
  if (!doc) return 'Không rõ';
  const s = String(doc.status || '').trim();
  const isPaid = Boolean(doc.isPaid || doc.paidStatus === 'Đã thanh toán' || String(doc.paymentStatus || '').toLowerCase() === 'paid');
  const isOrder = Boolean(doc.isPaymentOrderCreated || doc.paymentOrderCreated);

  if (/từ chối/i.test(s)) {
    return '❌ ' + s;
  }
  if (isPaid) {
    const isFinished = /(hoàn tất|hoàn thành|đã duyệt|đã thanh toán|chờ thanh toán)/i.test(s) && !/chờ.*duyệt/i.test(s);
    return isFinished ? '✅ Đã thanh toán' : '✅ Đã thanh toán (chờ hoàn tất duyệt)';
  }

  let label = '';
  if (/(hoàn tất|hoàn thành|chờ thanh toán)/i.test(s) || (/đã duyệt/i.test(s) && !/chờ/i.test(s))) {
    label = 'Đã duyệt xong (chờ thanh toán)';
  } else if (/1\.\s*chờ\s*trưởng/i.test(s)) {
    label = 'Chờ TBP duyệt';
  } else if (/2\.\s*chờ\s*kt\s*thanh\s*toán/i.test(s)) {
    label = 'TBP đã duyệt, chờ KT thanh toán duyệt';
  } else if (/3\.\s*chờ\s*kế\s*toán\s*trưởng/i.test(s)) {
    label = 'KT thanh toán đã duyệt, chờ KTT duyệt';
  } else if (/chờ\s*(pgđ|phó\s*giám\s*đốc)/i.test(s)) {
    label = 'KTT đã duyệt, chờ PGĐ SX duyệt';
  } else if (/chờ\s*giám\s*đốc/i.test(s)) {
    label = doc.pgdApprovedAt
      ? 'PGĐ SX đã duyệt, chờ Giám đốc duyệt'
      : 'KTT đã duyệt, chờ Giám đốc duyệt';
  } else {
    label = s || 'Chờ duyệt';
  }

  if (isOrder) {
    label += ' · 🏦 Đã lập lệnh';
  }
  return label;
}

async function enrichBatchesWithLiveStatus(batches) {
  const arr = Array.isArray(batches) ? batches : [];
  const idSet = new Set();
  arr.forEach((b) => {
    (Array.isArray(b.items) ? b.items : []).forEach((it) => {
      const rid = String(it.requestId || '');
      if (mongoose.Types.ObjectId.isValid(rid)) idSet.add(rid);
    });
  });
  if (idSet.size === 0) return arr;

  const docs = await PaymentRequest.find({ _id: { $in: [...idSet] } })
    .select('title amount details status isPaid paidStatus paidDate isPaymentOrderCreated paymentOrderDate pgdApprovedAt')
    .lean();
  const byId = new Map(docs.map((d) => [String(d._id), d]));

  return arr.map((b) => {
    const isOpenBatch = b.status !== 'Đã chi' && b.status !== 'Đã hủy';
    const enrichedItems = [];
    for (const it of (Array.isArray(b.items) ? b.items : [])) {
      const doc = byId.get(String(it.requestId || ''));
      let total = Number(it.total || 0);
      let payAmount = Number(it.payAmount || 0);
      let remain = Number(it.remain || 0);
      let approved = it.approved !== false;

      if (doc && isOpenBatch && isAdvanceSettlementDoc(doc)) {
        const payInfo = getBatchPayableInfo(doc);
        if (payInfo.payableTotal <= 0) {
          // Phiếu TTTU phải thu lại / không có chi bổ sung -> không lấy vào đợt chưa chi
          continue;
        }
        if (total !== payInfo.payableTotal) {
          const wasFull = payAmount >= total || remain === 0;
          total = payInfo.payableTotal;
          payAmount = approved ? (wasFull ? payInfo.payableTotal : Math.min(payAmount, payInfo.payableTotal)) : 0;
          remain = Math.max(0, total - payAmount);
        }
      }

      enrichedItems.push({
        ...it,
        total,
        payAmount,
        remain,
        approved,
        liveStatus: doc ? (doc.status || '') : '',
        isPaid: doc ? Boolean(doc.isPaid || doc.paidStatus === 'Đã thanh toán') : false,
        isPaymentOrderCreated: doc ? Boolean(doc.isPaymentOrderCreated) : false,
        voucherStatusLabel: doc ? formatVoucherProgressLabel(doc) : 'Không tìm thấy phiếu'
      });
    }
    return { ...b, items: enrichedItems };
  });
}

// Tính tổng số tiền đang chờ chi trong các đợt chưa chi (trừ 1 đợt cụ thể nếu đang sửa)
async function getPendingBatchPayMap(excludeBatchId = null) {
  const filter = { status: { $in: ['Đã trình', 'KTT đã duyệt', 'GĐ đã duyệt chi'] } };
  if (excludeBatchId) filter._id = { $ne: excludeBatchId };
  const activeBatches = await PaymentBatch.find(filter).select('items').lean();
  const map = new Map();
  for (const b of activeBatches) {
    for (const it of (Array.isArray(b.items) ? b.items : [])) {
      if (it.approved === false) continue;
      const amt = Number(it.payAmount || 0);
      if (amt <= 0) continue;
      const rid = String(it.requestId || '');
      if (!rid) continue;
      map.set(rid, (map.get(rid) || 0) + amt);
    }
  }
  return map;
}

// Phiếu đủ điều kiện đưa vào đợt trình (bao gồm cả phiếu đang Chờ duyệt, loại trừ tuyệt đối phiếu đã Từ chối / Đã thanh toán / Đã lập lệnh / đã khóa đủ tiền ở đợt khác)
app.get('/api/payment-batches/eligible', requireAuth, requireBatchRole(BATCH_VIEW_ROLES), async (req, res) => {
  try {
    const [list, pendingPayMap] = await Promise.all([
      PaymentRequest.find({
        isDeleted: { $ne: true },
        status: { $not: /từ chối/i },
        ...NOT_PAID_OR_ORDER_FILTER,
        ...NO_BATCH_FILTER
      }).sort({ submittedAt: -1 }).lean(),
      getPendingBatchPayMap(null)
    ]);
    const items = list
      .filter((r) => !getVoucherBlockReasonForBatch(r))
      .map((r) => {
        const rid = String(r._id);
        const payInfo = getBatchPayableInfo(r);
        const pendingInBatches = pendingPayMap.get(rid) || 0;
        const remaining = Math.max(0, payInfo.payableTotal - Number(r.paidAmount || 0) - pendingInBatches);
        return {
          _id: r._id,
          requestCode: r.requestCode,
          title: r.generalTitle || r.title,
          status: r.status || '',
          voucherStatusLabel: formatVoucherProgressLabel(r),
          isPaid: Boolean(r.isPaid || r.paidStatus === 'Đã thanh toán'),
          isPaymentOrderCreated: Boolean(r.isPaymentOrderCreated || r.paymentOrderCreated),
          isAdvanceSettlement: payInfo.isAdvanceSettlement,
          createdBy: r.createdBy,
          supplierName: r.supplierName,
          department: r.department,
          amount: payInfo.payableTotal,
          paidAmount: Number(r.paidAmount || 0) + pendingInBatches,
          remaining
        };
      })
      .filter((r) => r.remaining > 0);
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/payment-batches', requireAuth, requireBatchRole(BATCH_VIEW_ROLES), async (req, res) => {
  try {
    const batches = await PaymentBatch.find({}).sort({ createdAt: -1 }).lean();
    res.json(await enrichBatchesWithLiveStatus(batches));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/payment-batches', requireAuth, requireBatchRole(BATCH_VIEW_ROLES), async (req, res) => {
  const claimed = [];
  try {
    const rawItems = Array.isArray(req.body.items) ? req.body.items : [];
    if (rawItems.length === 0) {
      return res.status(400).json({ error: 'Vui lòng chọn ít nhất một phiếu để trình thanh toán!' });
    }
    const seen = new Set();
    for (const it of rawItems) {
      if (!mongoose.Types.ObjectId.isValid(String(it.requestId)) || seen.has(String(it.requestId))) {
        return res.status(400).json({ error: 'Danh sách phiếu không hợp lệ hoặc bị trùng!' });
      }
      seen.add(String(it.requestId));
    }

    // Kiểm tra trước toàn bộ requestIds: chặn tuyệt đối phiếu Đã lập lệnh, Đã thanh toán hoặc TTTU phải thu lại / không chi bổ sung
    const preCheckDocs = await PaymentRequest.find({ _id: { $in: [...seen] } })
      .select('requestCode title amount details isPaid paidStatus paymentStatus isPaymentOrderCreated paymentOrderCreated')
      .lean();
    const blockedList = [];
    for (const d of preCheckDocs) {
      const reason = getVoucherBlockReasonForBatch(d);
      if (reason) blockedList.push(`${d.requestCode || String(d._id)} (${reason})`);
    }
    if (blockedList.length > 0) {
      return res.status(400).json({
        error: `Không thể đưa các phiếu sau vào đợt trình thanh toán: ${blockedList.join(', ')}`,
        blockedVouchers: blockedList
      });
    }

    let code = await allocateBatchCode();
    const pendingPayMap = await getPendingBatchPayMap(null);
    const items = [];
    for (const it of rawItems) {
      const doc = await PaymentRequest.findOneAndUpdate(
        {
          _id: it.requestId,
          isDeleted: { $ne: true },
          status: { $not: /từ chối/i },
          ...NOT_PAID_OR_ORDER_FILTER,
          ...NO_BATCH_FILTER
        },
        { $set: { paymentBatchId: code } },
        { new: true }
      );
      if (!doc) {
        throw Object.assign(new Error('Có phiếu không còn đủ điều kiện (đã bị từ chối, đã lập lệnh, đã thanh toán hoặc đã nằm trong đợt khác)!'), { status: 400 });
      }
      claimed.push(doc._id);
      const total = getBatchPayableInfo(doc).payableTotal;
      const pendingOther = pendingPayMap.get(String(doc._id)) || 0;
      const remaining = Math.max(0, total - Number(doc.paidAmount || 0) - pendingOther);
      const payAmount = it.payAmount === undefined || it.payAmount === null || it.payAmount === '' ? remaining : Number(it.payAmount);
      if (!Number.isFinite(payAmount) || payAmount <= 0 || payAmount > remaining) {
        throw Object.assign(new Error(`Số tiền thanh toán đợt này của phiếu ${doc.requestCode} không hợp lệ (tối đa ${remaining.toLocaleString('vi-VN')})!`), { status: 400 });
      }
      const remainAfter = remaining - payAmount;
      // Nếu chỉ trình 1 phần (còn Để lại > 0), không khóa phiếu để vẫn chọn được phần còn lại vào đợt sau
      if (remainAfter > 0) {
        doc.paymentBatchId = '';
        await doc.save();
      }
      items.push({
        requestId: String(doc._id),
        requestCode: doc.requestCode,
        content: doc.generalTitle || doc.title,
        requester: doc.createdBy,
        beneficiary: doc.supplierName,
        total,
        payAmount,
        originalPayAmount: payAmount,
        remain: remainAfter,
        approved: true,
        approvalHistory: [],
        note: String(it.note || '')
      });
    }

    let batch = null;
    for (let attempt = 0; attempt < 5 && !batch; attempt++) {
      try {
        batch = await PaymentBatch.create({
          code,
          title: String(req.body.title || '').trim(),
          note: String(req.body.note || '').trim(),
          createdBy: { id: req.user.id, username: req.user.username, fullName: req.user.fullName, roleAtTime: req.user.role },
          items
        });
      } catch (e) {
        if (e && e.code === 11000) {
          const next = await allocateBatchCode();
          if (next === code) throw e;
          code = next;
          await PaymentRequest.updateMany({ _id: { $in: claimed } }, { $set: { paymentBatchId: code } });
          items.forEach(() => { });
        } else throw e;
      }
    }
    if (!batch) throw new Error('Không thể cấp mã đợt trình, vui lòng thử lại!');
    const totalPay = items.reduce((s, it) => s + Number(it.payAmount || 0), 0);
    await notifyBatchEvent(
      batch,
      ['ktt', 'giam_doc'],
      `💸 ${req.user.fullName || req.user.username} vừa tạo đợt trình thanh toán ${batch.code} (${items.length} phiếu — ${totalPay.toLocaleString('vi-VN')} VNĐ).`,
      req.user,
      batch.title || ''
    );
    scheduleAutoBackupOnChange('batch-create');
    res.status(201).json({ message: 'Đã tạo đợt trình thanh toán!', batch });
  } catch (err) {
    if (claimed.length) {
      await PaymentRequest.updateMany({ _id: { $in: claimed } }, { $set: { paymentBatchId: '' } }).catch(() => { });
    }
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Sửa / điều chỉnh đợt trình thanh toán (thêm/bớt phiếu kể cả phiếu đang Chờ duyệt, đổi số tiền/tên đợt — không đụng tiến trình 6 bước duyệt)
app.put('/api/payment-batches/:id', requireAuth, requireBatchRole(BATCH_VIEW_ROLES), async (req, res) => {
  const newlyClaimed = [];
  try {
    const batch = await PaymentBatch.findById(req.params.id);
    if (!batch) return res.status(404).json({ error: 'Không tìm thấy đợt trình!' });
    if (batch.status === 'Đã chi' || batch.status === 'Đã hủy') {
      return res.status(400).json({ error: 'Chỉ sửa được đợt trình chưa chi tiền!' });
    }
    const rawItems = Array.isArray(req.body.items) ? req.body.items : [];
    if (rawItems.length === 0) {
      return res.status(400).json({ error: 'Đợt trình phải có ít nhất một phiếu!' });
    }
    const seen = new Set();
    for (const it of rawItems) {
      if (!mongoose.Types.ObjectId.isValid(String(it.requestId)) || seen.has(String(it.requestId))) {
        return res.status(400).json({ error: 'Danh sách phiếu không hợp lệ hoặc bị trùng!' });
      }
      seen.add(String(it.requestId));
    }

    // Kiểm tra trước toàn bộ requestIds: chặn tuyệt đối phiếu Đã lập lệnh, Đã thanh toán hoặc TTTU phải thu lại / không chi bổ sung
    const preCheckDocs = await PaymentRequest.find({ _id: { $in: [...seen] } })
      .select('requestCode title amount details isPaid paidStatus paymentStatus isPaymentOrderCreated paymentOrderCreated')
      .lean();
    const blockedList = [];
    for (const d of preCheckDocs) {
      const reason = getVoucherBlockReasonForBatch(d);
      if (reason) blockedList.push(`${d.requestCode || String(d._id)} (${reason})`);
    }
    if (blockedList.length > 0) {
      return res.status(400).json({
        error: `Không thể đưa các phiếu sau vào đợt trình thanh toán: ${blockedList.join(', ')}`,
        blockedVouchers: blockedList
      });
    }

    const oldIds = new Set(batch.items.map((i) => String(i.requestId)));
    const newItems = [];

    for (const it of rawItems) {
      const reqId = String(it.requestId);
      const alreadyInBatch = oldIds.has(reqId);
      let doc = null;

      if (alreadyInBatch) {
        doc = await PaymentRequest.findOne({
          _id: reqId,
          isDeleted: { $ne: true },
          status: { $not: /từ chối/i },
          ...NOT_PAID_OR_ORDER_FILTER
        });
        if (doc && doc.paymentBatchId !== batch.code) {
          doc.paymentBatchId = batch.code;
          await doc.save();
        }
      } else {
        doc = await PaymentRequest.findOneAndUpdate(
          {
            _id: reqId,
            isDeleted: { $ne: true },
            status: { $not: /từ chối/i },
            ...NOT_PAID_OR_ORDER_FILTER,
            ...NO_BATCH_FILTER
          },
          { $set: { paymentBatchId: batch.code } },
          { new: true }
        );
        if (doc) newlyClaimed.push(doc._id);
      }

      if (!doc) {
        throw Object.assign(new Error('Có phiếu không còn đủ điều kiện (đã bị từ chối, đã lập lệnh, đã thanh toán hoặc đã nằm trong đợt khác)!'), { status: 400 });
      }

      const total = getBatchPayableInfo(doc).payableTotal;
      const remaining = Math.max(0, total - Number(doc.paidAmount || 0));
      const payAmount = it.payAmount === undefined || it.payAmount === null || it.payAmount === '' ? remaining : Number(it.payAmount);
      if (!Number.isFinite(payAmount) || payAmount <= 0 || payAmount > remaining) {
        throw Object.assign(new Error(`Số tiền thanh toán đợt này của phiếu ${doc.requestCode} không hợp lệ (tối đa ${remaining})!`), { status: 400 });
      }

      newItems.push({
        requestId: String(doc._id),
        requestCode: doc.requestCode,
        content: doc.generalTitle || doc.title,
        requester: doc.createdBy,
        beneficiary: doc.supplierName,
        total,
        payAmount,
        remain: remaining - payAmount,
        note: String(it.note || '')
      });
    }

    // Trả lại các phiếu bị bỏ ra khỏi đợt (không thay đổi status hay tiến trình duyệt)
    const removedIds = [...oldIds].filter((id) => !seen.has(id));
    if (removedIds.length > 0) {
      await PaymentRequest.updateMany(
        { _id: { $in: removedIds }, paymentBatchId: batch.code },
        { $set: { paymentBatchId: '' } }
      );
    }

    if (req.body.title !== undefined) batch.title = String(req.body.title || '').trim();
    if (req.body.note !== undefined) batch.note = String(req.body.note || '').trim();
    batch.items = newItems;
    // Khi điều chỉnh đợt, reset bước duyệt đợt về 'Đã trình' để KTT & GĐ xem lại
    batch.status = 'Đã trình';
    batch.kttApprovedAt = null;
    batch.kttApprovedBy = '';
    batch.gdApprovedAt = null;
    batch.gdApprovedBy = '';
    await batch.save();

    const totalPay = newItems.reduce((s, it) => s + Number(it.payAmount || 0), 0);
    await notifyBatchEvent(
      batch,
      ['ktt', 'giam_doc'],
      `✏️ ${req.user.fullName || req.user.username} vừa điều chỉnh đợt trình ${batch.code} (${newItems.length} phiếu — ${totalPay.toLocaleString('vi-VN')} VNĐ).`,
      req.user,
      batch.title || ''
    );
    scheduleAutoBackupOnChange('batch-update');
    res.json({ message: 'Đã cập nhật đợt trình thanh toán!', batch });
  } catch (err) {
    if (newlyClaimed.length) {
      await PaymentRequest.updateMany({ _id: { $in: newlyClaimed } }, { $set: { paymentBatchId: '' } }).catch(() => { });
    }
    res.status(err.status || 500).json({ error: err.message });
  }
});

// KTT duyệt đợt / Giám đốc duyệt chi trực tiếp trên đợt trình
app.put('/api/payment-batches/:id/approve', requireAuth, requireBatchRole(['ktt', 'giam_doc', 'admin']), async (req, res) => {
  try {
    const batch = await PaymentBatch.findById(req.params.id);
    if (!batch) return res.status(404).json({ error: 'Không tìm thấy đợt trình!' });
    if (batch.status === 'Đã chi' || batch.status === 'Đã hủy') {
      return res.status(400).json({ error: 'Đợt trình đã chi hoặc đã hủy, không thể duyệt!' });
    }

    const roleNorm = normKey(req.user.role);
    const actorName = req.user.fullName || req.user.username || '';
    const comment = String(req.body?.comment || '').trim();
    const now = new Date();
    const isKttStep = roleNorm === 'ktt' || (roleNorm === 'admin' && batch.status === 'Đã trình');
    const isGdStep = !isKttStep && (roleNorm === 'giam_doc' || roleNorm === 'admin');

    if (!isKttStep && !isGdStep) {
      return res.status(403).json({ error: 'Bạn không có quyền duyệt đợt trình này!' });
    }
    if (isKttStep && batch.status !== 'Đã trình') {
      return res.status(400).json({ error: 'Đợt trình đã được KTT duyệt trước đó!' });
    }
    if (isGdStep && batch.status === 'GĐ đã duyệt chi') {
      return res.status(400).json({ error: 'Đợt trình đã được Giám đốc duyệt chi!' });
    }

    // Xử lý duyệt chi linh hoạt từng dòng (bỏ tích hoãn sang đợt sau hoặc giảm số tiền thanh toán đợt này)
    const incomingItems = Array.isArray(req.body?.items) ? req.body.items : null;
    const itemOverrideMap = new Map();
    if (incomingItems) {
      incomingItems.forEach((ov) => {
        if (ov && ov.requestId) itemOverrideMap.set(String(ov.requestId), ov);
      });
    }

    const stepLabel = isKttStep ? 'KTT' : 'Giám đốc';
    const unlockedIds = [];
    const lockedIds = [];
    const changes = [];
    let approvedCount = 0;
    let deferredCount = 0;
    let adjustedCount = 0;

    // Chuẩn hóa lại số tiền chi bổ sung cho các phiếu TTTU nằm trong đợt cũ (nếu có) trước khi duyệt
    const batchReqIds = batch.items.map((x) => String(x.requestId || '')).filter((x) => mongoose.Types.ObjectId.isValid(x));
    const batchReqDocs = batchReqIds.length
      ? await PaymentRequest.find({ _id: { $in: batchReqIds } }).select('title amount details').lean()
      : [];
    const batchReqById = new Map(batchReqDocs.map((d) => [String(d._id), d]));

    for (const it of batch.items) {
      const rid = String(it.requestId || '');
      const liveDoc = batchReqById.get(rid);
      if (liveDoc && isAdvanceSettlementDoc(liveDoc)) {
        const payInfo = getBatchPayableInfo(liveDoc);
        if (payInfo.payableTotal <= 0) {
          it.total = 0;
          it.payAmount = 0;
          it.remain = 0;
          it.approved = false;
        } else if (Number(it.total || 0) !== payInfo.payableTotal) {
          const wasFull = Number(it.payAmount || 0) >= Number(it.total || 0) || Number(it.remain || 0) === 0;
          it.total = payInfo.payableTotal;
          it.payAmount = it.approved !== false
            ? (wasFull ? payInfo.payableTotal : Math.min(Number(it.payAmount || 0), payInfo.payableTotal))
            : 0;
          it.remain = Math.max(0, payInfo.payableTotal - it.payAmount);
        }
      }
      const oldPay = Number(it.payAmount || 0);
      const oldRemain = Number(it.remain || 0);
      const oldApproved = it.approved !== false && oldPay > 0;
      const maxAllowed = Math.min(Number(it.total || 0), oldPay + oldRemain);

      if (it.originalPayAmount === null || it.originalPayAmount === undefined) {
        it.originalPayAmount = oldPay;
      }

      if (itemOverrideMap.has(rid)) {
        const ov = itemOverrideMap.get(rid);
        const wantApproved = ov.approved !== false;
        let nextPay = wantApproved ? Number(ov.payAmount) : 0;
        if (!Number.isFinite(nextPay) || nextPay < 0 || nextPay > maxAllowed) {
          return res.status(400).json({
            error: `Số tiền duyệt chi của phiếu ${it.requestCode || rid} không hợp lệ (phải từ 0 đến ${maxAllowed.toLocaleString('vi-VN')} VNĐ)!`
          });
        }
        const finalApproved = wantApproved && nextPay > 0;
        if (!finalApproved) nextPay = 0;
        const nextRemain = Math.max(0, maxAllowed - nextPay);

        if (finalApproved !== oldApproved || nextPay !== oldPay) {
          let action = 'adjusted';
          if (!finalApproved && oldApproved) action = 'deferred';
          else if (finalApproved && !oldApproved) action = 'restored';
          else if (nextPay < oldPay) action = 'reduced';

          const entry = {
            at: now,
            by: actorName,
            role: roleNorm,
            step: stepLabel,
            action,
            fromAmount: oldPay,
            toAmount: nextPay,
            remain: nextRemain
          };
          if (!Array.isArray(it.approvalHistory)) it.approvalHistory = [];
          it.approvalHistory.push(entry);
          changes.push({ requestCode: it.requestCode || rid, ...entry });
          if (action === 'reduced' || action === 'adjusted') adjustedCount++;
        }

        it.approved = finalApproved;
        it.payAmount = nextPay;
        it.remain = nextRemain;
      }

      if (it.approved === false || Number(it.payAmount || 0) <= 0) {
        deferredCount++;
        unlockedIds.push(rid);
      } else {
        approvedCount++;
        if (Number(it.remain || 0) > 0) {
          // Duyệt chi 1 phần (Để lại > 0) -> mở khóa phiếu để vẫn chọn được phần còn lại vào đợt sau
          unlockedIds.push(rid);
        } else {
          lockedIds.push(rid);
        }
      }
    }

    // Mở khóa các phiếu bị bỏ tích hoặc còn Để lại > 0
    if (unlockedIds.length > 0) {
      await PaymentRequest.updateMany(
        { _id: { $in: unlockedIds }, paymentBatchId: batch.code },
        { $set: { paymentBatchId: '' } }
      );
    }
    if (lockedIds.length > 0) {
      await PaymentRequest.updateMany(
        { _id: { $in: lockedIds }, ...NO_BATCH_FILTER },
        { $set: { paymentBatchId: batch.code } }
      );
    }

    const totalPay = (batch.items || []).reduce((s, it) => s + (it.approved === false ? 0 : Number(it.payAmount || 0)), 0);
    if (!Array.isArray(batch.approvalLogs)) batch.approvalLogs = [];
    batch.approvalLogs.push({
      at: now,
      by: actorName,
      role: roleNorm,
      step: stepLabel,
      comment,
      approvedCount,
      deferredCount,
      adjustedCount,
      totalPayAmount: totalPay,
      changes
    });
    batch.markModified('items');
    batch.markModified('approvalLogs');

    const summarySuffix = deferredCount > 0 || adjustedCount > 0
      ? ` (duyệt ${approvedCount} phiếu${deferredCount ? `, hoãn ${deferredCount} phiếu` : ''}${adjustedCount ? `, điều chỉnh tiền ${adjustedCount} phiếu` : ''} — ${totalPay.toLocaleString('vi-VN')} VNĐ)`
      : ` (${approvedCount} phiếu — ${totalPay.toLocaleString('vi-VN')} VNĐ)`;

    if (isKttStep) {
      batch.status = 'KTT đã duyệt';
      batch.kttApprovedAt = now;
      batch.kttApprovedBy = actorName;
      if (comment) batch.approvalComment = comment;
      await batch.save();
      await notifyBatchEvent(
        batch,
        ['giam_doc', 'kt_thanhtoan'],
        `✅ KTT (${actorName}) đã duyệt đợt trình ${batch.code}${summarySuffix}, chờ Giám đốc duyệt chi.`,
        req.user,
        comment
      );
      scheduleAutoBackupOnChange('batch-approve-ktt');
      return res.json({ message: `KTT đã duyệt đợt ${batch.code}!`, batch });
    }

    batch.status = 'GĐ đã duyệt chi';
    batch.gdApprovedAt = now;
    batch.gdApprovedBy = actorName;
    if (comment) batch.approvalComment = comment;
    await batch.save();
    await notifyBatchEvent(
      batch,
      ['kt_thanhtoan', 'ktt'],
      `✅ Giám đốc (${actorName}) đã duyệt chi đợt trình ${batch.code}${summarySuffix}.`,
      req.user,
      comment
    );
    scheduleAutoBackupOnChange('batch-approve-gd');
    return res.json({ message: `Giám đốc đã duyệt chi đợt ${batch.code}!`, batch });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Ghi nhận chi tiền cho cả đợt
app.put('/api/payment-batches/:id/pay', requireAuth, requireBatchRole(BATCH_PAY_ROLES), async (req, res) => {
  try {
    const batch = await PaymentBatch.findOneAndUpdate(
      { _id: req.params.id, status: { $in: ['Đã trình', 'KTT đã duyệt', 'GĐ đã duyệt chi'] } },
      { $set: { status: 'Đã chi', paidAt: new Date(), paidBy: req.user.username } },
      { new: true }
    );
    if (!batch) {
      return res.status(400).json({ error: 'Không tìm thấy đợt trình hoặc đợt đã được xử lý!' });
    }
    const today = getVietnamDateAndTime().dateStr;
    for (const it of batch.items) {
      const doc = await PaymentRequest.findById(it.requestId);
      if (!doc) continue;
      if (doc.paymentBatchId === batch.code) {
        doc.paymentBatchId = '';
      }
      const payInfo = getBatchPayableInfo(doc);
      const targetPayable = payInfo.payableTotal;
      let payNow = it.approved === false ? 0 : Number(it.payAmount || 0);
      if (payInfo.isAdvanceSettlement) {
        payNow = targetPayable > 0 ? Math.min(payNow, targetPayable) : 0;
      }
      if (payNow <= 0) {
        await doc.save();
        continue;
      }
      const paid = Number(doc.paidAmount || 0) + payNow;
      doc.paidAmount = paid;
      if (paid >= targetPayable && targetPayable > 0) {
        doc.isPaid = true;
        doc.paidStatus = 'Đã thanh toán';
        doc.paidDate = today;
      }
      await doc.save();
    }
    scheduleAutoBackupOnChange('batch-pay');
    res.json({ message: 'Đã ghi nhận chi tiền cho đợt trình!', batch });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Hủy đợt chưa chi: trả phiếu về trạng thái tự do
app.delete('/api/payment-batches/:id', requireAuth, requireBatchRole(BATCH_VIEW_ROLES), async (req, res) => {
  try {
    const batch = await PaymentBatch.findById(req.params.id);
    if (!batch) return res.status(404).json({ error: 'Không tìm thấy đợt trình!' });
    if (batch.status === 'Đã chi' || batch.status === 'Đã hủy') {
      return res.status(400).json({ error: 'Chỉ hủy được đợt trình chưa chi tiền!' });
    }
    const isAdmin = normKey(req.user.role) === 'admin';
    if (!isAdmin && batch.createdBy.username !== req.user.username) {
      return res.status(403).json({ error: 'Chỉ người tạo đợt hoặc admin mới được hủy đợt!' });
    }
    await PaymentRequest.updateMany(
      { _id: { $in: batch.items.map((i) => i.requestId) }, paymentBatchId: batch.code },
      { $set: { paymentBatchId: '' } }
    );
    batch.status = 'Đã hủy';
    await batch.save();
    scheduleAutoBackupOnChange('batch-cancel');
    res.json({ message: 'Đã hủy đợt trình!', batch });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Xuất danh sách theo mẫu "Thống kê các khoản thanh toán" (CSV mở được bằng Excel)
app.get('/api/payment-batches/:id/export', requireAuth, requireBatchRole(BATCH_VIEW_ROLES), async (req, res) => {
  try {
    const rawBatch = await PaymentBatch.findById(req.params.id).lean();
    if (!rawBatch) return res.status(404).json({ error: 'Không tìm thấy đợt trình!' });
    const [batch] = await enrichBatchesWithLiveStatus([rawBatch]);
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
      ['THỐNG KÊ CÁC KHOẢN THANH TOÁN'].map(esc).join(','),
      [`Đợt ${batch.code}${batch.title ? ' - ' + batch.title : ''} (ĐVT: Đồng)`].map(esc).join(','),
      ['STT', 'MÃ PHIẾU', 'NỘI DUNG THANH TOÁN', 'TRẠNG THÁI PHIẾU', 'NGƯỜI ĐỀ NGHỊ', 'ĐƠN VỊ THỤ HƯỞNG', 'TỔNG', 'THANH TOÁN ĐỢT NÀY', 'ĐỂ LẠI', 'GHI CHÚ'].map(esc).join(',')
    ];
    batch.items.forEach((it, i) => {
      lines.push([i + 1, it.requestCode || '', it.content, it.voucherStatusLabel || '', it.requester, it.beneficiary, it.total, it.payAmount, it.remain, it.note].map(esc).join(','));
    });
    const sum = (k) => batch.items.reduce((s, it) => s + Number(it[k] || 0), 0);
    lines.push(['', '', 'CỘNG', '', '', '', sum('total'), sum('payAmount'), sum('remain'), ''].map(esc).join(','));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${batch.code}.csv"`);
    res.send('\uFEFF' + lines.join('\r\n'));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/requests/:id/restore', requireAuth, async (req, res) => {
  try {
    const existing = await PaymentRequest.findById(req.params.id).lean();
    if (!existing) {
      return res.status(404).json({ error: 'Không tìm thấy phiếu cần khôi phục!' });
    }
    const isAdmin = normKey(req.user.role) === 'admin';
    if (!isAdmin && !isRequestCreator(existing, getActor(req.user))) {
      return res.status(403).json({ error: 'Chỉ người lập phiếu hoặc admin mới được khôi phục phiếu này!' });
    }
    const restored = await PaymentRequest.findByIdAndUpdate(
      req.params.id,
      {
        isDeleted: false,
        deletedAt: null,
        deletedBy: null
      },
      { new: true }
    );
    if (!restored) {
      return res.status(404).json({ error: 'Không tìm thấy phiếu cần khôi phục!' });
    }
    scheduleAutoBackupOnChange('restore-trash');
    res.json({ message: 'Đã khôi phục phiếu thành công!', request: restored });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

async function seedUsers() {
  try {
    const adminDefaultPassword = process.env.DEFAULT_ADMIN_PASSWORD;
    if (!adminDefaultPassword) {
      console.warn('Bỏ qua seed admin: chưa cấu hình biến môi trường DEFAULT_ADMIN_PASSWORD');
      return;
    }

    const defaultUsers = [
      {
        username: 'admin',
        password: adminDefaultPassword,
        fullName: 'Quản Trị Hệ Thống'
        // Giữ nguyên các trường khác đang có trên dòng 781 của bạn (ví dụ department, role...)
      }
    ];

    for (let u of defaultUsers) {
      const { password, ...restUserFields } = u;
      await User.findOneAndUpdate(
        { username: u.username },
        {
          $set: restUserFields,
          $setOnInsert: { password: hashPassword(password) }
        },
        { upsert: true, new: true }
      );
    }
  } catch (err) {
    console.error('Lỗi khởi tạo tài khoản:', err.message);
  }
}
seedUsers();

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`🚀 Server đang chạy tại cổng http://localhost:${PORT}`);
});

