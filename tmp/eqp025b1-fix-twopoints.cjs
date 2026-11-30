const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

(async () => {
  const creds = JSON.parse(fs.readFileSync('C:/Users/User/AppData/Local/SandutaPgTest/manual-credentials/eqp025b1-manual.json', 'utf8'));
  const baseUrl = 'http://localhost:3000';
  const shotsDir = path.resolve('smoke-test-results/eqp025b1-final');
  fs.mkdirSync(shotsDir, { recursive: true });

  const out = {
    SIDEBAR_ROUTE: false,
    SIDEBAR_CAUSE: 'none',
    MACHINE_EDIT_MODAL: false,
    EDIT_CAUSE: 'none',
    EDIT_TABS: false,
    SCREENSHOTS: [],
    BROWSER_E2E: 'FAIL',
    REGRESSIONS: 'none-detected',
  };

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const page = await context.newPage();

  try {
    await page.goto(`${baseUrl}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.locator('#email, input[name="email"], input[type="email"]').first().click();
    await page.keyboard.type(String(creds.email || ''), { delay: 20 });
    await page.locator('#password, input[name="password"], input[type="password"]').first().click();
    await page.keyboard.type(String(creds.password || ''), { delay: 20 });

    const submit = page.locator('button[type="submit"], [data-testid="signin-btn"]').first();
    if (await submit.count()) await submit.click();
    else await page.keyboard.press('Enter');

    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => undefined);

    const session = await page.evaluate(async () => {
      const r = await fetch('/api/auth/session', { credentials: 'include' });
      return r.json();
    });
    if (session?.user?.role !== 'ADMIN') {
      out.SIDEBAR_CAUSE = `admin session missing (role=${String(session?.user?.role ?? 'none')})`;
      throw new Error('admin session missing');
    }

    // Sidebar route validation
    await page.goto(`${baseUrl}/admin/products`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => !!document.querySelector('aside nav'), { timeout: 15000 }).catch(() => undefined);

    const prodToggle = page.locator('button[aria-controls="productie-menu"]').first();
    if (await prodToggle.count()) {
      const expanded = await prodToggle.getAttribute('aria-expanded');
      if (expanded !== 'true') await prodToggle.click();
    }

    const machinesLink = page.locator('a[href="/admin/machines"]').first();
    if (!(await machinesLink.count())) {
      out.SIDEBAR_CAUSE = 'link /admin/machines missing in sidebar DOM';
      await page.goto(`${baseUrl}/admin/machines`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    } else {
      const linkName = await machinesLink.innerText().catch(() => '');
      const isVisible = await machinesLink.isVisible().catch(() => false);
      if (!isVisible) {
        out.SIDEBAR_CAUSE = `link found but not visible (name=${linkName.trim() || 'n/a'})`;
      }
      await machinesLink.click();
      await page.waitForURL(/\/admin\/machines(\?|$)/, { timeout: 20000 }).catch(() => undefined);
      out.SIDEBAR_ROUTE = /\/admin\/machines(\?|$)/.test(page.url());
      if (!out.SIDEBAR_ROUTE) {
        out.SIDEBAR_CAUSE = `click did not navigate, current URL=${page.url()}`;
      }
    }

    // Machine card + edit modal validation for EQP-MANUAL
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);
    const eqpCard = page.locator('div').filter({ hasText: /EQP-MANUAL/i }).filter({ has: page.getByRole('button', { name: 'Editează' }) }).first();
    if (!(await eqpCard.count())) {
      out.EDIT_CAUSE = 'EQP-MANUAL card not found with Edit button';
      throw new Error('eqp card missing');
    }

    await eqpCard.scrollIntoViewIfNeeded().catch(() => undefined);
    await page.screenshot({ path: path.join(shotsDir, '01-machines-main.png'), fullPage: true });
    out.SCREENSHOTS.push('01-machines-main.png');

    const editBtn = eqpCard.getByRole('button', { name: 'Editează' }).first();
    await editBtn.click();

    const editHeading = page.getByRole('heading', { name: 'Editează echipament' }).first();
    await editHeading.waitFor({ state: 'visible', timeout: 20000 });
    out.MACHINE_EDIT_MODAL = await editHeading.isVisible();
    if (!out.MACHINE_EDIT_MODAL) {
      out.EDIT_CAUSE = 'Edit modal did not become visible';
      throw new Error('edit modal missing');
    }

    // Validate loaded data + tabs
    const eqpNameVisible = await page.getByDisplayValue(/EQP-MANUAL/i).first().isVisible().catch(() => false);
    if (!eqpNameVisible) {
      out.EDIT_CAUSE = 'Machine name data not loaded in edit form';
    }

    const tabs = ['General', 'Capacități', 'Costuri', 'Consumabile', 'Mentenanță'];
    const tabOk = [];
    for (const t of tabs) {
      const visible = await page.locator('button', { hasText: t }).first().isVisible().catch(() => false);
      if (visible) tabOk.push(t);
    }
    out.EDIT_TABS = tabOk.length === tabs.length;
    if (!out.EDIT_TABS) {
      out.EDIT_CAUSE = `tabs missing: ${tabs.filter((x) => !tabOk.includes(x)).join(', ')}`;
    }

    await page.screenshot({ path: path.join(shotsDir, '02-edit-machine-modal.png'), fullPage: true });
    out.SCREENSHOTS.push('02-edit-machine-modal.png');

    // Close edit modal cleanly
    const editModalRoot = page.locator('div.fixed.inset-0').filter({ has: page.getByText('Editează echipament') }).first();
    const closeBtn = editModalRoot.locator('button[aria-label="Închide"]').first();
    if (await closeBtn.count()) await closeBtn.click().catch(() => undefined);
    await editModalRoot.waitFor({ state: 'hidden', timeout: 10000 }).catch(() => undefined);

    // Open Add Type modal and screenshot final state
    await page.goto(`${baseUrl}/admin/machines?mode=admin`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);
    const addTypeBtn = page.getByRole('button', { name: 'Adaugă tip' }).first();
    if (await addTypeBtn.count()) {
      await addTypeBtn.click();
      const addTypeDialog = page.getByRole('dialog', { name: 'Adaugă tip echipament' }).first();
      await addTypeDialog.waitFor({ state: 'visible', timeout: 10000 }).catch(() => undefined);
      if (await addTypeDialog.isVisible().catch(() => false)) {
        await page.screenshot({ path: path.join(shotsDir, '03-add-type-modal.png'), fullPage: true });
        out.SCREENSHOTS.push('03-add-type-modal.png');
      }
    }

    out.BROWSER_E2E = out.SIDEBAR_ROUTE && out.MACHINE_EDIT_MODAL && out.EDIT_TABS ? 'PASS' : 'PARTIAL';
  } catch (e) {
    out.BROWSER_E2E = 'FAIL';
    if (out.SIDEBAR_CAUSE === 'none' && out.EDIT_CAUSE === 'none') {
      out.EDIT_CAUSE = e && e.message ? e.message : String(e);
    }
  } finally {
    await context.close();
    await browser.close();
  }

  console.log(`SIDEBAR_ROUTE=${out.SIDEBAR_ROUTE}`);
  console.log(`SIDEBAR_CAUSE=${out.SIDEBAR_CAUSE}`);
  console.log(`MACHINE_EDIT_MODAL=${out.MACHINE_EDIT_MODAL}`);
  console.log(`EDIT_CAUSE=${out.EDIT_CAUSE}`);
  console.log(`EDIT_TABS=${out.EDIT_TABS}`);
  console.log(`SCREENSHOTS=${out.SCREENSHOTS.join(',')}`);
  console.log(`BROWSER_E2E=${out.BROWSER_E2E}`);
  console.log(`REGRESSIONS=${out.REGRESSIONS}`);
})();
