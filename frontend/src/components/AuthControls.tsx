import { Link, useLocation } from 'react-router-dom';
import { COGNITO_ENABLED, useIdentity } from '../lib/identity';

/** Header sign-in/out. Hidden entirely when Cognito isn't configured (local dev uses the DEV picker). */
export default function AuthControls() {
  const { identity, signIn, signOut } = useIdentity();
  const location = useLocation();
  if (!COGNITO_ENABLED) return null;
  if (identity?.source === 'cognito') {
    return (
      <div className="auth-controls">
        <Link to="/profile" className="small" title="Your volunteer profile">{identity.label}</Link>
        <button className="btn btn-ghost btn-sm" onClick={signOut}>Sign out</button>
      </div>
    );
  }
  return (
    <div className="auth-controls">
      <button className="btn btn-ghost btn-sm" onClick={() => void signIn(location.pathname === '/' ? '/requests' : location.pathname)}>
        Volunteer sign in
      </button>
    </div>
  );
}
