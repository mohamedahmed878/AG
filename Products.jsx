import { Fragment, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { api } from './api.js';
import { Modal, Field, Empty, fmt, fmtDate, today, useCan } from './ui.jsx';
import { searchProducts } from './search.js';

const NO_CAT = 'بدون قسم';
const blank = () => ({
  barcode: '', category: '', name: '', brand: '', size: '', quantity: '', receiver: '',
  unitPrice: '', salePrice: '', maxDiscountPct: '', receivedAt: today(), supplier: '',
});

export default function Products({ products, suppliers, reload, toast }) {
  const supName = (id) => suppliers.find((s) => s._id === id)?.name || '';
  const can = useCan();
  const edit = can('products_edit'), costs = can('costs');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState(null);
  const [form, setForm] = useState(blank());
  const [busy, setBusy] = useState(false);

  const catOf = (p) => p.category || NO_CAT;
  const cats = useMemo(() => {
    const m = new Map();
    products.forEach((p) => {
      const c = catOf(p), e = m.get(c) || { name: c, items: 0, left: 0 };
      e.items += 1; e.left += p.quantity - p.sold;
      m.set(c, e);
    });
    return [...m.values()].sort((a, b) => (a.name === NO_CAT) - (b.name === NO_CAT) || a.name.localeCompare(b.name, 'ar'));
  }, [products]);

  const searching = q.trim() !== '';
  const list = useMemo(() => {
    const base = cat ? products.filter((p) => catOf(p) === cat) : products;
    return searchProducts(base, q, (p) => (costs ? supName(p.supplier) + ' ' + (p.receiver || '') : ''));
  }, [products, suppliers, q, cat, costs]);

  // بدون بحث: الأصناف متقسمة أقسام. مع البحث: قائمة واحدة مرتبة بالأقرب
  const groups = useMemo(() => {
    if (searching) return [{ name: null, rows: list }];
    return cats
      .filter((c) => !cat || c.name === cat)
      .map((c) => ({
        name: c.name,
        rows: list.filter((p) => catOf(p) === c.name).sort((a, b) => (a.brand || '').localeCompare(b.brand || '', 'ar') || a.name.localeCompare(b.name, 'ar')),
      }));
  }, [list, cats, cat, searching]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const show = (p) => {
    setEditId(p ? p._id : null);
    setForm(p ? {
      barcode: p.barcode || '', category: p.category || '', name: p.name, brand: p.brand || '', size: p.size || '',
      quantity: p.quantity, receiver: p.receiver || '', unitPrice: p.unitPrice,
      salePrice: p.salePrice || '', maxDiscountPct: p.maxDiscountPct || '',
      receivedAt: (p.receivedAt || '').slice(0, 10), supplier: p.supplier || '',
    } : { ...blank(), category: cat && cat !== NO_CAT ? cat : '' });
    setOpen(true);
  };

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const saved = await api(editId ? `/products/${editId}` : '/products', { method: editId ? 'PUT' : 'POST', body: form });
      await reload();
      setOpen(false);
      toast(editId ? 'تم حفظ التعديل' : `تمت إضافة الصنف — الباركود ${saved.barcode}`);
    } catch (err) {
      toast(err.message, true);
    }
    setBusy(false);
  };

  const missingCodes = products.filter((p) => !p.barcode).length;
  const backfill = async () => {
    setBusy(true);
    try {
      const { updated } = await api('/products/barcodes/backfill', { method: 'POST' });
      await reload();
      toast(`تم توليد باركود لـ ${fmt(updated)} صنف`);
    } catch (err) {
      toast(err.message, true);
    }
    setBusy(false);
  };

  const del = async (p) => {
    if (!window.confirm(`حذف الصنف "${p.name}"؟`)) return;
    try {
      await api(`/products/${p._id}`, { method: 'DELETE' });
      await reload();
      toast('تم حذف الصنف');
    } catch (err) {
      toast(err.message, true);
    }
  };

  const total = (Number(form.quantity) || 0) * (Number(form.unitPrice) || 0);
  const minPrice = (Number(form.salePrice) || 0) * (1 - (Number(form.maxDiscountPct) || 0) / 100);
  const cols = 8 + (costs ? 5 : 0) + (edit ? 1 : 0);

  const row = (p) => {
    const left = p.quantity - p.sold;
    return (
      <motion.tr key={p._id} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
        <td className="num">{p.barcode || '—'}</td>
        <td><b>{p.name}</b>{(p.brand || p.size) && <small className="sub">{[p.brand, p.size].filter(Boolean).join(' · ')}</small>}</td>
        {searching && <td>{catOf(p)}</td>}
        {costs && <td>{supName(p.supplier) || '—'}</td>}
        <td className="num">{fmt(p.quantity)}</td>
        {costs && <><td>{p.receiver || '—'}</td>
        <td className="num">{fmt(p.unitPrice)}</td>
        <td className="num">{fmt(p.quantity * p.unitPrice)}</td></>}
        <td className="num">{p.salePrice ? fmt(p.salePrice) : '—'}</td>
        <td className="num">{p.maxDiscountPct ? `${fmt(p.maxDiscountPct)}٪` : '—'}</td>
        <td className="num">{fmt(p.sold)}</td>
        <td><span className={'badge ' + (left <= 0 ? 'out' : left <= p.quantity * 0.2 ? 'low' : 'ok')}>{left <= 0 ? 'نفد' : fmt(left)}</span></td>
        <td>{fmtDate(p.receivedAt)}</td>
        {edit && (
          <td className="actions">
            <button className="link" onClick={() => show(p)}>تعديل</button>
            <button className="link danger" onClick={() => del(p)}>حذف</button>
          </td>
        )}
      </motion.tr>
    );
  };

  return (
    <section>
      <div className="bar">
        <h2>المخزون</h2>
        <input className="search" autoFocus placeholder="ابحث بالباركود أو الاسم أو حرف (مثال: غ)" value={q} onChange={(e) => setQ(e.target.value)} />
        {edit && <button className="btn primary" onClick={() => show()}>+ إضافة صنف</button>}
        {edit && missingCodes > 0 && <button className="btn" disabled={busy} onClick={backfill}>توليد باركود لـ {fmt(missingCodes)} صنف</button>}
      </div>

      {products.length > 0 && (
        <div className="chips sections" role="tablist" aria-label="أقسام المخزن">
          <button className={cat === '' ? 'on' : ''} onClick={() => setCat('')}>الكل ({fmt(products.length)})</button>
          {cats.map((c) => (
            <button key={c.name} className={cat === c.name ? 'on' : ''} onClick={() => setCat(c.name)}>
              {c.name} ({fmt(c.items)})
            </button>
          ))}
        </div>
      )}

      {products.length === 0 ? (
        <Empty text="لم تُضف أي أصناف بعد." action={edit ? 'إضافة أول صنف' : undefined} onAction={() => show()} />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>الباركود</th><th>الصنف</th>{searching && <th>القسم</th>}{costs && <th>المورد</th>}<th>العدد</th>
                {costs && <><th>المستلم</th><th>سعر القطعة</th><th>الإجمالي</th></>}
                <th>سعر البيع</th><th>أقصى خصم</th>
                <th>المباع</th><th>الباقي</th><th>تاريخ الاستلام</th>{edit && <th></th>}
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                  <Fragment key={g.name || 'flat'}>
                    {g.name && (
                      <tr key={'h' + g.name} className="sec-row">
                        <td colSpan={cols}>
                          <b>{g.name}</b>
                          <small> — {fmt(g.rows.length)} صنف، الباقي بالمخزن {fmt(g.rows.reduce((a, p) => a + p.quantity - p.sold, 0))} قطعة</small>
                        </td>
                      </tr>
                    )}
                    {g.rows.map(row)}
                  </Fragment>
                ))}
            </tbody>
          </table>
          {list.length === 0 && <p className="muted pad">لا نتائج مطابقة للبحث.</p>}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title={editId ? 'تعديل الصنف' : 'إضافة صنف'}>
        <form onSubmit={save} className="form">
          <div className="grid2">
            <Field label="الباركود / كود القطعة" hint="سيبه فاضي وهيتولد باركود تلقائي عند الحفظ، أو امسح باركود الشركة"><input value={form.barcode} onChange={set('barcode')} inputMode="numeric" autoComplete="off" placeholder="تلقائي" /></Field>
            <Field label="القسم">
              <input list="cat-list" value={form.category} onChange={set('category')} placeholder="مثال: غسالات" />
              <datalist id="cat-list">{cats.filter((c) => c.name !== NO_CAT).map((c) => <option key={c.name} value={c.name} />)}</datalist>
            </Field>
          </div>
          <Field label="صنف البضاعة"><input required value={form.name} onChange={set('name')} placeholder="مثال: غسالة 7 كيلو" /></Field>
          <div className="grid2">
            <Field label="الماركة"><input value={form.brand} onChange={set('brand')} placeholder="مثال: توشيبا" /></Field>
            <Field label="الحجم / الشكل / الموديل"><input value={form.size} onChange={set('size')} placeholder="مثال: 7 كيلو أوتوماتيك" /></Field>
          </div>
          <Field label="المورد" hint={suppliers.length === 0 ? 'أضف الموردين من تبويب الموردين' : undefined}>
            <select value={form.supplier} onChange={set('supplier')}>
              <option value="">بدون مورد</option>
              {suppliers.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
            </select>
          </Field>
          <div className="grid2">
            <Field label="العدد"><input required type="number" min="0" step="1" inputMode="numeric" value={form.quantity} onChange={set('quantity')} /></Field>
            <Field label="سعر القطعة (التكلفة)"><input required type="number" min="0" step="any" inputMode="decimal" value={form.unitPrice} onChange={set('unitPrice')} /></Field>
          </div>
          <div className="grid2">
            <Field label="سعر البيع للمستخدم"><input type="number" min="0" step="any" inputMode="decimal" value={form.salePrice} onChange={set('salePrice')} /></Field>
            <Field label="أقصى خصم مسموح للمستخدم ٪" hint={Number(form.salePrice) > 0 ? `أقل سعر مسموح: ${fmt(minPrice)}` : undefined}>
              <input type="number" min="0" max="100" step="any" inputMode="decimal" value={form.maxDiscountPct} onChange={set('maxDiscountPct')} />
            </Field>
          </div>
          <div className="grid2">
            <Field label="المستلم"><input value={form.receiver} onChange={set('receiver')} placeholder="اسم من استلم البضاعة" /></Field>
            <Field label="تاريخ استلام البضاعة"><input type="date" value={form.receivedAt} onChange={set('receivedAt')} /></Field>
          </div>
          <div className="preview"><span>إجمالي سعر الصنف</span><b>{fmt(total)}</b></div>
          <div className="form-actions">
            <button type="button" className="btn" onClick={() => setOpen(false)}>إلغاء</button>
            <button className="btn primary" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
