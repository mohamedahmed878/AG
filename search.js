// بحث الأصناف: بالباركود أو الاسم أو الماركة أو القسم، وبحرف واحد (مثلاً غ تظهر الغسالات)
export const nz = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c))
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();

export function searchProducts(products, query, extra = () => '') {
  const q = nz(query);
  if (!q) return products;
  const single = [...q].length === 1 && /\p{L}/u.test(q);
  const tokens = q.split(' ');
  const out = [];
  for (const p of products) {
    const code = nz(p.barcode), name = nz(p.name);
    const text = nz([p.name, p.category, p.brand, p.size, extra(p)].join(' '));
    let score = 0;
    if (code && code === q) score = 100;                       // باركود مطابق تماماً
    else if (single) {                                         // حرف واحد
      if (name.startsWith(q)) score = 80;                      // الاسم يبدأ بالحرف
      else if (text.split(' ').some((w) => w.startsWith(q))) score = 60;
      else if (text.includes(q)) score = 30;                   // أي منتج فيه الحرف
    } else if (tokens.every((t) => text.includes(t) || (code && code.includes(t)))) {
      score = code.includes(q) ? 70 : name.startsWith(q) ? 60 : 40;
    }
    if (score) out.push([score, p]);
  }
  return out.sort((a, b) => b[0] - a[0]).map((x) => x[1]);
}
