import { useCallback, useEffect, useState } from 'react';
import { api, dateAr, downloadCsv, fromMinor, getToken, money, setToken, toMinor } from './api';
import Shop from './Shop';
import { copyText, Empty, ErrorBox, Field, Loading, Modal, StatusBadge, STATUS_AR, useToasts, type Notify, type Row } from './ui';

const NAV = [
  ['dashboard', '📊', 'لوحة التحكم'], ['orders', '🧾', 'الطلبات'], ['products', '🛍️', 'المنتجات'],
  ['coupons', '🎟️', 'الكوبونات'], ['zones', '🚚', 'مناطق التوصيل'], ['customers', '👥', 'الزبائن'],
  ['abandoned', '🧺', 'سلال متروكة'], ['reports', '📈', 'التقارير'], ['settings', '⚙️', 'الإعدادات'],
] as const;
type Page = (typeof NAV)[number][0];

export default function App() {
  const shopMatch = window.location.pathname.match(/^\/shop\/([^/]+)/);
  if (shopMatch) return <Shop slug={decodeURIComponent(shopMatch[1])} />;
  return <AdminOrLanding />;
}

function AdminOrLanding() {
  const [toastNode, notify] = useToasts();
  const [authed, setAuthed] = useState(!!getToken());
  const [view, setView] = useState<'landing' | 'login' | 'register'>('landing');
  const [page, setPage] = useState<Page>('dashboard');
  const [store, setStore] = useState<Row | null>(null);

  const loadStore = useCallback(async () => {
    try { const r = await api<Row>('/api/store'); setStore(r.store); }
    catch { setToken(''); setAuthed(false); }
  }, []);
  useEffect(() => { if (authed) loadStore(); }, [authed, loadStore]);

  if (!authed) {
    return (
      <div>
        {toastNode}
        <div className="topbar">
          <div className="logo"><span className="logo-mark">م</span> متجر <span className="muted small">Matjar</span></div>
          <div className="row">
            <button className="btn ghost" onClick={() => setView('login')}>تسجيل الدخول</button>
            <button className="btn" onClick={() => setView('register')}>أنشئ متجرك</button>
          </div>
        </div>
        {view === 'landing' && (
          <main className="hero">
            <h1>متجرك، رابطك،<br />والدفع عند الاستلام 💜</h1>
            <p className="tagline">واجهة متجر عربية أولًا مصممة لواقع التجارة في منطقتنا: طلبات الدفع عند الاستلام،
              حجز مخزون، كوبونات، مناطق توصيل، متابعة الرفض والمرتجعات، واسترداد السلال المتروكة — مع قوالب واتساب جاهزة للنسخ.</p>
            <div className="row" style={{ margin: '1.4rem 0 2.4rem' }}>
              <button className="btn" style={{ padding: '.9rem 1.8rem', fontSize: '1.05rem' }} onClick={() => setView('register')}>ابدأ مجانًا — أنشئ متجرك</button>
              <a className="btn secondary" style={{ padding: '.9rem 1.8rem' }} href="/shop/matjar-demo">شاهد المتجر التجريبي</a>
            </div>
            <div className="grid cols-3">
              {[
                ['💵', 'دفع عند الاستلام أولًا', 'تسوية نقدية يومية: المتوقع مقابل المحصّل، ونسبة الرفض عند الباب تحت عينك دائمًا.'],
                ['📦', 'مخزون لا يكذب', 'حجز عند الطلب، خصم عند التأكيد، وتحرير تلقائي عند الإلغاء أو الرفض.'],
                ['💬', 'واتساب بلا وعود كاذبة', 'قوالب رسائل عربية لكل حالة طلب تنسخها وتلصقها بنفسك — لا ندّعي الإرسال أبدًا.'],
                ['🧺', 'سلال متروكة', 'من بدأ الشراء ولم يُكمل يظهر في قائمة استرداد مرتبة بقيمة السلة.'],
                ['🎟️', 'كوبونات ومناطق توصيل', 'نسب ومبالغ ثابتة وحدود استخدام، ورسوم توصيل مع شحن مجاني فوق مبلغ.'],
                ['🔓', 'مفتوح المصدر', 'بياناتك على خادمك. SQLite واحد، بلا خدمات خارجية، ورخصة MIT.'],
              ].map(([ico, title, body]) => (
                <div key={title} className="card"><div style={{ fontSize: '1.8rem' }}>{ico}</div><h3>{title}</h3><p className="muted">{body}</p></div>
              ))}
            </div>
            <p className="muted small" style={{ marginTop: '2rem' }}>
              للتجربة: <span dir="ltr">demo@matjar.app / demo1234</span> — متجر تجريبي ببيانات خيالية بالكامل.
            </p>
          </main>
        )}
        {view !== 'landing' && (
          <AuthForm mode={view} notify={notify}
            onDone={() => { setAuthed(true); setView('landing'); }}
            switchTo={() => setView(view === 'login' ? 'register' : 'login')} />
        )}
      </div>
    );
  }

  const currency: string = store?.currency ?? 'ILS';
  return (
    <div className="shell">
      {toastNode}
      <aside className="sidebar">
        <div className="logo"><span className="logo-mark">م</span> متجر</div>
        <div className="muted small" style={{ marginBottom: '1rem' }}>{store?.name ?? '…'}</div>
        {NAV.map(([key, ico, label]) => (
          <button key={key} className={`nav-item ${page === key ? 'active' : ''}`} onClick={() => setPage(key)}>
            <span>{ico}</span>{label}
          </button>
        ))}
        <hr style={{ border: 0, borderTop: '1px solid var(--line)', margin: '1rem 0' }} />
        {store && <a className="nav-item" href={`/shop/${store.slug}`} target="_blank" rel="noreferrer">🌐 واجهة متجري</a>}
        <button className="nav-item" onClick={async () => { await api('/api/auth/logout', { method: 'POST' }).catch(() => undefined); setToken(''); setAuthed(false); }}>
          🚪 تسجيل الخروج
        </button>
      </aside>
      <main className="main">
        {page === 'dashboard' && <Dashboard notify={notify} currency={currency} go={setPage} />}
        {page === 'orders' && <Orders notify={notify} currency={currency} />}
        {page === 'products' && <Products notify={notify} currency={currency} />}
        {page === 'coupons' && <Coupons notify={notify} currency={currency} />}
        {page === 'zones' && <Zones notify={notify} currency={currency} />}
        {page === 'customers' && <Customers notify={notify} currency={currency} />}
        {page === 'abandoned' && <Abandoned notify={notify} currency={currency} />}
        {page === 'reports' && <Reports notify={notify} currency={currency} />}
        {page === 'settings' && <Settings notify={notify} store={store} reload={loadStore} />}
      </main>
      <nav className="bottom-nav">
        {NAV.map(([key, ico, label]) => (
          <button key={key} className={page === key ? 'active' : ''} onClick={() => setPage(key)}>
            <span className="ico">{ico}</span>{label}
          </button>
        ))}
      </nav>
    </div>
  );
}

