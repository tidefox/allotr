// The database file lives in IndexedDB. It is stored in pieces, and a save
// writes only the pieces that changed: one entry touches about 1 MB of pieces
// however large the database is, and rewriting the rest costs battery and time.
//
//   <key>        the manifest: the file's size and a SHA-256 for each piece
//   [<key>, n]   piece n
//
// Manifest and pieces change in one IndexedDB transaction, so a save that is
// cut short leaves the previous file whole. What is stored is read from the
// manifest at each save, never remembered, so two stores on one key agree.
// Earlier builds kept the whole file under <key>; it is still read, and the
// first save replaces it.
const DB_NAME = 'allotr-spike';
const STORE = 'blobs';
/** A multiple of SQLite's page size (4 KB). */
export const PIECE_BYTES = 64 * 1024;

export interface BlobStore {
  load(): Promise<Uint8Array | null>;
  /** Resolves to how many bytes had to be written. */
  save(bytes: Uint8Array): Promise<number>;
  remove(): Promise<void>;
}

interface Manifest {
  format: 'allotr.pieces';
  size: number;
  pieceBytes: number;
  hashes: string[];
}

function isManifest(value: unknown): value is Manifest {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as Partial<Manifest>).format === 'allotr.pieces'
  );
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('IndexedDB open failed'));
    request.onblocked = () => reject(new Error('IndexedDB open blocked'));
  });
}

/** Runs `work` in one transaction; resolves to what it passed to `done` once everything is committed. */
async function transact<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore, done: (result: T) => void) => void,
): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      let result: T;
      tx.oncomplete = () => resolve(result);
      tx.onerror = () =>
        reject(tx.error ?? new Error('IndexedDB transaction failed'));
      tx.onabort = () =>
        reject(tx.error ?? new Error('IndexedDB transaction aborted'));
      work(tx.objectStore(STORE), (value) => {
        result = value;
      });
    });
  } finally {
    db.close();
  }
}

/** The keys of the pieces from number `from` on (an array sorts after every number). */
const piecesFrom = (key: string, from: number) =>
  IDBKeyRange.bound([key, from], [key, []]);

/** A SHA-256 per piece, or null where the platform has none: then every piece is written. */
async function hashPieces(bytes: Uint8Array): Promise<string[] | null> {
  // Missing outside a secure context.
  const subtle = crypto.subtle as SubtleCrypto | undefined;
  if (subtle === undefined) return null;
  const pieces: Promise<ArrayBuffer>[] = [];
  for (let at = 0; at < bytes.length; at += PIECE_BYTES)
    pieces.push(
      subtle.digest(
        'SHA-256',
        bytes.subarray(at, at + PIECE_BYTES) as Uint8Array<ArrayBuffer>,
      ),
    );
  return (await Promise.all(pieces)).map((digest) =>
    String.fromCharCode(...new Uint8Array(digest)),
  );
}

function join(manifest: Manifest, pieces: unknown[]): Uint8Array {
  const bytes = new Uint8Array(manifest.size);
  let at = 0;
  for (const piece of pieces) {
    if (!(piece instanceof Uint8Array) || at + piece.length > bytes.length)
      break;
    bytes.set(piece, at);
    at += piece.length;
  }
  // Never open part of a database, or an empty one in its place.
  if (
    at !== bytes.length ||
    pieces.length !== Math.ceil(manifest.size / manifest.pieceBytes)
  )
    throw new Error(
      "Allotr's data on this device is incomplete. Nothing was changed; the newest backup is in the vault's Allotr folder.",
    );
  return bytes;
}

export function indexedDbBlobStore(key: string): BlobStore {
  return {
    async load() {
      const found = await transact<{ head: unknown; pieces: unknown[] }>(
        'readonly',
        (store, done) => {
          const head = store.get(key);
          head.onsuccess = () => {
            const value: unknown = head.result;
            if (!isManifest(value)) return done({ head: value, pieces: [] });
            const pieces = store.getAll(piecesFrom(key, 0));
            pieces.onsuccess = () =>
              done({ head: value, pieces: pieces.result });
          };
        },
      );
      if (isManifest(found.head)) return join(found.head, found.pieces);
      return found.head instanceof Uint8Array ? found.head : null;
    },
    async save(bytes) {
      const hashes = await hashPieces(bytes);
      const count = Math.ceil(bytes.length / PIECE_BYTES);
      return transact<number>('readwrite', (store, done) => {
        const head = store.get(key);
        head.onsuccess = () => {
          const value: unknown = head.result;
          const stored =
            isManifest(value) && value.pieceBytes === PIECE_BYTES
              ? value.hashes
              : [];
          let written = 0;
          for (let n = 0; n < count; n++) {
            if (hashes !== null && hashes[n] === stored[n]) continue;
            const at = n * PIECE_BYTES;
            // slice, not subarray: a view would store the whole buffer behind it.
            const piece = bytes.slice(at, at + PIECE_BYTES);
            store.put(piece, [key, n]);
            written += piece.length;
          }
          store.delete(piecesFrom(key, count));
          const manifest: Manifest = {
            format: 'allotr.pieces',
            size: bytes.length,
            pieceBytes: PIECE_BYTES,
            hashes: hashes ?? [],
          };
          store.put(manifest, key);
          done(written);
        };
      });
    },
    async remove() {
      await transact<void>('readwrite', (store) => {
        store.delete(key);
        store.delete(piecesFrom(key, 0));
      });
    },
  };
}

/** For throwaway databases: nothing is stored. */
export const noBlobStore: BlobStore = {
  load: () => Promise.resolve(null),
  save: () => Promise.resolve(0),
  remove: () => Promise.resolve(),
};
