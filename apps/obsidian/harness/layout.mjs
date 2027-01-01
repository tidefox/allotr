// Layout checks on the built plugin with the demo ledger, in numbers: menus
// stay inside the app, the bundled mono faces draw the currency signs, the
// arrows and the tree lines one cell wide, no amount with its own sign is
// wider than its box, rows stay whole cubes with names and figures on one
// baseline, a Thai note is not clipped, names are set in the text face while
// figures are not, the log panel's cursor moves no digit and its chips set
// only the category, and the panel rises in whole cubes.
//   node harness/layout.mjs [chromium|webkit]
import './watchdog.mjs';
import { demoBundle, openDemo } from './demo.mjs';
import { engines } from './lib.mjs';

const engine = process.argv[2] ?? 'chromium';
let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} [${engine}] ${name}${detail ? ` -- ${detail}` : ''}`,
  );
}

/** Screens with menus, and what to open there first. */
const screens = [
  { path: 'dashboard' },
  { path: 'accounts' },
  { path: 'transactions', entry: 'Green Basket, big shop' },
  { path: 'budget/budgets' },
  { path: 'budget/pools' },
  { path: 'budget/bills' },
  { path: 'budget/goals' },
  { path: 'budget/ious' },
];

/** Opens every menu of every screen; its panel must be inside the app. */
async function menus(browser, offset) {
  const { page, app, go, press, settle } = await openDemo(browser, {
    width: 1348 + offset,
    height: 982,
  });
  // Obsidian's file explorer: the app does not start at the window's left.
  await page.addStyleTag({
    content: `#workspace { margin-left: ${offset}px }`,
  });
  await settle();
  const frame = await page.locator('.allotr-host .ar-app').boundingBox();
  for (const { path, entry } of screens) {
    await go(path);
    if (entry !== undefined) {
      await press(app.getByText(entry).first());
      await settle();
    }
    const triggers = app.locator(
      'button[aria-haspopup="true"]:visible, button[aria-haspopup="menu"]:visible',
    );
    const count = await triggers.count();
    const outside = [];
    for (let i = 0; i < count; i++) {
      await press(triggers.nth(i));
      const menu = app.getByRole('menu').first();
      await menu.waitFor();
      await settle();
      // The popover around the menu, with its edge.
      const box = await menu.locator('..').boundingBox();
      const left = box.x;
      const right = box.x + box.width;
      if (left < frame.x - 0.5 || right > frame.x + frame.width + 0.5)
        outside.push(`#${i} ${Math.round(left)}..${Math.round(right)}`);
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'detached' });
    }
    check(
      `${path}, app at ${offset}: ${count} menus inside ${Math.round(frame.x)}..${Math.round(frame.x + frame.width)}`,
      count > 0 && outside.length === 0,
      outside.join(', '),
    );
  }
  await page.context().close();
}

/** Currency signs, arrows and tree lines must be as wide as a digit, or columns drift. */
async function glyphs(page) {
  const widths = await page.evaluate(async () => {
    const root = document.querySelector('.allotr-host').shadowRoot;
    const span = document.createElement('span');
    span.className = 'num';
    span.style.cssText = 'position:absolute;white-space:pre';
    root.querySelector('.ar').appendChild(span);
    const out = {};
    for (const weight of [400, 600]) {
      span.style.fontWeight = String(weight);
      out[weight] = {};
      for (const char of '0฿₹₱₪₴→←↔−├└') {
        span.textContent = char.repeat(20);
        await document.fonts.load(
          `${weight} 16px ${getComputedStyle(span).fontFamily}`,
          char,
        );
        await document.fonts.ready;
        out[weight][char] = span.getBoundingClientRect().width / 20;
      }
    }
    span.remove();
    // Against the cube too: all of them could be a system font's width.
    out.cube = parseFloat(
      getComputedStyle(root.querySelector('.frame')).getPropertyValue('--u'),
    );
    return out;
  });
  const { cube, ...weights } = widths;
  for (const [weight, by] of Object.entries(weights))
    check(
      `one cube each at ${weight}`,
      Object.values(by).every((w) => Math.abs(w - cube) <= 0.01),
      Object.entries(by)
        .map(([char, w]) => `${char} ${w.toFixed(3)}`)
        .join(' '),
    );
}

