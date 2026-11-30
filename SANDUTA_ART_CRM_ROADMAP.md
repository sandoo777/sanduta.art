# SANDUTA.ART — Roadmap de execuție CRM/MIS

**Versiune:** 1.0 — 21 noiembrie 2026  
**Branch de lucru:** `feature/materials-seed`  
**Scop:** utilizare zilnică în tipografie, fără regresii în funcționalitățile existente.  
**Separat de:** `ROADMAP_MIS.md` și reperele de arhitectură `ARCH-*`.

## Legendă

- ✅ **DONE** — obiectiv demonstrat prin probele specificate; nu garantează testarea tuturor dependențelor.
- 🔄 **IN PROGRESS** — parțial realizat, există pași de închidere.
- ⬜ **TODO** — neînceput în acest roadmap (poate exista cod anterior care trebuie reutilizat).
- ⏸️ **DEFERRED** — amânat intenționat până devine necesar.
- ⚠️ **BLOCKED** — necesită decizie / remediere înainte de etapa indicată.

## Status global

**Ultimul reper dovedit:** `CRM-035` — persistența echipamentelor este realiniată la coloanele JSONB existente; GET/PATCH/validări/tipuri validate prin 33 teste.  
**Task activ imediat:** `CRM-050` — calculator comercial de prețuri (în analiză); CRM-040 AWAITING_USER_TEST.  
**Progres total roadmap:** `5/11 DONE`, `1/11 IN PROGRESS`, `0/11 NEXT`, `5/11 TODO`, `0/11 BLOCKED`.
**Checkpoint transversal de închis:** `CRM-005` — includerea corecțiilor recente în commit-uri selective, fără alterarea indexului/worktree.  
**Problema tehnică amânată:** `TECH-010` — istoric migrări Prisma nefuncțional; trebuie rezolvat înainte de deployment/migrări automate.

## Roadmap prioritar

| ID | Task și scop | Stare | Criteriu de finalizare |
|---|---|---|---|
| **CRM-005** | Siguranță Git și checkpoint pe remote privat | 🔄 IN PROGRESS | Snapshot Git protejat; schimbările recente revizuite și commit-uite selectiv; push privat confirmat; niciun secret; working tree existent păstrat. Snapshot-ul este protejat, dar modificările ulterioare E2E nu au un commit confirmat. |
| **CRM-010** | Quick Order: client, produse, preț, confirmare | ✅ DONE (API/test) | Flux implementat în `/operator/orders/new`; test E2E pe baza izolată confirmă creare, preț, listare, producție. Acceptanța UX în browser este separată, la CRM-030. |
| **CRM-020** | Fiabilitate: idempotency + concurență + numere comenzi | ✅ DONE (scope testat) | E2E a raportat PASS pentru replay, concurență și unicitate; păstrarea mecanismului existent de numerotare. Extinderea acoperirii se face doar când apar cazuri reale. |
| **CRM-030** | Validare practică în browser pentru operator | ✅ DONE | Flux validat în browser: căutare/creare client, adăugare 2 produse, calcul quote, salvare comandă, deschidere detalii comandă, navigare înapoi între pași; fără regresii detectate în scope-ul testat. |
| **CRM-035** | Equipment Regression Recovery (Edit Echipament) | ✅ DONE | Coloanele JSONB existente sunt realiniate în Prisma; GET/PATCH citește și persistă `speedProfiles`, `maintenanceComponents`, `tonerConsumables`; câmpurile lipsă din request nu sunt suprascrise; 33 teste relevante PASS. |
| **CRM-035-PERSISTENCE** | ✅ DONE | Coloanele reale în `sanduta:5432` sunt JSONB și compatibile; migrarea istorică nu are înregistrare `_prisma_migrations`, dar nu este necesară o migrație suplimentară pentru coloanele existente; nicio operație DB de scriere nu a fost executată. |
| **CRM-040** | Coada zilnică de comenzi | 👁️ AWAITING_USER_TEST | Afișarea listei confirmată vizual provizoriu. Filtrele, termenul, responsabilul, urgente/întârziate, resetarea și deschiderea detaliilor rămân de verificat înainte de lansare. Îmbunătățirile UI se amână pentru polish. |
| **CRM-050** | Pricing comercial real | 🔄 IN PROGRESS (analiză) | Există motor configurator, quote offline și costuri de producție; urmează propunerea unui increment care unifică senza destrucție și păstrează lock-ul de preț al comenzilor. Nu este începută implementarea. |

