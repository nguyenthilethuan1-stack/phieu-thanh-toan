require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');

const EXPORT_DIR = path.resolve(__dirname, '..', 'export-data');

const STANDARD_DEPARTMENTS = [
  'Phòng Kỹ Thuật',
  'Phòng Kế Toán',
  'Phòng Hành Chính - Nhân Sự',
  'Phòng Kinh Doanh',
  'Ban Giám Đốc'
];

function serializeDoc(val) {
  if (val === null || val === undefined) return val;
  if (val instanceof mongoose.Types.ObjectId) return val.toString();
  if (val instanceof Date) return val.toISOString();
  if (Array.isArray(val)) return val.map(serializeDoc);
  if (typeof val === 'object') {
    if (val._bsontype === 'ObjectId' || val._bsontype === 'ObjectID') {
      return val.toString();
    }
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = serializeDoc(v);
    }
    return out;
  }
  return val;
}

const FILE_NAME_MAP = {
  paymentrequests: 'requests.json',
  paymentbatches: 'payment-batches.json',
  users: 'users.json',
  notifications: 'notifications.json'
};

async function run() {
  const uri = process.env.MONGO_URI;
  if (!uri) {
    throw new Error('Chưa cấu hình MONGO_URI trong backend-phieu/.env');
  }

  fs.mkdirSync(EXPORT_DIR, { recursive: true });
  await mongoose.connect(uri);
  const db = mongoose.connection.db;

  const collections = await db.listCollections().toArray();
  const manifest = {
    exportedAt: new Date().toISOString(),
    database: db.databaseName,
    collections: []
  };

  for (const colInfo of collections) {
    const colName = colInfo.name;
    if (colName.startsWith('system.')) continue;

    const rawDocs = await db.collection(colName).find({}).toArray();
    const docs = rawDocs.map(serializeDoc);
    const fileName = FILE_NAME_MAP[colName] || `${colName}.json`;
    const outPath = path.join(EXPORT_DIR, fileName);

    fs.writeFileSync(outPath, JSON.stringify(docs, null, 2), 'utf8');
    manifest.collections.push({
      collection: colName,
      file: fileName,
      count: docs.length
    });
    console.log(`✅ Đã xuất ${colName} (${docs.length} bản ghi) -> export-data/${fileName}`);
  }

  // Xuất thêm danh sách phòng ban chuẩn (hiện khai báo trong server.js)
  const deptDocs = STANDARD_DEPARTMENTS.map((name, idx) => ({
    _id: `dept_${idx + 1}`,
    name
  }));
  fs.writeFileSync(path.join(EXPORT_DIR, 'departments.json'), JSON.stringify(deptDocs, null, 2), 'utf8');
  manifest.collections.push({
    collection: 'departments (static)',
    file: 'departments.json',
    count: deptDocs.length
  });
  console.log(`✅ Đã xuất departments (${deptDocs.length} bản ghi) -> export-data/departments.json`);

  fs.writeFileSync(path.join(EXPORT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  console.log(`📦 Hoàn tất xuất dữ liệu vào thư mục: ${EXPORT_DIR}`);
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error('❌ Lỗi xuất dữ liệu MongoDB:', err.message || err);
  process.exit(1);
});
