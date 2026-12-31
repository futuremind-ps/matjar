import React, { useState } from 'react';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;

export const STATUS_AR: Record<string, string> = {
  new: 'جديد', confirmed: 'مؤكد', shipped: 'تم الشحن', delivered: 'تم التسليم',
  refused: 'مرفوض عند الباب', returned: 'مرتجع', cancelled: 'ملغي',
};
export const StatusBadge = ({ status }: { status: string }) => (
  <span className={`badge ${status}`}>{STATUS_AR[status] ?? status}</span>
);
export const Loading = () => <div className="loading">جارٍ التحميل…</div>;
export const Empty = ({ text }: { text: string }) => <div className="empty">🛒<br />{text}</div>;
export const ErrorBox = ({ text, retry }: { text: string; retry?: () => void }) => (
  <div className="error-box">{text}{retry && <div style={{ marginTop: '.7rem' }}><button className="btn secondary" onClick={retry}>إعادة المحاولة</button></div>}</div>
);

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className={`modal ${wide ? 'wide' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="spread"><h2>{title}</h2><button className="btn ghost small" onClick={onClose}>✕</button></div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="field"><label>{label}</label>{children}</div>;
}

export type Notify = (msg: string, isError?: boolean) => void;
export function useToasts(): [React.ReactNode, Notify] {
  const [toasts, setToasts] = useState<{ id: number; msg: string; error?: boolean }[]>([]);
  const notify: Notify = (msg, error) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg, error }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  };
  const node = (
    <div className="toasts">
      {toasts.map((t) => <div key={t.id} className={`toast ${t.error ? 'error' : ''}`}>{t.msg}</div>)}
    </div>
  );
  return [node, notify];
}

export async function copyText(text: string, notify: Notify) {
  try { await navigator.clipboard.writeText(text); notify('تم النسخ — الصقه في واتساب'); }
  catch { notify('تعذّر النسخ التلقائي — انسخ النص يدويًا', true); }
}