## EQP V1 — Constructorul de Echipamente

**Progres EQP confirmat:** 40% (`EQP-010` + `EQP-020` + `EQP-025A` + `EQP-025A.1`).  
**Progres EQP țintă EQP-025B.1:** 46% după migrație, teste în DB izolată și acceptare utilizator.

| ID | Pondere | Task | Stare |
|---|---:|---|---|
| **EQP-010** | 10% | Audit funcțional Digital Sheet și echipamente | ✅ DONE |
| **EQP-020** | 15% | Bază tipuri și înțelegere domeniu | ✅ DONE |
| **EQP-025A** | 15% | Biblioteca de tipuri + afișare în arbore | ✅ DONE |
| **EQP-025A.1** | — | Consolidare navigare Echipamente cu taburi Utilaje/Bibliotecă | ✅ DONE |
| **EQP-025B** | 20% | Persistență configurabilă și gestionare catalog | 🔄 IN PROGRESS |
| **EQP-025B.1** | — | Biblioteca persistentă de tipuri EQP | 👁️ AWAITING_USER_TEST |
| **EQP-025C** | 20% | Constructor parametrizat per tip | ⬜ TODO |
| **EQP-025D** | 10% | Migrare/legare echipamente fizice existente | ⬜ TODO |
| **EQP-030** | 5% | Integrare în calculator și producție | ⬜ TODO |
| **EQP-090** | 5% | Validare finală și lansare | ⬜ TODO |

**Regulă EQP-025A:** catalogul este declarativ și consultativ; nu reprezintă utilaje fizice, nu modifică Prisma și nu este tratat ca persistență finală.

## MASTER — Modulul Echipamente

**Task activ:** `EQP-025B.1` — Bibliotecă persistentă și CRUD pentru tipuri de echipamente.  
**Progres confirmat finalizat:** `15%` (`EQP-010` 5% + `EQP-020` 5% + `EQP-025A` 5%).  
**Progres curent:** `15% confirmat`; `EQP-025B.1` rămâne în `AWAITING_USER_TEST` și nu adaugă procente înainte de acceptare.  
**Next target:** `25%` după acceptarea EQP-025B.1.

| ID | Pondere | Task | Stare |
|---|---:|---|---|
| **EQP-010** | 5% | Audit echipamente | ✅ DONE |
| **EQP-020** | 5% | Research, arhitectură și clasificare | ✅ DONE |
| **EQP-025A** | 5% | Arbore tipuri și navigare | ✅ DONE |
| **EQP-025B.1** | 10% | Bibliotecă persistentă și CRUD | 👁️ AWAITING_USER_TEST |
| **EQP-025B.2** | 10% | Bibliotecă de câmpuri | ⬜ TODO |
| **EQP-025B.3** | 10% | Constructor de șabloane și versionare | ⬜ TODO |
| **EQP-025C** | 15% | Formulare dinamice | ⬜ TODO |
| **EQP-025D** | 10% | Profile tehnice/economice | ⬜ TODO |
| **EQP-030** | 15% | Cele 7 categorii de utilaje existente | ⬜ TODO |
| **EQP-070** | 10% | Compatibilități, consumabile, costuri și integrare producție | ⬜ TODO |
| **EQP-090** | 5% | Teste finale, migrare controlată și acceptare | ⬜ TODO |

**TOTAL MASTER:** `100%` (5 + 5 + 5 + 10 + 10 + 10 + 15 + 10 + 15 + 10 + 5 = 100).  
**Regulă de progres:** procentele se acordă numai după teste automate relevante și acceptare manuală explicită. Tipurile rămân separate de utilajele fizice și metodele de tipar; finisările rămân într-un compartiment separat.  
**Nu se începe EQP-025B.2** până la închiderea EQP-025B.1. Nu se execută migrații neautorizate sau operațiuni de ștergere a datelor existente.
