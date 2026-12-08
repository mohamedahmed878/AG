import express from 'express';
import mongoose from 'mongoose';
import crypto from 'node:crypto';

const app = express();
app.use(express.json());

/* ---------- الاتصال بقاعدة البيانات (مخزّن لإعادة الاستخدام على Vercel) ---------- */
const g = globalThis;
g._mongo ||= { conn: null, promise: null };
async function connect() {
  if (g._mongo.conn) return g._mongo.conn;
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI غير مضبوط');
  g._mongo.promise ||= mongoose.connect(process.env.MONGODB_URI, {
    bufferCommands: false,
    serverSelectionTimeoutMS: 8000,
  });
  try {
    g._mongo.conn = await g._mongo.promise;
  } catch (e) {
    g._mongo.promise = null;
    throw e;
  }
  return g._mongo.conn;
}

/* ---------- النماذج ---------- */
const Supplier = mongoose.models.Supplier || mongoose.model('Supplier', new mongoose.Schema({
  name: { type: String, required: true, trim: true },       // اسم المورد
  phone: { type: String, default: '', trim: true },
  address: { type: String, default: '', trim: true },
  notes: { type: String, default: '', trim: true },
}, { timestamps: true }));

const Product = mongoose.models.Product || mongoose.model('Product', new mongoose.Schema({
  name: { type: String, required: true, trim: true },       // صنف البضاعة
  barcode: { type: String, default: '', trim: true },       // كود / باركود القطعة
  category: { type: String, default: '', trim: true },      // القسم (غسالات، ثلاجات...)
  brand: { type: String, default: '', trim: true },         // الماركة
  size: { type: String, default: '', trim: true },          // الحجم / الشكل / الموديل
  salePrice: { type: Number, default: 0, min: 0 },          // سعر البيع للمستخدم العادي
  maxDiscountPct: { type: Number, default: 0, min: 0, max: 100 }, // أقصى خصم مسموح للمستخدم العادي ٪
  quantity: { type: Number, required: true, min: 0 },       // العدد
  receiver: { type: String, default: '', trim: true },      // المستلم
  unitPrice: { type: Number, required: true, min: 0 },     // سعر القطعة
  receivedAt: { type: Date, default: Date.now },            // تاريخ استلام البضاعة
  sold: { type: Number, default: 0, min: 0 },               // المباع
  supplier: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier', default: null }, // المورد
}, { timestamps: true }));

const Sale = mongoose.models.Sale || mongoose.model('Sale', new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
  productName: String,          // صنف البضاعة
  qty: Number,                  // العدد
  unitPrice: Number,            // سعر القطعة
  priceDiff: Number,            // فرق سعر البيع (للقطعة)
  totalAfterDiff: Number,       // اجمالي السعر بعد زيادة الفرق
  months: Number,               // مدة التقسيط
  ratePct: Number,              // نسبة الفائدة
  totalAfterInterest: Number,   // اجمالي السعر بعد اضافة الفائدة
  monthly: Number,              // قيمة القسط الشهري
  soldAt: { type: Date, default: Date.now }, // تاريخ بيع الصنف
  formNumber: String,           // رقم الاستمارة (مشترك بين أصناف نفس الاستمارة)
  itemNo: { type: Number, index: true },         // رقم تسلسلي مميز لكل صنف (مختلف عن أي صنف تاني)
  groupId: { type: String, default: '', index: true }, // معرّف يجمع أصناف نفس الاستمارة
  customerName: String,         // اسم العميل
  address: { type: String, default: '' },        // العنوان
  phones: { type: [String], default: [] },       // أرقام الموبايل (رقمين على الأقل)
  employer: { type: String, default: '' },       // جهة العمل التابع لها
  firstDueAt: { type: Date, default: null },     // موعد أول قسط (لو فاضي: بعد شهر من البيع)
  payMethod: { type: String, enum: ['cash', 'transfer'], default: 'cash' }, // طريقة الدفع: نقداً / تحويل
  lateFeePerDay: { type: Number, default: 0, min: 0 }, // غرامة التأخير عن كل يوم (بعد 48 ساعة من موعد القسط)
  receivedAt: Date,             // تاريخ استلام البضاعة (وقت البيع)
  supplierName: String,         // اسم المورد (وقت البيع)
  payments: { type: [{ _id: false, n: Number, paidAt: Date }], default: [] }, // الأقساط المدفوعة
}, { timestamps: true }));

