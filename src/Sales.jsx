import { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { api } from './api.js';
import { nz } from './search.js';
import { Modal, Field, Empty, fmt, fmtDate, today, useAdmin, useCan } from './ui.jsx';

const MONTHS = [12, 15, 18, 24];
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

const blank = (sales) => {
  const last = sales.map((s) => parseInt(s.formNumber, 10)).filter(Number.isFinite);
  return {
    productId: '', qty: 1, priceDiff: 0, discountPct: 0,
    address: '', phones: ['', ''], employer: '', firstDueAt: '', payMethod: 'cash', lateFeePerDay: 0, months: 12, ratePct: 0,
    soldAt: today(), formNumber: last.length ? String(Math.max(...last) + 1) : '1', customerName: '',
  };
};

export default function Sales({ products, sales, reload, toast }) {
  const admin = useAdmin();
  const can = useCan();
  const costs = can('costs'), canCreate = can('sales_create'), canDelete = can('sales_delete');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(blank(sales));
  const [busy, setBusy] = useState(false);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const setPhone = (i) => (e) => setForm((f) => ({ ...f, phones: f.phones.map((x, j) => (j === i ? e.target.value : x)) }));
  const prod = products.find((p) => p._id === form.productId);
  const left = prod ? prod.quantity - prod.sold : 0;

  const c = useMemo(() => {
    if (!prod) return null;
    const qty = Number(form.qty) || 0, diff = Number(form.priceDiff) || 0, rate = Number(form.ratePct) || 0;
    // الأدمن: سعر التكلفة + فرق. المستخدم: سعر البيع المحدد بعد الخصم المسموح
    const sellUnit = admin ? prod.unitPrice + diff : r2((prod.salePrice || 0) * (1 - (Number(form.discountPct) || 0) / 100));
    const afterDiff = r2(sellUnit * qty);
    const afterInt = r2(afterDiff * (1 + rate / 100));
    return { sellUnit, afterDiff, afterInt, monthly: r2(afterInt / form.months) };
  }, [prod, admin, form.qty, form.priceDiff, form.discountPct, form.ratePct, form.months]);

  const list = useMemo(
    () => sales.filter((s) => (s.customerName + ' ' + s.productName + ' ' + (s.formNumber || '')).includes(q.trim())),
    [sales, q],
  );

  const save = async (e) => {
    e.preventDefault();
    if (!prod) return toast('اختر الصنف أولاً', true);
    if (form.phones.filter((x) => x.trim()).length < 2) return toast('لازم رقمين موبايل على الأقل', true);
    if (!admin && !(prod.salePrice > 0)) return toast('لم يُحدد سعر بيع لهذا الصنف', true);
    if (!admin && Number(form.discountPct) > (prod.maxDiscountPct || 0)) return toast(`أقصى خصم مسموح ${fmt(prod.maxDiscountPct || 0)}٪`, true);
    if (Number(form.qty) > left) return toast(`المتاح من الصنف ${fmt(left)} فقط`, true);
    setBusy(true);
    try {
      await api('/sales', { method: 'POST', body: form });
      await reload();
      setOpen(false);
      toast('تم تسجيل البيع');
    } catch (err) {
      toast(err.message, true);
    }
    setBusy(false);
  };

  const del = async (s) => {
    if (!window.confirm(`حذف استمارة ${s.customerName}؟ سيرجع العدد للمخزون.`)) return;
    try {
      await api(`/sales/${s._id}`, { method: 'DELETE' });
      await reload();
      toast('تم حذف البيع');
    } catch (err) {
      toast(err.message, true);
    }
  };

  const available = products.filter((p) => p.quantity - p.sold > 0);

  return (
    <section>
      <div className="bar">
        <h2>المبيعات والأقساط</h2>
        <input className="search" placeholder="ابحث بالعميل أو الصنف أو رقم الاستمارة" value={q} onChange={(e) => setQ(e.target.value)} />
        {canCreate && <button className="btn primary" onClick={() => { setForm(blank(sales)); setOpen(true); }} disabled={products.length === 0}>+ بيع جديد</button>}
      </div>

      {sales.length === 0 ? (
        <Empty text={products.length === 0 ? 'أضف أصنافاً في المخزون أولاً ثم سجّل البيع.' : 'لا توجد مبيعات بعد.'} />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>رقم الاستمارة</th><th>العميل</th><th>بيانات العميل</th><th>الصنف</th><th>العدد</th>{costs && <><th>سعر القطعة</th>
                <th>فرق السعر</th><th>بعد الفرق</th></>}<th>المدة</th>{costs && <><th>الفائدة</th>
                <th>بعد الفائدة</th></>}<th>القسط الشهري</th><th>المورد</th><th>تاريخ الاستلام</th><th>تاريخ البيع</th>{canDelete && <th></th>}
              </tr>
            </thead>
            <tbody>
              <AnimatePresence initial={false}>
                {list.map((s) => (
                  <motion.tr key={s._id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <td className="num">{s.formNumber || '—'}</td>
                    <td><b>{s.customerName}</b></td>
                    <td>
                      <small className="sub">{(s.phones || []).join(' - ') || '—'}</small>
                      {s.employer && <small className="sub">العمل: {s.employer}</small>}
                      {s.address && <small className="sub">{s.address}</small>}
                      <small className="sub">الدفع: {s.payMethod === 'transfer' ? 'تحويل' : 'نقداً'}{s.lateFeePerDay ? ` — غرامة ${fmt(s.lateFeePerDay)}/يوم` : ''}</small>
                    </td>
                    <td>{s.productName}</td>
                    <td className="num">{fmt(s.qty)}</td>
                    {costs && <><td className="num">{fmt(s.unitPrice)}</td>
                    <td className="num">{fmt(s.priceDiff)}</td>
                    <td className="num">{fmt(s.totalAfterDiff)}</td></>}
                    <td className="num">{fmt(s.months)} شهر</td>
                    {costs && <><td className="num">{fmt(s.ratePct)}٪</td>
                    <td className="num">{fmt(s.totalAfterInterest)}</td></>}
                    <td className="num gold-t"><b>{fmt(s.monthly)}</b></td>
                    <td>{s.supplierName || '—'}</td>
                    <td>{fmtDate(s.receivedAt || products.find((p) => p._id === s.product)?.receivedAt)}</td>
                    <td>{fmtDate(s.soldAt)}</td>
                    {canDelete && <td className="actions"><button className="link danger" onClick={() => del(s)}>حذف</button></td>}
                  </motion.tr>
                ))}
              </AnimatePresence>
            </tbody>
          </table>
          {list.length === 0 && <p className="muted pad">لا نتائج مطابقة للبحث.</p>}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="بيع جديد بالتقسيط">
        <form onSubmit={save} className="form">
          <div className="grid2">
            <Field label="رقم الاستمارة"><input value={form.formNumber} onChange={set('formNumber')} /></Field>
            <Field label="اسم العميل"><input required value={form.customerName} onChange={set('customerName')} /></Field>
          </div>
          <Field label="العنوان"><input value={form.address} onChange={set('address')} /></Field>
          <div className="field">
            <span>أرقام الموبايل (رقمين على الأقل)</span>
            <div className="grid2">
              {form.phones.map((ph, i) => (
                <input key={i} required={i < 2} type="tel" inputMode="tel" autoComplete="off" placeholder={`رقم ${i + 1}`} value={ph} onChange={setPhone(i)} />
              ))}
            </div>
            <button type="button" className="link" onClick={() => setForm((f) => ({ ...f, phones: [...f.phones, ''] }))}>+ رقم آخر</button>
          </div>
          <Field label="جهة العمل التابع لها"><input value={form.employer} onChange={set('employer')} /></Field>
          <Field label="الباركود (اختياري)" hint="امسح باركود القطعة لاختيارها تلقائياً">
            <input inputMode="numeric" autoComplete="off" onChange={(e) => {
              const c = nz(e.target.value);
              const hit = c && products.find((p) => nz(p.barcode) === c && p.quantity - p.sold > 0);
              if (hit) setForm((f) => ({ ...f, productId: hit._id }));
            }} />
          </Field>
          <Field label="صنف البضاعة" hint={prod ? `المتاح: ${fmt(left)}${costs ? ` — سعر القطعة: ${fmt(prod.unitPrice)}` : ''} — سعر البيع: ${prod.salePrice ? fmt(prod.salePrice) : 'غير محدد'}${prod.maxDiscountPct ? ` — أقصى خصم ${fmt(prod.maxDiscountPct)}٪` : ''}` : undefined}>
            <select required value={form.productId} onChange={set('productId')}>
              <option value="">اختر الصنف</option>
              {available.map((p) => <option key={p._id} value={p._id}>{p.name} (متاح {fmt(p.quantity - p.sold)})</option>)}
            </select>
          </Field>
          <div className="grid3">
            <Field label="العدد"><input required type="number" min="1" max={left || undefined} step="1" inputMode="numeric" value={form.qty} onChange={set('qty')} /></Field>
            {admin
              ? <Field label="فرق سعر البيع (للقطعة)"><input type="number" step="any" inputMode="decimal" value={form.priceDiff} onChange={set('priceDiff')} /></Field>
              : <Field label="الخصم ٪" hint={prod ? `الحد الأقصى ${fmt(prod.maxDiscountPct || 0)}٪` : undefined}><input type="number" min="0" max={prod?.maxDiscountPct || 0} step="any" inputMode="decimal" value={form.discountPct} onChange={set('discountPct')} /></Field>}
            <Field label="نسبة الفائدة ٪"><input type="number" min="0" step="any" inputMode="decimal" value={form.ratePct} onChange={set('ratePct')} /></Field>
          </div>
          <div className="field">
            <span>مدة التقسيط</span>
            <div className="chips" role="radiogroup">
              {MONTHS.map((m) => (
                <button type="button" key={m} role="radio" aria-checked={form.months === m} className={form.months === m ? 'on' : ''} onClick={() => setForm((f) => ({ ...f, months: m }))}>
                  {fmt(m)} شهر
                </button>
              ))}
            </div>
          </div>
          <div className="grid2">
            <Field label="تاريخ بيع الصنف"><input type="date" value={form.soldAt} onChange={set('soldAt')} /></Field>
            <Field label="موعد أول قسط" hint="فاضي = بعد شهر من تاريخ البيع"><input type="date" value={form.firstDueAt} onChange={set('firstDueAt')} /></Field>
          </div>
          <div className="grid2">
            <Field label="طريقة الدفع">
              <select value={form.payMethod} onChange={set('payMethod')}>
                <option value="cash">نقداً</option>
                <option value="transfer">تحويل</option>
              </select>
            </Field>
            <Field label="غرامة التأخير عن كل يوم" hint="بتبدأ بعد 48 ساعة من موعد القسط"><input type="number" min="0" step="any" inputMode="decimal" value={form.lateFeePerDay} onChange={set('lateFeePerDay')} /></Field>
          </div>

          <div className="preview big">
            <div><span>بعد زيادة الفرق</span><b>{c ? fmt(c.afterDiff) : '—'}</b></div>
            <div><span>بعد إضافة الفائدة</span><b>{c ? fmt(c.afterInt) : '—'}</b></div>
            <div className="hl"><span>القسط الشهري</span><b>{c ? fmt(c.monthly) : '—'}</b></div>
          </div>

          <div className="form-actions">
            <button type="button" className="btn" onClick={() => setOpen(false)}>إلغاء</button>
            <button className="btn primary" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'تسجيل البيع'}</button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
