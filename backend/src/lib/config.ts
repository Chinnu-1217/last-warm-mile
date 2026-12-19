import { join } from 'node:path';
import { DynamoRequestRepository, createDocumentClient } from '../repositories/dynamoRequestRepository.js';
import { MemoryRequestRepository } from '../repositories/memoryRequestRepository.js';
import type { RequestRepository } from '../repositories/requestRepository.js';
import { DynamoStockRepository, MemoryStockRepository, type StockRepository } from '../repositories/stockRepository.js';
import { DynamoVolunteerRepository, MemoryVolunteerRepository, type VolunteerRepository } from '../repositories/volunteerRepository.js';

/**
 * Environment variables (documented in PROJECT_CONTEXT.md §Environment):
 *   REQUESTS_TABLE     DynamoDB table name. Required in AWS.
 *   CLAIMS_TABLE       Claims table name. Required for claim/deliver.
 *   VOLUNTEERS_TABLE   Volunteers table name. Required for /volunteers.
 *   STOCK_TABLE        Stock table name. Required for /stock.
 *   DYNAMODB_ENDPOINT  Optional, e.g. http://localhost:8000 for DynamoDB Local.
 *   STORAGE_MODE       'dynamodb' (default) | 'memory' (local dev only; refused inside Lambda).
 *   LOCAL_DATA_FILE    Optional JSON file for memory mode persistence.
 */
let cachedRepo: RequestRepository | undefined;

export function getRequestRepository(): RequestRepository {
  if (cachedRepo) return cachedRepo;
  const mode = process.env.STORAGE_MODE ?? 'dynamodb';
  if (mode === 'memory') {
    if (process.env.AWS_LAMBDA_FUNCTION_NAME) throw new Error('STORAGE_MODE=memory is not allowed inside AWS Lambda');
    cachedRepo = new MemoryRequestRepository(process.env.LOCAL_DATA_FILE ?? join(process.cwd(), '.local-data', 'requests.json'));
    return cachedRepo;
  }
  const table = process.env.REQUESTS_TABLE;
  if (!table) throw new Error('REQUESTS_TABLE environment variable is required');
  cachedRepo = new DynamoRequestRepository(createDocumentClient(process.env.DYNAMODB_ENDPOINT), table, process.env.CLAIMS_TABLE);
  return cachedRepo;
}

/** For tests / local server: replace the repository. */
export function setRequestRepository(repo: RequestRepository | undefined): void {
  cachedRepo = repo;
}

let cachedVolunteers: VolunteerRepository | undefined;

export function getVolunteerRepository(): VolunteerRepository {
  if (cachedVolunteers) return cachedVolunteers;
  if ((process.env.STORAGE_MODE ?? 'dynamodb') === 'memory') {
    if (process.env.AWS_LAMBDA_FUNCTION_NAME) throw new Error('STORAGE_MODE=memory is not allowed inside AWS Lambda');
    cachedVolunteers = new MemoryVolunteerRepository(join(process.cwd(), '.local-data', 'volunteers.json'));
    return cachedVolunteers;
  }
  const table = process.env.VOLUNTEERS_TABLE;
  if (!table) throw new Error('VOLUNTEERS_TABLE environment variable is required');
  cachedVolunteers = new DynamoVolunteerRepository(createDocumentClient(process.env.DYNAMODB_ENDPOINT), table);
  return cachedVolunteers;
}

let cachedStock: StockRepository | undefined;

export function getStockRepository(): StockRepository {
  if (cachedStock) return cachedStock;
  if ((process.env.STORAGE_MODE ?? 'dynamodb') === 'memory') {
    if (process.env.AWS_LAMBDA_FUNCTION_NAME) throw new Error('STORAGE_MODE=memory is not allowed inside AWS Lambda');
    cachedStock = new MemoryStockRepository(join(process.cwd(), '.local-data', 'stock.json'));
    return cachedStock;
  }
  const table = process.env.STOCK_TABLE;
  if (!table) throw new Error('STOCK_TABLE environment variable is required');
  cachedStock = new DynamoStockRepository(createDocumentClient(process.env.DYNAMODB_ENDPOINT), table);
  return cachedStock;
}
