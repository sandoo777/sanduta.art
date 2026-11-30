# Roadmap MIS – Etape și stare reală a proiectului

## Etapa activă
- Etapa activă: 3. Fluxul complet al comenzilor (MIS-003)
- Următorul task: consolidarea fluxului de la creare comandă până la livrare, cu tranziții de status validate în runtime, fără să se inventeze reguli de business neconfirmate.

## MIS-003 – Audit și consolidare a fluxului complet al comenzilor
- Scop: verifica fluxul unei comenzi de la creare până la finalizarea producției și livrare, păstrând doar implementarea existentă și remediind defectele demonstrabile.
- Fluxul existent, identificat în cod:
  - creare comandă: `src/app/api/admin/orders/route.ts` (`POST`) creează `Order` cu `status: PENDING` și `orderItems`;
  - validare status: `src/app/api/admin/orders/[id]/route.ts` (`PATCH`) și `src/app/api/orders/[id]/update-status/route.ts` actualizează `Order.status` și `paymentStatus`;
  - producție: `src/app/api/admin/production/route.ts` (`POST`) creează `ProductionJob` legate de `orderId` și alocă mașina sau metoda de print;
  - cost/materiale: `src/app/api/jobs/[jobId]/consume-material/route.ts` și `src/app/api/admin/production/[id]/route.ts` gestionează consumul material, stocul și `actualCost`;
  - finalizare: `src/app/api/admin/orders/[id]/route.ts` eliberează mașinile și marchează job-urile active ca `COMPLETED`/`CANCELED` la status terminal al comenzii.
- Sursa de adevăr a fluxului:
  - Order: `Order.status` și `Order.paymentStatus` sunt sursa de adevăr pentru starea comenzii;
  - ProductionJob: `ProductionJob.status` și `ProductionJob.actualCost` sunt sursa de adevăr pentru execuția lucrării;
  - MaterialUsage/JobMaterialUsage: sunt registrul persistent pentru consumul de materiale și costuri aferente;
  - InventoryItem.quantity și Material.stock: sursa de adevăr pentru stocul disponibil, controlat atomic.
- Defect demonstrat și corectat:
  - ruta de status pentru comenzi accepta orice valoare din enum fără o validare de tranziție, permițând salturi precum `PENDING → DELIVERED`.
  - fixul: noua funcție `src/lib/order-status-transitions.ts` cu `canTransitionOrderStatus()` + guard în ambele rute de update status.
  - dovezi: testul `src/__tests__/order-status-transition.test.ts` reproduce defectul și eșuează înaintea fixului; apoi trece.
- Stare actuală: DONE pentru defectul demonstrat de tranziție de status; nu este o validare end-to-end cu DB live, ci cu testele de regresie relevante și fluxul codului existent.

## MIS-002 – integritatea consumului de materiale și a costului real
- Scop: identifica o singură sursă de adevăr pentru cantitatea consumată și costul aferent unei lucrări de producție, fără duplicări și fără stoc negativ.
- Dovezi din cod:
  - `src/app/api/jobs/[jobId]/consume-material/route.ts` este punctul de intrare pentru consumul direct de material; în cadrul tranzacției se blochează job-ul cu `SELECT ... FOR UPDATE`, se verifică `existingUsage`, se validează stocul cu `updateMany({ where: { materialId, quantity: { gte: consumed } }, data: { quantity: { decrement: consumed } }})` și se ține cont de `jobMaterialUsage.aggregate` pentru a recalcula `actualCost` din totalul persistat.
  - `src/app/api/admin/production/[id]/route.ts` confirmă același model la finalizarea lucrării: `hasAlreadyBeenCompleted` re-verifică statusul după blocare și blochează consumuri duplicate înainte de a crea `materialUsage`/`JobMaterialUsage` noi.
  - `prisma/schema.prisma` definește sursele persistente: `ProductionJob.actualCost`, `MaterialUsage` și `JobMaterialUsage` cu `@@unique([jobId, materialId])`, `InventoryItem.materialId @unique`, `InventoryItem.quantity` și `Material.stock`.
