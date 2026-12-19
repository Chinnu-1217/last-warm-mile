import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { ConflictError, NotFoundError } from '../domain/errors.js';
import type { AssistanceRequest, Claim, CloseReason, RequestStatus } from '../domain/types.js';
import { explainCloseFailure, explainDeliverFailure, explainReleaseFailure } from './deliverRules.js';
import type { AlertField, MergePatch, RequestRepository } from './requestRepository.js';

/**
 * LOCAL DEVELOPMENT / TEST ONLY. Never used in deployed Lambdas (see src/lib/config.ts).
 * Keeps requests in memory, optionally persisted to a JSON file so the local API survives restarts.
 */
export class MemoryRequestRepository implements RequestRepository {
  private readonly items = new Map<string, AssistanceRequest>();
  /** Mirrors the Claims table. */
  readonly claims = new Map<string, Claim>();

  constructor(private readonly filePath?: string) {
    if (filePath && existsSync(filePath)) {
      const data = JSON.parse(readFileSync(filePath, 'utf8')) as AssistanceRequest[];
      for (const item of data) this.items.set(item.id, item);
    }
  }

  async create(request: AssistanceRequest): Promise<void> {
    if (this.items.has(request.id)) throw new Error(`Request ${request.id} already exists`);
    this.items.set(request.id, structuredClone(request));
    this.persist();
  }

  async get(id: string): Promise<AssistanceRequest | null> {
    const item = this.items.get(id);
    return item ? structuredClone(item) : null;
  }

  async listByStatus(status: RequestStatus, max: number): Promise<AssistanceRequest[]> {
    return [...this.items.values()]
      .filter((r) => r.status === status)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, max)
      .map((r) => structuredClone(r));
  }

  // JS is single-threaded and there is no await between check and set, so these are atomic.
  async claim(id: string, volunteerId: string, at: string): Promise<AssistanceRequest> {
    const current = this.items.get(id);
    if (!current) throw new NotFoundError(`Request ${id} not found`);
    if (current.status !== 'OPEN' || this.claims.has(id)) throw new ConflictError(`Request ${id} is ${current.status}, not OPEN`);
    const updated: AssistanceRequest = { ...current, status: 'CLAIMED', claimed_by: volunteerId, claimed_at: at, updated_at: at };
    this.items.set(id, updated);
    this.claims.set(id, { request_id: id, volunteer_id: volunteerId, claimed_at: at });
    this.persist();
    return structuredClone(updated);
  }

  async deliver(id: string, volunteerId: string, at: string, note?: string): Promise<AssistanceRequest> {
    const current = this.items.get(id) ?? null;
    if (!current || current.status !== 'CLAIMED' || current.claimed_by !== volunteerId) throw explainDeliverFailure(id, volunteerId, current);
    const updated: AssistanceRequest = { ...current, status: 'DELIVERED', delivered_at: at, updated_at: at, ...(note ? { delivery_note: note } : {}) };
    this.items.set(id, updated);
    const claim = this.claims.get(id);
    if (claim) this.claims.set(id, { ...claim, delivered_at: at, ...(note ? { note } : {}) });
    this.persist();
    return structuredClone(updated);
  }

  async release(id: string, actorId: string, asCoordinator: boolean, at: string): Promise<AssistanceRequest> {
    const current = this.items.get(id) ?? null;
    if (!current || current.status !== 'CLAIMED' || (!asCoordinator && current.claimed_by !== actorId)) {
      throw explainReleaseFailure(id, actorId, asCoordinator, current);
    }
    const { claimed_by: _by, claimed_at: _at, ...rest } = current;
    const updated: AssistanceRequest = { ...rest, status: 'OPEN', updated_at: at, released_at: at, released_by: actorId };
    this.items.set(id, updated);
    this.claims.delete(id);
    this.persist();
    return structuredClone(updated);
  }

  async merge(id: string, expectedUpdatedAt: string, patch: MergePatch): Promise<AssistanceRequest | null> {
    const current = this.items.get(id);
    if (!current || current.status !== 'OPEN' || current.updated_at !== expectedUpdatedAt) return null;
    const { at, ...fields } = patch;
    const updated: AssistanceRequest = { ...current, ...fields, updated_at: at, last_report_at: at };
    this.items.set(id, updated);
    this.persist();
    return structuredClone(updated);
  }

  async markAlerted(id: string, field: AlertField, status: 'OPEN' | 'CLAIMED', at: string): Promise<boolean> {
    const current = this.items.get(id);
    if (!current || current.status !== status || current[field]) return false;
    this.items.set(id, { ...current, [field]: at });
    this.persist();
    return true;
  }

  async clearAlerted(id: string, field: AlertField, at: string): Promise<void> {
    const current = this.items.get(id);
    if (!current || current[field] !== at) return;
    const copy = { ...current };
    delete copy[field];
    this.items.set(id, copy);
    this.persist();
  }

  async deleteSimulated(id: string): Promise<boolean> {
    if (this.items.get(id)?.is_simulated !== true) return false;
    this.items.delete(id);
    this.claims.delete(id);
    this.persist();
    return true;
  }

  async close(id: string, actorId: string, reason: CloseReason, note: string | undefined, at: string): Promise<AssistanceRequest> {
    const current = this.items.get(id) ?? null;
    if (!current || current.status !== 'OPEN') throw explainCloseFailure(id, current);
    const updated: AssistanceRequest = { ...current, status: 'CLOSED', closed_by: actorId, closed_at: at, closed_reason: reason, updated_at: at, ...(note ? { closed_note: note } : {}) };
    this.items.set(id, updated);
    this.persist();
    return structuredClone(updated);
  }

  private persist(): void {
    if (!this.filePath) return;
    mkdirSync(dirname(this.filePath), { recursive: true });
    writeFileSync(this.filePath, JSON.stringify([...this.items.values()], null, 2));
  }
}
