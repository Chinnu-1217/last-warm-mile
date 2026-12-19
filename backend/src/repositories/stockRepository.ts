import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { GetCommand, PutCommand, ScanCommand, UpdateCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { ConflictError } from '../domain/errors.js';

export const STOCK_ITEMS = ['blanket', 'food', 'medicine', 'clothing'] as const;
export type StockItemType = (typeof STOCK_ITEMS)[number];

/** One item at one collection point (StockTable: PK collection_point, SK item). */
export interface StockEntry {
  collection_point: string;
  item: StockItemType;
  quantity: number;
  /** Incremented on every write; PUT must name the version it read (optimistic locking, D-038). */
  version: number;
  updated_at: string;
  updated_by: string;
}

/** Hard cap on what one GET returns; a city pilot has a handful of points × 4 items. */
export const MAX_STOCK_ENTRIES = 400;

export interface StockRepository {
  list(): Promise<StockEntry[]>;
  get(point: string, item: StockItemType): Promise<StockEntry | null>;
  /**
   * Sets the quantity. `expectedVersion` 0 = create (must not exist yet); otherwise the stored version must
   * match. Throws StockConflictError (with the current entry) when someone else wrote first.
   */
  set(point: string, item: StockItemType, quantity: number, expectedVersion: number, actor: string, at: string): Promise<StockEntry>;
  /** Atomically adds `delta` (may be negative). Never below 0: throws StockConflictError instead. Entry must exist. */
  adjust(point: string, item: StockItemType, delta: number, actor: string, at: string): Promise<StockEntry>;
}

export class StockConflictError extends ConflictError {
  constructor(message: string, public readonly current: StockEntry | null) {
    super(message);
  }
}

export class DynamoStockRepository implements StockRepository {
  constructor(private readonly doc: DynamoDBDocumentClient, private readonly table: string) {}

  async list(): Promise<StockEntry[]> {
    const items: StockEntry[] = [];
    let startKey: Record<string, unknown> | undefined;
    do {
      const out = await this.doc.send(new ScanCommand({ TableName: this.table, ExclusiveStartKey: startKey }));
      items.push(...((out.Items ?? []) as StockEntry[]));
      startKey = out.LastEvaluatedKey;
    } while (startKey && items.length < MAX_STOCK_ENTRIES);
    return items.slice(0, MAX_STOCK_ENTRIES);
  }

  async get(point: string, item: StockItemType): Promise<StockEntry | null> {
    const out = await this.doc.send(new GetCommand({ TableName: this.table, Key: { collection_point: point, item } }));
    return (out.Item as StockEntry | undefined) ?? null;
  }

  async set(point: string, item: StockItemType, quantity: number, expectedVersion: number, actor: string, at: string): Promise<StockEntry> {
    const entry: StockEntry = { collection_point: point, item, quantity, version: expectedVersion + 1, updated_at: at, updated_by: actor };
    try {
      await this.doc.send(
        new PutCommand({
          TableName: this.table,
          Item: entry,
          ...(expectedVersion === 0
            ? { ConditionExpression: 'attribute_not_exists(collection_point)' }
            : { ConditionExpression: 'version = :v', ExpressionAttributeValues: { ':v': expectedVersion } }),
        }),
      );
      return entry;
    } catch (err) {
      if (!(err instanceof ConditionalCheckFailedException)) throw err;
      const current = await this.get(point, item);
      throw new StockConflictError(current ? 'Stock was changed by someone else; reload and try again' : 'This stock entry does not exist any more', current);
    }
  }

  async adjust(point: string, item: StockItemType, delta: number, actor: string, at: string): Promise<StockEntry> {
    try {
      const out = await this.doc.send(
        new UpdateCommand({
          TableName: this.table,
          Key: { collection_point: point, item },
          UpdateExpression: 'ADD quantity :d, version :one SET updated_at = :at, updated_by = :by',
          // For a decrement, require quantity >= -delta so the result can't go negative. Entry must exist.
          ConditionExpression: delta < 0 ? 'attribute_exists(collection_point) AND quantity >= :need' : 'attribute_exists(collection_point)',
          ExpressionAttributeValues: { ':d': delta, ':one': 1, ':at': at, ':by': actor, ...(delta < 0 ? { ':need': -delta } : {}) },
          ReturnValues: 'ALL_NEW',
        }),
      );
      return out.Attributes as StockEntry;
    } catch (err) {
      if (!(err instanceof ConditionalCheckFailedException)) throw err;
      const current = await this.get(point, item);
      throw new StockConflictError(current ? `Only ${current.quantity} ${item} left at ${point}` : `No ${item} stock recorded at ${point}`, current);
    }
  }
}

/** LOCAL DEVELOPMENT / TEST ONLY. */
export class MemoryStockRepository implements StockRepository {
  private readonly items = new Map<string, StockEntry>();
  constructor(private readonly filePath?: string) {
    if (filePath && existsSync(filePath)) for (const e of JSON.parse(readFileSync(filePath, 'utf8')) as StockEntry[]) this.items.set(this.key(e.collection_point, e.item), e);
  }
  private key(point: string, item: string) {
    return `${point}\u0000${item}`;
  }
  private persist() {
    if (!this.filePath) return;
    mkdirSync(dirname(this.filePath), { recursive: true });
    writeFileSync(this.filePath, JSON.stringify([...this.items.values()], null, 2));
  }
  async list() {
    return [...this.items.values()].map((e) => ({ ...e }));
  }
  async get(point: string, item: StockItemType) {
    const e = this.items.get(this.key(point, item));
    return e ? { ...e } : null;
  }
  async set(point: string, item: StockItemType, quantity: number, expectedVersion: number, actor: string, at: string) {
    const current = this.items.get(this.key(point, item)) ?? null;
    if ((expectedVersion === 0 && current) || (expectedVersion !== 0 && current?.version !== expectedVersion)) {
      throw new StockConflictError(current ? 'Stock was changed by someone else; reload and try again' : 'This stock entry does not exist any more', current ? { ...current } : null);
    }
    const entry: StockEntry = { collection_point: point, item, quantity, version: expectedVersion + 1, updated_at: at, updated_by: actor };
    this.items.set(this.key(point, item), entry);
    this.persist();
    return { ...entry };
  }
  async adjust(point: string, item: StockItemType, delta: number, actor: string, at: string) {
    const current = this.items.get(this.key(point, item)) ?? null;
    if (!current || current.quantity + delta < 0) {
      throw new StockConflictError(current ? `Only ${current.quantity} ${item} left at ${point}` : `No ${item} stock recorded at ${point}`, current ? { ...current } : null);
    }
    const entry = { ...current, quantity: current.quantity + delta, version: current.version + 1, updated_at: at, updated_by: actor };
    this.items.set(this.key(point, item), entry);
    this.persist();
    return { ...entry };
  }
}
