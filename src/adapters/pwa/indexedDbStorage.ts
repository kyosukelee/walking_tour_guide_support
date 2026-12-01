// 保存先の PWA 実装(IndexedDB)。Expo 版では expo-sqlite で同じ Storage を実装する。
import type { IndexQuery, Storage, WriteOp } from '../../core/ports';
import { TABLES, type TableMap, type TableName } from '../../core/types';

export const DB_NAME = 'walking-tour-guide-support';
export const DB_VERSION = 1;

/** テーブルごとの検索用インデックス(外部キー) */
const INDEXES: Record<TableName, string[]> = {
  routes: [],
  spots: ['routeId'],
  talks: ['spotId'],
  turns: ['routeId'],
  tours: ['routeId'],
  tour_logs: ['tourId', 'spotId'],
  settings: [],
};

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export function openDatabase(factory: IDBFactory = indexedDB, name = DB_NAME): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = factory.open(name, DB_VERSION);
    open.onupgradeneeded = () => {
      const db = open.result;
      for (const table of TABLES) {
        if (db.objectStoreNames.contains(table)) continue;
        const store = db.createObjectStore(table, { keyPath: 'id' });
        for (const index of INDEXES[table]) store.createIndex(index, index, { unique: false });
      }
    };
    open.onsuccess = () => {
      const db = open.result;
      // 別タブで新しい版が開かれたら閉じて譲る
      db.onversionchange = () => db.close();
      resolve(db);
    };
    open.onerror = () => reject(open.error);
    open.onblocked = () => reject(new Error('IndexedDB open blocked'));
  });
}

export class IndexedDbStorage implements Storage {
  private readonly db: IDBDatabase;

  constructor(db: IDBDatabase) {
    this.db = db;
  }

  static async open(factory?: IDBFactory, name?: string): Promise<IndexedDbStorage> {
    return new IndexedDbStorage(await openDatabase(factory, name));
  }

  async get<K extends TableName>(table: K, id: string): Promise<TableMap[K] | undefined> {
    const store = this.db.transaction(table, 'readonly').objectStore(table);
    return (await req(store.get(id))) as TableMap[K] | undefined;
  }

  async list<K extends TableName>(table: K, query?: IndexQuery): Promise<TableMap[K][]> {
    const store = this.db.transaction(table, 'readonly').objectStore(table);
    const source = query ? store.index(query.index) : store;
    const rows = await req(query ? source.getAll(query.value) : source.getAll());
    return rows as TableMap[K][];
  }

  apply(ops: WriteOp[]): Promise<void> {
    if (ops.length === 0) return Promise.resolve();
    const tables = [...new Set(ops.map((op) => op.table))];
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(tables, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'));
      try {
        for (const op of ops) {
          const store = tx.objectStore(op.table);
          if (op.type === 'put') store.put(op.record);
          else store.delete(op.id);
        }
      } catch (e) {
        tx.abort();
        reject(e);
      }
    });
  }

  close(): void {
    this.db.close();
  }
}
