// How the ledger is saved: only changed pieces go to IndexedDB, an earlier
// build's single record is still read, incomplete data is refused, a failed
// save is tried again, and the vault's dated copies are written sparingly.
//   node harness/saving.mjs [chromium|webkit|all]
import { engines, newHarnessPage, startPlugin } from './lib.mjs';

const which = process.argv[2] ?? 'chromium';
let failures = 0;

async function post(page, path, body) {
  const status = await page.evaluate(
    async ([path, body]) => {
      const rt = await window.plugin.getRuntime();
      const response = await rt.fetch(path, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-allotr-client': 'web',
        },
        body: JSON.stringify(body),
      });
      return response.status;
    },
    [path, body],
  );
  if (status >= 300) throw new Error(`${path} answered ${status}`);
}
const addAccount = (page, name) =>
  post(page, '/v1/accounts', {
    name,
    currency: 'EUR',
    openingBalance: { amountMinor: 500, currency: 'EUR' },
  });
const names = (page) =>
  page.evaluate(async () => {
    const rt = await window.plugin.getRuntime();
    const response = await rt.fetch('/v1/accounts', {
      headers: { 'x-allotr-client': 'web' },
    });
    return (await response.json()).accounts
      .map((a) => a.name)
      .sort()
      .join();
  });
/** Saves now; what was written and the file's size. */
const save = (page) =>
  page.evaluate(async () => {
    const rt = await window.plugin.getRuntime();
    rt.markDirty();
    await rt.flush();
    return {
      written: rt.timings.lastWrittenBytes,
      size: rt.timings.lastSaveBytes,
      error: rt.lastError,
    };
  });
/** Runs `work(store, key)` on the plugin's IndexedDB store, given as source text. */
const onStore = (page, work) =>
  page.evaluate(
    ([source]) =>
      new Promise((resolve, reject) => {
        const key = window.plugin.vaultKey();
        const request = indexedDB.open('allotr-spike', 1);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction('blobs', 'readwrite');
          const out = {};
          new Function('store', 'key', 'out', source)(
            tx.objectStore('blobs'),
            key,
            out,
          );
          tx.oncomplete = () => {
            db.close();
            resolve(out);
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    [work],
  );
const read = (page, path) =>
  page.evaluate((p) => window.harness.readFile(p) ?? null, path);

async function reload(page) {
  await page.reload();
  await startPlugin(page);
}

async function run(engine, browser) {
  const c = (name, ok, detail = '') => {
    if (!ok) failures++;
    console.log(`${ok ? 'PASS' : 'FAIL'} [${engine}] ${name} ${detail}`);
  };
  const { context, page } = await newHarnessPage(browser, {
    query: `?vault=saving-${Date.now()}`,
  });
  await startPlugin(page);
  await addAccount(page, 'One');
  await save(page);

  // Pieces.
  const same = await save(page);
  c(
    'an unchanged database writes no piece',
    same.written === 0,
    JSON.stringify(same),
  );
  await addAccount(page, 'Two');
  const one = await save(page);
  c(
    'a change writes some pieces, not the file',
    one.written > 0 && one.written < one.size,
    JSON.stringify(one),
  );
  await reload(page);
  c('the pieces open as the same ledger', (await names(page)) === 'One,Two');

  // An earlier build's record: the whole file under the key.
  await page.evaluate(async () => {
    const rt = await window.plugin.getRuntime();
    window.__whole = rt.exportBytes();
  });
  await onStore(page, `store.clear(); store.put(window.__whole, key);`);
  await reload(page);
  c("an earlier build's data opens", (await names(page)) === 'One,Two');
  const moved = await save(page);
  const head = await onStore(
    page,
    `store.get(key).onsuccess = (e) => { out.format = e.target.result.format; };`,
  );
  c(
    'the first save moves it to pieces',
    moved.written === moved.size && head.format === 'allotr.pieces',
    JSON.stringify({ ...moved, ...head }),
  );

  // A save that fails is not forgotten.
  const retried = await page.evaluate(async () => {
    const rt = await window.plugin.getRuntime();
    const { store } = rt.options;
    const real = store.save;
    store.save = () => Promise.reject(new Error('disk full'));
    rt.markDirty();
    await rt.flush();
    let calls = 0;
    store.save = (bytes) => {
      calls++;
      return real(bytes);
    };
    await rt.flush();
    store.save = real;
    return calls;
  });
  c('a failed save is tried again at the next flush', retried === 1);

  // Dated copies. The clock is moved by hand from here on.
  const id = await page.evaluate(() =>
    window.harness.app.loadLocalStorage('allotr-spike-vault-id'),
  );
  const at = (iso) =>
    page.evaluate((iso) => {
      const Real = (window.__Real ??= Date);
      const now = new Real(iso).getTime();
      globalThis.Date = class extends Real {
        constructor(...args) {
          super(...(args.length === 0 ? [now] : args));
        }
        static now() {
          return now;
        }
      };
    }, iso);
  const change = async (iso, name) => {
    await at(iso);
    await addAccount(page, name);
    await save(page);
    await page.evaluate(() => window.plugin.backup.writeNow());
    return read(page, `Allotr/devices/${id}/latest.json`);
  };
  const dated = (day) =>
    read(page, `Allotr/devices/${id}/backups/allotr-${day}.json`);
  const first = await change('2031-03-04T10:00:00', 'Three');
  c(
    "a day's first change writes its dated copy",
    (await dated('2031-03-04')) === first,
  );
  const second = await change('2031-03-04T10:20:00', 'Four');
  c(
    'a change soon after writes only latest.json',
    second !== first && (await dated('2031-03-04')) === first,
  );
  const third = await change('2031-03-04T11:05:00', 'Five');
  c(
    'after an hour the dated copy follows',
    (await dated('2031-03-04')) === third,
  );
  const last = await change('2031-03-04T11:30:00', 'Six');
  const next = await change('2031-03-05T08:00:00', 'Seven');
  c(
    "the next day's first change finishes the last day's copy",
    last !== third &&
      (await dated('2031-03-04')) === last &&
      (await dated('2031-03-05')) === next,
  );

  // A piece is missing: an error, never an empty ledger in its place.
  await onStore(page, `store.delete([key, 1]);`);
  await page.reload();
  await startPlugin(page);
  const refused = await page.evaluate(() =>
    window.plugin.getRuntime().then(
      () => 'opened',
      (error) => String(error),
    ),
  );
  c('incomplete data is refused', /incomplete/.test(refused), refused);
  await context.close();
}

for (const [name, engine] of Object.entries(engines)) {
  if (which !== 'all' && which !== name) continue;
  const browser = await engine.launch();
  try {
    await run(name, browser);
  } catch (error) {
    failures++;
    console.log(`FAIL [${name}] scenario ${String(error)}`);
  } finally {
    await browser.close();
  }
}
console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