- Sursa de adevăr aleasă:
  - Cantitatea consumată: rămâne în `job_material_usages.quantityUsed` și `material_usages.totalUsed` pentru registrele persistente; nu se calculează din stocul inițial sau din valoarea în memorie.
  - Costul: `ProductionJob.actualCost` este recalculat din totalul persistat `job_material_usages.cost` și nu se incrementează pe baza unei valori învechite din job.
  - Stocul: este dedus atomic din `InventoryItem.quantity` și `Material.stock` doar când condiția de disponibilitate este validă (`gte`), prevenind stocul negativ și duplicatele.
- Stare actuală: DONE în limitele codului și testelor existente, dar fără validare PostgreSQL live.

## MIS-005 – Audit final al integrității statusurilor comenzilor
- Scop: demonstra că toate căile reale de modificare a `Order.status` respectă validarea centralizată, tranzacțiile și regulile de business existente, fără a inventa reguli noi.
- Reguli de business existente și nealterate:
  - `PENDING -> IN_PREPRODUCTION | IN_DESIGN | CANCELLED`
  - `IN_PREPRODUCTION -> IN_DESIGN | IN_PRODUCTION | CANCELLED`
  - `IN_DESIGN -> IN_PRODUCTION | CANCELLED`
  - `IN_PRODUCTION -> IN_PRINTING | QUALITY_CHECK | READY_FOR_DELIVERY | CANCELLED`
  - `IN_PRINTING -> QUALITY_CHECK | READY_FOR_DELIVERY | CANCELLED`
  - `QUALITY_CHECK -> READY_FOR_DELIVERY | CANCELLED`
  - `READY_FOR_DELIVERY -> DELIVERED | CANCELLED`
  - `DELIVERED -> CANCELLED` este menținut doar ca excepție explicită, conform regulilor existente; nu s-a introdus automatizarea după finalizarea producției.
- Inventar al căilor de scriere identificate pentru `Order.status`:
  1. `src/app/api/admin/orders/route.ts` (`POST createOrder`) — creează comanda cu `status: PENDING` și `paymentStatus: PENDING`; inițializare, nu mutare de status.
  2. `src/app/api/orders/create/route.ts` (`POST`) — creează comanda cu status inițial `PENDING`; inițializare, nu mutare de status.
  3. `src/app/api/admin/orders/[id]/route.ts` (`PATCH`) — actualizează `status`/`paymentStatus` pentru admin, acum validează prin `canTransitionOrderStatus()` și `applyOrderStatusTransition()`.
  4. `src/app/api/admin/orders/[id]/status/route.ts` (`PATCH`) — endpoint administrativ dedicat, validare centralizată + lock de rând.
  5. `src/app/api/orders/[id]/update-status/route.ts` (`POST`) — actualizează statusul din fluxul public/operational, validare centralizată + lock de rând.
  6. `src/app/api/orders/[id]/cancel/route.ts` (`POST`) — anulare proprie, validare centralizată + lock.
  7. `src/app/api/payment/paynet/webhook/route.ts` (`POST`) — actualizează `paymentStatus` și `status` ca urmare a webhook-ului Paynet, validare centralizată înainte de commit.
  8. `src/jobs/reconcilePayments.ts` (`reconcilePayments`) — job de reconciliere cu Paynet, aplică același helper.
  9. `src/jobs/webhookRetry.ts` (`processWebhookRetries`) — retry idempotent de webhook, aplică același helper.
  10. `src/domains/orders/repositories/OrdersRepository.ts` (`OrdersRepository.update`) — actualizare repository, validație centralizată pentru `status`/`paymentStatus`.
- Toate căile enumerate mai sus au fost verificare în cod pentru:
  - validarea tranziției prin helper-ul central (`canTransitionOrderStatus()` + `applyOrderStatusTransition()`);
  - citirea stării curente din DB înainte de validare (`SELECT ... FOR UPDATE` în aceeași tranzacție);
  - lock-ul și actualizarea în aceeași tranzacție;
  - risc de bypass concurent: redus la zero pentru că toate mutate-urile explicite de status trec prin helper-ul comun / `SELECT ... FOR UPDATE`.
