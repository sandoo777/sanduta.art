const fs = require('fs');
const { chromium } = require('playwright');
const { Client } = require('pg');

function parseEnvFile(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  const env = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const idx = line.indexOf('=');
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim().replace(/^"|"$/g, '');
    env[key] = value;
  }
  return env;
}

function safeJsonParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

(async () => {
  const envPath = 'C:/Users/User/AppData/Local/SandutaPgTest/secrets/sanduta_test.env';
  const credsPath = 'C:/Users/User/AppData/Local/SandutaPgTest/manual-credentials/eqp025b1-manual.json';
  const envPairs = parseEnvFile(envPath);
  const creds = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
  const dbUrl = envPairs.TEST_DATABASE_URL;
  const u = new URL(dbUrl);

  const out = {
    DB_BEFORE: '',
    PATCH_PAYLOAD_CATALOG_ID: '',
    PATCH_STATUS: '',
    PATCH_RESPONSE_CATALOG_ID: '',
    DB_AFTER: '',
    GET_AFTER: '',
    UI_AFTER_REFRESH: '',
    ROOT_CAUSE: '',
    FIX_APPLIED: 'NO',
    FIX_VERIFIED: 'NO',
    ORIGINAL_RESTORED: 'NO',
    RECLASSIFICATION: 'FAIL',
    PROGRESS: '15% CONFIRMED / 25% TARGET',
  };

  if (u.hostname !== '127.0.0.1' || String(u.port) !== '5434' || u.pathname.replace(/^\//, '') !== 'sanduta_test') {
    throw new Error('DB guard failed: unsafe target');
  }

  const db = new Client({ connectionString: dbUrl });
  await db.connect();

  let machine = null;
  let originalCatalogId = null;

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const page = await context.newPage();

  try {
    const ident = await db.query('select current_database() as db, inet_server_addr()::text as host, inet_server_port() as port');
    const identRow = ident.rows[0] || {};
    console.log(`DB_GUARD=PASS host=${u.hostname} port=${u.port} db=${u.pathname.replace(/^\//, '')}`);
    console.log(`DB_IDENTITY=db:${identRow.db}|host:${identRow.host}|port:${identRow.port}`);

    const machineQ = await db.query(
      'select id, name, "equipmentTypeCatalogItemId" from machines where name like $1 order by "updatedAt" desc nulls last, id desc limit 1',
      ['EQP-MANUAL-UNCLASSIFIED%']
    );
    if (machineQ.rows.length === 0) {
      throw new Error('No EQP-MANUAL-UNCLASSIFIED fixture found');
    }

    machine = machineQ.rows[0];
    originalCatalogId = machine.equipmentTypeCatalogItemId ?? null;
    out.DB_BEFORE = `id=${machine.id};name=${machine.name};catalog=${originalCatalogId === null ? 'null' : originalCatalogId}`;

    await page.goto('http://localhost:3000/login', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.locator('#email, input[name="email"], input[type="email"]').first().click();
    await page.keyboard.type(String(creds.email || ''), { delay: 20 });
    await page.locator('#password, input[name="password"], input[type="password"]').first().click();
    await page.keyboard.type(String(creds.password || ''), { delay: 20 });
    const submit = page.locator('button[type="submit"], [data-testid="signin-btn"]').first();
    if (await submit.count()) {
      await submit.click();
    } else {
      await page.keyboard.press('Enter');
    }

    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => undefined);
    let session = null;
    for (let i = 0; i < 10; i += 1) {
      const sessionResp = await context.request.get('http://localhost:3000/api/auth/session');
      session = await sessionResp.json().catch(() => null);
      if (session?.user?.role === 'ADMIN') break;
      await page.waitForTimeout(500);
    }
    if (session?.user?.role !== 'ADMIN') {
      throw new Error(`AUTH role is ${String(session?.user?.role ?? 'none')}`);
    }
    await page.waitForURL(/\/admin\//, { timeout: 30000 }).catch(() => undefined);
    for (let i = 0; i < 3; i += 1) {
      await page.goto('http://localhost:3000/admin/machines', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => undefined);
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);
      if (/\/admin\/machines(\?|$)/.test(page.url())) break;
      const sidebarMachines = page.locator('a[href="/admin/machines"]').first();
      if (await sidebarMachines.count()) {
        await sidebarMachines.click().catch(() => undefined);
        await page.waitForURL(/\/admin\/machines(\?|$)/, { timeout: 20000 }).catch(() => undefined);
      }
      if (/\/admin\/machines(\?|$)/.test(page.url())) break;
    }
    if (!/\/admin\/machines(\?|$)/.test(page.url())) {
      throw new Error(`Could not navigate to machines page; current=${page.url()}`);
    }

    const typesResp = await context.request.get('http://localhost:3000/api/admin/equipment-types');
    const typesJson = await typesResp.json().catch(() => []);
    const activeTypesCount = Array.isArray(typesJson)
      ? typesJson.filter((x) => x && x.kind === 'EQUIPMENT_TYPE' && x.isActive !== false).length
      : 0;

    const existingBtn = page.getByRole('button', { name: 'Utilaje existente' }).first();
    if (await existingBtn.count()) {
      await existingBtn.click().catch(() => undefined);
    }

    const nameButton = page.getByRole('button', { name: machine.name, exact: true }).first();
    await nameButton.waitFor({ state: 'visible', timeout: 15000 });
    const card = nameButton.locator('xpath=ancestor::div[contains(@class,"rounded-xl")]').first();
    await card.scrollIntoViewIfNeeded();
    await card.getByRole('button', { name: 'Editează' }).first().click();
    await page.getByRole('heading', { name: 'Editează echipament' }).first().waitFor({ state: 'visible', timeout: 15000 });

    const moveBtn = page.getByRole('button', { name: 'Asociază / Mută în altă ramură' }).first();
    await moveBtn.click();
    const picker = page.getByRole('dialog', { name: 'Asociere tip în arbore' }).first();
    await picker.waitFor({ state: 'visible', timeout: 10000 });

    const optionButtons = picker.locator('button');
    let count = 0;
    let selectedOptionText = '';
    const pickerTexts = [];
    for (let i = 0; i < 10; i += 1) {
      count = await optionButtons.count();
      if (count > 1) break;
      await page.waitForTimeout(500);
    }
    let selected = false;
    for (let i = 0; i < count; i += 1) {
      const txt = (await optionButtons.nth(i).innerText().catch(() => '')).trim();
      pickerTexts.push(txt || '<empty>');
      if (!txt) continue;
      if (txt.includes('Neclasificat')) continue;
      if (txt.length < 2) continue;
      await optionButtons.nth(i).click();
      selectedOptionText = txt;
      selected = true;
      break;
    }
    if (!selected) {
      out.ROOT_CAUSE = `Picker fara optiune selectabila; apiActiveTypes=${activeTypesCount};pickerButtons=${pickerTexts.join('~')}`;
    }

    const patchRequests = [];
    const patchResponses = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/admin/machines/')) {
        patchRequests.push({ method: req.method(), url: req.url(), body: req.postData() || '' });
      }
    });
    page.on('response', async (res) => {
      const req = res.request();
      if (req.url().includes('/api/admin/machines/')) {
        patchResponses.push({ method: req.method(), url: req.url(), status: res.status(), text: await res.text().catch(() => '') });
      }
    });

    if (selected) {
      await page.getByRole('button', { name: 'Actualizează' }).first().click();
      await page.waitForTimeout(5000);
    }

    const matchingReq = patchRequests.find((r) => r.method === 'PATCH' && r.url.includes(`/api/admin/machines/${machine.id}`));
    const matchingRes = patchResponses.find((r) => r.method === 'PATCH' && r.url.includes(`/api/admin/machines/${machine.id}`));
    const patchJson = safeJsonParse(matchingRes?.text || '');
    const patchPayload = safeJsonParse(matchingReq?.body || '{}') || {};

    out.PATCH_PAYLOAD_CATALOG_ID = String(
      Object.prototype.hasOwnProperty.call(patchPayload, 'equipmentTypeCatalogItemId')
        ? patchPayload.equipmentTypeCatalogItemId
        : 'missing'
    );
    out.PATCH_STATUS = String(matchingRes?.status ?? 'missing');
    out.PATCH_RESPONSE_CATALOG_ID = String(
      patchJson && Object.prototype.hasOwnProperty.call(patchJson, 'equipmentTypeCatalogItemId')
        ? patchJson.equipmentTypeCatalogItemId
        : 'missing'
    );
    if ((!matchingReq || !matchingRes) && !out.ROOT_CAUSE) {
      out.ROOT_CAUSE = `PATCH neexecutat; selectedOption=${selectedOptionText || 'none'}; traffic=${patchRequests.map((r) => `${r.method} ${r.url.replace('http://localhost:3000', '')}`).join('|') || 'none'}`;
    }

    const afterQ = await db.query('select id, name, "equipmentTypeCatalogItemId" from machines where id = $1', [machine.id]);
    const after = afterQ.rows[0] || null;
    out.DB_AFTER = after
      ? `id=${after.id};name=${after.name};catalog=${after.equipmentTypeCatalogItemId == null ? 'null' : after.equipmentTypeCatalogItemId}`
      : 'missing';

    const getResp = await context.request.get('http://localhost:3000/api/admin/machines');
    const getJson = await getResp.json().catch(() => []);
    const rows = Array.isArray(getJson)
      ? getJson
      : (Array.isArray(getJson?.items) ? getJson.items : (Array.isArray(getJson?.machines) ? getJson.machines : []));
    const apiRow = rows.find((r) => r && r.id === machine.id);
    out.GET_AFTER = apiRow
      ? `id=${apiRow.id};name=${apiRow.name};catalog=${apiRow.equipmentTypeCatalogItemId == null ? 'null' : apiRow.equipmentTypeCatalogItemId}`
      : 'missing';

    await page.goto('http://localhost:3000/admin/machines', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);

    const inUnclassified = await page
      .locator('div')
      .filter({ hasText: 'Neclasificate' })
      .locator('div')
      .filter({ hasText: machine.name })
      .first()
      .isVisible()
      .catch(() => false);

    const visibleAnywhere = await page.getByText(machine.name, { exact: false }).first().isVisible().catch(() => false);
    out.UI_AFTER_REFRESH = inUnclassified ? 'IN_NECLASIFICATE' : (visibleAnywhere ? 'IN_TREE' : 'NOT_VISIBLE');

    const payloadCatalog = out.PATCH_PAYLOAD_CATALOG_ID;
    const existsByIdQ = await db.query('select id from equipment_type_catalog where id = $1 limit 1', [payloadCatalog]);
    const existsByCodeQ = await db.query('select id from equipment_type_catalog where code = $1 limit 1', [payloadCatalog]);

    if (payloadCatalog !== 'missing' && existsByIdQ.rows.length === 0 && existsByCodeQ.rows.length > 0) {
      out.ROOT_CAUSE = 'PATCH trimite code in equipmentTypeCatalogItemId in loc de ID-ul persistent';
    } else if (out.DB_AFTER.includes('catalog=null') && out.PATCH_STATUS === '200') {
      out.ROOT_CAUSE = 'PATCH returneaza 200 dar campul equipmentTypeCatalogItemId nu este persistat pentru acest utilaj';
    } else if (!out.ROOT_CAUSE) {
      out.ROOT_CAUSE = 'NECONFIRMAT - necesita verificare suplimentara pe serializare payload';
    }

    const dbAfterCatalog = after ? (after.equipmentTypeCatalogItemId ?? null) : null;
    const getAfterCatalog = apiRow ? (apiRow.equipmentTypeCatalogItemId ?? null) : null;
    if (dbAfterCatalog !== null && getAfterCatalog !== null && out.UI_AFTER_REFRESH === 'IN_TREE') {
      out.RECLASSIFICATION = 'PASS';
    }
  } finally {
    if (machine) {
      await db.query('update machines set "equipmentTypeCatalogItemId" = $1 where id = $2', [originalCatalogId, machine.id]);
      const restoredQ = await db.query('select "equipmentTypeCatalogItemId" from machines where id = $1', [machine.id]);
      const restoredVal = restoredQ.rows[0] ? restoredQ.rows[0].equipmentTypeCatalogItemId : undefined;
      if ((restoredVal ?? null) === (originalCatalogId ?? null)) {
        out.ORIGINAL_RESTORED = 'YES';
      }
    }

    await context.close();
    await browser.close();
    await db.end();

    console.log(`DB_BEFORE=${out.DB_BEFORE}`);
    console.log(`PATCH_PAYLOAD_CATALOG_ID=${out.PATCH_PAYLOAD_CATALOG_ID}`);
    console.log(`PATCH_STATUS=${out.PATCH_STATUS}`);
    console.log(`PATCH_RESPONSE_CATALOG_ID=${out.PATCH_RESPONSE_CATALOG_ID}`);
    console.log(`DB_AFTER=${out.DB_AFTER}`);
    console.log(`GET_AFTER=${out.GET_AFTER}`);
    console.log(`UI_AFTER_REFRESH=${out.UI_AFTER_REFRESH}`);
    console.log(`ROOT_CAUSE=${out.ROOT_CAUSE}`);
    console.log(`FIX_APPLIED=${out.FIX_APPLIED}`);
    console.log(`FIX_VERIFIED=${out.FIX_VERIFIED}`);
    console.log(`ORIGINAL_RESTORED=${out.ORIGINAL_RESTORED}`);
    console.log(`RECLASSIFICATION=${out.RECLASSIFICATION}`);
    console.log(`PROGRESS=${out.PROGRESS}`);
  }
})();
