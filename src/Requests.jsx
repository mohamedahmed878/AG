import { useState } from 'react';
import { api } from './api.js';
import { Modal, Field, Empty, fmt, fmtDate, useCan } from './ui.jsx';
import { STATUS, statusOf, isOpen, reqMessage } from './requestInfo.js';

const BADGE = { requested: 'low', price_asked: 'low', purchased: 'low', shipped: 'low', not_found: 'out', done: 'ok' };

// الأجهزة المطلوبة: طلبات توفير أجهزة مع متابعة حالة كل طلب، وبتظهر كرسالة في كشف اليوم
export default function Requests({ requests, reload, toast }) {
  const manage = useCan()('requests');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', qty: 1, note: '' });
  const [upd, setUpd] = useState(null); // الطلب اللي بنحدّث حالته
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const setU = (k) => (e) => setUpd((u) => ({ ...u, [k]: e.target.value }));

  const run = async (fn, ok) => {
    try { await fn(); await reload(); if (ok) toast(ok); return true; } catch (e) { toast(e.message, true); return false; }
  };
  const add = async (e) => {
    e.preventDefault();
    setBusy(true);
    if (await run(() => api('/requests', { method: 'POST', body: form }), 'تمت إضافة الطلب')) {
      setOpen(false);
      setForm({ name: '', qty: 1, note: '' });
    }
    setBusy(false);
  };
  const saveStatus = async (e) => {
    e.preventDefault();
    setBusy(true);
    const { _id, status, quotedPrice, alternative } = upd;
    if (await run(() => api(`/requests/${_id}`, { method: 'PUT', body: { status, quotedPrice, alternative } }), 'تم تحديث حالة الطلب')) setUpd(null);
    setBusy(false);
  };
  const del = (x) => window.confirm(`حذف طلب "${x.name}"؟`) && run(() => api(`/requests/${x._id}`, { method: 'DELETE' }), 'تم الحذف');

  const pending = requests.filter(isOpen);
  const showPrice = ['price_asked', 'purchased', 'shipped'].includes(upd?.status);

  return (
    <section>
      <div className="bar">
        <h2>الأجهزة المطلوبة</h2>
        {manage && <button className="btn primary" onClick={() => setOpen(true)}>+ طلب جهاز</button>}
      </div>

      {requests.length === 0 ? (
        <Empty text="لا توجد أجهزة مطلوبة حالياً." action={manage ? 'إضافة أول طلب' : undefined} onAction={() => setOpen(true)} />
      ) : (
        <>
          {pending.length > 0 && <div className="msg-box" style={{ marginBottom: 14 }}>{reqMessage(pending)}</div>}
          <div className="panel">
            {requests.map((x) => {
              const st = statusOf(x);
              return (
                <div className="row-line" key={x._id}>
                  <div>
                    <b style={st === 'done' ? { textDecoration: 'line-through', opacity: 0.6 } : undefined}>{x.name} × {fmt(x.qty)}</b>
                    <small>{[x.note, x.requestedBy && `طلب: ${x.requestedBy}`, fmtDate(x.createdAt)].filter(Boolean).join(' — ')}</small>
                    {x.quotedPrice > 0 && st !== 'not_found' && st !== 'requested' && <small>السعر: {fmt(x.quotedPrice)}</small>}
                    {st === 'not_found' && x.alternative && <small>البديل: {x.alternative}</small>}
                  </div>
                  <div className="pay">
                    <span className={'badge ' + BADGE[st]}>{STATUS[st]}</span>
                    {manage && <>
                      <button className="btn" onClick={() => setUpd({ _id: x._id, name: x.name, status: st, quotedPrice: x.quotedPrice || '', alternative: x.alternative || '' })}>تحديث الحالة</button>
                      <button className="link danger" onClick={() => del(x)}>حذف</button>
                    </>}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="طلب جهاز">
        <form onSubmit={add} className="form">
          <Field label="الجهاز المطلوب"><input required value={form.name} onChange={set('name')} placeholder="مثال: غسالة 7 كيلو توشيبا" /></Field>
          <div className="grid2">
            <Field label="العدد"><input required type="number" min="1" step="1" inputMode="numeric" value={form.qty} onChange={set('qty')} /></Field>
            <Field label="ملاحظات"><input value={form.note} onChange={set('note')} /></Field>
          </div>
          <div className="form-actions">
            <button type="button" className="btn" onClick={() => setOpen(false)}>إلغاء</button>
            <button className="btn primary" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
          </div>
        </form>
      </Modal>

      <Modal open={!!upd} onClose={() => setUpd(null)} title={upd ? `متابعة: ${upd.name}` : ''}>
        {upd && (
          <form onSubmit={saveStatus} className="form">
            <Field label="الحالة">
              <select value={upd.status} onChange={setU('status')}>
                {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            {showPrice && <Field label="سعر المنتج"><input type="number" min="0" step="any" inputMode="decimal" value={upd.quotedPrice} onChange={setU('quotedPrice')} /></Field>}
            {upd.status === 'not_found' && <Field label="البديل لهذا المنتج"><input value={upd.alternative} onChange={setU('alternative')} placeholder="مثال: غسالة 8 كيلو شارب" /></Field>}
            <div className="form-actions">
              <button type="button" className="btn" onClick={() => setUpd(null)}>إلغاء</button>
              <button className="btn primary" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
            </div>
          </form>
        )}
      </Modal>
    </section>
  );
}