/** No amount in a currency with its own sign is wider than its box. */
async function signAmounts(browser, currency, sign) {
  const { page, go } = await openDemo(browser, {
    width: 1348,
    height: 982,
    currency,
  });
  await glyphs(page);
  for (const path of [
    'budget/budgets',
    'budget/pools',
    'budget/bills',
    'budget/goals',
    'budget/ious',
  ]) {
    await go(path);
    const { seen, cut } = await page.evaluate((sign) => {
      const root = document.querySelector('.allotr-host').shadowRoot;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      const cut = [];
      let seen = 0;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.data.includes(sign)) continue;
        let box = node.parentElement;
        while (box && getComputedStyle(box).display === 'inline')
          box = box.parentElement;
        // Text for screen readers only.
        if (!box || box.getBoundingClientRect().width <= 1) continue;
        range.selectNodeContents(node);
        const text = range.getBoundingClientRect();
        if (text.width === 0) continue;
        seen++;
        const edge = box.getBoundingClientRect();
        const over = Math.max(
          text.right - edge.right,
          edge.left - text.left,
          box.scrollWidth - box.clientWidth,
        );
        if (over > 0.01) cut.push(`${node.data} by ${over.toFixed(2)}`);
      }
      return { seen, cut };
    }, sign);
    check(
      `${path}: ${seen} ${currency} amounts fit`,
      seen > 0 && cut.length === 0,
      cut.slice(0, 5).join(', '),
    );
  }
  await page.context().close();
}

/**
 * Rows at each cube size: whole cubes tall, with the name on the baseline of
 * the time and the amount beside it, and a Thai note inside its line.
 */
async function rows(browser) {
  const { page, go, settle } = await openDemo(browser, {
    width: 1348,
    height: 982,
  });
  await go('transactions');
  for (const cube of [7, 8, 9]) {
    await page.evaluate((cube) => {
      const root = document.querySelector('.allotr-host').shadowRoot;
      root.querySelector('.ar').dataset.cube = String(cube);
      document.documentElement.dataset.cube = String(cube);
    }, cube);
    await settle();
    const facts = await page.evaluate(async () => {
      await document.fonts.ready;
      const root = document.querySelector('.allotr-host').shadowRoot;
      const baseline = (element) => {
        const mark = document.createElement('i');
        mark.style.cssText = 'display:inline-block;width:0;height:0';
        element.prepend(mark);
        const y = mark.getBoundingClientRect().bottom;
        mark.remove();
        return y;
      };
      // The innermost element holding a text that passes.
      const find = (row, test) => {
        const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode())
          if (
            test(node.data.trim()) &&
            node.parentElement.getBoundingClientRect().width > 1
          )
            return node.parentElement;
        return null;
      };
      const heights = new Set();
      let worst = 0;
      let seen = 0;
      for (const row of root.querySelectorAll('[data-entry]')) {
        const time = find(row, (text) => /^\d\d:\d\d$/.test(text));
        const amount = find(row, (text) => /\$[\d,]+\.\d\d$/.test(text));
        const name = row.querySelector('.font-ui');
        if (!time || !amount || !name) continue;
        seen++;
        heights.add(row.getBoundingClientRect().height);
        for (const other of [time, amount])
          worst = Math.max(worst, Math.abs(baseline(name) - baseline(other)));
      }

      const name = root.querySelector('[data-entry] .font-ui');
      const before = name.textContent;
      name.textContent = 'ข้าวมันไก่ ป้าแดง';
      const style = getComputedStyle(name);
      const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      await document.fonts.load(font, name.textContent);
      const context = document.createElement('canvas').getContext('2d');
      context.font = font;
      const ink = context.measureText(name.textContent);
      const box = name.getBoundingClientRect();
      const at = baseline(name);
      const thai = {
        above: box.top - (at - ink.actualBoundingBoxAscent),
        below: at + ink.actualBoundingBoxDescent - box.bottom,
      };
      name.textContent = before;
      return { seen, heights: [...heights], worst, thai };
    });
    const height = Math.max(cube * 3, 24);
    check(
      `cube ${cube}: ${facts.seen} rows ${height} px tall`,
      facts.seen > 0 && facts.heights.every((h) => Math.abs(h - height) <= 0.5),
      facts.heights.join(', '),
    );
    check(
      `cube ${cube}: name, time and amount share a baseline`,
      facts.worst <= 0.5,
      `worst ${facts.worst.toFixed(2)} px`,
    );
    check(
      `cube ${cube}: a Thai note is not clipped`,
      facts.thai.above <= 0 && facts.thai.below <= 0,
      `past the line: ${facts.thai.above.toFixed(2)} above, ${facts.thai.below.toFixed(2)} below`,
    );
  }
  await page.context().close();
}