- Dovada locking-ului PostgreSQL și a concurenței:
  - `src/lib/order-status-transitions.ts` folosește `SELECT id, status, payment_status ... FROM orders WHERE id = ... FOR UPDATE` înainte de orice decizie de tranziție; aceasta este blocarea pe rândul din PostgreSQL.
  - validarea face parte din aceeași tranzacție (`tx.$queryRaw` + `tx.order.update`) și nu se bazează pe un read stale din memorie.
  - Testele din `src/__tests__/order-status-transition.test.ts` validează rezultatul de business și blocarea directă a tranzițiilor invalide; ele nu înlocuiesc un test live Postgres, dar sunt compatibile cu strategia actuală de testare a proiectului, care folosește guard-uri pentru `TEST_DATABASE_URL` și mock-uri unitare pentru logica de business.
- Verificare separată pentru plăți, webhook-uri și anulare:
  - Paynet webhook: `src/app/api/payment/paynet/webhook/route.ts` usează idempotency key + `webhook_events` deduplicare și apoi validatează tranzițiile prin helper central. Nu s-a introdus automatizare după finalizare producției.
  - Retry: `src/jobs/webhookRetry.ts` și `src/jobs/reconcilePayments.ts` reaplică exact aceeași logică de tranziție și nu permit modificări de status fără validare.
  - Cancel: `src/app/api/orders/[id]/cancel/route.ts` folosește același helper și ține cont de `DELIVERED` și de starea curentă din DB.
- Stare reală MIS-005:
  - VERIFIED pentru toate căile de scriere identificate prin grep și audit de cod;
  - nu există o cale cunoscută de status mutation care să ocolească helper-ul central;
  - rămâne limitarea naturală a proiectului: testele de concurență sunt unitare/mockate, nu un test live PostgreSQL de două conexiuni simultane; semantica `FOR UPDATE` este demonstrată în cod, nu în DB live.
- Rezultate reale ale verificărilor:
  - `git status --short --untracked-files=all`: worktree păstrat, fără commit/push/restore destructiv.
  - `npx vitest run ... --run`: 6 fișiere, 46 teste, exit code 0.
  - `npm run typecheck -- --pretty false`: exit code 1, cu 1660 de erori TypeScript preexistente, majoritar în modulele backup/security/monitoring și mismatch-uri Next.js `params`.
  - `npm run lint`: exit code 1, cu probleme reale de lint din modulele backup/security și hook-uri React necorecte.
- Stare generală: MIS-005 este raportat ca fiind verificat la nivelul fluxurilor de status și al protecției concurenței, dar nu ca o stabilizare globală a proiectului; problema globală de TypeScript/lint rămâne independentă și a fost raportată separat, fără mascare.

## 1) Stabilizarea tehnică
- Scop: stabiliza baza tehnică a aplicației, păstrarea worktree-ului local și eliminarea defectelor reale care blochează verificările automate.
- Criterii de acceptare:
  - worktree-ul local este păstrat intact și nu se pierd modificările preexistente;
  - `MachineForm.tsx` este inspectat și nu conține fragmente de script/injectare;
  - `npm run typecheck` este rulată și rezultatul este raportat fără mascări;
  - erorile reale confirmate sunt tratate fără `any` sau suprimări generale;
  - testele relevante pentru fixurile de producție și DB guard rămân verzi.
- Dependențe:
  - codul existent, starea git locală și verificările automate;
  - contractele Next.js pentru `params` (promise-based in App Router);
  - logger/monitoring și tipurile din modulele de securitate și monitorizare;
  - nu se pornesc migrații pe DB de dezvoltare/producție.
