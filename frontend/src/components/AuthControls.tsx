import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { COGNITO_ENABLED, isVerified, useIdentity } from '../lib/identity';
import Icon from './Icon';
import VolunteerEntry from './VolunteerEntry';

/**
 * Header sign-in / profile menu. Hidden entirely when Cognito isn't configured (local dev uses the DEV picker).
 * Signed in: an accessible disclosure menu with identity, verification state, Profile and Sign out.
 * Signed out: the shared volunteer entry (hidden on /requests, where the page shows its own sign-in panel).
 */
export default function AuthControls() {
  const { identity, signOut } = useIdentity();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!COGNITO_ENABLED) return null;

  if (identity?.source === 'cognito') {
    const verified = isVerified(identity);
    const coordinator = identity.groups.includes('coordinators');
    return (
      <div className="auth-controls profile-menu" ref={wrap}>
        <button
          ref={trigger}
          type="button"
          className="btn btn-ghost profile-trigger"
          aria-expanded={open}
          aria-controls={menuId}
          onClick={() => setOpen((v) => !v)}
          title="Your account"
        >
          <span className="avatar"><Icon name="user" /></span>
          <span className="profile-label">{identity.label}</span>
          <Icon name="chevron-down" />
        </button>
        {open ? (
          <div className="profile-popover" id={menuId}>
            <div className="who">
              <div className="small muted">Signed in</div>
              <span className={`status-pill ${verified ? 'verified' : 'pending'}`}>
                <Icon name={verified ? 'shield-check' : 'hourglass'} />
                {coordinator ? 'Coordinator' : verified ? 'Verified volunteer' : 'Waiting for verification'}
              </span>
            </div>
            <Link to="/profile"><Icon name="user" /> Profile</Link>
            <button type="button" className="menu-item" onClick={signOut}><Icon name="log-out" /> Sign out</button>
          </div>
        ) : null}
      </div>
    );
  }

  if (location.pathname === '/requests') return null; // the page's own sign-in panel is the single entry here
  return (
    <div className="auth-controls">
      <VolunteerEntry className="btn btn-dark" />
    </div>
  );
}