/** In a bill's row the name must not run into how often it repeats. */
async function billNames(browser) {
  const { page, go } = await openDemo(browser, { width: 1348, height: 982 });
  await go('budget/bills');
  const gaps = await page.evaluate(async () => {
    await document.fonts.ready;
    const root = document.querySelector('.allotr-host').shadowRoot;
    /** Where the letters of an element start and end, spaces left out. */
    const ink = (element) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      const boxes = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const from = node.data.search(/\S/);
        if (from < 0) continue;
        range.setStart(node, from);
        range.setEnd(node, node.data.trimEnd().length);
        boxes.push(range.getBoundingClientRect());
      }
      return {
        left: Math.min(...boxes.map((box) => box.left)),
        right: Math.max(...boxes.map((box) => box.right)),
      };
    };
    return [...root.querySelectorAll('span')]
      .filter((span) => {
        const style = getComputedStyle(span);
        return (
          span.textContent.includes(' · ') &&
          span.previousElementSibling !== null &&
          style.textOverflow === 'ellipsis' &&
          span.getBoundingClientRect().width > 1
        );
      })
      .map((schedule) => {
        const name = schedule.parentElement.firstElementChild;
        // A name that was cut shows nothing past its box.
        const end = Math.min(
          ink(name).right,
          name.getBoundingClientRect().right,
        );
        return ink(schedule).left - end;
      });
  });
  check(
    `budget/bills: ${gaps.length} names stand apart from their schedules`,
    gaps.length > 0 && gaps.every((gap) => gap >= 3),
    gaps.map((gap) => gap.toFixed(1)).join(' '),
  );
  await page.context().close();
}

/**
 * The budgets tile shares its columns between rows: fold handles, tree lines
 * and icons must be whole inside their cells.
 */
async function budgetTile(browser, width, touch) {
  const { page, settle } = await openDemo(browser, {
    width,
    height: 982,
    touch,
  });
  await settle();
  const { seen, cut } = await page.evaluate(() => {
    const root = document.querySelector('.allotr-host').shadowRoot;
    const cut = [];
    let seen = 0;
    for (const name of root.querySelectorAll('[data-name]')) {
      const row = name.closest('.tight');
      // The lead and the icon.
      for (const cell of [...row.children].slice(0, 2)) {
        const mark = cell.firstElementChild;
        if (!mark) continue;
        const range = document.createRange();
        range.selectNodeContents(mark);
        const drawn = mark.textContent
          ? range.getBoundingClientRect()
          : (mark.querySelector('svg') ?? mark).getBoundingClientRect();
        const box = cell.getBoundingClientRect();
        if (drawn.width === 0) continue;
        seen++;
        if (drawn.left < box.left - 0.5 || drawn.right > box.right + 0.5)
          cut.push(name.textContent);
      }
    }
    return { seen, cut };
  });
  check(
    `dashboard at ${width}: ${seen} budget leads and icons whole`,
    seen > 0 && cut.length === 0,
    cut.join(', '),
  );
  await page.context().close();
}

/** Everything the demo ledger names, as the screens write it. */
function demoNames() {
  const names = new Set();
  const add = (name) => {
    if (typeof name !== 'string') return;
    names.add(name);
    for (const part of name.split('/')) names.add(part);
  };
  for (const list of [demoBundle.categories, demoBundle.accounts])
    for (const item of list ?? []) add(item.name);
  for (const list of [demoBundle.budgets, demoBundle.bills])
    for (const item of list ?? []) add(item.name);
  for (const entry of demoBundle.transactions) {
    add(entry.note);
    add(entry.category);
    for (const person of entry.people ?? []) add(person.person);
  }
  // The pools a new ledger starts with.
  for (const pool of ['Daily money', 'Savings']) add(pool);
  return [...names];
}