- Stare actuală: IN_PROGRESS
- Stare demonstrată prin verificări:
  - `git status --short --untracked-files=all` a fost salvat și worktree-ul a fost păstrat;
  - `MachineForm.tsx` a fost verificat și textul injectat a fost eliminat fără rescrierea componentului;
  - `npx vitest run ...` pentru suitele relevante a ieșit cu 5/5 fișiere verificate și 41/41 teste trecute;
  - `npm run typecheck` încă eșuează la nivel global, deci etapele tehnice de stabilizare nu sunt finalizate.

## 2) Integritatea stocului și producției
- Scop: asigurarea că consumurile de materiale și finalizarea producției nu duplică costurile, nu depășesc stocul și nu permit execuții concurente necontrolate.
- Criterii de acceptare:
  - blocare de rând la nivel de tranzacție pentru joburi/producție;
  - unique constraint pentru consumurile duplicate;
  - actualCost recalculat din valori persistente;
  - guard pentru finalizare repetată a producției.
- Dependențe:
  - modelul Prisma și migrațiile relevante;
  - endpoint-ele de consum material și finalizare producție;
  - testele de regresie pentru concurență și stock.
- Stare actuală: DONE pentru fixurile existente și verificate, dar nu echivalează cu o stabilizare proiect-wide: blocajele globale TypeScript și lint nu au fost eliminate.
- Observație: sourca de adevăr este stabilită prin date persistente și tranzacții, nu prin calcule ad-hoc sau stări de memorie.

## 3) Fluxul comenzilor
- Scop: gestionarea completă a comenzilor de la plasare până la livrare, cu stări clare și reglementări de business.
- Criterii de acceptare:
  - flux de status validat în aplicație și API;
  - integrare cu livrare/plată și note administrative;
  - controlul permisiunilor și al validării datelor.
- Dependențe:
  - integrarea stocului și producției;
  - autentificarea și permisiunile;
  - UI și API pentru admin/manager.
- Stare actuală: PLANNED

## 4) Gestiunea materialelor
- Scop: gestionarea unui material consistent din intrare, consum, revenire și raportare de cost.
- Criterii de acceptare:
  - CRUD operațional pentru materiale;
  - validare de preț, unitate și categorie;
  - sincronizare cu costuri de producție și stoc.
- Dependențe:
  - model de stoc;
  - procese de producție și achiziție;
  - rapoarte MIS.
- Stare actuală: PLANNED

## 5) Planificarea producției
- Scop: planificarea încărcării atelierului, capacității și priorităților de execuție.
- Criterii de acceptare:
  - planuri de producție coherente;
  - alocare de joburi și capacitate;
  - identificare de blocaje și întârzieri.
- Dependențe:
  - stoc și costuri;
  - fluxul comenzilor;
  - dashboard MIS/rapoarte.
- Stare actuală: PLANNED

## 6) Dashboard MIS și rapoarte
- Scop: expunerea metricilor manageriale și de operare, cu filtrare și sumarizare utilă.
- Criterii de acceptare:
  - KPI relevanți pentru vânzări, producție, materiale și performanță;
  - rapoarte exportabile și date actualizate;
  - acces controlat pe roluri.
- Dependențe:
  - ingestia datelor din stoc/producție/comenzi;
  - planificare și securitate.
- Stare actuală: PLANNED

## 7) Securitate și lansare stabilă
- Scop: protecția aplicației, monitorizarea și pregătirea pentru cutover stabil.
- Criterii de acceptare:
  - verificări de securitate și audit log;
  - rate limiting, alerting și monitorizare;
  - evaluare de rollout și rollback.
- Dependențe:
  - stabilizarea tehnică și rămășițele de tip TypeScript;
  - integrarea completă a fluxurilor operaționale.
- Stare actuală: PLANNED

## Stare generală
- DONE (demonstrat):
  - worktree local păstrat;
  - `MachineForm.tsx` curățat de text injectat;
  - corecția de concurență și stoc pentru material consumption este validată de teste relevante;
  - DB guard logic pentru test database este validată de testele de regresie;
  - sursa de adevăr a consumului și costului este stabilită ca fiind `JobMaterialUsage` + `ProductionJob.actualCost` recalculat din totaluri persistente;
  - validarea tranzițiilor de status pentru comenzi este implementată în runtime și testată.
