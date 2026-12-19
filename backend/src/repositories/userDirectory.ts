import {
  AdminAddUserToGroupCommand,
  AdminRemoveUserFromGroupCommand,
  CognitoIdentityProviderClient,
  ListUsersCommand,
  ListUsersInGroupCommand,
  type UserType,
} from '@aws-sdk/client-cognito-identity-provider';
import { GROUPS } from '../lib/auth.js';

/** A signed-up account, as coordinators see it in the app. */
export interface DirectoryUser {
  sub: string;
  email?: string;
  /** Cognito account status, e.g. CONFIRMED / UNCONFIRMED. */
  status: string;
  enabled: boolean;
  verified: boolean;
  coordinator: boolean;
  created_at?: string;
}

/**
 * Who has signed up, and the one change coordinators may make in the app: add to / remove from the
 * `volunteers` group. The `coordinators` group is never changed through the API (DECISIONS D-035).
 */
export interface UserDirectory {
  list(): Promise<DirectoryUser[]>;
  /** Throws UnknownUserError if no account has this sub. */
  setVerified(sub: string, verified: boolean): Promise<DirectoryUser>;
}

export class UnknownUserError extends Error {}

/** Cognito subs are UUIDs; anything else is refused before it reaches a ListUsers filter. */
export const SUB_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Hard cap so one call stays inside the Lambda timeout; a pilot NGO has far fewer accounts. */
const MAX_USERS = 500;

function attr(user: UserType, name: string): string | undefined {
  return user.Attributes?.find((a) => a.Name === name)?.Value;
}

export class CognitoUserDirectory implements UserDirectory {
  constructor(
    private readonly client: CognitoIdentityProviderClient,
    private readonly userPoolId: string,
  ) {}

  private async groupMembers(group: string): Promise<Set<string>> {
    const subs = new Set<string>();
    let token: string | undefined;
    do {
      const out = await this.client.send(new ListUsersInGroupCommand({ UserPoolId: this.userPoolId, GroupName: group, Limit: 60, NextToken: token }));
      for (const u of out.Users ?? []) {
        const sub = attr(u, 'sub');
        if (sub) subs.add(sub);
      }
      token = out.NextToken;
    } while (token && subs.size < MAX_USERS);
    return subs;
  }

  private toUser(u: UserType, verified: Set<string>, coordinators: Set<string>): DirectoryUser | null {
    const sub = attr(u, 'sub');
    if (!sub) return null;
    return {
      sub,
      email: attr(u, 'email'),
      status: u.UserStatus ?? 'UNKNOWN',
      enabled: u.Enabled !== false,
      verified: verified.has(sub),
      coordinator: coordinators.has(sub),
      created_at: u.UserCreateDate?.toISOString(),
    };
  }

  async list(): Promise<DirectoryUser[]> {
    const [verified, coordinators] = await Promise.all([this.groupMembers(GROUPS.volunteers), this.groupMembers(GROUPS.coordinators)]);
    const users: DirectoryUser[] = [];
    let token: string | undefined;
    do {
      const out = await this.client.send(
        new ListUsersCommand({ UserPoolId: this.userPoolId, Limit: 60, PaginationToken: token, AttributesToGet: ['sub', 'email'] }),
      );
      for (const u of out.Users ?? []) {
        const user = this.toUser(u, verified, coordinators);
        if (user) users.push(user);
      }
      token = out.PaginationToken;
    } while (token && users.length < MAX_USERS);
    return users;
  }

  async setVerified(sub: string, verified: boolean): Promise<DirectoryUser> {
    if (!SUB_PATTERN.test(sub)) throw new UnknownUserError(`Unknown user ${sub}`);
    const out = await this.client.send(new ListUsersCommand({ UserPoolId: this.userPoolId, Filter: `sub = "${sub}"`, Limit: 1 }));
    const user = out.Users?.[0];
    if (!user?.Username) throw new UnknownUserError(`Unknown user ${sub}`);
    const input = { UserPoolId: this.userPoolId, Username: user.Username, GroupName: GROUPS.volunteers };
    await this.client.send(verified ? new AdminAddUserToGroupCommand(input) : new AdminRemoveUserFromGroupCommand(input));
    const coordinators = await this.groupMembers(GROUPS.coordinators);
    return this.toUser(user, verified ? new Set([sub]) : new Set(), coordinators)!;
  }
}

/** LOCAL DEVELOPMENT / TEST ONLY: seeded with the DEV identities from the frontend picker. */
export class MemoryUserDirectory implements UserDirectory {
  readonly users = new Map<string, DirectoryUser>();
  constructor(seed: DirectoryUser[] = []) {
    for (const u of seed) this.users.set(u.sub, { ...u });
  }
  async list(): Promise<DirectoryUser[]> {
    return [...this.users.values()].map((u) => ({ ...u }));
  }
  async setVerified(sub: string, verified: boolean): Promise<DirectoryUser> {
    const u = this.users.get(sub);
    if (!u) throw new UnknownUserError(`Unknown user ${sub}`);
    u.verified = verified;
    return { ...u };
  }
}

/** Matches frontend/src/lib/identity.tsx DEV_IDENTITIES. */
export const DEV_DIRECTORY_SEED: DirectoryUser[] = [
  { sub: 'vol-asha', email: 'asha@example.test', status: 'CONFIRMED', enabled: true, verified: true, coordinator: false },
  { sub: 'vol-ravi', email: 'ravi@example.test', status: 'CONFIRMED', enabled: true, verified: true, coordinator: false },
  { sub: 'new-user', email: 'new@example.test', status: 'CONFIRMED', enabled: true, verified: false, coordinator: false },
  { sub: 'coord-meera', email: 'meera@example.test', status: 'CONFIRMED', enabled: true, verified: false, coordinator: true },
];
