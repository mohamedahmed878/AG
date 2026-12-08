import { useMemo } from 'react';
import { Modal, fmt, fmtDate, today } from './ui.jsx';
import { reqMessage, isOpen } from './requestInfo.js';
import { allInstallments, sum, isLate, lateFee, lateDays } from './installments.js';

// كشف مجمع بيظهر عند فتح البرنامج: أقساط اليوم + المتأخرات + الأجهزة اللي نفدت + الأجهزة المطلوبة
export function statementData({ products, sales, requests, showSales, showRequests }) {
  const t = today();
  const all = showSales ? allInstallments(sales) : [];
  const dueToday = all.filter((x) => !x.paid && x.due.toISOString().slice(0, 10) === t);
  const late = all.filter((x) => isLate(x, t)).sort((a, b) => a.due - b.due);
  const out = products.filter((p) => p.quantity - p.sold <= 0);
  const wanted = showRequests ? requests.filter(isOpen) : [];
  return { dueToday, late, out, wanted, empty: !dueToday.length && !late.length && !out.length && !wanted.length };
}

export default function Statement({ open, onClose, data, showSales, showRequests }) {
  const t = today();
  const lateFees = useMemo(() => data.late.reduce((a, x) => a + lateFee(x, t), 0), [data, t]);
  const who = (x) => (
    <div>
      <b>{x.sale.customerName}</b>
      <small>استمارة {x.sale.formNumber || '—'}{x.sale.itemNo ? ` — صنف #${x.sale.itemNo}` : ''} — {x.sale.productName} — قسط {fmt(x.n)} من {fmt(x.sale.months)}</small>
      {(x.sale.phones || []).length > 0 && <small>{x.sale.phones.join(' - ')}</small>}
    </div>
  );

  return (
    <Modal open={open} onClose={onClose} title="كشف اليوم">
      <div className="stmt">
        {showSales && (
          <>
            <h4>أقساط مستحقة اليوم ({fmt(data.dueToday.length)}) — {fmt(sum(data.dueToday))}</h4>
            {data.dueToday.length === 0 && <p className="muted">لا توجد أقساط مستحقة اليوم.</p>}
            {data.dueToday.map((x) => <div className="row-line" key={x.sale._id + x.n}>{who(x)}<b className="num">{fmt(x.amount)}</b></div>)}

            {data.late.length > 0 && (
              <>
                <h4 className="late-head">متأخرات ({fmt(data.late.length)}) — {fmt(sum(data.late))}{lateFees > 0 ? ` + غرامات ${fmt(lateFees)}` : ''}</h4>
                {data.late.slice(0, 8).map((x) => (
                  <div className="row-line" key={x.sale._id + x.n}>
                    <div>
                      {who(x).props.children}
                      <small>موعده {fmtDate(x.due)}</small>
                      {lateFee(x, t) > 0 && <small className="fee">غرامة {fmt(lateDays(x, t))} يوم: {fmt(lateFee(x, t))}</small>}
                    </div>
                    <b className="num">{fmt(x.amount)}</b>
                  </div>
                ))}
                {data.late.length > 8 && <p className="muted">و {fmt(data.late.length - 8)} قسط متأخر كمان…</p>}
              </>
            )}
          </>
        )}

        <h4>أجهزة نفدت من المخزن ({fmt(data.out.length)})</h4>
        {data.out.length === 0 ? <p className="muted">كل الأصناف متوفرة.</p> : (
          data.out.map((p) => <div className="row-line" key={p._id}><b>{p.name}</b><small>{[p.category, p.brand, p.size].filter(Boolean).join(' · ')}</small></div>)
        )}

        {showRequests && data.wanted.length > 0 && (
          <>
            <h4>رسالة: أجهزة مطلوبة ({fmt(data.wanted.length)})</h4>
            <div className="msg-box">
              {reqMessage(data.wanted)}
            </div>
          </>
        )}
      </div>
      <div className="form-actions"><button className="btn primary" onClick={onClose}>تمام</button></div>
    </Modal>
  );
}