// عدّاد تسلسلي ذري (بيضمن إن كل صنف ياخد رقم مختلف حتى لو لاب توبين بيبيعوا مع بعض)
const Counter = mongoose.models.Counter || mongoose.model('Counter', new mongoose.Schema({
  _id: String,
  seq: { type: Number, default: 0 },
}));
async function nextItemNos(count) {
  let c = await Counter.findOneAndUpdate({ _id: 'saleItem' }, { $inc: { seq: count } }, { new: true, upsert: true });
  // أول مرة: ابدأ بعد أكبر رقم موجود فعلاً في المبيعات القديمة
  if (c.seq === count) {
    const top = await Sale.findOne({ itemNo: { $exists: true } }).sort({ itemNo: -1 }).select('itemNo').lean();
    if (top?.itemNo) c = await Counter.findOneAndUpdate({ _id: 'saleItem' }, { $inc: { seq: top.itemNo } }, { new: true });
  }
  const end = c.seq;
  return Array.from({ length: count }, (_, i) => end - count + 1 + i);
}

// الأجهزة المطلوبة (طلبات توفير أجهزة)
const Request = mongoose.models.Request || mongoose.model('Request', new mongoose.Schema({
  name: { type: String, required: true, trim: true },       // الجهاز المطلوب
  qty: { type: Number, default: 1, min: 1 },
  note: { type: String, default: '', trim: true },
  requestedBy: { type: String, default: '' },
  status: { type: String, enum: ['requested', 'price_asked', 'purchased', 'shipped', 'not_found', 'done'], default: 'requested' }, // متابعة الطلب
  quotedPrice: { type: Number, default: 0, min: 0 },        // سعر المنتج اللي اتسأل عنه
  alternative: { type: String, default: '', trim: true },   // البديل لو الجهاز ما اتلقاش
  done: { type: Boolean, default: false },                  // تم توفيره (status = done)
  doneAt: { type: Date, default: null },
}, { timestamps: true }));

// مستخدمو النظام (غير الأدمن): كود دخول + باسورد + مهام + صلاحيات
const User = mongoose.models.User || mongoose.model('User', new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  code: { type: String, required: true, unique: true, trim: true, lowercase: true }, // كود الدخول
  salt: { type: String, required: true },
  passHash: { type: String, required: true },
  task: { type: String, default: '', trim: true },           // المهام المكلف بها
  permissions: { type: [String], default: [] },
  active: { type: Boolean, default: true },
}, { timestamps: true }));

/* ---------- أدوات ---------- */
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const h = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((e) => res.status(e.status || 500).json({ error: e.message || 'حدث خطأ' }));

function calc(unit, qty, diff, rate, months) {
  const totalAfterDiff = r2((unit + diff) * qty);
  const totalAfterInterest = r2(totalAfterDiff * (1 + rate / 100));
  return { totalAfterDiff, totalAfterInterest, monthly: r2(totalAfterInterest / months) };
}

/* ---------- الصلاحيات ----------
   الأدمن (بكلمة السر APP_PASSWORD): كل الصلاحيات.
   مستخدم بكود وباسورد: الصلاحيات اللي الأدمن حددها له.
   زائر (من غير دخول): يشوف المخزون بالكميات وسعر البيع فقط. */
