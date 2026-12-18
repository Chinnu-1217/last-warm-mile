import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { AssistanceRequest, RequestStatus } from '../domain/types.js';
import type { RequestRepository } from './requestRepository.js';

/**
 * LOCAL DEVELOPMENT / TEST ONLY. Never used in deployed Lambdas (see src/lib/config.ts).
 * Keeps requests in memory, optionally persisted to a JSON file so the local API survives restarts.
 */
export class MemoryRequestRepository implements RequestRepository {
  private readonly items = new Map<string, AssistanceRequest>();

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

  private persist(): void {
    if (!this.filePath) return;
    mkdirSync(dirname(this.filePath), { recursive: true });
    writeFileSync(this.filePath, JSON.stringify([...this.items.values()], null, 2));
  }
}
