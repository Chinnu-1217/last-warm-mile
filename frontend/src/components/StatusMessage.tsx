import type { ReactNode } from 'react';
import Icon from './Icon';

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="status" role="status">
      <span className="spinner" aria-hidden /> {label}
    </div>
  );
}

export function ErrorBox({ title = 'Something went wrong', children, onRetry }: { title?: string; children?: ReactNode; onRetry?: () => void }) {
  return (
    <div className="error-box" role="alert">
      <strong className="box-head"><Icon name="alert" /> {title}</strong>
      {children ? <div>{children}</div> : null}
      {onRetry ? <button className="btn btn-ghost btn-sm" onClick={onRetry}><Icon name="refresh" /> Try again</button> : null}
    </div>
  );
}