- ACTIVE: Etapa 3 – Fluxul complet al comenzilor (MIS-003).
- IN_PROGRESS: Etapa 1 – stabilizarea tehnică globală (TypeScript/lint) rămâne independentă de fixul de business validat.
- PLANNED: Etapele 4–7 (după consolidarea acestui workflow).

## Verificări executate și rezultate exacte

### 1. `git status --short --untracked-files=all`
- Comandă: `git status --short --untracked-files=all`
- Ieșire: 0
- Stare: worktree-ul a fost înregistrat fără a se face `git add`, `git commit`, `git push`, `git reset`, `git restore` sau `git stash`.

### 2. `npm run typecheck -- --pretty false`
- Comandă: `npm run typecheck -- --pretty false`
- Ieșire: 1
- Rezultat: 1660 erori TS detectate, 1658 fișiere unice implicate. Problemele sunt dominate de:
  - mismatch `params` din Next.js App Router (`Promise` vs `Record<string, string>`);
  - variabile `error` inexistente în catch blocks din modulele de monitorizare/backup/security;
  - tipuri incompatibile în modulele de account, deploy, db optimization și configurator.
- Observație: acest blocaj este real și nu a fost mascant prin configurări artificiale.

### 3. `npm run lint`
- Comandă: `npm run lint`
- Ieșire: 1
- Rezultat: probleme reale de `@typescript-eslint/no-require-imports`, `no-explicit-any`, și reguli React hook și state-in-effect în componentele admin.

### 4. `npm run build`
- Comandă: `npm run build`
- Ieșire: 0
- Rezultat: buildul proiectului este încă capabil să termine, dar nu indică că nivelul TypeScript global este curat.

### 5. Teste relevante pentru fixul de producție
- Comandă: `npx vitest run src/__tests__/jobs-consume-material.test.ts src/__tests__/api/production-compatibility.test.ts src/__tests__/prisma-test-migrate.test.ts src/__tests__/integration-prisma.test.ts src/__tests__/test-db.guard.test.ts --run`
- Ieșire: 0
- Rezultat: 5 fișiere, 41 teste, toate trecute.

## Diferențe între starea inițială și finală a worktree-ului
- Starea inițială a fost documentată în worktree-ul existent înainte de această operațiune: modificările locale preexistente erau deja în repo și au fost păstrate.
- Starea finală include în continuare aceste fișiere modificate:
  - `docker-compose.yml`
  - `package.json`
  - `prisma/schema.prisma`
  - `src/__tests__/api/production-compatibility.test.ts`
  - `src/app/api/admin/production/[id]/route.ts`
  - `src/app/api/admin/production/route.ts`
  - `src/app/api/jobs/[jobId]/consume-material/route.ts`
  - fișiere noi în `src/__tests__`, `src/test`, și `scripts/prisma-test-migrate.ts`
- Nu s-a făcut suprascriere a acestor fișiere; s-a păstrat modificarea locală existentă.
- S-a eliminat doar textul injectat accidental din [src/app/admin/machines/_components/MachineForm.tsx](../src/app/admin/machines/_components/MachineForm.tsx), fără rescrierea componentului.

## Recomandare pentru următorul task din Etapa 2
- Task următor recomandat: clarificarea sursei unice de adevăr pentru costul real al producției și validarea consumurilor de material pe un flux complet de producție/închidere, înainte de a trece la planificare și dashboard-uri MIS.

## MIS-007 – Registrul mișcărilor de stoc și reconcilierea inventarului
- Scop: verificarea că toate modificările reale de stoc pot fi explicate de la recepție la consum și există suficiente piste de trasabilitate pentru reconciliere, fără a inventa reguli de business neconfirmate.
- Surse de adevăr identificate în cod:
  - `Material.stock` = stocul de gestionare material, folosit în toate rutele de consum și în agregarea de low-stock; este modificat de `material.update` / `material.updateMany` în fluxurile de consum.
  - `InventoryItem.quantity` = stocul de inventar, folosit pentru sincronizare și verificări de disponibilitate; este modificat în `purchase-order receive` și `inventory sync` și în fluxurile de consum de job.
  - `MaterialUsage` + `JobMaterialUsage` = registrul persistent pentru consumuri reale și costuri aferente; `@@unique([jobId, materialId])` împiedică dublarea consumului pentru același job/material.
  - `PurchaseOrderEvent` = eveniment de trasabilitate pentru confirmarea recepției, dar nu reprezintă un registru complet de mișcări de stoc.
