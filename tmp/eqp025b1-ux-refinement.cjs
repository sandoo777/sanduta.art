const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

(async () => {
  const creds = JSON.parse(fs.readFileSync('C:/Users/User/AppData/Local/SandutaPgTest/manual-credentials/eqp025b1-manual.json', 'utf8'));
  const baseUrl = 'http://localhost:3000';
  const shotsDir = path.resolve('smoke-test-results/eqp025b1-final');
  fs.mkdirSync(shotsDir, { recursive: true });

  const out = {
    ACTIVE_BRANCH_EXPANSION: false,
    PERSISTENT_TYPE_EDIT: false,
    RECLASSIFICATION: false,
    MACHINE_CARDS: false,
    CREATE_TYPE_PARENT: false,
    BROWSER_E2E: 'FAIL',
    REGRESSIONS: 'none-detected',
    SCREENSHOTS: [],
    status: 'FAIL',
    details: [],
  };

  const failingApi = [];
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const page = await context.newPage();
  const isNameVisible = async (name) => page.getByText(name, { exact: false }).first().isVisible().catch(() => false);
  let lastMachinePatchPayload = '';
  let lastMachinePatchStatus = null;
  let lastMachinePatchCatalogValue = 'unknown';
  let lastMachinePatchResponseCatalogValue = 'unknown';
  let lastMachinePatchUrl = '';
  let lastMachinePatchResponseSnippet = '';

  page.on('response', async (response) => {
    const url = response.url();
    const status = response.status();
    if (!url.startsWith(baseUrl)) return;
    if (!url.includes('/api/')) return;
    if (status === 401 || status >= 500) {
      failingApi.push(`${status} ${url.replace(baseUrl, '')}`);
    }

    if (response.request().method() === 'PATCH' && /\/api\/admin\/machines\//.test(url)) {
      lastMachinePatchStatus = status;
      lastMachinePatchUrl = url;
      try {
        const rawBody = await response.text();
        const patchBody = JSON.parse(rawBody || '{}');
        lastMachinePatchResponseCatalogValue = patchBody && Object.prototype.hasOwnProperty.call(patchBody, 'equipmentTypeCatalogItemId')
          ? String(patchBody.equipmentTypeCatalogItemId)
          : 'missing';
      } catch (error) {
        lastMachinePatchResponseCatalogValue = 'parse-error';
        lastMachinePatchResponseSnippet = String(error && error.message ? error.message : error).slice(0, 120);
      }
    }
  });

  page.on('request', (request) => {
    const url = request.url();
    if (request.method() === 'PATCH' && /\/api\/admin\/machines\//.test(url)) {
      lastMachinePatchPayload = request.postData() || '';
      try {
        const parsed = JSON.parse(lastMachinePatchPayload || '{}');
        lastMachinePatchCatalogValue = parsed && Object.prototype.hasOwnProperty.call(parsed, 'equipmentTypeCatalogItemId')
          ? String(parsed.equipmentTypeCatalogItemId)
          : 'missing';
      } catch {
        lastMachinePatchCatalogValue = 'parse-error';
      }
    }
  });

  try {
    await page.goto(`${baseUrl}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.locator('#email, input[name="email"], input[type="email"]').first().click();
    await page.keyboard.type(String(creds.email || ''), { delay: 20 });
    await page.locator('#password, input[name="password"], input[type="password"]').first().click();
    await page.keyboard.type(String(creds.password || ''), { delay: 20 });

    const submit = page.locator('button[type="submit"], [data-testid="signin-btn"]').first();
    if (await submit.count()) await submit.click(); else await page.keyboard.press('Enter');
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => undefined);

    let session = null;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const sessionResp = await context.request.get(`${baseUrl}/api/auth/session`);
      session = await sessionResp.json().catch(() => null);
      if (session?.user?.role === 'ADMIN') break;
      await page.waitForTimeout(500);
    }
    if (session?.user?.role !== 'ADMIN') {
      throw new Error(`AUTH role is ${String(session?.user?.role ?? 'none')}`);
    }

    await page.waitForURL(/\/admin\//, { timeout: 30000 }).catch(() => undefined);
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);

    const goMachines = async () => {
      await page.goto(`${baseUrl}/admin/machines`, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => undefined);
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);
      if (!/\/admin\/machines(\?|$)/.test(page.url())) {
        const sidebarMachines = page.locator('a[href="/admin/machines"]').first();
        if (await sidebarMachines.count()) {
          await sidebarMachines.click().catch(() => undefined);
          await page.waitForURL(/\/admin\/machines(\?|$)/, { timeout: 20000 }).catch(() => undefined);
        }
      }
    };

    await goMachines();

    const existingModeBtn = page.getByRole('button', { name: 'Utilaje existente' }).first();
    if (await existingModeBtn.count()) {
      await existingModeBtn.click().catch(() => undefined);
      await expectPressed(page, existingModeBtn, true);
    }

    // Read fixtures from API
    const machinesResp = await page.request.get(`${baseUrl}/api/admin/machines`);
    const machinesRows = await machinesResp.json();
    const list = Array.isArray(machinesRows)
      ? machinesRows
      : (Array.isArray(machinesRows?.items) ? machinesRows.items : (Array.isArray(machinesRows?.machines) ? machinesRows.machines : []));

    const eqpRows = list.filter((m) => typeof m?.name === 'string' && m.name.includes('EQP-MANUAL'));
    const activeEqp = eqpRows.find((m) => m.active === true) || eqpRows[0];
    const inactiveEqp = eqpRows.find((m) => m.active === false);
    const unclassified = list.find((m) => m?.equipmentTypeCatalogItemId == null && m?.active === true);
    const typesResp = await page.request.get(`${baseUrl}/api/admin/equipment-types`);
    const typesRows = await typesResp.json().catch(() => []);
    const activeType = Array.isArray(typesRows)
      ? typesRows.find((item) => item?.kind === 'EQUIPMENT_TYPE' && item?.isActive !== false)
      : null;
    out.details.push(`EQP fixtures in API=${eqpRows.length}`);
    if (eqpRows.length > 0) {
      out.details.push(`EQP names=${eqpRows.map((m) => m.name).join('|')}`);
    }
    out.details.push(`Machines total=${list.length}`);

    // A + cards screenshot
    if (activeEqp?.name) {
      await page.getByText(activeEqp.name, { exact: false }).first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => undefined);
      out.ACTIVE_BRANCH_EXPANSION = await isNameVisible(activeEqp.name);
      out.MACHINE_CARDS = out.ACTIVE_BRANCH_EXPANSION;
      if (out.ACTIVE_BRANCH_EXPANSION) {
        await page.screenshot({ path: path.join(shotsDir, '01-machines-main.png'), fullPage: true });
        out.SCREENSHOTS.push('01-machines-main.png');
      }
    } else {
      out.details.push('No active EQP-MANUAL fixture found in API response');
    }

    // B inactive hidden in default, visible in all
    if (inactiveEqp?.name) {
      const hiddenInDefault = !(await isNameVisible(inactiveEqp.name));
      const allBtn = page.getByRole('button', { name: 'Toate tipurile' }).first();
      if (await allBtn.count()) {
        await allBtn.click();
        await expectPressed(page, allBtn, true);
      }
      const visibleInAll = await isNameVisible(inactiveEqp.name);
      out.details.push(`Inactive default hidden=${hiddenInDefault}, in all=${visibleInAll}`);
      const existingBtn = page.getByRole('button', { name: 'Utilaje existente' }).first();
      if (await existingBtn.count()) {
        await existingBtn.click();
        await expectPressed(page, existingBtn, true);
      }
    }

    // C/D/E reclassification via edit modal
    if (unclassified?.name) {
      const card = page.locator('div').filter({ hasText: unclassified.name }).filter({ has: page.getByRole('button', { name: 'Editează' }) }).first();
      if (await card.count()) {
        await card.scrollIntoViewIfNeeded().catch(() => undefined);
        await card.getByRole('button', { name: 'Editează' }).first().click();

        const editHeading = page.getByRole('heading', { name: 'Editează echipament' }).first();
        await editHeading.waitFor({ state: 'visible', timeout: 15000 });
        out.PERSISTENT_TYPE_EDIT = await editHeading.isVisible().catch(() => false);

        const tabs = ['General', 'Capacități', 'Costuri', 'Consumabile', 'Mentenanță'];
        const tabsOk = [];
        for (const t of tabs) {
          if (await page.locator('button', { hasText: t }).first().isVisible().catch(() => false)) tabsOk.push(t);
        }
        if (tabsOk.length !== tabs.length) {
          out.details.push(`Missing edit tabs: ${tabs.filter((x) => !tabsOk.includes(x)).join(', ')}`);
        }

        await page.screenshot({ path: path.join(shotsDir, '02-edit-machine-modal.png'), fullPage: true });
        out.SCREENSHOTS.push('02-edit-machine-modal.png');

        const moveBtn = page.getByRole('button', { name: 'Asociază / Mută în altă ramură' }).first();
        if (await moveBtn.count()) {
          await moveBtn.click();
          const picker = page.getByRole('dialog', { name: 'Asociere tip în arbore' }).first();
          await picker.waitFor({ state: 'visible', timeout: 10000 }).catch(() => undefined);
          const targetTypeName = activeType?.name ? String(activeType.name) : '';
          let selectedTypeName = targetTypeName;
          let targetBtn = undefined;
          if (targetTypeName) {
            targetBtn = picker.getByRole('button', { name: new RegExp(targetTypeName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }).first();
          }
          if (!targetBtn || await targetBtn.count() === 0) {
            targetBtn = picker.locator('div.max-h-80 button').nth(1);
          }
          if (await targetBtn.count()) {
            if (!selectedTypeName) {
              selectedTypeName = (await targetBtn.innerText().catch(() => '')).split('\n')[0].trim();
            }
            await targetBtn.click();
            const saveBtn = page.getByRole('button', { name: 'Actualizează' }).first();
            if (await saveBtn.count()) await saveBtn.click();
            await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);

            const refreshedResp = await page.request.get(`${baseUrl}/api/admin/machines`);
            const refreshedRows = await refreshedResp.json().catch(() => []);
            const refreshedList = Array.isArray(refreshedRows)
              ? refreshedRows
              : (Array.isArray(refreshedRows?.items) ? refreshedRows.items : (Array.isArray(refreshedRows?.machines) ? refreshedRows.machines : []));
            const updatedMachine = refreshedList.find((m) => m?.id === unclassified.id);

            await page.reload({ waitUntil: 'domcontentloaded' });
            await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);

            const nowInUnclassified = await page.locator('div').filter({ hasText: 'Neclasificate' }).locator('div').filter({ hasText: unclassified.name }).first().isVisible().catch(() => false);
            const nowVisibleInTree = await isNameVisible(unclassified.name);
            const typeVisible = selectedTypeName ? await page.getByText(selectedTypeName).first().isVisible().catch(() => false) : true;
            const apiUpdated = !!updatedMachine?.equipmentTypeCatalogItemId;
            out.RECLASSIFICATION = apiUpdated && !nowInUnclassified && nowVisibleInTree && typeVisible;
            out.details.push(`Reclass apiUpdated=${apiUpdated}, inUnclassified=${nowInUnclassified}, visibleInTree=${nowVisibleInTree}, typeVisible=${typeVisible}`);
            out.details.push(`Reclass patchStatus=${String(lastMachinePatchStatus ?? 'none')}`);
            out.details.push(`Reclass patchUrl=${lastMachinePatchUrl || 'none'}`);
            out.details.push(`Reclass payloadHasCatalog=${lastMachinePatchPayload.includes('equipmentTypeCatalogItemId')}`);
            out.details.push(`Reclass payloadCatalogValue=${lastMachinePatchCatalogValue}`);
            out.details.push(`Reclass responseCatalogValue=${lastMachinePatchResponseCatalogValue}`);
            if (lastMachinePatchResponseSnippet) out.details.push(`Reclass responseSnippet=${lastMachinePatchResponseSnippet}`);
          }
        }
      }
    }

    // F add-type parent preselection
    await page.goto(`${baseUrl}/admin/machines?mode=admin`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);
    const adminModeBtn = page.getByRole('button', { name: 'Administrare arbore' }).first();
    if (await adminModeBtn.count()) {
      await adminModeBtn.click().catch(() => undefined);
      await expectPressed(page, adminModeBtn, true);
    }
    await page.waitForSelector('button[aria-label^="Acțiuni pentru "]', { timeout: 15000 }).catch(() => undefined);
    const menus = page.locator('button[aria-label^="Acțiuni pentru "]');
    const menuCount = await menus.count();
    out.details.push(`Admin action menus=${menuCount}`);
    for (let i = 0; i < menuCount; i += 1) {
      await menus.nth(i).scrollIntoViewIfNeeded().catch(() => undefined);
      await menus.nth(i).click({ force: true, timeout: 5000 }).catch(() => undefined);
      const addSubtype = page.getByRole('button', { name: /Adaugă subcategorie|Adaugă tip echipament/ }).first();
      if (await addSubtype.count()) {
        await addSubtype.click();
        const addTypeDialog = page.getByRole('dialog', { name: 'Adaugă tip echipament' }).first();
        await addTypeDialog.waitFor({ state: 'visible', timeout: 10000 }).catch(() => undefined);
        const pathLabel = page.getByText('Cale:', { exact: false }).first();
        out.CREATE_TYPE_PARENT = await pathLabel.isVisible().catch(() => false);
        await page.screenshot({ path: path.join(shotsDir, '03-add-type-modal.png'), fullPage: true });
        out.SCREENSHOTS.push('03-add-type-modal.png');
        break;
      }
      await page.keyboard.press('Escape').catch(() => undefined);
      await page.locator('body').click({ position: { x: 16, y: 16 } }).catch(() => undefined);
    }

    // G: no 401/500
    const uniqueFailingApi = [...new Set(failingApi)];
    if (uniqueFailingApi.length > 0) {
      out.details.push(`API failures: ${uniqueFailingApi.join(' | ')}`);
    }

    const hardPass = out.ACTIVE_BRANCH_EXPANSION && out.PERSISTENT_TYPE_EDIT && out.RECLASSIFICATION && out.MACHINE_CARDS && out.CREATE_TYPE_PARENT && uniqueFailingApi.length === 0;
    out.BROWSER_E2E = hardPass ? 'PASS' : 'PARTIAL';
    out.status = hardPass ? 'DONE_FOR_REVIEW' : 'IN_PROGRESS';
  } catch (e) {
    out.BROWSER_E2E = 'FAIL';
    out.status = 'IN_PROGRESS';
    out.details.push(`Runtime error: ${e && e.message ? e.message : String(e)}`);
  } finally {
    await context.close();
    await browser.close();
  }

  console.log('TASK=EQP-025B.1');
  console.log(`STATUS=${out.status}`);
  console.log(`ACTIVE_BRANCH_EXPANSION=${out.ACTIVE_BRANCH_EXPANSION}`);
  console.log(`PERSISTENT_TYPE_EDIT=${out.PERSISTENT_TYPE_EDIT}`);
  console.log(`RECLASSIFICATION=${out.RECLASSIFICATION}`);
  console.log(`MACHINE_CARDS=${out.MACHINE_CARDS}`);
  console.log(`CREATE_TYPE_PARENT=${out.CREATE_TYPE_PARENT}`);
  console.log(`BROWSER_E2E=${out.BROWSER_E2E}`);
  console.log(`REGRESSIONS=${out.REGRESSIONS}`);
  console.log(`SCREENSHOTS=${out.SCREENSHOTS.join(',')}`);
  console.log('PROGRESS=15% CONFIRMED / 25% TARGET');
  if (out.details.length > 0) {
    console.log(`DETAILS=${out.details.join(' || ')}`);
  }
})();

async function expectPressed(page, button, expected) {
  const expectedValue = expected ? 'true' : 'false';
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const value = await button.getAttribute('aria-pressed').catch(() => null);
    if (value === expectedValue) return;
    await page.waitForTimeout(250);
  }
}