const PERMS = ['products_edit', 'costs', 'sales_view', 'sales_create', 'payments', 'sales_delete', 'suppliers', 'requests'];
const WEEK = 7 * 24 * 60 * 60 * 1000;
const sign = (sub, exp) => crypto
  .createHmac('sha256', `${process.env.JWT_SECRET || ''}:${process.env.APP_PASSWORD || ''}`)
  .update(`${sub}:${exp}`).digest('hex');
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const makeToken = (sub) => {
  if (!process.env.JWT_SECRET && !process.env.APP_PASSWORD) throw httpErr(503, 'JWT_SECRET غير مضبوط');
  const exp = Date.now() + WEEK;
  return `${exp}.${sub}.${sign(sub, exp)}`;
};
const hashPw = (pw, salt) => crypto.scryptSync(String(pw), salt, 64).toString('hex');
// الحقول اللي بيشوفها اللي معوش صلاحية التكلفة (زائر أو مستخدم)
const GUEST_PRODUCT_FIELDS = 'name quantity sold receivedAt barcode category brand size salePrice maxDiscountPct';
const can = (req, p) => req.admin || req.perms.has(p);
const need = (p) => (req, res, next) => (can(req, p) ? next() : res.status(403).json({ error: 'ليس لديك صلاحية لهذا الإجراء' }));
const adminOnly = (req, res, next) => (req.admin ? next() : res.status(403).json({ error: 'الصلاحية للأدمن فقط' }));

const r = express.Router();

r.post('/login', h(async (req, res) => {
  const code = String(req.body?.code || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!code) {
    // دخول الأدمن
    if (!process.env.APP_PASSWORD) throw httpErr(503, 'كلمة سر الأدمن (APP_PASSWORD) غير مضبوطة');
    if (!safeEqual(password, process.env.APP_PASSWORD)) throw httpErr(401, 'كلمة السر غير صحيحة');
    return res.json({ token: makeToken('admin') });
  }
  // دخول مستخدم بكود وباسورد
  await connect();
  const u = await User.findOne({ code });
  if (!u || !u.active || !safeEqual(hashPw(password, u.salt), u.passHash)) throw httpErr(401, 'الكود أو كلمة السر غير صحيحة');
  res.json({ token: makeToken(String(u._id)) });
}));

r.use(async (req, res, next) => {
  try {
    req.admin = false;
    req.perms = new Set();
    req.user = null;
    const t = (req.headers.authorization || '').replace('Bearer', '').trim();
    if (!t) return next();
    const [exp, sub, sig] = t.split('.');
    if (!(Number(exp) > Date.now()) || !sub || !safeEqual(sig || '', sign(sub, exp))) {
      return res.status(401).json({ error: 'انتهت الجلسة، سجّل الدخول من جديد' });
    }
    if (sub === 'admin') {
      if (!process.env.APP_PASSWORD) return res.status(401).json({ error: 'انتهت الجلسة، سجّل الدخول من جديد' });
      req.admin = true;
      return next();
    }
    await connect();
    const u = mongoose.isValidObjectId(sub) ? await User.findById(sub).lean() : null;
    if (!u || !u.active) return res.status(401).json({ error: 'الحساب غير مفعّل، سجّل الدخول من جديد' });
    req.user = u;
    req.perms = new Set((u.permissions || []).filter((p) => PERMS.includes(p)));
    next();
  } catch (e) {
    res.status(500).json({ error: 'تعذر الاتصال بقاعدة البيانات: ' + e.message });
  }
});

r.get('/me', (req, res) => res.json({
  admin: req.admin,
  perms: [...req.perms],
  name: req.admin ? 'الأدمن' : (req.user?.name || ''),
  task: req.user?.task || '',
}));

r.use(async (req, res, next) => {
  try { await connect(); next(); }
  catch (e) { res.status(500).json({ error: 'تعذر الاتصال بقاعدة البيانات: ' + e.message }); }
});

/* ---------- المستخدمين (للأدمن فقط) ---------- */
r.use('/users', adminOnly);

async function readUser(b = {}, id = null) {
  const t = (v) => String(v || '').trim();
  const name = t(b.name), code = t(b.code).toLowerCase();
  if (!name) throw httpErr(400, 'اسم المستخدم مطلوب');
  if (!/^[a-z0-9_.\u0600-\u06FF-]{3,30}$/.test(code)) throw httpErr(400, 'الكود من 3 إلى 30 حرف أو رقم بدون مسافات');
  if (await User.exists({ code, ...(id ? { _id: { $ne: id } } : {}) })) throw httpErr(400, 'هذا الكود مستخدم بالفعل');
  const data = {
    name, code, task: t(b.task), active: b.active !== false,
    permissions: [...new Set((Array.isArray(b.permissions) ? b.permissions : []).filter((p) => PERMS.includes(p)))],
  };
  const pw = String(b.password || '');
  if (pw || !id) {
    if (pw.length < 4) throw httpErr(400, 'كلمة السر 4 أحرف على الأقل');
    data.salt = crypto.randomBytes(16).toString('hex');
    data.passHash = hashPw(pw, data.salt);
  }
  return data;
}
const publicUser = (u) => { const o = u.toObject ? u.toObject() : u; delete o.salt; delete o.passHash; return o; };