/** Names and notes are in the text face; amounts, dates and times are not. */
async function faces(browser) {
  const { page, app, go, press, settle } = await openDemo(browser, {
    width: 1348,
    height: 982,
  });
  const names = demoNames();
  const read = async (where) => {
    await settle();
    const { plain, figures, seen } = await page.evaluate((names) => {
      const root = document.querySelector('.allotr-host').shadowRoot;
      const known = new Set(names);
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const plain = new Set();
      const figures = new Set();
      let seen = 0;
      const figure =
        /^([−+↔-]?\s?\$[\d,]+(\.\d\d)?|\d\d:\d\d|(mon|tue|wed|thu|fri|sat|sun )?\s?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec) \d\d?)$/i;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.data.trim();
        const element = node.parentElement;
        const box = element.getBoundingClientRect();
        // Not what is only read out, such as a chart's table.
        if (text === '' || box.width <= 1 || element.closest('style, .sr-only'))
          continue;
        const family = getComputedStyle(element).fontFamily;
        const ui =
          family.includes('Plex') &&
          family.indexOf('Plex') < family.indexOf('JetBrains');
        if (known.has(text)) {
          seen++;
          if (!ui) plain.add(text);
        } else if (ui && figure.test(text)) figures.add(text);
      }
      return { plain: [...plain], figures: [...figures], seen };
    }, names);
    check(
      `${where}: ${seen} names in the text face, no figure`,
      plain.length === 0 && figures.length === 0,
      [
        plain.length ? `names in mono: ${plain.join(', ')}` : '',
        figures.length ? `figures in text face: ${figures.join(', ')}` : '',
      ]
        .filter(Boolean)
        .join('; '),
    );
  };
  for (const path of [
    'dashboard',
    'accounts',
    'transactions',
    'budget/budgets',
    'budget/pools',
    'budget/bills',
    'budget/goals',
    'budget/ious',
    'reports',
    'reports/trends',
    'reports/calendar',
    'settings/categories',
  ]) {
    await go(path);
    await read(path);
  }
  // A cell may list only labels, so say which names the check judged there.
  await go('reports/calendar');
  await settle();
  const cells = await page.evaluate(() =>
    [
      ...document
        .querySelector('.allotr-host')
        .shadowRoot.querySelectorAll('button [title]'),
    ].map((item) => item.textContent.trim()),
  );
  const bills = new Set((demoBundle.bills ?? []).map((bill) => bill.name));
  const people = new Set(
    demoBundle.transactions.flatMap((entry) =>
      (entry.people ?? []).map((person) => person.person),
    ),
  );
  check(
    'reports/calendar: its cells name a bill and an IOU the check knows',
    cells.some((name) => bills.has(name)) &&
      cells.some((name) => people.has(name)),
    cells.join(', '),
  );
  await go('transactions');
  await press(app.getByText('Green Basket, big shop').first());
  await read('an open entry');
  await press(app.getByRole('button', { name: 'Log an entry' }).first());
  const log = app.getByRole('dialog', { name: 'Log an entry' });
  await log.waitFor();
  await read('log panel');
  await press(log.getByRole('button', { name: /^category/i }).first());
  await read('log panel, categories');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await log.waitFor({ state: 'detached' });
  // Menus and the palette list accounts and categories too.
  for (const path of ['dashboard', 'transactions']) {
    await go(path);
    const triggers = app.locator(
      'button[aria-haspopup="true"]:visible, button[aria-haspopup="menu"]:visible',
    );
    const count = await triggers.count();
    for (let i = 0; i < count; i++) {
      await press(triggers.nth(i));
      const menu = app.getByRole('menu').first();
      await menu.waitFor();
      await read(`${path}, menu #${i}`);
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'detached' });
    }
  }
  await press(app.getByRole('button', { name: 'Commands' }).first());
  await read('command palette');
  await page.context().close();
}

