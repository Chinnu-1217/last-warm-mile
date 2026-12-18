import { DEV_AUTH_ENABLED, DEV_IDENTITIES, useIdentity } from '../lib/identity';

/** DEV ONLY: switch between simulated volunteers to test claiming. Not rendered in production builds. */
export default function DevIdentityPicker() {
  const { identity, setDevIdentity } = useIdentity();
  if (!DEV_AUTH_ENABLED || identity?.source === 'cognito') return null;
  return (
    <label className="dev-picker" title="Development only. Real sign-in uses Amazon Cognito.">
      <span className="tag tag-sim">DEV</span>
      <select
        aria-label="Simulated signed-in user"
        value={identity?.sub ?? ''}
        onChange={(e) => setDevIdentity(DEV_IDENTITIES.find((i) => i.sub === e.target.value) ?? null)}
      >
        <option value="">Not signed in</option>
        {DEV_IDENTITIES.map((i) => <option key={i.sub} value={i.sub}>{i.label}</option>)}
      </select>
    </label>
  );
}
