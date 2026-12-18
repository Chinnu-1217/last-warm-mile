import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { GetCommand, PutCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

/**
 * Volunteer profile (Volunteers table, PK id = Cognito sub). Authorization does NOT come from here:
 * "verified" is decided by Cognito group membership (DECISIONS D-026); `verified` is a snapshot for display.
 */
export interface Volunteer {
  id: string;
  name: string;
  verified: boolean;
  active: boolean;
  last_location?: { lat: number; lon: number; at: string };
  created_at: string;
  updated_at: string;
}

export interface VolunteerRepository {
  get(id: string): Promise<Volunteer | null>;
  put(volunteer: Volunteer): Promise<void>;
}

export class DynamoVolunteerRepository implements VolunteerRepository {
  constructor(private readonly doc: DynamoDBDocumentClient, private readonly tableName: string) {}
  async get(id: string): Promise<Volunteer | null> {
    const out = await this.doc.send(new GetCommand({ TableName: this.tableName, Key: { id } }));
    return (out.Item as Volunteer | undefined) ?? null;
  }
  async put(volunteer: Volunteer): Promise<void> {
    await this.doc.send(new PutCommand({ TableName: this.tableName, Item: volunteer }));
  }
}

/** LOCAL DEVELOPMENT / TEST ONLY. */
export class MemoryVolunteerRepository implements VolunteerRepository {
  private readonly items = new Map<string, Volunteer>();
  constructor(private readonly filePath?: string) {
    if (filePath && existsSync(filePath)) for (const v of JSON.parse(readFileSync(filePath, 'utf8')) as Volunteer[]) this.items.set(v.id, v);
  }
  async get(id: string) {
    const v = this.items.get(id);
    return v ? structuredClone(v) : null;
  }
  async put(volunteer: Volunteer) {
    this.items.set(volunteer.id, structuredClone(volunteer));
    if (this.filePath) {
      mkdirSync(dirname(this.filePath), { recursive: true });
      writeFileSync(this.filePath, JSON.stringify([...this.items.values()], null, 2));
    }
  }
}
