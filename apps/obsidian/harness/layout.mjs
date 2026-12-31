// Layout checks on the built plugin with the demo ledger, in numbers: menus
// stay inside the app, the bundled mono font draws `฿` and the arrows one cell
// wide, and no baht amount is wider than its box.
//   node harness/layout.mjs [chromium|webkit]
import './watchdog.mjs';
import { openDemo } from './demo.mjs';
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

/** `฿` and the arrows must be as wide as a digit, or amounts are cut. */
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
      for (const char of ['0', '฿', '→', '←', '↔', '−']) {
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
    return out;
  });
  for (const [weight, by] of Object.entries(widths))
    check(
      `one cell each at ${weight}`,
      Object.values(by).every((w) => Math.abs(w - by['0']) <= 0.01),
      Object.entries(by)
        .map(([char, w]) => `${char} ${w.toFixed(3)}`)
        .join(' '),
    );
}

/** No baht amount is wider than the box that holds it. */
async function bahtAmounts(browser) {
  const { page, go } = await openDemo(browser, {
    width: 1348,
    height: 982,
    currency: 'THB',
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
    const { seen, cut } = await page.evaluate(() => {
      const root = document.querySelector('.allotr-host').shadowRoot;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      const cut = [];
      let seen = 0;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.data.includes('฿')) continue;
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
    });
    check(
      `${path}: ${seen} baht amounts fit`,
      seen > 0 && cut.length === 0,
      cut.slice(0, 5).join(', '),
    );
  }
  await page.context().close();
}

const browser = await engines[engine].launch();
try {
  await menus(browser, 350);
  await menus(browser, 0);
  await bahtAmounts(browser);
} finally {
  await browser.close();
}
process.exit(failures === 0 ? 0 : 1);
