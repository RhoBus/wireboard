import type { ToastLevel } from '@schema';

export interface ToastItem { id: string; message: string; level: ToastLevel }

export function Toasts({ items, dismiss }: { items: ToastItem[]; dismiss: (id: string) => void }) {
  return (
    <div className="absolute left-3 bottom-3 z-10 flex flex-col-reverse gap-2 w-[320px] pointer-events-none" aria-live="polite">
      {items.map((t) => (
        <button key={t.id} className={`toast ${t.level} pointer-events-auto`} onClick={() => dismiss(t.id)}>
          <span className="toast-src">Agent</span>
          <span>{t.message}</span>
        </button>
      ))}
    </div>
  );
}