r.get('/users', h(async (req, res) => {
  res.json(await User.find().select('-salt -passHash').sort({ name: 1 }).lean());
}));

r.post('/users', h(async (req, res) => {
  res.status(201).json(publicUser(await User.create(await readUser(req.body))));
}));

r.put('/users/:id', h(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw httpErr(400, 'المستخدم غير صحيح');
  const u = await User.findByIdAndUpdate(req.params.id, await readUser(req.body, req.params.id), { new: true });
  if (!u) throw httpErr(404, 'المستخدم غير موجود');
  res.json(publicUser(u));
}));

r.delete('/users/:id', h(async (req, res) => {
  await User.deleteOne({ _id: req.params.id });
  res.json({ ok: true });
}));

// الموردين والمبيعات حسب الصلاحية
r.use('/suppliers', need('suppliers'));
r.get('/sales', need('sales_view'));
r.post('/sales', need('sales_create'));
r.put('/sales/:id/payments/:n', need('payments'));
r.delete('/sales/:id', need('sales_delete'));

/* ---------- الموردين ---------- */
function readSupplier(b = {}) {
  const t = (v) => String(v || '').trim();
  if (!t(b.name)) throw httpErr(400, 'اسم المورد مطلوب');
  return { name: t(b.name), phone: t(b.phone), address: t(b.address), notes: t(b.notes) };
}

r.get('/suppliers', h(async (req, res) => {
  res.json(await Supplier.find().sort({ name: 1 }).lean());
}));

r.post('/suppliers', h(async (req, res) => {
  res.status(201).json(await Supplier.create(readSupplier(req.body)));
}));

r.put('/suppliers/:id', h(async (req, res) => {
  const s = await Supplier.findByIdAndUpdate(req.params.id, readSupplier(req.body), { new: true });
  if (!s) throw httpErr(404, 'المورد غير موجود');
  res.json(s);
}));

r.delete('/suppliers/:id', h(async (req, res) => {
  if (await Product.exists({ supplier: req.params.id })) throw httpErr(400, 'لا يمكن حذف مورد مرتبط بأصناف');
  await Supplier.deleteOne({ _id: req.params.id });
  res.json({ ok: true });
}));

/* ---------- الأصناف ---------- */
r.get('/products', h(async (req, res) => {
  const query = Product.find().sort({ createdAt: -1 });
  if (!can(req, 'costs')) query.select(GUEST_PRODUCT_FIELDS);
  res.json(await query.lean());
}));

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const cleanCode = (v) => String(v || '').replace(/[٠-٩]/g, (c) => AR_DIGITS.indexOf(c)).replace(/\s+/g, '').trim();

function readProduct(b) {
  const quantity = Number(b.quantity), unitPrice = Number(b.unitPrice);
  const salePrice = Number(b.salePrice) || 0, maxDiscountPct = Number(b.maxDiscountPct) || 0;
  if (salePrice < 0) throw httpErr(400, 'سعر البيع غير صحيح');
  if (maxDiscountPct < 0 || maxDiscountPct > 100) throw httpErr(400, 'نسبة الخصم لازم تكون بين 0 و 100');
  if (!String(b.name || '').trim()) throw httpErr(400, 'اسم الصنف مطلوب');
  if (!Number.isInteger(quantity) || quantity < 0) throw httpErr(400, 'العدد غير صحيح');
  if (!(unitPrice >= 0)) throw httpErr(400, 'سعر القطعة غير صحيح');
  if (b.supplier && !mongoose.isValidObjectId(b.supplier)) throw httpErr(400, 'المورد غير صحيح');
  return {
    name: String(b.name).trim(), quantity, unitPrice, salePrice, maxDiscountPct,
    barcode: cleanCode(b.barcode),
    category: String(b.category || '').trim(),
    brand: String(b.brand || '').trim(),
    size: String(b.size || '').trim(),
    supplier: b.supplier || null,
    receiver: String(b.receiver || '').trim(),
    receivedAt: b.receivedAt ? new Date(b.receivedAt) : new Date(),
  };
}

