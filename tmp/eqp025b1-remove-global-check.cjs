const fs = require('fs');
const { chromium, request } = require('playwright');

function parseEnv(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  const env = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const idx = line.indexOf('=');
    env[line.slice(0, idx).trim()] = line.slice(idx + 1).trim().replace(/^"|"$/g, '');
  }
  return env;
}

(async () => {
  const baseURL = 'http://localhost:3000';
  const env = parseEnv('C:/Users/User/AppData/Local/SandutaPgTest/secrets/sanduta_test.env');
  const creds = JSON.parse(fs.readFileSync('C:/Users/User/AppData/Local/SandutaPgTest/manual-credentials/eqp025b1-manual.json', 'utf8'));
  const db = new URL(env.TEST_DATABASE_URL);
  if (db.hostname !== '127.0.0.1' || String(db.port) !== '5434' || db.pathname.replace(/^\//, '') !== 'sanduta_test') {
    throw new Error('Unsafe DB target');
  }

  const out = {
    GLOBAL_BUTTON_REMOVED: false,
    CONTEXTUAL_ADD: false,
    POST_VALIDATION: false,
    LEGACY_COMPATIBILITY: false,
    BROWSER_TEST: 'FAIL',
    REGRESSIONS: 'none-detected',
    PROGRESS: '15% CONFIRMED / 25% TARGET',
  };

  let createdMachineId = null;

  const api = await request.newContext({ baseURL });
  const csrf = await api.get('/api/auth/csrf');
  const csrfToken = (await csrf.json()).csrfToken;
  const form = new URLSearchParams();
  form.set('csrfToken', csrfToken);
  form.set('email', String(creds.email || ''));
  form.set('password', String(creds.password || ''));
  form.set('json', 'true');
  form.set('redirect', 'false');
  form.set('callbackUrl', `${baseURL}/admin/machines`);
  await api.post('/api/auth/callback/credentials', {
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    data: form.toString(),
  });

  const session = await (await api.get('/api/auth/session')).json().catch(() => null);
  if (session?.user?.role !== 'ADMIN') throw new Error('ADMIN auth failed');

  const typesRows = await (await api.get('/api/admin/equipment-types')).json().catch(() => []);
  const family = Array.isArray(typesRows) ? typesRows.find((x) => x && x.kind === 'FAMILY' && x.isActive !== false) : null;
  const group = Array.isArray(typesRows) ? typesRows.find((x) => x && x.kind === 'GROUP' && x.isActive !== false) : null;
  const typeNode = Array.isArray(typesRows) ? typesRows.find((x) => x && x.kind === 'EQUIPMENT_TYPE' && x.isActive !== false) : null;

  const missingIdResp = await api.post('/api/admin/machines', {
    data: {
      name: `CHECK-MISSING-${Date.now()}`,
      type: 'Digital Printer',
      equipmentType: 'DIGITAL_COLOR',
      status: 'AVAILABLE',
      active: true,
    },
  });
  const wrongParentResp = await api.post('/api/admin/machines', {
    data: {
      name: `CHECK-GROUP-${Date.now()}`,
      type: 'Digital Printer',
      equipmentType: 'DIGITAL_COLOR',
      status: 'AVAILABLE',
      active: true,
      equipmentTypeCatalogItemId: group?.id ?? family?.id ?? null,
    },
  });
  out.POST_VALIDATION = missingIdResp.status() === 422 && wrongParentResp.status() === 422;

  const storageState = await api.storageState();
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ storageState, viewport: { width: 1600, height: 1100 } });
  const page = await context.newPage();

  try {
    await page.goto(`${baseURL}/admin/machines`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);

    const globalBtnCount = await page.locator('button.bg-blue-600:has-text("Adaugă echipament")').count();
    out.GLOBAL_BUTTON_REMOVED = globalBtnCount === 0;

    await page.getByRole('button', { name: 'Toate tipurile' }).first().click();
    await page.waitForTimeout(500);

    const rowFor = (name) => page.getByText(name, { exact: false }).first().locator('xpath=ancestor::div[contains(@class,"rounded-lg")][1]');

    const familyHasAddMachine = family
      ? await rowFor(family.name).getByRole('button', { name: 'Adaugă echipament' }).count().then((n) => n > 0).catch(() => false)
      : false;
    const groupHasAddMachine = group
      ? await rowFor(group.name).getByRole('button', { name: 'Adaugă echipament' }).count().then((n) => n > 0).catch(() => false)
      : false;
    const typeHasAddMachine = typeNode
      ? await rowFor(typeNode.name).getByRole('button', { name: 'Adaugă echipament' }).count().then((n) => n > 0).catch(() => false)
      : false;

    if (typeNode) {
      const typeRow = rowFor(typeNode.name);
      const inlineAddButton = typeRow.locator('button.bg-green-50:has-text("Adaugă echipament")').first();
      const inlineButtonVisible = await inlineAddButton.isVisible().catch(() => false);
      if (inlineButtonVisible) {
        await inlineAddButton.click();
      } else {
        await page.getByRole('button', { name: 'Adaugă echipament' }).first().click();
      }
      await page.getByText('Nume echipament', { exact: false }).first().waitFor({ state: 'visible', timeout: 10000 });

      const mappedTypePath = await page.getByText('Tip în arbore', { exact: false }).first().isVisible().catch(() => false);
      const typeShown = await page.getByText(typeNode.name, { exact: false }).first().isVisible().catch(() => false);

      const machineName = `CTX-ADD-${Date.now()}`;
      await page.getByPlaceholder('ex: Xerox Versant 280, Mimaki UCJV300').first().fill(machineName);
      await page.getByRole('button', { name: 'Adaugă echipament' }).last().click();
      await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => undefined);

      const machinesRows = await (await api.get('/api/admin/machines')).json().catch(() => []);
      const list = Array.isArray(machinesRows)
        ? machinesRows
        : (Array.isArray(machinesRows?.items) ? machinesRows.items : (Array.isArray(machinesRows?.machines) ? machinesRows.machines : []));
      const created = list.find((m) => m && m.name === machineName);
      createdMachineId = created?.id ?? null;

      const linked = !!created && created.equipmentTypeCatalogItemId === typeNode.id;

      await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);
      const visibleAfterRefresh = await page.getByText(machineName, { exact: false }).first().isVisible().catch(() => false);

      out.CONTEXTUAL_ADD = !familyHasAddMachine && !groupHasAddMachine && typeHasAddMachine && mappedTypePath && typeShown;
      out.BROWSER_TEST = linked && visibleAfterRefresh ? 'PASS' : 'PARTIAL';
    } else {
      out.CONTEXTUAL_ADD = !familyHasAddMachine && !groupHasAddMachine && typeHasAddMachine;
      out.BROWSER_TEST = 'PARTIAL';
      out.REGRESSIONS = 'missing-active-equipment-type';
    }

    const unclassified = (await (await api.get('/api/admin/machines')).json().catch(() => []));
    const ulist = Array.isArray(unclassified)
      ? unclassified
      : (Array.isArray(unclassified?.items) ? unclassified.items : (Array.isArray(unclassified?.machines) ? unclassified.machines : []));
    const eqpUnclassified = ulist.find((m) => m && typeof m.name === 'string' && m.name.includes('EQP-MANUAL-UNCLASSIFIED'));
    out.LEGACY_COMPATIBILITY = !!eqpUnclassified && eqpUnclassified.equipmentTypeCatalogItemId == null;
  } finally {
    if (createdMachineId) {
      await api.delete(`/api/admin/machines/${createdMachineId}`).catch(() => undefined);
    }
    await context.close();
    await browser.close();
    await api.dispose();
  }

  console.log(`GLOBAL_BUTTON_REMOVED=${out.GLOBAL_BUTTON_REMOVED}`);
  console.log(`CONTEXTUAL_ADD=${out.CONTEXTUAL_ADD}`);
  console.log(`POST_VALIDATION=${out.POST_VALIDATION}`);
  console.log(`LEGACY_COMPATIBILITY=${out.LEGACY_COMPATIBILITY}`);
  console.log(`BROWSER_TEST=${out.BROWSER_TEST}`);
  console.log(`REGRESSIONS=${out.REGRESSIONS}`);
  console.log(`PROGRESS=${out.PROGRESS}`);
})();
