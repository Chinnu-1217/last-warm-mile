import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ApiError, adjustStock, listStock, setStock, type StockEntry, type StockItemType } from '../lib/api';
import { timeAgo } from '../lib/format';
import type { RankedRequest } from '../lib/types';
import Icon from './Icon';
import { ErrorBox, Spinner } from './StatusMessage';

const ITEMS: StockItemType[] = ['blanket', 'food', 'medicine', 'clothing'];
const ITEM_LABEL: Record<StockItemType, string> = { blanket: 'Blankets', food: 'Food packets', medicine: 'Medicine kits', clothing: 'Warm clothing' };
/** Below this a row is flagged as low. */
export const LOW_STOCK = 10;

function msg(err: unknown, fallback: string) {
  return err instanceof ApiError ? err.message : fallback;
}

function groupByPoint(stock: StockEntry[]): Array<[string, StockEntry[]]> {
  const m = new Map<string, StockEntry[]>();
  for (const e of stock) m.set(e.collection_point, [...(m.get(e.collection_point) ?? []), e]);
  return [...m.entries()];
}

function CoordinatorRow({ entry, onSaved, onError }: { entry: StockEntry; onSaved: (ok: boolean) => void; onError: (m: string) => void }) {
  const [value, setValue] = useState(String(entry.quantity));
  const [busy, setBusy] = useState(false);
  useEffect(() => setValue(String(entry.quantity)), [entry.quantity]);
  const n = Number(value);
  const valid = value !== '' && Number.isInteger(n) && n >= 0 && n <= 100_000;
  async function save() {
    setBusy(true);
    let ok = false;
    try {
      await setStock({ collection_point: entry.collection_point, item: entry.item, quantity: n, expected_version: entry.version });
      ok = true;
    } catch (err) {
      onError(msg(err, 'Could not save stock'));
    }
    setBusy(false);
    onSaved(ok);
  }
  return (
    <tr className={entry.quantity < LOW_STOCK ? 'low' : undefined}>
      <td>{ITEM_LABEL[entry.item]}{entry.quantity < LOW_STOCK ? <span className="tag tag-urgent">low</span> : null}</td>
      <td>
        <input aria-label={`${ITEM_LABEL[entry.item]} at ${entry.collection_point}`} className="qty" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value.trim())} />
      </td>
      <td>
        <button className="btn btn-sm btn-ghost" disabled={busy || !valid || n === entry.quantity} onClick={() => void save()}>{busy ? '…' : 'Save'}</button>
      </td>
      <td className="muted small">updated {timeAgo(entry.updated_at)}</td>
    </tr>
  );
}

function VolunteerRow({ entry, onSaved, onError }: { entry: StockEntry; onSaved: (ok: boolean) => void; onError: (m: string) => void }) {
  const [take, setTake] = useState('1');
  const [busy, setBusy] = useState(false);
  const n = Number(take);
  const valid = Number.isInteger(n) && n >= 1 && n <= 50;
  async function record() {
    setBusy(true);
    let ok = false;
    try {
      await adjustStock({ collection_point: entry.collection_point, item: entry.item, delta: -n });
      ok = true;
    } catch (err) {
      onError(msg(err, 'Could not record'));
    }
    setBusy(false);
    onSaved(ok);
  }
  return (
    <tr className={entry.quantity < LOW_STOCK ? 'low' : undefined}>
      <td>{ITEM_LABEL[entry.item]}{entry.quantity < LOW_STOCK ? <span className="tag tag-urgent">low</span> : null}</td>
      <td><strong>{entry.quantity}</strong> <span className="muted small">left</span></td>
      <td>
        <input aria-label={`How many ${ITEM_LABEL[entry.item]} you took from ${entry.collection_point}`} className="qty" inputMode="numeric" value={take} onChange={(e) => setTake(e.target.value.trim())} />
      </td>
      <td>
        <button className="btn btn-sm btn-ghost" disabled={busy || !valid || entry.quantity === 0} onClick={() => void record()}>{busy ? '…' : 'I took these'}</button>
      </td>
    </tr>
  );
}