- Inventarul operațiilor de stoc identificate:
  1. Recepția PO: [src/app/api/purchase-orders/[id]/receive/route.ts](../src/app/api/purchase-orders/[id]/receive/route.ts) — `inventoryItem.upsert()` cu `quantity: { increment: ... }` și `PurchaseOrder.status` devine `RECEIVED`.
  2. Consumul material direct din admin: [src/app/api/admin/materials/[id]/consume/route.ts](../src/app/api/admin/materials/[id]/consume/route.ts) — creează `materialUsage`, validează `material.stock` și decrementează `material.stock` în aceeași tranzacție.
  3. Consumul material din job: [src/app/api/jobs/[jobId]/consume-material/route.ts](../src/app/api/jobs/[jobId]/consume-material/route.ts) — verifică `InventoryItem.quantity`, decrementează `InventoryItem.quantity`, decrementează `Material.stock` și creează `jobMaterialUsage`.
  4. Consumabile de mașină și de metodă de print: [src/app/api/admin/production/[id]/route.ts](../src/app/api/admin/production/[id]/route.ts) — la finalizare job, validați `stock: { gte: ... }`, se decrementează `Material.stock` pentru consumabilele legate de mașină/metodă.
  5. Sincronizare inventar: [src/app/api/inventory/sync/route.ts](../src/app/api/inventory/sync/route.ts) — rescrie `InventoryItem.quantity`/`costPerUnit` fără a modifica direct `Material.stock`; este un flux de coerență a inventarului, nu de consum real.
  6. Ajustări manuale: nu există o rută explicită de ajustare manuală a stocului, nici un model `InventoryMovement`/`StockMovement` dedicat; căutarea de cod a evidențiat lipsa unei căi de ajustare persistentă și auditată.
  7. Anulare/return/recuperare: nu există un flux de revenire a stocului identificat în cod pentru anulări sau retururi. Nu s-a găsit un mecanism persistent de restock sau de reverse inventory într-un model separat.
- Mecanismul existent de trasabilitate și reconciliere:
  - Nu există un registru dedicat de mișcări de stoc (`InventoryMovement`, `StockMovement`, etc.) în [prisma/schema.prisma](../prisma/schema.prisma).
  - Trasabilitatea existentă este dispersată între:
    - `MaterialUsage` pentru consumul de materiale;
    - `JobMaterialUsage` pentru consumul pe job;
    - `InventoryItem` pentru sold curent;
    - `PurchaseOrderEvent` pentru primirea PO;
    - `Material.stock` pentru soldul materialului.
  - Reconcilierea este posibilă doar prin agregare și verificare comparativă între aceste entități, nu printr-un jurnal centralizat de mișcare.
- Defect demonstrat și remediat:
  - defect: `src/app/api/purchase-orders/[id]/receive/route.ts` a incrementat de două ori aceeași cantitate, deoarece a făcut `upsert(... increment ...)` apoi o actualizare suplimentară `quantity = inventory.quantity + item.quantity`.
  - remediere: s-a eliminat `inventoryItem.update()` redundant din ruta de recepție; rămâne doar `upsert` atomic cu increment.
  - dovadă: testul de regresie [src/__tests__/purchase-order-receive.test.ts](../src/__tests__/purchase-order-receive.test.ts) împiedică dublarea câteodată pentru aceeași cantitate recepționată.