/* ---------- توليد باركود تلقائي ----------
   EAN-13 صالح للطباعة والمسح: بادئة 200 (مخصصة للاستخدام الداخلي) + 9 أرقام تسلسلية + رقم تحقق. */
function ean13(body12) {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(body12[i]) * (i % 2 ? 3 : 1);
  return body12 + String((10 - (sum % 10)) % 10);
}
async function generateBarcode() {
  for (let tries = 0; tries < 20; tries++) {
    const c = await Counter.findOneAndUpdate({ _id: 'productBarcode' }, { $inc: { seq: 1 } }, { new: true, upsert: true });
    const code = ean13('200' + String(c.seq).padStart(9, '0'));
    if (!(await Product.exists({ barcode: code }))) return code; // لو الرقم محجوز (مكتوب يدوي قبل كده) نجرب اللي بعده
  }
  throw httpErr(500, 'تعذر توليد باركود، حاول مرة أخرى');
}

async function checkBarcode(code, selfId) {
  if (code && await Product.exists({ barcode: code, ...(selfId ? { _id: { $ne: selfId } } : {}) })) {
    throw httpErr(400, 'هذا الباركود مسجّل لصنف آخر');
  }
}

r.post('/products', need('products_edit'), h(async (req, res) => {
  const data = readProduct(req.body);
  if (data.barcode) await checkBarcode(data.barcode);
  else data.barcode = await generateBarcode(); // مفيش باركود مكتوب: يتولد تلقائياً
  res.status(201).json(await Product.create(data));
}));

// توليد باركود للأصناف القديمة اللي معهاش باركود
r.post('/products/barcodes/backfill', need('products_edit'), h(async (req, res) => {
  const missing = await Product.find({ $or: [{ barcode: '' }, { barcode: null }, { barcode: { $exists: false } }] }).sort({ createdAt: 1 }).select('_id');
  for (const p of missing) await Product.updateOne({ _id: p._id }, { $set: { barcode: await generateBarcode() } });
  res.json({ updated: missing.length });
}));

r.put('/products/:id', need('products_edit'), h(async (req, res) => {
  const data = readProduct(req.body);
  if (data.barcode) await checkBarcode(data.barcode, req.params.id);
  const p = await Product.findById(req.params.id);
  if (!p) throw httpErr(404, 'الصنف غير موجود');
  if (!data.barcode) data.barcode = p.barcode || await generateBarcode(); // نحافظ على الباركود الحالي أو نولّد واحد
  if (data.quantity < p.sold) throw httpErr(400, `العدد لا يمكن أن يقل عن المباع (${p.sold})`);
  Object.assign(p, data);
  res.json(await p.save());
}));

r.delete('/products/:id', need('products_edit'), h(async (req, res) => {
  if (await Sale.exists({ product: req.params.id })) throw httpErr(400, 'لا يمكن حذف صنف عليه مبيعات. احذف المبيعات أولاً');
  await Product.deleteOne({ _id: req.params.id });
  res.json({ ok: true });
}));

/* ---------- المبيعات / الأقساط ---------- */
r.get('/sales', h(async (req, res) => {
  res.json(await Sale.find().sort({ soldAt: -1, createdAt: -1 }).lean());
}));