function AddEntryForm({ onSaved, onError, points }: { onSaved: (ok: boolean) => void; onError: (m: string) => void; points: string[] }) {
  const [point, setPoint] = useState('');
  const [item, setItem] = useState<StockItemType>('blanket');
  const [qty, setQty] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    let ok = false;
    try {
      await setStock({ collection_point: point.trim(), item, quantity: Number(qty), expected_version: 0 });
      setQty('');
      ok = true;
    } catch (err) {
      onError(msg(err, 'Could not add stock'));
    }
    setBusy(false);
    onSaved(ok);
  }
  const valid = point.trim().length >= 2 && qty !== '' && Number.isInteger(Number(qty)) && Number(qty) >= 0;
  return (
    <form className="stock-add" onSubmit={(e) => void submit(e)}>
      <input aria-label="Collection point" list="stock-points" placeholder="Collection point, e.g. Assi Ghat NGO office" maxLength={60} value={point} onChange={(e) => setPoint(e.target.value)} />
      <datalist id="stock-points">{points.map((p) => <option key={p} value={p} />)}</datalist>
      <select aria-label="Item" value={item} onChange={(e) => setItem(e.target.value as StockItemType)}>
        {ITEMS.map((i) => <option key={i} value={i}>{ITEM_LABEL[i]}</option>)}
      </select>
      <input aria-label="Quantity" className="qty" inputMode="numeric" placeholder="Qty" value={qty} onChange={(e) => setQty(e.target.value.trim())} />
      <button className="btn btn-sm btn-primary" disabled={busy || !valid}>{busy ? '…' : 'Add'}</button>
    </form>
  );
}

/**
 * Collection-point stock. Coordinators set counts (optimistic locking: a stale save gets 409 and the panel
 * reloads) and add points; verified volunteers see what is where and record what they took.
 */
export default function StockPanel({ mode, openRequests }: { mode: 'coordinator' | 'volunteer'; openRequests?: RankedRequest[] | null }) {
  const [stock, setStockList] = useState<StockEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setStockList((await listStock()).stock);
      setError(null);
    } catch (err) {
      setError(msg(err, 'Could not load stock'));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const groups = stock ? groupByPoint(stock) : [];
  const blanketsInStock = stock?.filter((e) => e.item === 'blanket').reduce((s, e) => s + e.quantity, 0) ?? 0;
  const blanketsNeeded = openRequests?.filter((r) => r.need === 'blanket').reduce((s, r) => s + r.people, 0) ?? null;
  const Row = mode === 'coordinator' ? CoordinatorRow : VolunteerRow;
  const onError = (m: string) => setNotice(m);
  const onSaved = (ok: boolean) => {
    if (ok) setNotice(null);
    void load();
  };

  if (mode === 'volunteer' && stock && stock.length === 0) return null; // nothing to pick up yet

  const short = blanketsNeeded !== null && blanketsNeeded > blanketsInStock;
  return (
    <div className="card stock">
      <h2 className="panel-title"><Icon name="package" /> {mode === 'coordinator' ? 'Stock at collection points' : 'Collect supplies'}</h2>
      {mode === 'coordinator' && blanketsNeeded !== null ? (
        <div className={short ? 'warn-box shortage' : 'info-box shortage'} role="status">
          <Icon name={short ? 'alert' : 'info'} />
          <span>
            Estimate: open blanket requests need about <strong>{blanketsNeeded}</strong> blankets; <strong>{blanketsInStock}</strong> in stock across
            all collection points{short ? <> (<strong>{blanketsNeeded - blanketsInStock}</strong> short)</> : null}.
          </span>
        </div>
      ) : null}
      {mode === 'coordinator' ? (
        <p className="panel-sub">Set the counted quantity. If someone else saved first, your save is refused and the latest numbers reload.</p>
      ) : (
        <p className="panel-sub">Pick up supplies from a collection point, then record what you took so coordinators know what is left. Pickup is separate from delivery.</p>
      )}
      {notice ? <p className="field-error" role="status"><Icon name="alert" /> {notice}</p> : null}
      {error ? <ErrorBox title="Stock" onRetry={() => void load()}>{error}</ErrorBox> : null}
      {stock === null && !error ? <Spinner label="Loading stock…" /> : null}
      {stock && stock.length === 0 ? <p className="muted">No stock recorded yet. Add a collection point below.</p> : null}
      {groups.map(([point, entries]) => (
        <div key={point} className="stock-point">
          <h3><Icon name="map-pin" /> {point}</h3>
          <div className="stock-table-wrap">
            <table>
              <tbody>
                {entries.map((e) => (
                  <Row key={e.item} entry={e} onError={onError} onSaved={onSaved} />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      {mode === 'coordinator' ? <AddEntryForm points={groups.map(([p]) => p)} onError={onError} onSaved={onSaved} /> : null}
    </div>
  );
}
