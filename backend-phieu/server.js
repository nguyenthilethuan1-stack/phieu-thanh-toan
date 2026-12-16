require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();
app.use(cors());
app.use(express.json({ limit: '200mb' }));
app.use(express.urlencoded({ limit: '200mb', extended: true }));
const APPS_SCRIPT_URL =
  process.env.GOOGLE_APPS_SCRIPT_URL ||
  'https://script.google.com/macros/s/AKfycbxW8msuUT4zR8Z41k1dWCItlcTy3gt-VOiV20nAc1Ij_Wg6aw3PPo2hvDwsp6dugtcJ/exec';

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
const upload = multer({ storage: storage });

// Cho phép truy cập công khai thư mục uploads qua đường dẫn tĩnh HTTP
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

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
  amount: { type: Number, required: true },
  costType: { type: String, required: true },
  department: { type: String, required: true },
  supplierName: { type: String, required: true },
  bankAccount: { type: String, required: true },
  description: { type: String },
  details: [paymentDetailSchema],
  attachments: [attachmentSchema],
  status: { type: String, default: '1. Chờ Trưởng Bộ phận duyệt' },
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
  deletedBy: { type: String, default: null }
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
// --- API HỆ THỐNG ---
app.get('/api/departments', (req, res) => {
  res.json(STANDARD_DEPARTMENTS);
});

