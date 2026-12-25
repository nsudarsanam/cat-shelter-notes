// Tiny promise wrapper around IndexedDB. Everything lives on the phone.
const NAME = 'catnotes';
let dbp;

function open() {
  dbp ||= new Promise((resolve, reject) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('cats', { keyPath: 'id' });
      d.createObjectStore('shifts', { keyPath: 'id' });
      const p = d.createObjectStore('photos', { keyPath: 'id' });
      p.createIndex('catId', 'catId');
      p.createIndex('shiftId', 'shiftId');
      d.createObjectStore('meta', { keyPath: 'key' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbp;
}

function tx(store, mode, fn) {
  return open().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(store, mode);
        let out;
        const req = fn(t.objectStore(store));
        if (req) req.onsuccess = () => (out = req.result);
        t.oncomplete = () => resolve(out);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      }),
  );
}

export const get = (s, k) => tx(s, 'readonly', (st) => st.get(k));
export const all = (s) => tx(s, 'readonly', (st) => st.getAll());
// Safari can lose a stored photo's data when its record is rewritten, so photos are
// copied into memory before they are read or written back.
export const inMemory = async (b) => (b ? new Blob([await b.arrayBuffer()], { type: b.type }) : b);

export async function put(s, v) {
  if (s === 'photos') v = { ...v, blob: await inMemory(v.blob), thumb: await inMemory(v.thumb) };
  return tx(s, 'readwrite', (st) => st.put(v));
}
export const del = (s, k) => tx(s, 'readwrite', (st) => st.delete(k));
export const byIndex = (s, i, k) => tx(s, 'readonly', (st) => st.index(i).getAll(k));
export const getMeta = async (key, fallback) => (await get('meta', key))?.value ?? fallback;
export const setMeta = (key, value) => put('meta', { key, value });
