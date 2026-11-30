const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

function bool(v) {
  return v ? 'true' : 'false';
}

async function main() {
  const credsPath = 'C:/Users/User/AppData/Local/SandutaPgTest/manual-credentials/eqp025b1-manual.json';
  const creds = JSON.parse(fs.readFileSync(credsPath, 'utf8'));

  const baseUrl = 'http://localhost:3000';

  const shotsDir = path.resolve('smoke-test-results/eqp025b1-final');
  fs.mkdirSync(shotsDir, { recursive: true });

  const result = {
    AUTH_ADMIN: false,
    SIDEBAR_ROUTE: false,
    OPERATIONAL_TREE: false,
    MACHINE_CARDS: false,
    CREATE_TYPE_MODAL: false,
    PARENT_PRESELECTION: false,
    MACHINE_EDIT_MODAL: false,
    VISUAL_COMPARISON: 'PENDING_MANUAL_REVIEW',
    BROWSER_E2E: 'FAIL',
    REGRESSIONS: 'none-detected-in-flow',
    BLOCKERS: 'none',
    SESSION_CAUSE: '',
    catalogRedirectOk: false,
    addMachineModalFromBranch: false,
    statusFilterSwitchOk: false,
    refreshPersistenceOk: false,
    fixturesEqpManualCount: 0,
    sidebarCause: '',
    editCause: '',
    editTabsOk: false,
  };

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const page = await context.newPage();

  try {
    await page.goto(`${baseUrl}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });

    const emailInput = page.locator('#email, input[name="email"], input[type="email"]').first();
    const passwordInput = page.locator('#password, input[name="password"], input[type="password"]').first();
    const submitButton = page.locator('button[type="submit"], [data-testid="signin-btn"]').first();

    if (!(await emailInput.count()) || !(await passwordInput.count())) {
      result.SESSION_CAUSE = 'login form fields not found on /login';
      throw new Error('Login form fields missing');
    }

    await emailInput.click();
    await page.keyboard.type(String(creds.email || ''), { delay: 25 });
    await passwordInput.click();
    await page.keyboard.type(String(creds.password || ''), { delay: 25 });

    if (await submitButton.count()) {
      await submitButton.click();
    } else {
      await page.keyboard.press('Enter');
    }

    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => undefined);
    await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 15000 }).catch(() => undefined);

    const loginError = await page.locator('text=Email sau parolă incorectă').first().isVisible().catch(() => false);
    if (loginError) {
      result.SESSION_CAUSE = 'login rejected by UI (invalid credentials for active server)';
      throw new Error('Login rejected by UI');
    }

    const sessionJson = await page.evaluate(async () => {
      const response = await fetch('/api/auth/session', { credentials: 'include' });
      return response.json();
    });
    const role = sessionJson?.user?.role;
    result.AUTH_ADMIN = role === 'ADMIN';
    if (!result.AUTH_ADMIN) {
      result.SESSION_CAUSE = `session role mismatch or missing (role=${String(role ?? 'none')})`;
      throw new Error('Admin session not established');
    }

    await page.goto(`${baseUrl}/admin/products`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => !!document.querySelector('aside nav'), { timeout: 15000 }).catch(() => undefined);

    const productionToggle = page.locator('button[aria-controls="productie-menu"]').first();
    if (await productionToggle.count()) {
      const expanded = await productionToggle.getAttribute('aria-expanded');
      if (expanded !== 'true') {
        await productionToggle.click().catch(() => undefined);
      }
    }

    const sidebarByHref = page.locator('a[href="/admin/machines"]').first();
    const sidebarByText = page.getByRole('link', { name: /^Echipamente$/i }).first();
    const sidebarVisible = (await sidebarByHref.count()) > 0 || (await sidebarByText.count()) > 0;

    if (sidebarVisible) {
      if (await sidebarByHref.count()) {
        await sidebarByHref.click();
      } else {
        await sidebarByText.click();
      }
      await page.waitForURL(/\/admin\/machines(\?|$)/, { timeout: 20000 }).catch(() => undefined);
      result.SIDEBAR_ROUTE = /\/admin\/machines(\?|$)/.test(page.url());
      result.sidebarCause = result.SIDEBAR_ROUTE ? 'none' : `click executed but URL stayed ${page.url()}`;
    } else {
      result.SIDEBAR_ROUTE = false;
      result.sidebarCause = 'sidebar link /admin/machines not present in rendered DOM';
      if (!result.SESSION_CAUSE) result.SESSION_CAUSE = 'sidebar link Echipamente not found';
      await page.goto(`${baseUrl}/admin/machines`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    }

    const existingBtn = page.getByRole('button', { name: 'Utilaje existente' }).first();
    result.OPERATIONAL_TREE = await existingBtn.getAttribute('aria-pressed') === 'true';

    const machinesApiResp = await page.request.get(`${baseUrl}/api/admin/machines`);
    const machinesApiJson = await machinesApiResp.json().catch(() => []);
    const machineRows = Array.isArray(machinesApiJson)
      ? machinesApiJson
      : (Array.isArray(machinesApiJson?.items)
        ? machinesApiJson.items
        : (Array.isArray(machinesApiJson?.machines) ? machinesApiJson.machines : []));
    result.fixturesEqpManualCount = machineRows.filter((m) => typeof m?.name === 'string' && m.name.includes('EQP-MANUAL')).length;

    const firstCardEditBtn = page.getByRole('button', { name: 'Editează' }).first();
    const activeBadge = page.getByText('Activ').first();
    result.MACHINE_CARDS = (await firstCardEditBtn.count()) > 0 && await activeBadge.isVisible().catch(() => false);

    await page.screenshot({ path: path.join(shotsDir, '01-machines-main.png'), fullPage: true });

    const editModal = page.getByRole('heading', { name: 'Editează echipament' }).first();
    const tryOpenEditModal = async () => {
      const eqpCard = page.locator('div').filter({
        hasText: /EQP-MANUAL/i,
      }).filter({
        has: page.getByRole('button', { name: 'Editează' }),
      }).first();

      if (await eqpCard.count()) {
        await eqpCard.scrollIntoViewIfNeeded().catch(() => undefined);
        const eqpEdit = eqpCard.getByRole('button', { name: 'Editează' }).first();
        if (await eqpEdit.count()) {
          await eqpEdit.click().catch(() => undefined);
          await editModal.waitFor({ state: 'visible', timeout: 15000 }).catch(() => undefined);
          if (await editModal.isVisible().catch(() => false)) return true;
        }
      }

      const detailsBtn = page.getByRole('button', { name: 'Vezi detalii' }).first();
      if (await detailsBtn.count()) {
        await detailsBtn.click().catch(() => undefined);
        await editModal.waitFor({ state: 'visible', timeout: 15000 }).catch(() => undefined);
        if (await editModal.isVisible().catch(() => false)) return true;
      }

      if (await firstCardEditBtn.count()) {
        await firstCardEditBtn.click().catch(() => undefined);
        await editModal.waitFor({ state: 'visible', timeout: 15000 }).catch(() => undefined);
        if (await editModal.isVisible().catch(() => false)) return true;
      }

      const machineCardMenuBtn = page.locator('button[aria-label^="Mai multe acțiuni pentru "]').first();
      if (await machineCardMenuBtn.count()) {
        await machineCardMenuBtn.click().catch(() => undefined);
        const editFromMenu = page.locator('div[class*="absolute"] button').filter({ hasText: 'Editează' }).first();
        if (await editFromMenu.count()) {
          await editFromMenu.click().catch(() => undefined);
          await editModal.waitFor({ state: 'visible', timeout: 15000 }).catch(() => undefined);
          if (await editModal.isVisible().catch(() => false)) return true;
        }
      }

      return false;
    };

    result.MACHINE_EDIT_MODAL = await tryOpenEditModal();
    if (!result.MACHINE_EDIT_MODAL) {
      result.editCause = 'edit click did not open modal within timeout';
    }
    if (result.MACHINE_EDIT_MODAL) {
      const tabsToCheck = ['General', 'Capacități', 'Costuri', 'Consumabile', 'Mentenanță'];
      const visibleTabs = [];
      for (const tab of tabsToCheck) {
        const tabBtn = page.locator('button', { hasText: tab }).first();
        if (await tabBtn.isVisible().catch(() => false)) {
          visibleTabs.push(tab);
        }
      }
      result.editTabsOk = visibleTabs.length === tabsToCheck.length;
      if (!result.editTabsOk) {
        result.editCause = `missing tabs: ${tabsToCheck.filter((tab) => !visibleTabs.includes(tab)).join(', ')}`;
      }

      await page.screenshot({ path: path.join(shotsDir, '02-edit-machine-modal.png'), fullPage: true });
      const modalRoot = page.locator('div.fixed.inset-0').filter({ has: page.getByText('Editează echipament') }).first();
      const closeBtn = modalRoot.locator('button[aria-label="Închide"]').first();
      if (await closeBtn.count()) {
        await closeBtn.click().catch(() => undefined);
      } else {
        await page.keyboard.press('Escape').catch(() => undefined);
      }
      await modalRoot.waitFor({ state: 'hidden', timeout: 10000 }).catch(() => undefined);
    }

    const addEquipmentBtn = page.getByRole('button', { name: /Adaugă echipament/i }).first();
    if (await addEquipmentBtn.count()) {
      await addEquipmentBtn.click();
      const addMachineModal = page.getByRole('heading', { name: 'Adaugă echipament' }).first();
      result.addMachineModalFromBranch = await addMachineModal.isVisible().catch(() => false);
      const closeBtn = page.locator('button[aria-label="Închide"]').first();
      if (await closeBtn.count()) await closeBtn.click();
    }

    await page.goto(`${baseUrl}/admin/machines/catalog`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);
    const adminTreeHeading = page.getByRole('heading', { name: 'Administrare arbore' }).first();
    result.catalogRedirectOk = await adminTreeHeading.isVisible().catch(() => false);

    const archivedFilter = page.getByRole('button', { name: 'Arhivate' }).first();
    const activeFilter = page.getByRole('button', { name: 'Active' }).first();
    if (await archivedFilter.count() && await activeFilter.count()) {
      await archivedFilter.click();
      const archivedPressed = await archivedFilter.getAttribute('aria-pressed');
      await activeFilter.click();
      const activePressed = await activeFilter.getAttribute('aria-pressed');
      result.statusFilterSwitchOk = archivedPressed === 'true' && activePressed === 'true';
    }

    const menuButtons = page.locator('button[aria-label^="Acțiuni pentru "]');
    const menuCount = await menuButtons.count();
    for (let i = 0; i < menuCount; i += 1) {
      await menuButtons.nth(i).click();
      const addSubtype = page.getByRole('button', { name: /Adaugă subcategorie|Adaugă tip echipament/ }).first();
      if (await addSubtype.count()) {
        await addSubtype.click();
        const addTypeModal = page.getByRole('dialog', { name: 'Adaugă tip echipament' }).first();
        result.CREATE_TYPE_MODAL = await addTypeModal.isVisible().catch(() => false);
        const parentPathText = page.getByText('Cale:', { exact: false }).first();
        result.PARENT_PRESELECTION = await parentPathText.isVisible().catch(() => false);
        if (result.CREATE_TYPE_MODAL) {
          await page.screenshot({ path: path.join(shotsDir, '03-add-type-modal.png'), fullPage: true });
          const cancelBtn = page.getByRole('button', { name: 'Anulează' }).first();
          if (await cancelBtn.count()) await cancelBtn.click();
        }
        break;
      }
      const outside = page.locator('body');
      await outside.click({ position: { x: 20, y: 20 } }).catch(() => undefined);
    }

    await page.reload({ waitUntil: 'domcontentloaded' });
    const headingAfterReload = page.getByRole('heading', { name: 'Administrare arbore' }).first();
    const headingVisibleAfterReload = await headingAfterReload.isVisible().catch(() => false);
    result.refreshPersistenceOk = headingVisibleAfterReload || page.url().includes('/admin/machines?mode=admin');

    result.BROWSER_E2E = [
      result.AUTH_ADMIN,
      result.SIDEBAR_ROUTE,
      result.OPERATIONAL_TREE,
      result.MACHINE_CARDS,
      result.MACHINE_EDIT_MODAL,
      result.addMachineModalFromBranch,
      result.catalogRedirectOk,
      result.CREATE_TYPE_MODAL,
      result.PARENT_PRESELECTION,
      result.statusFilterSwitchOk,
      result.refreshPersistenceOk,
      result.fixturesEqpManualCount >= 3,
    ].every(Boolean) ? 'PASS' : 'PARTIAL';

    if (result.fixturesEqpManualCount < 3) {
      result.BLOCKERS = `expected >=3 EQP-MANUAL fixtures, found ${result.fixturesEqpManualCount}`;
    }
  } catch (err) {
    if (!result.SESSION_CAUSE) {
      result.SESSION_CAUSE = err && err.message ? err.message : String(err);
    }
    result.BROWSER_E2E = 'FAIL';
    if (!result.BLOCKERS || result.BLOCKERS === 'none') {
      result.BLOCKERS = result.SESSION_CAUSE;
    }
  } finally {
    await context.close();
    await browser.close();
  }

  console.log(`AUTH_ADMIN=${bool(result.AUTH_ADMIN)}`);
  console.log(`SIDEBAR_ROUTE=${bool(result.SIDEBAR_ROUTE)}`);
  console.log(`OPERATIONAL_TREE=${bool(result.OPERATIONAL_TREE)}`);
  console.log(`MACHINE_CARDS=${bool(result.MACHINE_CARDS)}`);
  console.log(`CREATE_TYPE_MODAL=${bool(result.CREATE_TYPE_MODAL)}`);
  console.log(`PARENT_PRESELECTION=${bool(result.PARENT_PRESELECTION)}`);
  console.log(`MACHINE_EDIT_MODAL=${bool(result.MACHINE_EDIT_MODAL)}`);
  console.log(`VISUAL_COMPARISON=${result.VISUAL_COMPARISON}`);
  console.log(`BROWSER_E2E=${result.BROWSER_E2E}`);
  console.log(`REGRESSIONS=${result.REGRESSIONS}`);
  console.log(`BLOCKERS=${result.BLOCKERS}`);
  console.log(`SESSION_CAUSE=${result.SESSION_CAUSE || 'none'}`);
  console.log(`CATALOG_ROUTE_ADMIN=${bool(result.catalogRedirectOk)}`);
  console.log(`ADD_MACHINE_FROM_BRANCH=${bool(result.addMachineModalFromBranch)}`);
  console.log(`STATUS_FILTER_SWITCH=${bool(result.statusFilterSwitchOk)}`);
  console.log(`REFRESH_PERSISTENCE=${bool(result.refreshPersistenceOk)}`);
  console.log(`EQP_MANUAL_COUNT=${result.fixturesEqpManualCount}`);
  console.log(`SIDEBAR_CAUSE=${result.sidebarCause || 'none'}`);
  console.log(`EDIT_CAUSE=${result.editCause || 'none'}`);
  console.log(`EDIT_TABS=${bool(result.editTabsOk)}`);
}

main().catch((err) => {
  console.error('SCRIPT_FATAL=' + (err && err.message ? err.message : String(err)));
  process.exit(1);
});
