// حساب مواعيد الأقساط: أول قسط بعد شهر من تاريخ البيع
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

export function dueDate(soldAt, n) {
  const d = new Date(soldAt);
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + n;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last)));
}

// كل أقساط استمارة واحدة. آخر قسط بياخد فرق التقريب
export function schedule(sale) {
  const paid = new Set((sale.payments || []).map((p) => p.n));
  return Array.from({ length: sale.months }, (_, i) => {
    const n = i + 1;
    const amount = n === sale.months ? r2(sale.totalAfterInterest - sale.monthly * (sale.months - 1)) : sale.monthly;
    // لو في موعد أول قسط محدد بيبدأ منه، غير كده بعد شهر من البيع
    const due = sale.firstDueAt ? dueDate(sale.firstDueAt, n - 1) : dueDate(sale.soldAt, n);
    return { sale, n, amount, due, paid: paid.has(n) };
  });
}

export const monthKey = (d) => new Date(d).toISOString().slice(0, 7);
export const allInstallments = (sales) => sales.flatMap(schedule);
export const sum = (list) => r2(list.reduce((a, x) => a + x.amount, 0));
export const isLate = (x, today) => !x.paid && x.due.toISOString().slice(0, 10) < today;

// غرامة التأخير: عن كل يوم تأخير بعد مرور 48 ساعة من موعد القسط (للأقساط اللي لسه ما اتدفعتش)
const DAY = 86400000;
export const lateDays = (x, today) => (x.paid ? 0 : Math.max(0, Math.floor((Date.parse(today) - x.due.getTime()) / DAY) - 2));
export const lateFee = (x, today) => r2(lateDays(x, today) * (Number(x.sale.lateFeePerDay) || 0));
