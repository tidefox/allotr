// The view moved into a pop-out window and back, and the bottom inset against
// Obsidian mobile's navbar. Made-up data only.
//   node harness/popout-layout.mjs [chromium|webkit|all]
import './watchdog.mjs';
import { engines, newHarnessPage, startPlugin } from './lib.mjs';

const which = process.argv[2] ?? 'chromium';
let failures = 0;
function check(engine, name, ok, detail = '') {
  if (!ok) failures++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} [${engine}] ${name}${detail ? ` -- ${detail}` : ''}`,
  );
}

const ready = (page) =>
  page
    .getByText(/left today|Continue/)
    .first()
    .waitFor();
const openView = async (page) => {
  await page.evaluate(() => window.harness.clickRibbon());
  await ready(page);
};
const open = async (browser, query, viewport) => {
  const { context, page } = await newHarnessPage(browser, { query, viewport });
  await startPlugin(page);
  return { context, page };
};
const noPageErrors = (c, page) => {
  const errors = page.logs.filter((l) => l.startsWith('pageerror'));
  c('no page errors', errors.length === 0, errors.join(' | '));
};

async function popout(engine, browser) {
  const c = (name, ok, detail) => check(engine, name, ok, detail);
  const { context, page } = await open(browser, '', {
    width: 1200,
    height: 800,
  });
  await openView(page);

  /** The plugin's head elements in the main document and in the pop-out. */
  const styles = () =>
    page.evaluate(() =>
      [document, window.pop?.document].map((d) =>
        d
          ? [
              ...d.head.querySelectorAll(
                '[id^="allotr"], #react-aria-pressable-style',
              ),
            ]
              .map((e) => e.id)
              .sort()
              .join()
          : null,
      ),
    );
  let s = await styles();
  c(
    'styles in the main document while the view is there',
    s[0].includes('allotr-spike-fonts') && s[0].includes('allotr-view-styles'),
    s[0],
  );
  const move = (to) =>
    page.evaluate((to) => {
      const leaf = window.harness.state.leaves[0].containerEl;
      const els = [leaf, ...leaf.querySelectorAll('*')];
      (to === 'pop'
        ? window.pop.document.body
        : document.getElementById('workspace')
      ).appendChild(leaf);
      for (const el of els)
        for (const fn of [...(el._migrated ?? [])]) fn(el.win);
    }, to);
  await page.evaluate(() => {
    window.pop = window.open('about:blank', 'pop', 'width=800,height=600');
    window.pop.document.body.className = 'theme-dark';
    window.popKeys = 0;
    window.pop.document.addEventListener('keydown', () => window.popKeys++);
  });
  await move('pop');
  s = await styles();
  c(
    'styles follow the view into the pop-out',
    s[0] === '' &&
      s[1].includes('allotr-spike-fonts') &&
      s[1].includes('allotr-view-styles') &&
      s[1].includes('react-aria-pressable-style'),
    JSON.stringify(s),
  );
  const theme = () =>
    page.evaluate(
      () =>
        window.pop.document
          .querySelector('.allotr-host')
          .shadowRoot.querySelector('.ar').dataset.theme,
    );
  await page.waitForTimeout(300);
  c(
    'theme follows the pop-out body',
    (await theme()) === 'dark',
    await theme(),
  );
  await page.evaluate(() => {
    window.pop.document.body.className = 'theme-light';
  });
  await page.waitForTimeout(300);
  c('and keeps following it', (await theme()) === 'light', await theme());
  const keys = await page.evaluate(() => {
    const host = window.pop.document.querySelector('.allotr-host');
    const input = window.pop.document.createElement('input');
    host.shadowRoot.querySelector('.ar').append(input);
    for (const init of [{ key: 'a' }, { key: 'a', ctrlKey: true }])
      input.dispatchEvent(
        new window.pop.KeyboardEvent('keydown', {
          bubbles: true,
          composed: true,
          ...init,
        }),
      );
    const fromInput = window.popKeys;
    host.shadowRoot.querySelector('.ar').dispatchEvent(
      new window.pop.KeyboardEvent('keydown', {
        bubbles: true,
        composed: true,
        key: 'p',
        ctrlKey: true,
      }),
    );
    input.remove();
    return [fromInput, window.popKeys];
  });
  c(
    'key guard works in the pop-out',
    keys[0] === 0 && keys[1] === 1,
    keys.join(),
  );
  const marked = await page.evaluate(async () => {
    const portals = window.pop.document
      .querySelector('.allotr-host')
      .shadowRoot.querySelector('.ar-portals');
    const d = window.pop.document.createElement('div');
    portals.append(d);
    await new Promise((r) => setTimeout(r, 50));
    const ok = d.hasAttribute('data-react-aria-top-layer');
    d.remove();
    return ok;
  });
  c('overlay wrappers are marked in the pop-out', marked);
  await move('main');
  s = await styles();
  c(
    'and back to the main window',
    s[0].includes('allotr-spike-fonts') && s[1] === '',
    JSON.stringify(s),
  );
  await page.evaluate(() => window.harness.runCommand('Allotr: Diagnostics'));
  c(
    'modal styles added with the modal',
    await page.evaluate(() => !!document.getElementById('allotr-modal-styles')),
  );
  const pad = await page.evaluate(
    () => getComputedStyle(document.querySelector('.view-content')).padding,
  );
  c('view content has no padding', pad === '0px', pad);
  await page.keyboard.press('Escape');
  c(
    'and removed with it',
    await page.evaluate(() => !document.getElementById('allotr-modal-styles')),
  );
  await page.evaluate(() => window.harness.state.leaves[0].detach());
  s = await styles();
  c('closing the view removes its styles', s[0] === '', s[0]);
  noPageErrors(c, page);
  await context.close();
}

async function navbar(engine, browser) {
  const c = (name, ok, detail) => check(engine, name, ok, detail);
  const { context, page } = await open(browser, '?platform=ios', {
    width: 390,
    height: 844,
  });
  await openView(page);
  const inset = () =>
    page.evaluate(() =>
      document
        .querySelector('.allotr-host')
        .style.getPropertyValue('--allotr-bottom-inset'),
    );
  const expectInset = async (name, value) => {
    for (let i = 0; i < 40 && (await inset()) !== value; i++)
      await page.waitForTimeout(100);
    // Settled: the periodic measurement must not change it again.
    await page.waitForTimeout(1200);
    const got = await inset();
    c(name, got === value, got);
  };
  const shown = await inset();
  c('navbar visible: inset set', parseFloat(shown) > 40, shown);
  await page.evaluate(() => {
    window.nav = document.querySelector('.mobile-navbar');
    document.body.style.setProperty('--mobile-navbar-height', '48px');
    window.nav.style.translate = '0 200px';
  });
  await expectInset('slid off with translate: 0 despite the variable', '0px');
  await page.evaluate(() => {
    window.nav.style.translate = 'none';
  });
  await expectInset('slid back: inset returns', shown);
  await page.evaluate(() => {
    window.nav.style.display = 'none';
  });
  await expectInset('display:none after being seen: 0', '0px');
  await page.evaluate(() => {
    window.nav.style.display = 'flex';
  });
  await expectInset('displayed again: inset returns', shown);
  await page.evaluate(() => {
    window.nav.style.visibility = 'hidden';
  });
  await expectInset('visibility:hidden after being seen: 0', '0px');
  await page.evaluate(() => {
    window.nav.style.visibility = 'visible';
    window.nav.remove();
  });
  await expectInset('removed from the DOM: 0 despite the variable', '0px');

  /** Closes the view, sets up the navbar, and opens a new view that has never seen it. */
  const reopen = async (setup) => {
    await page.evaluate(() => window.harness.state.leaves[0].detach());
    await page.evaluate((code) => {
      const nav = window.nav;
      nav.remove();
      Object.assign(nav.style, {
        display: 'flex',
        visibility: 'visible',
        translate: 'none',
      });
      if (code.present) document.body.append(nav);
      Object.assign(nav.style, code.style);
      if (code.variable)
        document.body.style.setProperty('--mobile-navbar-height', '48px');
      else document.body.style.removeProperty('--mobile-navbar-height');
    }, setup);
    await openView(page);
  };
  await reopen({
    present: true,
    variable: true,
    style: { translate: '0 200px' },
  });
  await expectInset('view opened while slid off: 0', '0px');
  await reopen({ present: true, variable: true, style: { display: 'none' } });
  await expectInset(
    'view opened while display:none: the variable is used',
    '48px',
  );
  await reopen({
    present: true,
    variable: true,
    style: { visibility: 'hidden' },
  });
  await expectInset(
    'view opened while visibility:hidden: the variable is used',
    '48px',
  );
  await reopen({
    present: true,
    variable: true,
    style: { visibility: 'hidden', translate: '0 200px' },
  });
  await expectInset('view opened while hidden and slid off: 0', '0px');
  await reopen({ present: true, variable: false, style: { display: 'none' } });
  await expectInset(
    'view opened while display:none without the variable: 0',
    '0px',
  );
  await reopen({ present: false, variable: true, style: {} });
  await expectInset('no navbar element ever: the variable is used', '48px');

  // Obsidian 1.16's native interface: the bar is drawn outside the page and
  // the old element stays, hidden.
  await reopen({
    present: true,
    variable: false,
    style: { visibility: 'hidden' },
  });
  const body = (classes, vars) =>
    page.evaluate(
      ([cls, v]) => {
        for (const name of ['has-native-chrome', 'is-hidden-nav'])
          document.body.classList.toggle(name, cls.includes(name));
        for (const name of [
          '--native-toolbar-clearance',
          '--view-bottom-spacing',
          '--keyboard-height',
        ])
          if (v[name] === undefined) document.body.style.removeProperty(name);
          else document.body.style.setProperty(name, v[name]);
      },
      [classes, vars],
    );
  const native = ['has-native-chrome'];
  await body(native, {});
  await expectInset('native bar, no variables: the default', '76px');
  const lowest = await page.evaluate(() =>
    Math.max(
      ...[
        ...document
          .querySelector('.allotr-host')
          .shadowRoot.querySelectorAll('nav[data-slot="nav"] a'),
      ].map((a) => a.getBoundingClientRect().bottom),
    ),
  );
  c('native bar: the tabs end above it', lowest <= 844 - 76 + 0.5, `${lowest}`);
  await body(native, { '--native-toolbar-clearance': '82px' });
  await expectInset('native bar: its clearance variable is used', '82px');
  await body(native, { '--view-bottom-spacing': 'calc(24px + 56px)' });
  await expectInset('native bar: a calc() view spacing is resolved', '80px');
  await body(native, {
    '--native-toolbar-clearance': '82px',
    '--view-bottom-spacing': '0',
  });
  await expectInset('native bar: a unitless 0 does no harm', '82px');
  await body(native, {
    '--native-toolbar-clearance': '82px',
    '--keyboard-height': '300px',
  });
  await expectInset('native bar: 0 while the keyboard is up', '0px');
  await body([...native, 'is-hidden-nav'], {
    '--native-toolbar-clearance': '82px',
  });
  await expectInset('native bar hidden by Obsidian: 0', '0px');
  await body([], {});
  await expectInset('native interface off, no variables: 0', '0px');
  noPageErrors(c, page);
  await context.close();
}

for (const [name, engine] of Object.entries(engines)) {
  if (which !== 'all' && which !== name) continue;
  const browser = await engine.launch();
  try {
    await popout(name, browser);
    await navbar(name, browser);
  } catch (error) {
    check(name, 'scenario', false, String(error));
  } finally {
    await browser.close();
  }
}
console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
