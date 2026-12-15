import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface Props {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Pinned under the scrolling content, e.g. a Done button. */
  footer?: ReactNode;
}

/** A panel that slides up from the bottom, over a dimmed screen. */
export default function Sheet({ title, onClose, children, footer }: Props) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // For keyboards and screen readers; but not over a field that autofocused.
    if (!panel.current?.contains(document.activeElement)) {
      panel.current?.focus({ preventScroll: true });
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-40 flex flex-col justify-end">
      <div className="absolute inset-0 bg-slate-950/70 sheet-fade" onClick={onClose} aria-hidden />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="sheet-up relative max-h-[85%] flex flex-col bg-slate-800 border-t border-slate-600 rounded-t-3xl focus:outline-none"
        style={{ paddingBottom: 'var(--sab)' }}
      >
        <div className="flex items-center justify-between px-5 pt-4 pb-3">
          <h2 id={titleId} className="font-display text-xl font-semibold text-slate-50 truncate">
            {title}
          </h2>
          <button
            onClick={onClose}
            className="text-sm text-slate-400 active:text-white px-2 py-1 -mr-2"
          >
            Close
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto px-5 pb-4">{children}</div>
        {footer && <div className="px-5 pt-3 pb-4 border-t border-slate-700">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}
