import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, money } from './api';
import { Empty, ErrorBox, Field, Loading, Modal, StatusBadge, useToasts, type Row } from './ui';

interface CartItem { productId: number; variantId: number | null; name: string; variantName: string; emoji: string; unitPriceMinor: number; qty: number }

export default function Shop({ slug }: { slug: string }) {
  const [toastNode, notify] = useToasts();
  const [data, setData] = useState<Row | null>(null);
  const [error, setError] = useState('');
  const [category, setCategory] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const [detail, setDetail] = useState<Row | null>(null);
  const [variantId, setVariantId] = useState<number | null>(null);
  const [qty, setQty] = useState(1);
  const [cartOpen, setCartOpen] = useState(false);
  const [confirmation, setConfirmation] = useState<Row | null>(null);
  const [track, setTrack] = useState({ code: '', phone: '' });
  const [trackResult, setTrackResult] = useState<Row | null>(null);
  const [form, setForm] = useState({ name: '', phone: '', city: '', address: '', notes: '', zoneId: '', couponCode: '' });
  const [discount, setDiscount] = useState(0);
  const [couponMsg, setCouponMsg] = useState('');
  const [placing, setPlacing] = useState(false);
  const sessionKey = useRef(localStorage.getItem(`matjar-session-${slug}`) || `s-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`);
  const [cart, setCart] = useState<CartItem[]>(() => {
    try { return JSON.parse(localStorage.getItem(`matjar-cart-${slug}`) || '[]'); } catch { return []; }
  });

  useEffect(() => { localStorage.setItem(`matjar-session-${slug}`, sessionKey.current); }, [slug]);
  useEffect(() => { localStorage.setItem(`matjar-cart-${slug}`, JSON.stringify(cart)); setDiscount(0); setCouponMsg(''); }, [cart, slug]);

  const load = useCallback(async () => {
    setError('');
    try { setData(await api(`/api/public/shop/${slug}`)); }
    catch (e) { setError(e instanceof Error ? e.message : 'تعذّر تحميل المتجر'); }
  }, [slug]);
  useEffect(() => { load(); }, [load]);

  const products: Row[] = useMemo(() => {
    if (!data) return [];
    return (data.products as Row[]).filter((p) =>
      (category === null || p.categoryId === category) &&
      (!q || `${p.name} ${p.description}`.includes(q) || p.name.replace(/[أإآ]/g, 'ا').includes(q.replace(/[أإآ]/g, 'ا'))));
  }, [data, category, q]);

  const subtotal = cart.reduce((s, i) => s + i.unitPriceMinor * i.qty, 0);
  const zone: Row | undefined = data?.zones?.find((z: Row) => String(z.id) === form.zoneId);
  const fee = !zone ? 0 : zone.free_above_minor !== null && subtotal - discount >= zone.free_above_minor ? 0 : zone.fee_minor;
  const total = Math.max(0, subtotal - discount) + fee;
  const currency: string = data?.store?.currency ?? 'ILS';

  const recordCheckoutStart = useCallback((phone = form.phone, name = form.name) => {
    if (!cart.length) return;
    api(`/api/public/shop/${slug}/checkout-start`, {
      method: 'POST',
      body: { sessionKey: sessionKey.current, name, phone, totalMinor: subtotal, cart: cart.map((i) => ({ name: i.name, variantName: i.variantName, qty: i.qty, priceMinor: i.unitPriceMinor })) },
    }).catch(() => undefined);
  }, [cart, form.name, form.phone, slug, subtotal]);

  const addToCart = (product: Row, variant: Row | null, amount: number) => {
    const unitPriceMinor = product.priceMinor + (variant?.priceDeltaMinor ?? 0);
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.productId === product.id && i.variantId === (variant?.id ?? null));
      if (idx >= 0) return prev.map((i, j) => (j === idx ? { ...i, qty: i.qty + amount } : i));
      return [...prev, { productId: product.id, variantId: variant?.id ?? null, name: product.name, variantName: variant?.name ?? '', emoji: product.emoji, unitPriceMinor, qty: amount }];
    });
    notify(`أُضيف «${product.name}» إلى السلة`);
    setDetail(null);
  };

  const applyCoupon = async () => {
    try {
      const r = await api<Row>(`/api/public/shop/${slug}/coupon`, { method: 'POST', body: { code: form.couponCode, subtotalMinor: subtotal } });
      setDiscount(r.ok ? r.discountMinor : 0);
      setCouponMsg(r.message);
      if (!r.ok) notify(r.message, true);
    } catch (e) { notify(e instanceof Error ? e.message : 'خطأ', true); }
  };

  const placeOrder = async () => {
    if (!/^[+\d][\d\s-]{8,}$/.test(form.phone.replace(/[٠-٩]/g, '0'))) { notify('أدخل رقم جوال صحيحًا', true); return; }
    setPlacing(true);
    try {
      const r = await api<Row>(`/api/public/shop/${slug}/orders`, {
        method: 'POST',
        body: {
          name: form.name, phone: form.phone, city: form.city, address: form.address, notes: form.notes,
          zoneId: form.zoneId ? Number(form.zoneId) : null, couponCode: discount > 0 ? form.couponCode : '',
          sessionKey: sessionKey.current,
          items: cart.map((i) => ({ productId: i.productId, variantId: i.variantId, qty: i.qty })),
        },
      });
      setConfirmation(r.order);
      setCart([]); setCartOpen(false);
      sessionKey.current = `s-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      localStorage.setItem(`matjar-session-${slug}`, sessionKey.current);
    } catch (e) { notify(e instanceof Error ? e.message : 'تعذّر إرسال الطلب', true); }
    finally { setPlacing(false); }
  };

  const doTrack = async () => {
    try {
      const r = await api<Row>(`/api/public/shop/${slug}/track?code=${encodeURIComponent(track.code)}&phone=${encodeURIComponent(track.phone)}`);
      setTrackResult(r.order);
    } catch (e) { setTrackResult(null); notify(e instanceof Error ? e.message : 'لم نعثر على الطلب', true); }
  };

  if (error) return <div className="shop-wrap"><ErrorBox text={error} retry={load} /></div>;
  if (!data) return <Loading />;
  const store = data.store;
  const steps = ['new', 'confirmed', 'shipped', 'delivered'];

  return (
    <div>
      {toastNode}
      <header className="shop-head" style={{ background: `linear-gradient(135deg, ${store.brandColor}, #a855f7)` }}>
        <div className="inner spread">
          <div>
            <div style={{ fontSize: '1.9rem', fontWeight: 900 }}>🛍️ {store.name}</div>
            <div>{store.city} · {store.codNote}</div>
          </div>
          <div className="row">
            {store.whatsapp && <a className="btn secondary" href={`https://wa.me/${store.whatsapp}`} target="_blank" rel="noreferrer">واتساب المتجر</a>}
            <a className="btn ghost" style={{ color: '#fff', borderColor: 'rgba(255,255,255,.5)' }} href="#track">تتبع طلبي</a>
          </div>
        </div>
      </header>

      <main className="shop-wrap">
        {confirmation && (
          <div className="card" style={{ borderColor: 'var(--green)', marginBottom: '1rem' }}>
            <h2>✅ تم استلام طلبك!</h2>
            <p>رقم التتبع: <strong dir="ltr">{confirmation.trackingCode}</strong> — احتفظ به لتتبع طلبك.</p>
            <p>المبلغ عند الاستلام: <strong>{money(confirmation.totalMinor, confirmation.currency)}</strong>
              {confirmation.deliveryFeeMinor > 0 && <> (يشمل التوصيل {money(confirmation.deliveryFeeMinor, confirmation.currency)})</>}</p>
            <p className="muted">سيتواصل معك المتجر لتأكيد الطلب قبل الشحن.</p>
            <button className="btn secondary" onClick={() => setConfirmation(null)}>متابعة التسوق</button>
          </div>
        )}

        <div className="row" style={{ marginBottom: '1rem' }}>
          <input style={{ maxWidth: 340 }} placeholder="ابحث عن منتج…" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className={`chip ${category === null ? 'active' : ''}`} onClick={() => setCategory(null)}>الكل</button>
          {(data.categories as Row[]).map((c) => (
            <button key={c.id} className={`chip ${category === c.id ? 'active' : ''}`} onClick={() => setCategory(c.id)}>{c.emoji} {c.name}</button>
          ))}
        </div>

        {products.length === 0 ? <Empty text="لا منتجات مطابقة — جرّب كلمة بحث أخرى" /> : (
          <div className="product-grid">
            {products.map((p) => {
              const inStock = p.variants.length ? p.variants.some((v: Row) => v.available > 0) : p.available > 0;
              return (
                <div key={p.id} className="product-card">
                  <div className={`product-visual grad-${p.gradient}`}>{p.emoji}</div>
                  <div className="product-body">
                    <strong>{p.name}</strong>
                    <span className="muted small">{p.description}</span>
                    <span className="price">{money(p.priceMinor, currency)}</span>
                    {!inStock && <span className="badge refused">نفدت الكمية</span>}
                    {inStock && p.available > 0 && p.available <= 5 && !p.variants.length && <span className="badge shipped">بقي {p.available} فقط</span>}
                    <button className="btn" disabled={!inStock} onClick={() => { setDetail(p); setVariantId(p.variants[0]?.id ?? null); setQty(1); }}>
                      {p.variants.length ? 'اختر الخيار' : 'أضف إلى السلة'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <section id="track" className="card" style={{ marginTop: '2rem' }}>
          <h2>📦 تتبع طلبك</h2>
          <div className="row">
            <input style={{ maxWidth: 220 }} placeholder="رقم التتبع MJ-XXXXXX" dir="ltr" value={track.code} onChange={(e) => setTrack({ ...track, code: e.target.value })} />
            <input style={{ maxWidth: 220 }} placeholder="رقم الجوال" dir="ltr" value={track.phone} onChange={(e) => setTrack({ ...track, phone: e.target.value })} />
            <button className="btn" onClick={doTrack}>تتبع</button>
          </div>
          {trackResult && (
            <div style={{ marginTop: '1rem' }}>
              <div className="row"><strong dir="ltr">{trackResult.trackingCode}</strong><StatusBadge status={trackResult.status} />
                <span>المبلغ عند الاستلام: <strong>{money(trackResult.totalMinor, trackResult.currency)}</strong></span></div>
              {steps.includes(trackResult.status) && (
                <div className="timeline">
                  {steps.map((s, i) => <span key={s} className={`step ${i <= steps.indexOf(trackResult.status) ? 'done' : ''}`}>
                    {s === 'new' ? 'استُلم' : s === 'confirmed' ? 'مؤكد' : s === 'shipped' ? 'في الطريق' : 'سُلّم'}</span>)}
                </div>
              )}
              <ul>{(trackResult.items as Row[]).map((i, idx) => <li key={idx}>{i.name}{i.variant_name ? ` (${i.variant_name})` : ''} × {i.qty} — {money(i.line_total_minor, trackResult.currency)}</li>)}</ul>
            </div>
          )}
        </section>
        <p className="muted small" style={{ textAlign: 'center', marginTop: '1.5rem' }}>يعمل بواسطة متجر · Matjar — الدفع عند الاستلام</p>
      </main>

      {cart.length > 0 && !cartOpen && (
        <button className="btn cart-fab" onClick={() => { setCartOpen(true); recordCheckoutStart(); }}>
          🧺 السلة ({cart.reduce((s, i) => s + i.qty, 0)}) — {money(subtotal, currency)}
        </button>
      )}

      {detail && (
        <Modal title={detail.name} onClose={() => setDetail(null)}>
          <div className={`product-visual grad-${detail.gradient}`} style={{ borderRadius: 12, marginBottom: '1rem' }}>{detail.emoji}</div>
          <p className="muted">{detail.description}</p>
          {detail.variants.length > 0 && (
            <Field label="الخيار">
              <div className="row">
                {(detail.variants as Row[]).map((v) => (
                  <button key={v.id} disabled={v.available <= 0} className={`chip ${variantId === v.id ? 'active' : ''}`} onClick={() => setVariantId(v.id)}>
                    {v.name}{v.priceDeltaMinor ? ` (${v.priceDeltaMinor > 0 ? '+' : ''}${money(v.priceDeltaMinor, currency)})` : ''}{v.available <= 0 ? ' — نفد' : ''}
                  </button>
                ))}
              </div>
            </Field>
          )}
          <div className="spread">
            <span className="qty-ctrl">
              <button onClick={() => setQty(Math.max(1, qty - 1))}>−</button><strong>{qty}</strong>
              <button onClick={() => setQty(qty + 1)}>+</button>
            </span>
            <span className="price">{money((detail.priceMinor + (detail.variants.find((v: Row) => v.id === variantId)?.priceDeltaMinor ?? 0)) * qty, currency)}</span>
          </div>
          <button className="btn" style={{ width: '100%', marginTop: '1rem' }}
            onClick={() => addToCart(detail, detail.variants.find((v: Row) => v.id === variantId) ?? null, qty)}>
            أضف إلى السلة — الدفع عند الاستلام
          </button>
        </Modal>
      )}

      {cartOpen && (
        <Modal title="🧺 سلة التسوق وإتمام الطلب" onClose={() => setCartOpen(false)} wide>
          {cart.length === 0 ? <Empty text="سلتك فارغة" /> : (
            <>
              <div className="table-wrap"><table>
                <thead><tr><th>المنتج</th><th>الكمية</th><th>المجموع</th><th></th></tr></thead>
                <tbody>
                  {cart.map((i, idx) => (
                    <tr key={idx}>
                      <td>{i.emoji} {i.name}{i.variantName ? ` (${i.variantName})` : ''}<div className="muted small">{money(i.unitPriceMinor, currency)}</div></td>
                      <td><span className="qty-ctrl">
                        <button onClick={() => setCart(cart.map((c, j) => j === idx ? { ...c, qty: Math.max(1, c.qty - 1) } : c))}>−</button>
                        {i.qty}
                        <button onClick={() => setCart(cart.map((c, j) => j === idx ? { ...c, qty: c.qty + 1 } : c))}>+</button>
                      </span></td>
                      <td>{money(i.unitPriceMinor * i.qty, currency)}</td>
                      <td><button className="btn danger small" onClick={() => setCart(cart.filter((_, j) => j !== idx))}>حذف</button></td>
                    </tr>
                  ))}
                </tbody>
              </table></div>

              <h3 style={{ marginTop: '1.2rem' }}>بيانات التوصيل — الدفع عند الاستلام</h3>
              <div className="grid cols-2">
                <Field label="الاسم الكامل *"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
                <Field label="رقم الجوال *"><input dir="ltr" placeholder="0599 000 000" value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  onBlur={() => recordCheckoutStart()} /></Field>
                <Field label="المدينة *"><input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></Field>
                <Field label="منطقة التوصيل *">
                  <select value={form.zoneId} onChange={(e) => setForm({ ...form, zoneId: e.target.value })}>
                    <option value="">اختر المنطقة…</option>
                    {(data.zones as Row[]).map((z) => (
                      <option key={z.id} value={z.id}>{z.name} — {z.fee_minor === 0 ? 'مجاني' : money(z.fee_minor, currency)}
                        {z.free_above_minor ? ` (مجاني فوق ${money(z.free_above_minor, currency)})` : ''}{z.eta ? ` · ${z.eta}` : ''}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label="العنوان بالتفصيل *"><input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="الحي، الشارع، علامة مميزة" /></Field>
              <Field label="ملاحظات (اختياري)"><textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
              <Field label="كوبون خصم (اختياري)">
                <div className="row">
                  <input style={{ maxWidth: 220 }} dir="ltr" value={form.couponCode} onChange={(e) => setForm({ ...form, couponCode: e.target.value })} placeholder="WELCOME10" />
                  <button className="btn secondary" onClick={applyCoupon}>تطبيق</button>
                  {couponMsg && <span className={discount > 0 ? '' : 'muted'}>{couponMsg}</span>}
                </div>
              </Field>
              <dl className="kv">
                <dt>المجموع الفرعي</dt><dd>{money(subtotal, currency)}</dd>
                {discount > 0 && <><dt>خصم الكوبون</dt><dd>−{money(discount, currency)}</dd></>}
                <dt>التوصيل</dt><dd>{zone ? (fee === 0 ? 'مجاني 🎉' : money(fee, currency)) : 'اختر المنطقة'}</dd>
                <dt>الإجمالي عند الاستلام</dt><dd className="price">{money(total, currency)}</dd>
              </dl>
              <button className="btn" style={{ width: '100%', marginTop: '1rem', padding: '.9rem' }} disabled={placing} onClick={placeOrder}>
                {placing ? 'جارٍ إرسال الطلب…' : `تأكيد الطلب — ادفع ${money(total, currency)} عند الاستلام`}
              </button>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