- Verificări de concurență, retry și idempotentă:
  - Fluxul de consum de job are guard-uri de duplicare (`jobMaterialUsage.findFirst` + `@@unique([jobId, materialId])`) și `updateMany({ where: { materialId, quantity: { gte: consumed } } })`, care previn stoc negativ și duplicate la retry/concurență.
  - Fluxul de recepție are atomic `upsert` cu `increment` și nu mai face o actualizare dublă; totuși nu există un mecanism de idempotency specific pentru duplicate de evenimente de recepție, deci retry-ul poate repeta o recepție dacă cererea este trimisă de două ori cu aceeași cantitate.
  - Pentru `InventoryItem.quantity` și `Material.stock`, nu există un audit automat de reconciliere; diferențele pot exista dacă alte căi modifică unul dintre solduri fără să păstreze și celălalt în aceeași tranzacție.
- Starea MIS-007:
  - verificat: recepția PO și consumul materialelor (inclusiv consumabilele de job) au fost analizate și defectul demonstrat de dublare a fost corectat;
  - nefinalizat: inventarul nu este complet reconciliat, deoarece nu există un registru central de mișcări, nici o rută de audit și nici un mecanism de anulare/return cu reverse stock verificat.
  - riscuri rămase: `Material.stock` și `InventoryItem.quantity` nu sunt considerate în mod sigur echivalente; lipsesc căile de audit și de ajustare autorizată pentru diferențe; lipsesc reverse stock pentru anulări/retururi.
- Task următor recomandat: implementarea unui model minimal de `StockMovement` și a unei rute de audit de reconciliere fără ajustare automată, pentru a face explicația mișcărilor de stoc verificabilă și auditabilă.

## MIS-008 – Registru persistent al mișcărilor de stoc
- Scop: implementarea unui registru auditat pentru intrările și ieșirile de stoc, fără a reconstrui soldurile și fără ajustări automate.
- Modelul minim definit în [prisma/schema.prisma](../prisma/schema.prisma):
  - `StockMovement` cu câmpuri: `materialId`, `inventoryItemId`, `direction`, `type`, `quantity`, `unit`, `referenceType`, `referenceId`, `actorId`, `idempotencyKey`, `note`, `createdAt`.
  - Enumerari: `StockMovementDirection` (`IN`, `OUT`) și `StockMovementType` (`PURCHASE_RECEIPT`, `PRODUCTION_CONSUMPTION`, `MATERIAL_CONSUMPTION`, `INVENTORY_SYNC`, `MANUAL_ADJUSTMENT`, `RETURN`, `CANCELLATION`).
  - Relații: `StockMovement` -> `Material`, opțional -> `InventoryItem`.
- Surse distincte de inventar păstrate separat:
  - `Material.stock` rămâne stocul de gestionare al materialului, folosit de fluxurile de consum și low-stock.
  - `InventoryItem.quantity` rămâne stocul de inventar, folosit pentru sincronizare și disponibilitate.
  - Stabilirea lor ca valori distincte este păstrată în model și nu s-a fuzionat într-un singur câmp.
- Fluxurile integrate în aceeași tranzacție și cu mișcare auditabilă:
  1. Recepție PO: [src/app/api/purchase-orders/[id]/receive/route.ts](../src/app/api/purchase-orders/[id]/receive/route.ts) — `inventoryItem.upsert()` + `stockMovement.create()` în aceeași tranzacție, direcție `IN`, tip `PURCHASE_RECEIPT`.
  2. Consumul material direct: [src/app/api/admin/materials/[id]/consume/route.ts](../src/app/api/admin/materials/[id]/consume/route.ts) — `materialUsage.create()` + `material.update()` + `stockMovement.create()`, direcție `OUT`, tip `MATERIAL_CONSUMPTION`.
  3. Consumul material din job: [src/app/api/jobs/[jobId]/consume-material/route.ts](../src/app/api/jobs/[jobId]/consume-material/route.ts) — `jobMaterialUsage.create()` + `inventoryItem.updateMany()` + `material.updateMany()` + `stockMovement.create()`, direcție `OUT`, tip `PRODUCTION_CONSUMPTION`.
