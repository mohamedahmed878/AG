// حالات متابعة الأجهزة المطلوبة
export const STATUS = {
  requested: 'مطلوب',
  price_asked: 'تم السؤال عن السعر',
  purchased: 'تم شراء المنتج',
  shipped: 'تم شحن المنتج',
  not_found: 'لم يتم العثور عليه',
  done: 'تم التوفير',
};
export const statusOf = (r) => r.status || (r.done ? 'done' : 'requested');
export const isOpen = (r) => statusOf(r) !== 'done';

const nf = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
export function reqLine(r) {
  const st = statusOf(r);
  const parts = [`• ${r.name} × ${nf.format(r.qty)}`];
  if (r.note) parts.push(r.note);
  if (st !== 'requested') parts.push(STATUS[st]);
  if (r.quotedPrice > 0 && (st === 'price_asked' || st === 'purchased' || st === 'shipped')) parts.push(`السعر ${nf.format(r.quotedPrice)}`);
  if (st === 'not_found' && r.alternative) parts.push(`البديل: ${r.alternative}`);
  return parts.join(' — ');
}
export const reqMessage = (list) => 'مطلوب توفير الأجهزة التالية:\n' + list.map(reqLine).join('\n');