function AuthForm({ mode, notify, onDone, switchTo }: { mode: 'login' | 'register'; notify: Notify; onDone: () => void; switchTo: () => void }) {
  const [f, setF] = useState({ storeName: '', name: '', email: '', password: '', slug: '' });
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      const r = await api<Row>(`/api/auth/${mode}`, { method: 'POST', body: f });
      setToken(r.token);
      notify(mode === 'register' ? `أهلًا بك! رابط متجرك: /shop/${r.store.slug}` : 'مرحبًا بعودتك');
      onDone();
    } catch (e) { notify(e instanceof Error ? e.message : 'خطأ', true); }
    finally { setBusy(false); }
  };
  return (
    <div className="auth-wrap"><div className="card">
      <h1>{mode === 'register' ? 'أنشئ متجرك 🛍️' : 'تسجيل الدخول'}</h1>
      {mode === 'register' && <>
        <Field label="اسم المتجر *"><input value={f.storeName} onChange={(e) => setF({ ...f, storeName: e.target.value })} placeholder="متجر الياسمين" /></Field>
        <Field label="رابط المتجر (إنجليزي، اختياري)"><input dir="ltr" value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value })} placeholder="yasmin-shop" /></Field>
        <Field label="اسمك *"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      </>}
      <Field label="البريد الإلكتروني *"><input dir="ltr" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
      <Field label="كلمة المرور *"><input dir="ltr" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
      <button className="btn" style={{ width: '100%', padding: '.8rem' }} disabled={busy} onClick={submit}>
        {busy ? 'جارٍ…' : mode === 'register' ? 'إنشاء المتجر' : 'دخول'}
      </button>
      <p className="muted small" style={{ textAlign: 'center' }}>
        {mode === 'login' ? 'ليس لديك متجر؟ ' : 'لديك متجر؟ '}
        <a href="#" onClick={(e) => { e.preventDefault(); switchTo(); }}>{mode === 'login' ? 'أنشئ واحدًا' : 'سجّل الدخول'}</a>
      </p>
      {mode === 'login' && <p className="muted small" style={{ textAlign: 'center' }}>تجريبي: <span dir="ltr">demo@matjar.app / demo1234</span></p>}
    </div></div>
  );
}