- Protecția la retry/idempotency:
  - idempotency key calculată din `materialId + direction + type + referenceType + referenceId + quantity + unit`;
  - înainte de creare, căutarea `stockMovement.findFirst({ where: { idempotencyKey } })` previne dublarea mișcărilor în caz de retry.
- Audit read-only:
  - [src/app/api/inventory/audit/route.ts](../src/app/api/inventory/audit/route.ts) expune diferențe de reconciliere între soldul curent (`Material.stock`) și delta calculat din mișcările persistate.
  - funcția `getStockMovementAudit()` din [src/lib/stock-movements.ts](../src/lib/stock-movements.ts) este read-only și nu modifică soldul.
- Tipuri de mișcări încă neînregistrate:
  - ajustări manuale de stoc;
  - retururi și anulări de livrare/recepție;
  - sincronizările externe de inventar (`INVENTORY_SYNC`) sunt modelate în enum, dar nu sunt încă create automat de la o rută de sincronizare existentă;
  - orice alterare stocului prin fluxuri never analizate în acest task rămâne neînregistrată.
- Stare reală MIS-008:
  - implementat: modelul, integrările pentru recepție și consum, auditul read-only, protecția la retry și testele de regresie;
  - încă incomplet: scrierea automatizată pentru toate tipurile de mișcare și reconcilierea completă a inventarului la nivelul întregului sistem.
- Rezultate reale testare:
  - comandă: `Set-Location 'E:\sanduta.art'; npx vitest run src/__tests__/purchase-order-receive.test.ts src/__tests__/jobs-consume-material.test.ts src/__tests__/stock-movement-ledger.test.ts`
  - ieșire: 0
  - rezultate: 3 fișiere, 9 teste, toate trecute.

## Verificări relevante MIS-007
- Comandă: `npx vitest run src/__tests__/purchase-order-receive.test.ts src/__tests__/jobs-consume-material.test.ts`
- Ieșire: 0
- Rezultat: 2 fișiere, 6 teste, toate trecute.
- Observație: este validat defectul de recepție dublată și fluxul de consum de materiale, dar nu este o reconciliere completă a întregului inventar.

## MIS-010 – Remediere atomică a Stock Movement Ledger
- Scop: remedia defectele de idempotency și reconciliere identificate în auditul MIS-009, fără a declara complet un registru care nu este încă validat pe toate fluxurile de stoc.
- Implementat:
  - cheile de idempotency sunt generate și validate înainte de orice modificare a soldului;
  - crearea mișcării și actualizarea soldului apar în aceeași tranzacție, cu `idempotencyKey` verificat înainte de decrementare/incrementare;
  - reutilizarea aceleiași chei cu payload diferit este respinsă explicit;
  - răspunsul de audit separă explicit `Material` de `InventoryItem`, iar cazul fără sold inițial este marcat ca `history incomplete` în loc de discrepanță certă;
  - testele de regresie validează retry identic, payload conflict, rollback la scriere eșuată și auditul separat.
- Documentat și neexecutat:
  - migrarea de unicitate pentru `stock_movements.idempotencyKey` este creată în `prisma/migrations/20261029120000_add_stock_movement_idempotency_unique/migration.sql`; nu a fost aplicată pe nicio bază de date.
- Limitări rămase:
  - ajustările manuale, returnările, anulările și sincronizările externe nu sunt integrate și validate ca fluxuri de ledger complete;
  - reconcilierea completă a inventarului necesită solduri inițiale verificabile și evoluția completă a tuturor tipurilor de mișcare.
- Verificare relevantă:
  - comandă: `Set-Location 'E:\sanduta.art'; npx vitest run src/__tests__/stock-movement-ledger.test.ts src/__tests__/purchase-order-receive.test.ts src/__tests__/jobs-consume-material.test.ts --run`
  - ieșire: 0
  - rezultat: 3 fișiere, 14 teste, toate trecute.
- Verdict: `READY FOR REVIEW` pentru subsetul atomic de ledger și stoc, dar nu pentru completitudinea generală a inventarului la toate tipurile de mișcare.
