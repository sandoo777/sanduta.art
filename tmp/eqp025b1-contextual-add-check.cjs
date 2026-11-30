const fs = require('fs');
const { chromium } = require('playwright');

function parseEnvFile(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  const out = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const idx = line.indexOf('=');
    out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim().replace(/^"|"$/g, '');
  }
  return out;
}

(async () => {
  const env = parseEnvFile('C:/Users/User/AppData/Local/SandutaPgTest/secrets/sanduta_test.env');
  const dbUrl = env.TEST_DATABASE_URL;
  const creds = JSON.parse(fs.readFileSync('C:/Users/User/AppData/Local/SandutaPgTest/manual-credentials/eqp025b1-manual.json', 'utf8'));
  const baseUrl = 'http://localhost:3000';
  const now = Date.now();

  const out = {
    FAMILY_CONTEXT_ADD: false,
    GROUP_CONTEXT_ADD: false,
    TYPE_CONTEXT_ADD_MACHINE: false,
    AUTO_SELECTED_PARENT: false,
    ROOT_RESTRICTION: false,
    PERSISTENCE: false,
    BROWSER_E2E: 'FAIL',
    REGRESSIONS: 'none-detected',
    PROGRESS: '15% CONFIRMED / 25% TARGET',
  };

  const names = {
    family: `CTX-FAMILY-${now}`,
    group: `CTX-GROUP-${now}`,
    type: `CTX-TYPE-${now}`,
    machine: `CTX-MACHINE-${now}`,
  };
  const codes = {
    family: `eqp.family.ctx.${now}`,
    group: `eqp.group.ctx.${now}`,
    type: `eqp.type.ctx.${now}`,
  };

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1600, height: 1100 } });
  const page = await context.newPage();

  try {
    const db = new URL(dbUrl);
    if (db.hostname !== '127.0.0.1' || String(db.port) !== '5434' || db.pathname.replace(/^\//, '') !== 'sanduta_test') {
      throw new Error('Unsafe DB target for this check');
    }

    await page.goto(`${baseUrl}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.locator('#email, input[name="email"], input[type="email"]').first().click();
    await page.keyboard.type(String(creds.email || ''), { delay: 20 });
    await page.locator('#password, input[name="password"], input[type="password"]').first().click();
    await page.keyboard.type(String(creds.password || ''), { delay: 20 });
    const submit = page.locator('button[type="submit"], [data-testid="signin-btn"]').first();
    if (await submit.count()) await submit.click(); else await page.keyboard.press('Enter');
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => undefined);

    let session = null;
    for (let i = 0; i < 10; i += 1) {
      const resp = await context.request.get(`${baseUrl}/api/auth/session`);
      session = await resp.json().catch(() => null);
      if (session?.user?.role === 'ADMIN') break;
      await page.waitForTimeout(500);
    }
    if (session?.user?.role !== 'ADMIN') throw new Error('ADMIN session missing');

    await page.goto(`${baseUrl}/admin/machines?mode=admin`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);

    await page.getByRole('button', { name: '+ Adaugă familie' }).first().click();
    await page.getByLabel('Cod stabil').fill(codes.family);
    await page.getByLabel('Denumire').fill(names.family);
    await page.getByRole('button', { name: 'Salvează elementul' }).click();
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);

    const typesAfterFamily = await (await context.request.get(`${baseUrl}/api/admin/equipment-types`)).json();
    const family = Array.isArray(typesAfterFamily)
      ? typesAfterFamily.find((x) => x && x.code === codes.family)
      : null;
    out.FAMILY_CONTEXT_ADD = !!family && family.kind === 'FAMILY' && family.parentId === null;

    await page.getByText(names.family, { exact: false }).first().waitFor({ state: 'visible', timeout: 15000 });
    const familyRow = page.getByText(names.family, { exact: false }).first().locator('xpath=ancestor::div[contains(@class,"rounded-lg")][1]');
    await familyRow.getByRole('button', { name: 'Adaugă grup' }).click();

    const pathLabel1 = page.getByText('Cale:', { exact: false }).first();
    const rootBtnCountInGroupModal = await page.getByRole('button', { name: 'Alege Rădăcină' }).count();
    out.AUTO_SELECTED_PARENT = (await pathLabel1.isVisible().catch(() => false)) && rootBtnCountInGroupModal === 0;

    await page.getByLabel('Cod stabil').fill(codes.group);
    await page.getByLabel('Denumire').fill(names.group);
    await page.getByRole('button', { name: 'Salvează elementul' }).click();
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);

    const typesAfterGroup = await (await context.request.get(`${baseUrl}/api/admin/equipment-types`)).json();
    const group = Array.isArray(typesAfterGroup)
      ? typesAfterGroup.find((x) => x && x.code === codes.group)
      : null;
    out.GROUP_CONTEXT_ADD = !!group && !!family && group.kind === 'GROUP' && group.parentId === family.id;

    await page.getByText(names.group, { exact: false }).first().waitFor({ state: 'visible', timeout: 15000 });
    const groupRow = page.getByText(names.group, { exact: false }).first().locator('xpath=ancestor::div[contains(@class,"rounded-lg")][1]');
    await groupRow.getByRole('button', { name: 'Adaugă' }).click();
    await page.getByRole('button', { name: 'Tip echipament' }).click();

    const changeParent = page.getByRole('button', { name: 'Schimbă părintele' }).first();
    await changeParent.click();
    const rootBtnCountInTypeModal = await page.getByRole('button', { name: 'Alege Rădăcină' }).count();
    out.ROOT_RESTRICTION = rootBtnCountInTypeModal === 0;

    await page.getByLabel('Cod stabil').fill(codes.type);
    await page.getByLabel('Denumire').fill(names.type);
    await page.getByRole('button', { name: 'Salvează elementul' }).click();
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);

    const typesAfterType = await (await context.request.get(`${baseUrl}/api/admin/equipment-types`)).json();
    const typeNode = Array.isArray(typesAfterType)
      ? typesAfterType.find((x) => x && x.code === codes.type)
      : null;

    const parentCorrect = !!typeNode && !!group && typeNode.kind === 'EQUIPMENT_TYPE' && typeNode.parentId === group.id;

    await page.goto(`${baseUrl}/admin/machines`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);

    await page.getByRole('button', { name: 'Toate tipurile' }).first().click().catch(() => undefined);
    await page.getByText(names.type, { exact: false }).first().waitFor({ state: 'visible', timeout: 15000 });

    const typeTreeRow = page.getByText(names.type, { exact: false }).first().locator('xpath=ancestor::div[contains(@class,"rounded-lg")][1]');
    await typeTreeRow.getByRole('button', { name: 'Adaugă echipament' }).first().click();

    await page.getByLabel('Nume echipament').fill(names.machine);
    await page.getByRole('button', { name: 'Adaugă echipament' }).last().click();
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => undefined);

    const machinesResp = await context.request.get(`${baseUrl}/api/admin/machines`);
    const machinesRows = await machinesResp.json();
    const list = Array.isArray(machinesRows)
      ? machinesRows
      : (Array.isArray(machinesRows?.items) ? machinesRows.items : (Array.isArray(machinesRows?.machines) ? machinesRows.machines : []));
    const createdMachine = list.find((m) => m && m.name === names.machine);

    out.TYPE_CONTEXT_ADD_MACHINE = !!createdMachine && !!typeNode && createdMachine.equipmentTypeCatalogItemId === typeNode.id;

    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);

    const machineVisible = await page.getByText(names.machine, { exact: false }).first().isVisible().catch(() => false);
    const typeVisible = await page.getByText(names.type, { exact: false }).first().isVisible().catch(() => false);
    out.PERSISTENCE = parentCorrect && machineVisible && typeVisible;

    await page.goto(`${baseUrl}/admin/machines?mode=admin`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);
    await page.getByText(names.group, { exact: false }).first().waitFor({ state: 'visible', timeout: 15000 });
    const groupMenuRow = page.getByText(names.group, { exact: false }).first().locator('xpath=ancestor::div[contains(@class,"rounded-lg")][1]');
    await groupMenuRow.getByRole('button', { name: /Acțiuni pentru / }).first().click();
    const hasEdit = await page.getByRole('button', { name: 'Editează' }).first().isVisible().catch(() => false);
    const hasArchive = await page.getByRole('button', { name: 'Arhivează' }).first().isVisible().catch(() => false);
    out.REGRESSIONS = hasEdit && hasArchive ? 'none-detected' : 'possible';

    const pass = out.FAMILY_CONTEXT_ADD
      && out.GROUP_CONTEXT_ADD
      && out.TYPE_CONTEXT_ADD_MACHINE
      && out.AUTO_SELECTED_PARENT
      && out.ROOT_RESTRICTION
      && out.PERSISTENCE
      && out.REGRESSIONS === 'none-detected';

    out.BROWSER_E2E = pass ? 'PASS' : 'PARTIAL';
  } catch (error) {
    out.BROWSER_E2E = 'FAIL';
    out.REGRESSIONS = `error:${String(error && error.message ? error.message : error)}`;
  } finally {
    await context.close();
    await browser.close();
  }

  console.log(`FAMILY_CONTEXT_ADD=${out.FAMILY_CONTEXT_ADD}`);
  console.log(`GROUP_CONTEXT_ADD=${out.GROUP_CONTEXT_ADD}`);
  console.log(`TYPE_CONTEXT_ADD_MACHINE=${out.TYPE_CONTEXT_ADD_MACHINE}`);
  console.log(`AUTO_SELECTED_PARENT=${out.AUTO_SELECTED_PARENT}`);
  console.log(`ROOT_RESTRICTION=${out.ROOT_RESTRICTION}`);
  console.log(`PERSISTENCE=${out.PERSISTENCE}`);
  console.log(`BROWSER_E2E=${out.BROWSER_E2E}`);
  console.log(`REGRESSIONS=${out.REGRESSIONS}`);
  console.log(`PROGRESS=${out.PROGRESS}`);
})();