function useLoad<T>(path: string, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try { setData(await api<T>(path)); }
    catch (e) { setError(e instanceof Error ? e.message : 'خطأ في التحميل'); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(() => { load(); }, [load]);
  return { data, error, load };
}

function Dashboard({ notify, currency, go }: { notify: Notify; currency: string; go: (p: Page) => void }) {
  const [days, setDays] = useState(30);
  const { data, error, load } = useLoad<Row>(`/api/dashboard?days=${days}`, [days]);
  if (error) return <ErrorBox text={error} retry={load} />;
  if (!data) return <Loading />;
  void notify;
  return (
    <div>
      <div className="spread"><h1>📊 لوحة التحكم</h1>
        <select style={{ width: 160 }} value={days} onChange={(e) => setDays(Number(e.target.value))}>
          <option value={1}>اليوم</option><option value={7}>آخر ٧ أيام</option>
          <option value={30}>آخر ٣٠ يومًا</option><option value={90}>آخر ٩٠ يومًا</option>
        </select></div>
      <div className="grid cols-4">
        <div className="card stat"><div className="num">{money(data.today.salesMinor, currency)}</div><div className="lbl">مبيعات اليوم ({data.today.orders} طلب)</div></div>
        <div className="card stat"><div className="num">{money(data.periodSalesMinor, currency)}</div><div className="lbl">مبيعات الفترة · {data.ordersPlaced} طلب</div></div>
        <div className="card stat"><div className="num">{money(data.aovMinor, currency)}</div><div className="lbl">متوسط قيمة الطلب</div></div>
        <div className="card stat"><div className="num">{data.conversionRate}%</div><div className="lbl">التحويل من بدء الشراء ({data.checkoutStarts})</div></div>
        <div className="card stat"><div className="num">{money(data.revenueCollectedMinor, currency)}</div><div className="lbl">نقد محصّل فعليًا</div></div>
        <div className="card stat"><div className="num">{money(data.expectedCodMinor, currency)}</div><div className="lbl">نقد متوقع (COD)</div></div>
        <div className="card stat"><div className="num" style={{ color: data.codDiscrepancyMinor > 0 ? 'var(--amber)' : 'var(--green)' }}>{money(data.codDiscrepancyMinor, currency)}</div><div className="lbl">فرق التسوية (متوقع − محصّل)</div></div>
        <div className="card stat"><div className="num">{data.refusalRate}%</div><div className="lbl">نسبة الرفض/الإرجاع</div></div>
        <div className="card stat"><div className="num">{money(data.grossProfitMinor, currency)}</div><div className="lbl">ربح إجمالي مُسلَّم · هامش {data.profitMarginPercent}%</div></div>
        <div className="card stat"><div className="num">{data.abandonedCount}</div><div className="lbl">سلال متروكة <button className="btn ghost small" onClick={() => go('abandoned')}>استرداد</button></div></div>
      </div>
      <div className="grid cols-2" style={{ marginTop: '1rem' }}>
        <div className="card"><h2>الطلبات حسب الحالة</h2>
          <div className="row">{Object.entries(data.byStatus as Record<string, number>).map(([s, n]) => (
            <span key={s}><StatusBadge status={s} /> <strong>{n}</strong></span>))}</div>
          <h2 style={{ marginTop: '1.2rem' }}>الأكثر مبيعًا</h2>
          {data.topProducts.length === 0 ? <Empty text="لا مبيعات بعد في هذه الفترة" /> : (
            <table><tbody>{(data.topProducts as Row[]).map((p) => (
              <tr key={p.name}><td>{p.name}</td><td>{p.qty} قطعة</td><td>{money(p.revenueMinor, currency)}</td></tr>))}</tbody></table>)}
        </div>
        <div className="card"><h2>⚠️ مخزون منخفض</h2>
          {data.lowStock.length === 0 ? <p className="muted">كل المنتجات متوفرة بشكل جيد.</p> : (
            <table><tbody>{(data.lowStock as Row[]).map((p) => (
              <tr key={p.id}><td>{p.emoji} {p.name}</td><td>متاح {p.available}</td><td className="muted">محجوز {p.reserved}</td></tr>))}</tbody></table>)}
          <h2 style={{ marginTop: '1.2rem' }}>أحدث الطلبات</h2>
          {data.recentOrders.length === 0 ? <Empty text="لا طلبات بعد — شارك رابط متجرك" /> : (
            <table><tbody>{(data.recentOrders as Row[]).map((o) => (
              <tr key={o.id}><td dir="ltr">{o.tracking_code}</td><td>{o.customer_name}</td>
                <td><StatusBadge status={o.status} /></td><td>{money(o.total_minor, currency)}</td></tr>))}</tbody></table>)}
        </div>
      </div>
    </div>
  );
}

function Orders({ notify, currency }: { notify: Notify; currency: string }) {
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const { data, error, load } = useLoad<Row>('/api/orders');
  const [detail, setDetail] = useState<Row | null>(null);
  const [template, setTemplate] = useState('');
  if (error) return <ErrorBox text={error} retry={load} />;
  if (!data) return <Loading />;
  const orders = (data.orders as Row[]).filter((o) =>
    (!status || o.status === status) && (!q || `${o.customer_name} ${o.phone} ${o.tracking_code}`.includes(q)));
  const openDetail = async (id: number) => {
    try { const r = await api<Row>(`/api/orders/${id}`); setDetail(r.order); setTemplate(r.whatsappTemplate); }
    catch (e) { notify(e instanceof Error ? e.message : 'خطأ', true); }
  };
  const transition = async (to: string) => {
    try {
      const r = await api<Row>(`/api/orders/${detail!.id}/transition`, { method: 'POST', body: { to } });
      setDetail(r.order); setTemplate(r.whatsappTemplate);
      notify(`أصبح الطلب: ${STATUS_AR[to]}`);
      load();
    } catch (e) { notify(e instanceof Error ? e.message : 'خطأ', true); }
  };
  const collect = async () => {
    try {
      const r = await api<Row>(`/api/orders/${detail!.id}/collect`, { method: 'POST', body: {} });
      setDetail(r.order); notify('تم تسجيل التحصيل النقدي 💵'); load();
    } catch (e) { notify(e instanceof Error ? e.message : 'خطأ', true); }
  };
  return (
    <div>
      <h1>🧾 الطلبات</h1>
      <div className="row" style={{ marginBottom: '1rem' }}>
        <input style={{ maxWidth: 280 }} placeholder="ابحث بالاسم أو الهاتف أو رقم التتبع…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className={`chip ${!status ? 'active' : ''}`} onClick={() => setStatus('')}>الكل</button>
        {Object.keys(STATUS_AR).map((s) => (
          <button key={s} className={`chip ${status === s ? 'active' : ''}`} onClick={() => setStatus(s)}>{STATUS_AR[s]}</button>
        ))}
      </div>
      {orders.length === 0 ? <Empty text="لا طلبات مطابقة" /> : (
        <div className="card table-wrap"><table>
          <thead><tr><th>التتبع</th><th>الزبون</th><th>المدينة</th><th>الحالة</th><th>الإجمالي</th><th>المحصّل</th><th>التاريخ</th><th></th></tr></thead>
          <tbody>{orders.map((o) => (
            <tr key={o.id}>
              <td dir="ltr">{o.tracking_code}</td><td>{o.customer_name}<div className="muted small" dir="ltr">{o.phone}</div></td>
              <td>{o.city}</td><td><StatusBadge status={o.status} /></td>
              <td>{money(o.total_minor, currency)}</td><td>{money(o.cod_collected_minor, currency)}</td>
              <td className="small">{dateAr(o.created_at)}</td>
              <td><button className="btn secondary small" onClick={() => openDetail(o.id)}>التفاصيل</button></td>
            </tr>))}</tbody>
        </table></div>
      )}
      {detail && (
        <Modal title={`طلب ${detail.tracking_code}`} onClose={() => setDetail(null)} wide>
          <div className="row"><StatusBadge status={detail.status} /><span className="muted">{dateAr(detail.created_at)}</span></div>
          <dl className="kv" style={{ marginTop: '.8rem' }}>
            <dt>الزبون</dt><dd>{detail.customer_name} · <span dir="ltr">{detail.phone}</span></dd>
            <dt>العنوان</dt><dd>{detail.city} — {detail.address}{detail.zone_name ? ` (${detail.zone_name})` : ''}</dd>
            {detail.notes && <><dt>ملاحظات</dt><dd>{detail.notes}</dd></>}
            <dt>المجموع الفرعي</dt><dd>{money(detail.subtotal_minor, currency)}</dd>
            {detail.discount_minor > 0 && <><dt>الخصم {detail.coupon_code}</dt><dd>−{money(detail.discount_minor, currency)}</dd></>}
            <dt>التوصيل</dt><dd>{money(detail.delivery_fee_minor, currency)}</dd>
            <dt>الإجمالي عند الاستلام</dt><dd>{money(detail.total_minor, currency)}</dd>
            <dt>المحصّل</dt><dd>{money(detail.cod_collected_minor, currency)}{detail.cod_collected_at ? ` · ${dateAr(detail.cod_collected_at)}` : ''}</dd>
          </dl>
          <table style={{ marginTop: '.8rem' }}><tbody>
            {(detail.items as Row[]).map((i) => (
              <tr key={i.id}><td>{i.name}{i.variant_name ? ` (${i.variant_name})` : ''}</td><td>× {i.qty}</td><td>{money(i.line_total_minor, currency)}</td></tr>
            ))}
          </tbody></table>
          <h3 style={{ marginTop: '1rem' }}>إجراءات</h3>
          <div className="row">
            {(detail.nextStatuses as string[]).map((s) => (
              <button key={s} className={`btn small ${['refused', 'cancelled', 'returned'].includes(s) ? 'danger' : ''}`} onClick={() => transition(s)}>
                {s === 'confirmed' ? '✅ تأكيد' : s === 'shipped' ? '🚚 شحن' : s === 'delivered' ? '📦 تسليم' :
                  s === 'refused' ? '🚪 رفض عند الباب' : s === 'returned' ? '↩️ إرجاع' : '✕ إلغاء'}
              </button>
            ))}
            {['confirmed', 'shipped', 'delivered'].includes(detail.status) && detail.cod_collected_minor < detail.total_minor && (
              <button className="btn small secondary" onClick={collect}>💵 تسجيل تحصيل النقد</button>
            )}
            <button className="btn small ghost no-print" onClick={() => window.print()}>🖨️ طباعة</button>
          </div>
          <h3 style={{ marginTop: '1.2rem' }}>💬 قالب واتساب (انسخ والصق — متجر لا يرسل رسائل)</h3>
          <pre className="template">{template}</pre>
          <button className="btn secondary small" onClick={() => copyText(template, notify)}>نسخ القالب</button>
        </Modal>
      )}
    </div>
  );
}

function Products({ notify, currency }: { notify: Notify; currency: string }) {
  const { data, error, load } = useLoad<Row>('/api/products');
  const cats = useLoad<Row>('/api/categories');
  const [editing, setEditing] = useState<Row | null>(null);
  const [newCat, setNewCat] = useState('');
  if (error) return <ErrorBox text={error} retry={load} />;
  if (!data) return <Loading />;
  const blank = { name: '', description: '', emoji: '🛍️', gradient: 'violet', categoryId: '', price: '', cost: '', stock: '0', active: true, variants: [] as Row[] };
  const openEdit = (p: Row | null) => setEditing(p ? {
    id: p.id, name: p.name, description: p.description, emoji: p.emoji, gradient: p.gradient,
    categoryId: p.category_id ?? '', price: fromMinor(p.price_minor), cost: fromMinor(p.cost_minor),
    stock: String(p.stock), active: !!p.active,
    variants: (p.variants as Row[]).map((v) => ({ id: v.id, name: v.name, delta: fromMinor(v.price_delta_minor), stock: String(v.stock), sku: v.sku })),
  } : { ...blank });
  const save = async () => {
    const body = {
      name: editing!.name, description: editing!.description, emoji: editing!.emoji, gradient: editing!.gradient,
      categoryId: editing!.categoryId ? Number(editing!.categoryId) : null,
      priceMinor: toMinor(editing!.price), costMinor: toMinor(editing!.cost), stock: Number(editing!.stock) || 0,
      active: editing!.active,
      variants: (editing!.variants as Row[]).filter((v) => v.name.trim()).map((v) => ({
        id: v.id, name: v.name, priceDeltaMinor: toMinor(v.delta), stock: Number(v.stock) || 0, sku: v.sku || '',
      })),
    };
    try {
      await api(editing!.id ? `/api/products/${editing!.id}` : '/api/products', { method: editing!.id ? 'PUT' : 'POST', body });
      notify('تم حفظ المنتج'); setEditing(null); load();
    } catch (e) { notify(e instanceof Error ? e.message : 'خطأ', true); }
  };
  const remove = async (p: Row) => {
    if (!confirm(`حذف «${p.name}»؟`)) return;
    try { await api(`/api/products/${p.id}`, { method: 'DELETE' }); notify('تم الحذف'); load(); }
    catch (e) { notify(e instanceof Error ? e.message : 'خطأ', true); }
  };
  return (
    <div>
      <div className="spread"><h1>🛍️ المنتجات</h1><button className="btn" onClick={() => openEdit(null)}>+ منتج جديد</button></div>
      <div className="card" style={{ marginBottom: '1rem' }}>
        <div className="row">
          <strong>التصنيفات:</strong>
          {(cats.data?.categories ?? []).map((c: Row) => (
            <span key={c.id} className="badge">{c.emoji} {c.name}
              <button className="btn ghost small" onClick={async () => { await api(`/api/categories/${c.id}`, { method: 'DELETE' }); cats.load(); load(); }}>✕</button></span>
          ))}
          <input style={{ maxWidth: 200 }} placeholder="تصنيف جديد…" value={newCat} onChange={(e) => setNewCat(e.target.value)} />
          <button className="btn secondary small" onClick={async () => {
            if (!newCat.trim()) return;
            await api('/api/categories', { method: 'POST', body: { name: newCat } }); setNewCat(''); cats.load();
          }}>إضافة</button>
        </div>
      </div>
      {(data.products as Row[]).length === 0 ? <Empty text="لا منتجات بعد — أضف أول منتج" /> : (
        <div className="card table-wrap"><table>
          <thead><tr><th>المنتج</th><th>السعر</th><th>التكلفة</th><th>الهامش</th><th>المخزون</th><th>المحجوز</th><th>المتاح</th><th>الخيارات</th><th>الحالة</th><th></th></tr></thead>
          <tbody>{(data.products as Row[]).map((p) => (
            <tr key={p.id}>
              <td><span style={{ fontSize: '1.3rem' }}>{p.emoji}</span> {p.name}</td>
              <td>{money(p.price_minor, currency)}</td><td>{money(p.cost_minor, currency)}</td>
              <td>{p.marginPercent}%</td><td>{p.stock}</td><td>{p.reserved}</td>
              <td><strong style={{ color: p.available <= 5 ? 'var(--red)' : undefined }}>{p.available}</strong></td>
              <td className="small">{(p.variants as Row[]).map((v) => `${v.name} (${v.available})`).join('، ') || '—'}</td>
              <td>{p.active ? <span className="badge delivered">مفعّل</span> : <span className="badge cancelled">موقوف</span>}</td>
              <td><div className="row">
                <button className="btn secondary small" onClick={() => openEdit(p)}>تعديل</button>
                <button className="btn danger small" onClick={() => remove(p)}>حذف</button>
              </div></td>
            </tr>))}</tbody>
        </table></div>
      )}
      {editing && (
        <Modal title={editing.id ? 'تعديل منتج' : 'منتج جديد'} onClose={() => setEditing(null)} wide>
          <div className="grid cols-2">
            <Field label="الاسم *"><input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></Field>
            <Field label="التصنيف"><select value={editing.categoryId} onChange={(e) => setEditing({ ...editing, categoryId: e.target.value })}>
              <option value="">بدون تصنيف</option>
              {(cats.data?.categories ?? []).map((c: Row) => <option key={c.id} value={c.id}>{c.emoji} {c.name}</option>)}
            </select></Field>
            <Field label="الإيموجي"><input value={editing.emoji} onChange={(e) => setEditing({ ...editing, emoji: e.target.value })} /></Field>
            <Field label="لون الخلفية"><select value={editing.gradient} onChange={(e) => setEditing({ ...editing, gradient: e.target.value })}>
              {['violet', 'rose', 'amber', 'teal', 'blue', 'slate'].map((g) => <option key={g} value={g}>{g}</option>)}
            </select></Field>
            <Field label={`سعر البيع (${currency})`}><input type="number" step="0.01" value={editing.price} onChange={(e) => setEditing({ ...editing, price: e.target.value })} /></Field>
            <Field label={`التكلفة (${currency})`}><input type="number" step="0.01" value={editing.cost} onChange={(e) => setEditing({ ...editing, cost: e.target.value })} /></Field>
            <Field label="المخزون (بدون خيارات)"><input type="number" value={editing.stock} onChange={(e) => setEditing({ ...editing, stock: e.target.value })} /></Field>
            <Field label="مفعّل في المتجر"><select value={editing.active ? '1' : '0'} onChange={(e) => setEditing({ ...editing, active: e.target.value === '1' })}>
              <option value="1">نعم</option><option value="0">لا</option></select></Field>
          </div>
          <Field label="الوصف"><textarea rows={2} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></Field>
          <h3>الخيارات (مقاس/لون…) — لكل خيار مخزونه وفرق سعره</h3>
          {(editing.variants as Row[]).map((v, i) => (
            <div key={i} className="row" style={{ marginBottom: '.5rem' }}>
              <input style={{ maxWidth: 180 }} placeholder="اسم الخيار" value={v.name}
                onChange={(e) => setEditing({ ...editing, variants: editing.variants.map((x: Row, j: number) => j === i ? { ...x, name: e.target.value } : x) })} />
              <input style={{ maxWidth: 140 }} type="number" step="0.01" placeholder="فرق السعر" value={v.delta}
                onChange={(e) => setEditing({ ...editing, variants: editing.variants.map((x: Row, j: number) => j === i ? { ...x, delta: e.target.value } : x) })} />
              <input style={{ maxWidth: 120 }} type="number" placeholder="المخزون" value={v.stock}
                onChange={(e) => setEditing({ ...editing, variants: editing.variants.map((x: Row, j: number) => j === i ? { ...x, stock: e.target.value } : x) })} />
              <button className="btn danger small" onClick={() => setEditing({ ...editing, variants: editing.variants.filter((_: Row, j: number) => j !== i) })}>✕</button>
            </div>
          ))}
          <button className="btn ghost small" onClick={() => setEditing({ ...editing, variants: [...editing.variants, { name: '', delta: '0', stock: '0' }] })}>+ إضافة خيار</button>
          <div className="row" style={{ marginTop: '1.2rem' }}>
            <button className="btn" onClick={save}>حفظ</button>
            <button className="btn ghost" onClick={() => setEditing(null)}>إلغاء</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Coupons({ notify, currency }: { notify: Notify; currency: string }) {
  const { data, error, load } = useLoad<Row>('/api/coupons');
  const [editing, setEditing] = useState<Row | null>(null);
  if (error) return <ErrorBox text={error} retry={load} />;
  if (!data) return <Loading />;
  const save = async () => {
    const body = {
      code: editing!.code, kind: editing!.kind,
      value: editing!.kind === 'percent' ? Number(editing!.value) : toMinor(editing!.value),
      minOrderMinor: toMinor(editing!.minOrder || '0'), expiresAt: editing!.expiresAt || null,
      usageLimit: editing!.usageLimit === '' ? null : Number(editing!.usageLimit), active: editing!.active,
    };
    try {
      await api(editing!.id ? `/api/coupons/${editing!.id}` : '/api/coupons', { method: editing!.id ? 'PUT' : 'POST', body });
      notify('تم حفظ الكوبون'); setEditing(null); load();
    } catch (e) { notify(e instanceof Error ? e.message : 'خطأ', true); }
  };
  return (
    <div>
      <div className="spread"><h1>🎟️ الكوبونات</h1>
        <button className="btn" onClick={() => setEditing({ code: '', kind: 'percent', value: '10', minOrder: '0', expiresAt: '', usageLimit: '', active: true })}>+ كوبون جديد</button></div>
      {(data.coupons as Row[]).length === 0 ? <Empty text="لا كوبونات بعد" /> : (
        <div className="card table-wrap"><table>
          <thead><tr><th>الرمز</th><th>الخصم</th><th>حد أدنى</th><th>الاستخدام</th><th>ينتهي</th><th>الحالة</th><th></th></tr></thead>
          <tbody>{(data.coupons as Row[]).map((c) => (
            <tr key={c.id}><td dir="ltr"><strong>{c.code}</strong></td>
              <td>{c.kind === 'percent' ? `${c.value}%` : money(c.value, currency)}</td>
              <td>{money(c.min_order_minor, currency)}</td>
              <td>{c.used_count}{c.usage_limit !== null ? ` / ${c.usage_limit}` : ''}</td>
              <td>{c.expires_at?.slice(0, 10) ?? '—'}</td>
              <td>{c.active ? <span className="badge delivered">مفعّل</span> : <span className="badge cancelled">موقوف</span>}</td>
              <td><div className="row">
                <button className="btn secondary small" onClick={() => setEditing({
                  id: c.id, code: c.code, kind: c.kind, value: c.kind === 'percent' ? String(c.value) : fromMinor(c.value),
                  minOrder: fromMinor(c.min_order_minor), expiresAt: c.expires_at?.slice(0, 10) ?? '',
                  usageLimit: c.usage_limit ?? '', active: !!c.active,
                })}>تعديل</button>
                <button className="btn danger small" onClick={async () => { await api(`/api/coupons/${c.id}`, { method: 'DELETE' }); load(); }}>حذف</button>
              </div></td></tr>))}</tbody>
        </table></div>
      )}
      {editing && (
        <Modal title="كوبون" onClose={() => setEditing(null)}>
          <Field label="الرمز *"><input dir="ltr" value={editing.code} onChange={(e) => setEditing({ ...editing, code: e.target.value.toUpperCase() })} placeholder="WELCOME10" /></Field>
          <div className="grid cols-2">
            <Field label="النوع"><select value={editing.kind} onChange={(e) => setEditing({ ...editing, kind: e.target.value })}>
              <option value="percent">نسبة %</option><option value="fixed">مبلغ ثابت</option></select></Field>
            <Field label={editing.kind === 'percent' ? 'النسبة %' : `المبلغ (${currency})`}>
              <input type="number" step="0.01" value={editing.value} onChange={(e) => setEditing({ ...editing, value: e.target.value })} /></Field>
            <Field label={`حد أدنى للطلب (${currency})`}><input type="number" step="0.01" value={editing.minOrder} onChange={(e) => setEditing({ ...editing, minOrder: e.target.value })} /></Field>
            <Field label="حد الاستخدام (فارغ = بلا حد)"><input type="number" value={editing.usageLimit} onChange={(e) => setEditing({ ...editing, usageLimit: e.target.value })} /></Field>
            <Field label="تاريخ الانتهاء"><input type="date" value={editing.expiresAt} onChange={(e) => setEditing({ ...editing, expiresAt: e.target.value })} /></Field>
            <Field label="مفعّل"><select value={editing.active ? '1' : '0'} onChange={(e) => setEditing({ ...editing, active: e.target.value === '1' })}>
              <option value="1">نعم</option><option value="0">لا</option></select></Field>
          </div>
          <div className="row"><button className="btn" onClick={save}>حفظ</button>
            <button className="btn ghost" onClick={() => setEditing(null)}>إلغاء</button></div>
        </Modal>
      )}
    </div>
  );
}

function Zones({ notify, currency }: { notify: Notify; currency: string }) {
  const { data, error, load } = useLoad<Row>('/api/zones');
  const [editing, setEditing] = useState<Row | null>(null);
  if (error) return <ErrorBox text={error} retry={load} />;
  if (!data) return <Loading />;
  const save = async () => {
    const body = {
      name: editing!.name, feeMinor: toMinor(editing!.fee || '0'),
      freeAboveMinor: editing!.freeAbove === '' ? null : toMinor(editing!.freeAbove),
      eta: editing!.eta, active: editing!.active,
    };
    try {
      await api(editing!.id ? `/api/zones/${editing!.id}` : '/api/zones', { method: editing!.id ? 'PUT' : 'POST', body });
      notify('تم حفظ المنطقة'); setEditing(null); load();
    } catch (e) { notify(e instanceof Error ? e.message : 'خطأ', true); }
  };
  return (
    <div>
      <div className="spread"><h1>🚚 مناطق التوصيل</h1>
        <button className="btn" onClick={() => setEditing({ name: '', fee: '20', freeAbove: '', eta: '', active: true })}>+ منطقة جديدة</button></div>
      {(data.zones as Row[]).length === 0 ? <Empty text="لا مناطق توصيل — أضف منطقتك الأولى" /> : (
        <div className="card table-wrap"><table>
          <thead><tr><th>المنطقة</th><th>الرسوم</th><th>مجاني فوق</th><th>مدة التوصيل</th><th>الحالة</th><th></th></tr></thead>
          <tbody>{(data.zones as Row[]).map((z) => (
            <tr key={z.id}><td>{z.name}</td><td>{money(z.fee_minor, currency)}</td>
              <td>{z.free_above_minor !== null ? money(z.free_above_minor, currency) : '—'}</td><td>{z.eta || '—'}</td>
              <td>{z.active ? <span className="badge delivered">مفعّلة</span> : <span className="badge cancelled">موقوفة</span>}</td>
              <td><div className="row">
                <button className="btn secondary small" onClick={() => setEditing({
                  id: z.id, name: z.name, fee: fromMinor(z.fee_minor),
                  freeAbove: z.free_above_minor !== null ? fromMinor(z.free_above_minor) : '', eta: z.eta, active: !!z.active,
                })}>تعديل</button>
                <button className="btn danger small" onClick={async () => { await api(`/api/zones/${z.id}`, { method: 'DELETE' }); load(); }}>حذف</button>
              </div></td></tr>))}</tbody>
        </table></div>
      )}
      {editing && (
        <Modal title="منطقة توصيل" onClose={() => setEditing(null)}>
          <Field label="اسم المنطقة *"><input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="رام الله والبيرة" /></Field>
          <div className="grid cols-2">
            <Field label={`رسوم التوصيل (${currency})`}><input type="number" step="0.01" value={editing.fee} onChange={(e) => setEditing({ ...editing, fee: e.target.value })} /></Field>
            <Field label={`مجاني فوق (${currency}، فارغ = أبدًا)`}><input type="number" step="0.01" value={editing.freeAbove} onChange={(e) => setEditing({ ...editing, freeAbove: e.target.value })} /></Field>
            <Field label="مدة التوصيل"><input value={editing.eta} onChange={(e) => setEditing({ ...editing, eta: e.target.value })} placeholder="١-٣ أيام" /></Field>
            <Field label="مفعّلة"><select value={editing.active ? '1' : '0'} onChange={(e) => setEditing({ ...editing, active: e.target.value === '1' })}>
              <option value="1">نعم</option><option value="0">لا</option></select></Field>
          </div>
          <div className="row"><button className="btn" onClick={save}>حفظ</button>
            <button className="btn ghost" onClick={() => setEditing(null)}>إلغاء</button></div>
        </Modal>
      )}
    </div>
  );
}

function Customers({ notify, currency }: { notify: Notify; currency: string }) {
  const { data, error, load } = useLoad<Row>('/api/customers');
  const [q, setQ] = useState('');
  const [detail, setDetail] = useState<Row | null>(null);
  if (error) return <ErrorBox text={error} retry={load} />;
  if (!data) return <Loading />;
  const rows = (data.customers as Row[]).filter((c) => !q || `${c.name} ${c.phone} ${c.city}`.includes(q));
  return (
    <div>
      <h1>👥 الزبائن</h1>
      <input style={{ maxWidth: 300, marginBottom: '1rem' }} placeholder="ابحث بالاسم أو الهاتف…" value={q} onChange={(e) => setQ(e.target.value)} />
      {rows.length === 0 ? <Empty text="لا زبائن بعد — سيظهرون مع أول طلب" /> : (
        <div className="card table-wrap"><table>
          <thead><tr><th>الزبون</th><th>الهاتف</th><th>المدينة</th><th>الطلبات</th><th>رفض/إرجاع</th><th>مشتريات مُسلَّمة</th><th>آخر طلب</th><th></th></tr></thead>
          <tbody>{rows.map((c) => (
            <tr key={c.id}><td>{c.name}</td><td dir="ltr">{c.phone}</td><td>{c.city}</td>
              <td>{c.orders_count}</td>
              <td>{c.refused_count > 0 ? <span className="badge refused">{c.refused_count}</span> : '٠'}</td>
              <td>{money(c.delivered_total_minor, currency)}</td><td className="small">{dateAr(c.last_order_at)}</td>
              <td><button className="btn secondary small" onClick={async () => {
                try { setDetail(await api(`/api/customers/${c.id}`)); } catch (e) { notify(e instanceof Error ? e.message : 'خطأ', true); }
              }}>السجل</button></td></tr>))}</tbody>
        </table></div>
      )}
      {detail && (
        <Modal title={detail.customer.name} onClose={() => setDetail(null)} wide>
          <p className="muted"><span dir="ltr">{detail.customer.phone}</span> · {detail.customer.city} — {detail.customer.address}</p>
          {(detail.orders as Row[]).length === 0 ? <Empty text="لا طلبات" /> : (
            <table><thead><tr><th>التتبع</th><th>الحالة</th><th>الإجمالي</th><th>التاريخ</th></tr></thead>
              <tbody>{(detail.orders as Row[]).map((o) => (
                <tr key={o.id}><td dir="ltr">{o.tracking_code}</td><td><StatusBadge status={o.status} /></td>
                  <td>{money(o.total_minor, currency)}</td><td className="small">{dateAr(o.created_at)}</td></tr>))}</tbody></table>
          )}
        </Modal>
      )}
    </div>
  );
}

function Abandoned({ notify, currency }: { notify: Notify; currency: string }) {
  const { data, error, load } = useLoad<Row>('/api/abandoned');
  if (error) return <ErrorBox text={error} retry={load} />;
  if (!data) return <Loading />;
  const rows = data.abandoned as Row[];
  const act = async (id: number, action: string) => {
    try { await api(`/api/abandoned/${id}/${action}`, { method: 'POST', body: {} }); notify('تم'); load(); }
    catch (e) { notify(e instanceof Error ? e.message : 'خطأ', true); }
  };
  return (
    <div>
      <h1>🧺 السلال المتروكة</h1>
      <p className="muted">من بدأ إتمام الشراء ولم يُكمله منذ أكثر من ٣٠ دقيقة، مرتبين بالأقرب للاسترداد. انسخ قالب واتساب وأرسله بنفسك — متجر لا يرسل رسائل.</p>
      {rows.length === 0 ? <Empty text="لا سلال متروكة — أحسنت!" /> : (
        <div className="grid cols-2">
          {rows.map((r) => (
            <div key={r.id} className="card">
              <div className="spread">
                <strong>{r.customer_name || 'زائر بلا اسم'}</strong>
                {r.abandoned ? <span className="badge shipped">متروكة</span> : <span className="badge new">قيد الإتمام</span>}
                <span className="badge">{r.status === 'contacted' ? 'تم التواصل' : r.status === 'recovered' ? 'تم الاسترداد' : 'جديدة'}</span>
              </div>
              <p className="muted small">{r.phone ? <span dir="ltr">{r.phone}</span> : 'بدون رقم هاتف'} · آخر نشاط {dateAr(r.updated_at)}</p>
              <ul className="small">{(r.cart as Row[]).map((i, idx) => <li key={idx}>{i.name}{i.variantName ? ` (${i.variantName})` : ''} × {i.qty}</li>)}</ul>
              <p>قيمة السلة: <strong>{money(r.total_minor, currency)}</strong></p>
              <pre className="template">{r.whatsappTemplate}</pre>
              <div className="row">
                <button className="btn secondary small" onClick={() => copyText(r.whatsappTemplate, notify)}>نسخ قالب واتساب</button>
                <button className="btn ghost small" onClick={() => act(r.id, 'contacted')}>تم التواصل</button>
                <button className="btn ghost small" onClick={() => act(r.id, 'recovered')}>تم الاسترداد</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Reports({ notify, currency }: { notify: Notify; currency: string }) {
  const { data } = useLoad<Row>('/api/dashboard?days=90');
  const dl = async (path: string, name: string) => {
    try { await downloadCsv(path, name); notify('تم تنزيل التقرير'); }
    catch (e) { notify(e instanceof Error ? e.message : 'خطأ', true); }
  };
  return (
    <div>
      <h1>📈 التقارير والتسوية</h1>
      <div className="grid cols-3">
        {[
          ['🧾', 'تقرير الطلبات', 'كل الطلبات مع الحالات والمحصّل — CSV يفتح في Excel بالعربية', '/api/reports/orders.csv', 'matjar-orders.csv'],
          ['🛍️', 'تقرير المنتجات', 'الأسعار والتكاليف والهوامش والمخزون المتاح', '/api/reports/products.csv', 'matjar-products.csv'],
          ['👥', 'تقرير الزبائن', 'الزبائن وعدد طلباتهم وسجل الرفض/الإرجاع', '/api/reports/customers.csv', 'matjar-customers.csv'],
        ].map(([ico, title, body, path, name]) => (
          <div key={path} className="card"><div style={{ fontSize: '1.8rem' }}>{ico}</div><h3>{title}</h3>
            <p className="muted">{body}</p>
            <button className="btn secondary" onClick={() => dl(path, name)}>تنزيل CSV</button></div>
        ))}
      </div>
      <div className="card" style={{ marginTop: '1rem' }}>
        <h2>💵 تسوية النقد عند الاستلام (آخر ٩٠ يومًا)</h2>
        {!data ? <Loading /> : (data.codByDay as Row[]).length === 0 ? <Empty text="لا طلبات مؤكدة بعد" /> : (
          <div className="table-wrap"><table>
            <thead><tr><th>اليوم</th><th>الطلبات</th><th>المتوقع</th><th>المحصّل</th><th>الفرق</th></tr></thead>
            <tbody>{(data.codByDay as Row[]).map((d) => (
              <tr key={d.day}><td dir="ltr">{d.day}</td><td>{d.orders}</td>
                <td>{money(d.expectedMinor, currency)}</td><td>{money(d.collectedMinor, currency)}</td>
                <td style={{ color: d.discrepancyMinor > 0 ? 'var(--amber)' : 'var(--green)', fontWeight: 700 }}>{money(d.discrepancyMinor, currency)}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </div>
  );
}

function Settings({ notify, store, reload }: { notify: Notify; store: Row | null; reload: () => void }) {
  const [f, setF] = useState<Row | null>(null);
  const qr = useLoad<Row>('/api/store/qr');
  const notifs = useLoad<Row>('/api/notifications');
  const auditLog = useLoad<Row>('/api/audit');
  useEffect(() => { if (store && !f) setF({ ...store, codEnabled: !!store.cod_enabled, brandColor: store.brand_color, codNote: store.cod_note }); }, [store, f]);
  if (!f) return <Loading />;
  const save = async () => {
    try {
      await api('/api/store', { method: 'PUT', body: f });
      notify('تم حفظ إعدادات المتجر'); reload();
    } catch (e) { notify(e instanceof Error ? e.message : 'خطأ', true); }
  };
  const shopUrl = `${window.location.origin}/shop/${store?.slug}`;
  return (
    <div>
      <h1>⚙️ إعدادات المتجر</h1>
      <div className="grid cols-2">
        <div className="card">
          <h2>بيانات المتجر</h2>
          <Field label="اسم المتجر *"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <div className="grid cols-2">
            <Field label="المدينة"><input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></Field>
            <Field label="العملة"><select value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>
              <option value="ILS">شيكل ₪</option><option value="JOD">دينار أردني</option>
              <option value="EGP">جنيه مصري</option><option value="USD">دولار $</option></select></Field>
            <Field label="لون الهوية"><input type="color" value={f.brandColor} onChange={(e) => setF({ ...f, brandColor: e.target.value })} /></Field>
            <Field label="رقم واتساب المتجر"><input dir="ltr" value={f.whatsapp} onChange={(e) => setF({ ...f, whatsapp: e.target.value })} placeholder="0599 000 000" /></Field>
          </div>
          <Field label="الدفع عند الاستلام"><select value={f.codEnabled ? '1' : '0'} onChange={(e) => setF({ ...f, codEnabled: e.target.value === '1' })}>
            <option value="1">مفعّل</option><option value="0">موقوف مؤقتًا</option></select></Field>
          <Field label="ملاحظة تظهر للزبائن"><input value={f.codNote} onChange={(e) => setF({ ...f, codNote: e.target.value })} /></Field>
          <button className="btn" onClick={save}>حفظ الإعدادات</button>
        </div>
        <div className="card">
          <h2>🔗 رابط متجرك</h2>
          <p dir="ltr" style={{ wordBreak: 'break-all' }}><a href={shopUrl} target="_blank" rel="noreferrer">{shopUrl}</a></p>
          <div className="row">
            <button className="btn secondary small" onClick={() => copyText(shopUrl, notify)}>نسخ الرابط</button>
            <a className="btn ghost small" href={shopUrl} target="_blank" rel="noreferrer">فتح الواجهة</a>
          </div>
          {qr.data?.qr && <div style={{ textAlign: 'center', marginTop: '1rem' }}>
            <img src={qr.data.qr} alt="رمز QR لرابط المتجر" width={200} height={200} />
            <div className="muted small">اطبعه وضعه في محلك أو على أكياس التغليف</div>
          </div>}
        </div>
      </div>
      <div className="grid cols-2" style={{ marginTop: '1rem' }}>
        <div className="card"><h2>🔔 سجل الإشعارات</h2>
          <p className="muted small">القناة الحالية: تسجيل فقط (log). قوالب واتساب تُنسخ يدويًا؛ لا يُرسَل شيء تلقائيًا.</p>
          {(notifs.data?.notifications ?? []).slice(0, 12).map((n: Row) => (
            <div key={n.id} className="small" style={{ borderBottom: '1px solid var(--line)', padding: '.45rem 0' }}>
              <span className="badge">{n.template}</span> <span dir="ltr">{n.recipient}</span>
              <div className="muted">{n.body}</div><div className="muted">{dateAr(n.created_at)}</div>
            </div>))}
          {notifs.data && notifs.data.notifications.length === 0 && <Empty text="لا إشعارات بعد" />}
        </div>
        <div className="card"><h2>🗂️ سجل التدقيق</h2>
          {(auditLog.data?.audit ?? []).slice(0, 12).map((a: Row) => (
            <div key={a.id} className="small" style={{ borderBottom: '1px solid var(--line)', padding: '.45rem 0' }}>
              <span dir="ltr">{a.action}</span> {a.entity && <span className="muted">{a.entity}#{a.entity_id}</span>}
              <div className="muted">{a.detail} · {dateAr(a.created_at)}</div>
            </div>))}
          {auditLog.data && auditLog.data.audit.length === 0 && <Empty text="لا سجلات بعد" />}
        </div>
      </div>
    </div>
  );
}