app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const user = await User.findOne({ username, password });
    if (user) {
      res.json({ success: true, user });
    } else {
      res.status(401).json({ error: 'Tên đăng nhập hoặc mật khẩu không đúng!' });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/users', async (req, res) => {
  try {
    const users = await User.find().select('-password');
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/users', async (req, res) => {
  try {
    const { username, password, fullName, department, role, managerId, zaloPhone } = req.body;
    const existing = await User.findOne({ username });
    if (existing) {
      return res.status(400).json({ error: 'Tên đăng nhập đã tồn tại!' });
    }
    const newUser = new User({
      username,
      password,
      fullName,
      department,
      role,
      managerId,
      zaloPhone: normalizeVnPhone(zaloPhone || '')
    });
    await newUser.save();
    res.status(201).json({ message: 'Tạo tài khoản thành công!', user: newUser });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/users/:id', async (req, res) => {
  try {
    await User.findByIdAndDelete(req.params.id);
    res.json({ message: 'Xóa tài khoản thành công!' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/users/:username/change-password', async (req, res) => {
  try {
    const { username } = req.params;
    const { oldPassword, newPassword } = req.body;
    const user = await User.findOne({ username });
    if (!user) {
      return res.status(404).json({ error: 'Không tìm thấy người dùng!' });
    }
    if (user.password !== oldPassword) {
      return res.status(400).json({ error: 'Mật khẩu cũ không chính xác!' });
    }
    user.password = newPassword;
    await user.save();
    res.json({ message: 'Đổi mật khẩu thành công!' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/requests', async (req, res) => {
  try {
    const {
      title, amount, costType, department, supplierName, bankAccount,
      description, details, attachments, driveAttachments, createdBy, requestCode: preferredCode
    } = req.body;

    let requestCode = await resolveRequestCode(department, preferredCode);
    let savedRequest = null;

    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const newRequest = new PaymentRequest({
          requestCode,
          title, amount, costType, department, supplierName, bankAccount, description,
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

app.put('/api/requests/:id', async (req, res) => {
  try {
    const {
      title, amount, costType, department, supplierName, bankAccount,
      description, details, attachments
    } = req.body;
    const existingRequest = await PaymentRequest.findById(req.params.id);
    if (!existingRequest) {
      return res.status(404).json({ error: 'Không tìm thấy phiếu thanh toán!' });
    }
    if (!existingRequest.status.includes('1. Chờ Trưởng Bộ phận')) {
      return res.status(400).json({ error: 'Phiếu đã được cấp trên duyệt, không thể chỉnh sửa!' });
    }
    const cleanedDetails = Array.isArray(details)
      ? stripBase64FromDetailsForMongo(details)
      : details;
    const updatedRequest = await PaymentRequest.findByIdAndUpdate(
      req.params.id,
      { title, amount, costType, department, supplierName, bankAccount, description, details: cleanedDetails, attachments: sanitizeAttachmentsForMongo(attachments || []) },
      { new: true }
    );
    const filesToSync = [];
    if (Array.isArray(req.body?.driveAttachments)) {
      filesToSync.push(...req.body.driveAttachments);
    }
    if (Array.isArray(req.body?.details)) {
      for (const row of req.body.details) {
        if (Array.isArray(row?.attachments)) {
          for (const att of row.attachments) {
            if (att && (att.dataUrl || att.data || att.base64)) {
              filesToSync.push(att);
            }
          }
        }
      }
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
    res.json({ message: 'Cập nhật nội dung phiếu thành công!', request: updatedRequest });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/requests', async (req, res) => {
  try {
    const { role, department, username, status, departmentFilter, onlyDeleted } = req.query;
    let query = {};

    if (onlyDeleted === 'true') {
      query.isDeleted = true;
    } else {
      query.isDeleted = { $ne: true };
    }

    if (role === 'nhanvien') {
      const user = await User.findOne({ username });
      if (user) {
        query.createdBy = { $in: [user.fullName, username] };
      } else {
        query.createdBy = username;
      }
    } else if (role === 'tbp') {
      if (department) {
        query.department = { $regex: new RegExp('^' + department.trim() + '$', 'i') };
      } else {
        query.department = 'KHÔNG_CÓ_BỘ_PHẬN';
      }
    }

    if (departmentFilter && role !== 'tbp') {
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

app.put('/api/users/:id', async (req, res) => {
  try {
    const { username, password, fullName, department, role, managerId, zaloPhone } = req.body;
    const updateData = {};

    if (username !== undefined) updateData.username = username;
    if (password) updateData.password = password;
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

app.put('/api/requests/:id/paid-status', async (req, res) => {
  try {
    const { paidStatus, paidDate } = req.body;
    const updatedRequest = await PaymentRequest.findByIdAndUpdate(
      req.params.id,
      { paidStatus, paidDate },
      { new: true }
    );
    if (!updatedRequest) {
      return res.status(404).json({ error: 'Không tìm thấy phiếu thanh toán!' });
    }
    scheduleAutoBackupOnChange('paid-status');
    res.json({ message: 'Cập nhật trạng thái thanh toán thành công!', request: updatedRequest });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
// Lấy số phiếu tiếp theo theo phòng ban + tháng hiện tại trên toàn bộ database (không lọc theo user)
app.get('/api/next-request-code', async (req, res) => {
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
app.put('/api/requests/:id/approve', async (req, res) => {
  try {
    const { id } = req.params;
    const { action, comment, userRole, username, userName } = req.body;
    const reqDoc = await PaymentRequest.findById(id);
    if (!reqDoc) {
      return res.status(404).json({ error: 'Không tìm thấy phiếu thanh toán!' });
    }

    const now = new Date();
    let currentStatus = reqDoc.status || '';
    let isKyThuat = (reqDoc.department || '').toLowerCase().includes('kỹ thuật');
    const roleNorm = String(userRole || req.body.role || '').trim().toLowerCase();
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

// API Upload file lẻ trả về đường dẫn URL công khai
app.post('/api/upload', upload.array('files'), (req, res) => {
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

app.delete('/api/requests/:id', async (req, res) => {
  try {
    if (req.query.hard === 'true') {
      const deletedHard = await PaymentRequest.findByIdAndDelete(req.params.id);
      if (!deletedHard) {
        return res.status(404).json({ error: 'Không tìm thấy phiếu cần xóa hẳn!' });
      }
      scheduleAutoBackupOnChange('delete-hard');
      return res.json({ message: 'Đã xóa hẳn phiếu khỏi hệ thống!' });
    }

    const deletedBy = req.body?.deletedBy || req.query?.deletedBy || 'admin';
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
app.post('/api/backup/drive', async (req, res) => {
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
app.post('/api/requests/restore-backup', async (req, res) => {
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

app.put('/api/requests/:id/restore', async (req, res) => {
  try {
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
          $setOnInsert: { password: password }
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