r.post('/sales', h(async (req, res) => {
  const b = req.body || {};
  const rate = Number(b.ratePct) || 0, months = Number(b.months);
  if (rate < 0) throw httpErr(400, 'نسبة الفائدة غير صحيحة');
  const phones = (Array.isArray(b.phones) ? b.phones : []).map((x) => cleanCode(x)).filter(Boolean);
  if (phones.length < 2) throw httpErr(400, 'لازم رقمين موبايل على الأقل للعميل');
  const lateFeePerDay = Number(b.lateFeePerDay) || 0;
  if (lateFeePerDay < 0) throw httpErr(400, 'غرامة التأخير غير صحيحة');
  const firstDueAt = b.firstDueAt ? new Date(b.firstDueAt) : null;
  if (firstDueAt && Number.isNaN(firstDueAt.getTime())) throw httpErr(400, 'موعد القسط غير صحيح');
  const payMethod = b.payMethod === 'transfer' ? 'transfer' : 'cash';
  if (!(months >= 1)) throw httpErr(400, 'مدة التقسيط غير صحيحة');
  if (!String(b.customerName || '').trim()) throw httpErr(400, 'اسم العميل مطلوب');

  // أكتر من صنف في نفس الاستمارة (وبنقبل الشكل القديم: productId + qty)
  const items = Array.isArray(b.items) && b.items.length
    ? b.items
    : [{ productId: b.productId, qty: b.qty, priceDiff: b.priceDiff, discountPct: b.discountPct }];
  if (items.length > 50) throw httpErr(400, 'عدد الأصناف في الاستمارة كبير جداً');

  // تحقق من كل الأصناف قبل ما نخصم أي حاجة من المخزون
  const lines = [];
  const wanted = new Map(); // لو نفس الصنف اتكرر: نجمع الكميات ونتحقق منها
  for (const [i, it] of items.entries()) {
    const n = i + 1;
    const q = Number(it.qty);
    if (!mongoose.isValidObjectId(it.productId)) throw httpErr(400, `الصنف رقم ${n}: اختر الصنف`);
    if (!Number.isInteger(q) || q < 1) throw httpErr(400, `الصنف رقم ${n}: العدد غير صحيح`);
    const pre = await Product.findById(it.productId).lean();
    if (!pre) throw httpErr(404, `الصنف رقم ${n} غير موجود`);
    let diff = Number(it.priceDiff) || 0;
    if (!req.admin) {
      // المستخدم يبيع بسعر البيع المحدد للصنف، ويقدر يخصم لحد أقصى نسبة مسموحة بس
      if (!(pre.salePrice > 0)) throw httpErr(400, `${pre.name}: لم يتم تحديد سعر بيع لهذا الصنف`);
      const dp = Number(it.discountPct) || 0;
      if (dp < 0 || dp > (pre.maxDiscountPct || 0)) throw httpErr(400, `${pre.name}: أقصى خصم مسموح ${pre.maxDiscountPct || 0}٪`);
      diff = r2(pre.salePrice * (1 - dp / 100) - pre.unitPrice);
    }
    const key = String(pre._id);
    const total = (wanted.get(key) || 0) + q;
    wanted.set(key, total);
    if (total > pre.quantity - pre.sold) throw httpErr(400, `${pre.name}: الكمية المتاحة ${pre.quantity - pre.sold} فقط`);
    lines.push({ productId: pre._id, q, diff });
  }

  // أرقام تسلسلية مميزة لكل صنف + معرّف يجمع الأصناف في استمارة واحدة
  const itemNos = await nextItemNos(lines.length);
  const groupId = crypto.randomUUID();
  const soldAt = b.soldAt ? new Date(b.soldAt) : new Date();
  const formNumber = String(b.formNumber || '').trim();
  const customerName = String(b.customerName).trim();
  const address = String(b.address || '').trim(), employer = String(b.employer || '').trim();

  const done = []; // للتراجع لو حصل خطأ في النص
  try {
    for (const [i, ln] of lines.entries()) {
      // خصم الكمية من المخزون بشكل آمن (لو لاب توبين باعوا في نفس اللحظة)
      const prod = await Product.findOneAndUpdate(
        { _id: ln.productId, $expr: { $gte: [{ $subtract: ['$quantity', '$sold'] }, ln.q] } },
        { $inc: { sold: ln.q } },
        { new: true },
      );
      if (!prod) throw httpErr(400, `الصنف رقم ${i + 1}: الكمية المتاحة أقل من المطلوب`);
      done.push({ id: prod._id, q: ln.q, sale: null });
      const c = calc(prod.unitPrice, ln.q, ln.diff, rate, months);
      const sup = prod.supplier ? await Supplier.findById(prod.supplier).lean() : null;
      const sale = await Sale.create({
        receivedAt: prod.receivedAt, supplierName: sup?.name || '',
        product: prod._id, productName: prod.name, qty: ln.q, unitPrice: prod.unitPrice,
        priceDiff: ln.diff, ...c, months, ratePct: rate,
        soldAt, formNumber, itemNo: itemNos[i], groupId, customerName,
        address, employer, phones, firstDueAt, payMethod, lateFeePerDay,
      });
      done[done.length - 1].sale = sale._id;
    }
  } catch (e) {
    for (const d of done) {
      await Product.updateOne({ _id: d.id }, { $inc: { sold: -d.q } });
      if (d.sale) await Sale.deleteOne({ _id: d.sale });
    }
    throw e;
  }
  const created = await Sale.find({ groupId }).sort({ itemNo: 1 }).lean();
  res.status(201).json(created);
}));