/** The log panel's cursor and category chips. */
async function logPanel(browser, reducedMotion) {
  const { page, app, press, settle } = await openDemo(browser, {
    width: 1348,
    height: 982,
    reducedMotion,
  });
  await press(app.getByRole('button', { name: 'Log an entry' }).first());
  const log = app.getByRole('dialog', { name: 'Log an entry' });
  await log.waitFor();
  await settle();
  const amount = log.locator('input[name="amount"]');

  if (reducedMotion) {
    await page.keyboard.type('420');
    const seen = new Set();
    // Past the delay and a whole blink.
    for (let i = 0; i < 20; i++) {
      seen.add(
        await log.locator('[data-caret]').evaluate((caret) => {
          const style = getComputedStyle(caret);
          return `${style.opacity} ${style.visibility}`;
        }),
      );
      await page.waitForTimeout(90);
    }
    check(
      'reduced motion: the cursor stays solid',
      seen.size === 1 && seen.has('1 visible'),
      [...seen].join(', '),
    );
    await page.context().close();
    return;
  }

  /** Where each drawn glyph is, and the cursor. */
  const drawn = () =>
    amount.evaluate((input) => {
      const drawing = input.parentElement.querySelector('[aria-hidden="true"]');
      const at = (element) => {
        const { x, width } = element.getBoundingClientRect();
        return { x, width };
      };
      const caret = drawing.querySelector('[data-caret]');
      return {
        glyphs: [...drawing.querySelectorAll('svg')].map((g) => at(g).x),
        caret: caret === null ? null : at(caret),
      };
    });
  const same = (a, b) => JSON.stringify(a.glyphs) === JSON.stringify(b.glyphs);
  for (const typed of ['420', '42.50']) {
    await amount.fill(typed);
    await amount.focus();
    await page.keyboard.press('End');
    const atEnd = await drawn();
    await page.keyboard.press('ArrowLeft');
    const inside = await drawn();
    await amount.blur();
    const without = await drawn();
    check(
      `cursor: the digits of ${typed} stay where they are`,
      atEnd.glyphs.length > 0 &&
        atEnd.caret !== null &&
        inside.caret !== null &&
        without.caret === null &&
        same(atEnd, without) &&
        same(inside, without),
      `${atEnd.glyphs.join(' ')} / ${without.glyphs.join(' ')}`,
    );
    check(
      `cursor: one cube wide after ${typed}`,
      Math.abs((atEnd.caret?.width ?? 0) - 8) <= 0.01,
      String(atEnd.caret?.width),
    );
  }

  await amount.fill('420');
  const account = () =>
    log
      .locator('[data-log-part="accounts"] input:checked')
      .first()
      .inputValue();
  const category = () =>
    log
      .getByRole('button', { name: /^(category$|Category: )/ })
      .getAttribute('aria-label');
  const chips = log.getByRole('option');
  const count = await chips.count();
  check('chips: up to six categories', count > 0 && count <= 6, String(count));
  const chip = log.locator('[role="option"][aria-checked="false"]').last();
  const name = (await chip.textContent()).trim();
  const before = { account: await account(), category: await category() };
  await press(chip);
  await settle();
  const chosen = log.getByRole('option', { name });
  const after = { account: await account(), category: await category() };
  check(
    `chips: ${name} sets the category and not the account`,
    after.category !== before.category &&
      after.category.includes(name) &&
      after.account === before.account &&
      (await chosen.getAttribute('aria-checked')) === 'true' &&
      (await amount.inputValue()) === '420' &&
      (await log.getByRole('combobox').inputValue()) === '',
    `${before.category} -> ${after.category}`,
  );
  await press(chosen);
  await settle();
  check(
    'chips: pressed again it is cleared',
    (await chosen.getAttribute('aria-checked')) === 'false' &&
      (await category()) === 'category',
    String(await category()),
  );
  await page.context().close();
}

/** The log panel slides, and a bar fills, in whole cubes. */
async function motion(browser) {
  const { page, app, press } = await openDemo(browser, {
    width: 1348,
    height: 982,
  });
  await press(app.getByRole('button', { name: 'Log an entry' }).first());
  await app.getByRole('dialog', { name: 'Log an entry' }).waitFor();
  const { duration, steps } = await page.evaluate(() => {
    const root = document.querySelector('.allotr-host').shadowRoot;
    const panel = root.querySelector('.sheet-panel');
    const [slide] = panel.getAnimations();
    slide.pause();
    const { duration } = slide.effect.getComputedTiming();
    const steps = [];
    for (let i = 0; i < 8; i++) {
      slide.currentTime = (duration * (i + 0.5)) / 8;
      const [, y = '0'] = getComputedStyle(panel).translate.split(' ');
      // Where it is drawn, whatever the computed value says.
      const moved = panel.getBoundingClientRect().top;
      steps.push({ y, moved });
    }
    slide.finish();
    const rest = panel.getBoundingClientRect().top;
    return { duration, steps: steps.map((s) => s.moved - rest) };
  });
  check(
    `motion: the log panel rises in ${steps.length} whole-cube steps of ${duration} ms`,
    duration === 120 &&
      steps.every((y) => Math.abs(y / 8 - Math.round(y / 8)) < 0.01) &&
      new Set(steps).size > 4,
    steps.join(' '),
  );
  await page.context().close();
}

const browser = await engines[engine].launch();
try {
  await menus(browser, 350);
  await menus(browser, 0);
  for (const [currency, sign] of [
    ['THB', '฿'],
    ['ILS', '₪'],
    ['PHP', '₱'],
    ['UAH', '₴'],
    ['INR', '₹'],
  ])
    await signAmounts(browser, currency, sign);
  await rows(browser);
  await faces(browser);
  await billNames(browser);
  await budgetTile(browser, 1348, false);
  await budgetTile(browser, 390, true);
  await logPanel(browser, false);
  await logPanel(browser, true);
  await motion(browser);
} finally {
  await browser.close();
}
process.exit(failures === 0 ? 0 : 1);
