import { chromium } from '@playwright/test';
import fs from 'node:fs';

const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:3000';
const EMAIL = process.env.E2E_ADMIN_EMAIL || 'admin@sanduta.art';
const PASSWORD = process.env.E2E_ADMIN_PASSWORD || 'admin123';

function normalizeName(value) {
  return String(value || '').trim().toLowerCase();
}

(async () => {
  const result = {
    timestamp: new Date().toISOString(),
    baseUrl: BASE_URL,
    machine: null,
    checks: {
      generalLoaded: false,
      compatibilitiesPreserved: false,
      technicalShown: false,
      maintenanceAccessible: false,
      tabNavigationPreservesInput: false,
      noInvalidTestOptions: false,
      saveContractCapturedWithoutWrite: false,
      openedWithDetailFetchById: false,
    },
    saveContract: null,
    failures: [],
  };

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  let detailGetSeen = false;
  let detailFromApi = null;
  let patchCaptured = null;

  page.on('response', async (response) => {
    const request = response.request();
    const url = response.url();

    if (request.method() === 'GET' && /\/api\/admin\/machines\/[A-Za-z0-9_-]+$/.test(url)) {
      detailGetSeen = true;
      try {
        detailFromApi = await response.json();
      } catch {
        // no-op
      }
    }
  });

  await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });

  const emailInput = page.locator('#email, input[name="email"], input[type="email"]').first();
  const passwordInput = page.locator('#password, input[name="password"], input[type="password"]').first();

  await emailInput.fill(EMAIL);
  await passwordInput.fill(PASSWORD);

  await page.locator('button[type="submit"]').click();
  await page.waitForLoadState('networkidle');
  await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 10000 }).catch(() => null);

  const sessionOk = await page.evaluate(async () => {
    for (let i = 0; i < 8; i += 1) {
      const response = await fetch('/api/auth/session', { credentials: 'include' });
      const text = await response.text();
      if (/"role":"ADMIN"/.test(text)) return true;
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    return false;
  });

  if (!sessionOk) {
    const currentUrl = page.url();
    const bodyText = await page.locator('body').innerText();
    throw new Error(`Admin session was not established. url=${currentUrl} body=${bodyText.slice(0, 500)}`);
  }

  const machineList = await page.evaluate(async () => {
    const response = await fetch('/api/admin/machines', { credentials: 'include' });
    if (!response.ok) return [];
    const json = await response.json();
    return Array.isArray(json) ? json : [];
  });

  const ricoh = machineList.find((m) => normalizeName(m.name) === 'ricoh pro c5200' || normalizeName(m.name) === 'ricoh pro c5200'.toLowerCase() || (normalizeName(m.name).includes('ricoh') && normalizeName(m.name).includes('c5200')));
  if (!ricoh?.id) {
    throw new Error('Ricoh Pro C5200 not found in /api/admin/machines.');
  }

  result.machine = { id: ricoh.id, name: ricoh.name };

  await page.route(new RegExp(`${BASE_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/api/admin/machines/${ricoh.id}$`), async (route) => {
    const req = route.request();
    if (req.method() !== 'PATCH') {
      await route.continue();
      return;
    }

    const payloadText = req.postData() || '{}';
    const payload = JSON.parse(payloadText);

    patchCaptured = {
      method: 'PATCH',
      url: req.url(),
      payload,
      payloadKeys: Object.keys(payload).sort(),
    };

    const fakeResponse = {
      ...(detailFromApi || ricoh),
      ...payload,
      id: ricoh.id,
      updatedAt: new Date().toISOString(),
    };

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(fakeResponse),
    });
  });

  await page.goto(`${BASE_URL}/admin/machines`, { waitUntil: 'networkidle' });

  const title = page.locator('h3', { hasText: /ricoh\s+pro\s+c5200/i }).first();
  await title.waitFor({ timeout: 20000 });
  const card = title.locator('xpath=ancestor::div[contains(@class,"bg-white")][1]');
  await card.locator('button').first().click();
  await page.getByRole('button', { name: /editează/i }).click();

  await page.waitForSelector('h2:has-text("Editează echipament")', { timeout: 15000 });

  result.checks.openedWithDetailFetchById = detailGetSeen;

  const nameInput = page.getByPlaceholder('ex: Xerox Versant 280, Mimaki UCJV300');
  const nameValue = await nameInput.inputValue();

  result.checks.generalLoaded = normalizeName(nameValue) === normalizeName(ricoh.name);

  const methodLabelsText = await page.locator('label').allTextContents();
  const allLabels = methodLabelsText.join(' | ').toLowerCase();
  result.checks.noInvalidTestOptions = !allLabels.includes('test 2') && !allLabels.match(/\btest\b/);

  await nameInput.fill(`${nameValue} __ui_check`);

  await page.getByRole('button', { name: /^compatibilities$/i }).click();
  await page.waitForSelector('text=Materiale compatibile');
  await page.waitForSelector('text=Metode compatibile');

  const compatFromDetail = detailFromApi || ricoh;
  const preCompatMaterialIds = Array.isArray(compatFromDetail.compatibleMaterialIds) ? compatFromDetail.compatibleMaterialIds : [];
  const preCompatMethodIds = Array.isArray(compatFromDetail.compatiblePrintMethodIds) ? compatFromDetail.compatiblePrintMethodIds : [];

  await page.getByRole('button', { name: /^technical parameters$/i }).click();
  await page.waitForSelector('text=Parametri Digital');
  await page.waitForSelector('text=Viteză după gramaj');
  await page.waitForSelector('text=Consumabile');

  result.checks.technicalShown = true;

  await page.getByRole('button', { name: /^maintenance$/i }).click();
  await page.waitForSelector('text=Mentenanță');
  await page.waitForSelector('button:has-text("Add Maintenance")');

  const maintenanceFromDetail = Array.isArray((detailFromApi || ricoh).maintenanceHistory)
    ? (detailFromApi || ricoh).maintenanceHistory
    : [];

  if (maintenanceFromDetail.length > 0) {
    const firstDescription = String(maintenanceFromDetail[0]?.description || '').trim();
    result.checks.maintenanceAccessible = firstDescription
      ? await page.getByText(firstDescription, { exact: false }).isVisible().catch(() => false)
      : await page.locator('section .font-medium').first().isVisible().catch(() => false);
  } else {
    result.checks.maintenanceAccessible = await page.getByText('Nu există intrări de mentenanță.').isVisible().catch(() => false);
  }

  await page.getByRole('button', { name: /^general$/i }).click();
  const persistedNameValue = await nameInput.inputValue();
  result.checks.tabNavigationPreservesInput = persistedNameValue.endsWith('__ui_check');

  await page.getByRole('button', { name: /^actualizează$/i }).click();
  await page.waitForTimeout(800);

  const modalStillOpen = await page.locator('h2:has-text("Editează echipament")').isVisible().catch(() => false);
  if (modalStillOpen) {
    result.failures.push('Submit did not close modal after intercepted successful PATCH response.');
  }

  if (patchCaptured) {
    const payload = patchCaptured.payload;
    const postCompatMaterialIds = Array.isArray(payload.compatibleMaterialIds) ? payload.compatibleMaterialIds : [];
    const postCompatMethodIds = Array.isArray(payload.compatiblePrintMethodIds) ? payload.compatiblePrintMethodIds : [];

    const sameMaterials = JSON.stringify([...preCompatMaterialIds].sort()) === JSON.stringify([...postCompatMaterialIds].sort());
    const sameMethods = JSON.stringify([...preCompatMethodIds].sort()) === JSON.stringify([...postCompatMethodIds].sort());

    result.checks.compatibilitiesPreserved = sameMaterials && sameMethods;

    const requiredKeys = [
      'name',
      'type',
      'equipmentType',
      'status',
      'compatibleMaterialIds',
      'compatiblePrintMethodIds',
      'active',
      'speedProfiles',
      'maintenanceComponents',
    ];

    const missingKeys = requiredKeys.filter((key) => !(key in payload));
    result.saveContract = {
      ...patchCaptured,
      missingKeys,
      blockedRealWrite: true,
    };

    result.checks.saveContractCapturedWithoutWrite = missingKeys.length === 0;
  } else {
    result.failures.push('PATCH /api/admin/machines/:id was not captured.');
  }

  for (const [key, value] of Object.entries(result.checks)) {
    if (!value) result.failures.push(`Check failed: ${key}`);
  }

  fs.mkdirSync('tmp', { recursive: true });
  fs.writeFileSync('tmp/crm035-final-browser-validation.json', JSON.stringify(result, null, 2));

  console.log(JSON.stringify({
    machine: result.machine,
    checks: result.checks,
    failures: result.failures,
    saveContract: result.saveContract ? {
      url: result.saveContract.url,
      payloadKeys: result.saveContract.payloadKeys,
      missingKeys: result.saveContract.missingKeys,
      blockedRealWrite: result.saveContract.blockedRealWrite,
    } : null,
  }, null, 2));

  await browser.close();

  if (result.failures.length > 0) {
    process.exit(1);
  }
})();