// تسجيل أو إلغاء دفع قسط رقم n
r.put('/sales/:id/payments/:n', h(async (req, res) => {
  const { id } = req.params;
  const n = Number(req.params.n);
  if (!mongoose.isValidObjectId(id)) throw httpErr(400, 'الاستمارة غير صحيحة');
  const sale = await Sale.findById(id).lean();
  if (!sale) throw httpErr(404, 'الاستمارة غير موجودة');
  if (!Number.isInteger(n) || n < 1 || n > sale.months) throw httpErr(400, 'رقم القسط غير صحيح');
  if (req.body?.paid) {
    await Sale.updateOne({ _id: id, 'payments.n': { $ne: n } }, { $push: { payments: { n, paidAt: new Date() } } });
  } else {
    await Sale.updateOne({ _id: id }, { $pull: { payments: { n } } });
  }
  res.json({ ok: true });
}));

r.delete('/sales/:id', h(async (req, res) => {
  const sale = await Sale.findByIdAndDelete(req.params.id);
  if (sale?.product) await Product.updateOne({ _id: sale.product }, { $inc: { sold: -sale.qty } });
  res.json({ ok: true });
}));

/* ---------- الأجهزة المطلوبة ---------- */
// العرض لأي مستخدم مسجّل دخول، والإضافة والتعديل بصلاحية requests
const loggedIn = (req, res, next) => (req.admin || req.user ? next() : res.status(403).json({ error: 'سجّل الدخول أولاً' }));

r.get('/requests', loggedIn, h(async (req, res) => {
  res.json(await Request.find().sort({ done: 1, createdAt: -1 }).lean());
}));

r.post('/requests', need('requests'), h(async (req, res) => {
  const b = req.body || {};
  const qty = Number(b.qty) || 1;
  if (!String(b.name || '').trim()) throw httpErr(400, 'اسم الجهاز مطلوب');
  if (!Number.isInteger(qty) || qty < 1) throw httpErr(400, 'العدد غير صحيح');
  res.status(201).json(await Request.create({
    name: String(b.name).trim(), qty, note: String(b.note || '').trim(),
    requestedBy: req.admin ? 'الأدمن' : (req.user?.name || ''),
  }));
}));

const REQ_STATUS = ['requested', 'price_asked', 'purchased', 'shipped', 'not_found', 'done'];
r.put('/requests/:id', need('requests'), h(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw httpErr(400, 'الطلب غير صحيح');
  const b = req.body || {};
  // توافق مع الطلبات القديمة: done بس
  const status = REQ_STATUS.includes(b.status) ? b.status : (b.done ? 'done' : 'requested');
  const quotedPrice = Number(b.quotedPrice) || 0;
  if (quotedPrice < 0) throw httpErr(400, 'السعر غير صحيح');
  const done = status === 'done';
  const x = await Request.findByIdAndUpdate(req.params.id, {
    status, quotedPrice, done, doneAt: done ? new Date() : null,
    alternative: status === 'not_found' ? String(b.alternative || '').trim() : '',
  }, { new: true });
  if (!x) throw httpErr(404, 'الطلب غير موجود');
  res.json(x);
}));

r.delete('/requests/:id', need('requests'), h(async (req, res) => {
  await Request.deleteOne({ _id: req.params.id });
  res.json({ ok: true });
}));

app.use('/api', r);

export default app;
