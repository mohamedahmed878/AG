import { useState } from 'react';
import { api } from './api.js';
import { Modal, Field, Empty, PERMS } from './ui.jsx';

const blank = () => ({ name: '', code: '', password: '', task: '', permissions: ['sales_view'], active: true });

export default function Users({ users, reload, toast }) {
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState(null);
  const [form, setForm] = useState(blank());
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const label = (id) => PERMS.find((p) => p.id === id)?.label || id;

  const show = (u) => {
    setEditId(u ? u._id : null);
    setForm(u ? { name: u.name, code: u.code, password: '', task: u.task || '', permissions: u.permissions || [], active: u.active !== false } : blank());
    setOpen(true);
  };

  const toggle = (id) => setForm((f) => ({
    ...f,
    permissions: f.permissions.includes(id) ? f.permissions.filter((x) => x !== id) : [...f.permissions, id],
  }));

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api(editId ? `/users/${editId}` : '/users', { method: editId ? 'PUT' : 'POST', body: form });
      await reload();
      setOpen(false);
      toast(editId ? 'تم حفظ المستخدم' : 'تمت إضافة المستخدم');
    } catch (err) {
      toast(err.message, true);
    }
    setBusy(false);
  };

  const del = async (u) => {
    if (!window.confirm(`حذف المستخدم "${u.name}"؟`)) return;
    try {
      await api(`/users/${u._id}`, { method: 'DELETE' });
      await reload();
      toast('تم حذف المستخدم');
    } catch (err) {
      toast(err.message, true);
    }
  };

  return (
    <section>
      <div className="bar">
        <h2>المستخدمين والصلاحيات</h2>
        <button className="btn primary" onClick={() => show()}>+ إضافة مستخدم</button>
      </div>

      {users.length === 0 ? (
        <Empty text="لا يوجد مستخدمين بعد. أضف مستخدماً بكود وكلمة سر وحدد مهامه وصلاحياته." action="إضافة أول مستخدم" onAction={() => show()} />
      ) : (
        <div className="cards">
          {users.map((u) => (
            <div className="panel" key={u._id}>
              <div className="panel-head">
                <h3>{u.name}</h3>
                <span className={'badge ' + (u.active === false ? 'out' : 'ok')}>{u.active === false ? 'موقوف' : 'مفعّل'}</span>
              </div>
              <p className="muted">كود الدخول: <b className="num">{u.code}</b></p>
              {u.task && <p className="muted">المهام: {u.task}</p>}
              <div className="tags">
                {(u.permissions || []).length === 0 && <small>عرض المخزون فقط</small>}
                {(u.permissions || []).map((p) => <span className="tag" key={p}>{label(p)}</span>)}
              </div>
              <div className="actions">
                <button className="link" onClick={() => show(u)}>تعديل</button>
                <button className="link danger" onClick={() => del(u)}>حذف</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title={editId ? 'تعديل مستخدم' : 'إضافة مستخدم'}>
        <form onSubmit={save} className="form">
          <div className="grid2">
            <Field label="اسم المستخدم"><input required value={form.name} onChange={set('name')} /></Field>
            <Field label="كود الدخول" hint="3 أحرف أو أرقام على الأقل، بدون مسافات"><input required value={form.code} onChange={set('code')} autoComplete="off" /></Field>
          </div>
          <Field label={editId ? 'كلمة سر جديدة' : 'كلمة السر'} hint={editId ? 'اتركها فارغة لو مش عايز تغيرها' : '4 أحرف على الأقل'}>
            <input type="password" required={!editId} value={form.password} onChange={set('password')} autoComplete="new-password" />
          </Field>
          <Field label="المهام المكلف بها"><input value={form.task} onChange={set('task')} placeholder="مثال: مسؤول المخزن / مندوب مبيعات" /></Field>
          <div className="field">
            <span>الصلاحيات المسموح بها</span>
            <div className="checks">
              {PERMS.map((p) => (
                <label key={p.id}><input type="checkbox" checked={form.permissions.includes(p.id)} onChange={() => toggle(p.id)} /> {p.label}</label>
              ))}
            </div>
            <small>كل مستخدم يقدر دايماً يشوف المخزون وسعر البيع والخصم المسموح.</small>
          </div>
          <label className="checks"><label><input type="checkbox" checked={form.active} onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))} /> الحساب مفعّل</label></label>
          <div className="form-actions">
            <button type="button" className="btn" onClick={() => setOpen(false)}>إلغاء</button>
            <button className="btn primary" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
