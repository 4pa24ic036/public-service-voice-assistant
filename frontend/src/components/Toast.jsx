import { AlertCircle, CheckCircle2, X } from 'lucide-react';

export default function Toast({ toast, dismissLabel, onDismiss }) {
  if (!toast) return null;
  const isError = toast.tone === 'error';
  return (
    <div className={`toast ${isError ? 'toast--error' : 'toast--info'}`} role="status" aria-live="polite">
      {isError ? (
        <AlertCircle size={18} strokeWidth={2.2} aria-hidden="true" />
      ) : (
        <CheckCircle2 size={18} strokeWidth={2.2} aria-hidden="true" />
      )}
      <span className="toast__message">{toast.message}</span>
      <button type="button" className="toast__close" onClick={onDismiss} aria-label={dismissLabel}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
