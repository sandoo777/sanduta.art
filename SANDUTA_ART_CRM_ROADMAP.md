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

**Ultimul reper dovedit:** `CRM-035` — regresia Edit Echipament remediată (încărcare detalii complete la edit, eliminare opțiuni incompatibile `test/Test 2`, teste țintite PASS).  
**Task activ imediat:** `CRM-040` — coada zilnică de comenzi.  
**Progres total roadmap:** `4/11 DONE`, `1/11 IN PROGRESS`, `1/11 NEXT`, `5/11 TODO`.
**Checkpoint transversal de închis:** `CRM-005` — includerea corecțiilor recente în commit-uri selective, fără alterarea indexului/worktree.  
**Problema tehnică amânată:** `TECH-010` — istoric migrări Prisma nefuncțional; trebuie rezolvat înainte de deployment/migrări automate.

## Roadmap prioritar

| ID | Task și scop | Stare | Criteriu de finalizare |
|---|---|---|---|
| **CRM-005** | Siguranță Git și checkpoint pe remote privat | 🔄 IN PROGRESS | Snapshot Git protejat; schimbările recente revizuite și commit-uite selectiv; push privat confirmat; niciun secret; working tree existent păstrat. Snapshot-ul este protejat, dar modificările ulterioare E2E nu au un commit confirmat. |
| **CRM-010** | Quick Order: client, produse, preț, confirmare | ✅ DONE (API/test) | Flux implementat în `/operator/orders/new`; test E2E pe baza izolată confirmă creare, preț, listare, producție. Acceptanța UX în browser este separată, la CRM-030. |
| **CRM-020** | Fiabilitate: idempotency + concurență + numere comenzi | ✅ DONE (scope testat) | E2E a raportat PASS pentru replay, concurență și unicitate; păstrarea mecanismului existent de numerotare. Extinderea acoperirii se face doar când apar cazuri reale. |
| **CRM-030** | Validare practică în browser pentru operator | ✅ DONE | Flux validat în browser: căutare/creare client, adăugare 2 produse, calcul quote, salvare comandă, deschidere detalii comandă, navigare înapoi între pași; fără regresii detectate în scope-ul testat. |
| **CRM-035** | Equipment Regression Recovery (Edit Echipament) | ✅ DONE | La deschiderea editării se încarcă datele complete ale echipamentului prin endpoint pe ID; selectorul „Metoda tipar” nu mai include tipuri custom incompatibile cu enum-ul de echipament; teste țintite pentru hook și tab-uri PASS. |
| **CRM-040** | Coada zilnică de comenzi | ⬜ NEXT | Listare, filtrare, căutare, termen, responsabil și status, reutilizând Orders existent; operatorul găsește și actualizează comanda fără circuit paralel. |
| **CRM-050** | Pricing comercial real | ⬜ TODO | Pentru produsele prioritare, costurile și prețurile se calculează conform regulilor existente; discounturile și excepțiile sunt autorizate, explicabile și testate. |
| **CRM-060** | Predare comandă către producție | ⬜ TODO | Comanda confirmată este vizibilă pentru producție, cu fișier/observații, sarcini și tranziții valide; evitarea dublării joburilor. |
| **CRM-070** | Materiale, stoc și aprovizionare conectate la comandă | ⬜ TODO | Verificare disponibilitate, consum/rezervare, necesar materiale și legare la Purchasing, prin modulele deja existente. |
| **CRM-080** | Unificarea intrărilor online/offline | ⬜ TODO | Comenzile online și offline apar în același flux CRM și folosesc modelul și regulile comune. |
| **CRM-090** | Stabilizare pentru utilizare zilnică / release | ⬜ TODO | Teste de regresie relevante, roluri și audit, backup, fluxuri critice verificate, problemele de deployment rezolvate. |

## Probleme tehnice și lucrări amânate

| ID | Situație | Regulă |
|---|---|---|
| **TECH-010** | ⚠️ Migrarea `20261029120000_add_stock_movement_idempotency_unique` eșuează pe test din cauza lipsei `stock_movements`; E2E a fost executat după `prisma db push --accept-data-loss` pe `sanduta_test`. | Nu blochează imediat smoke test-ul UI. **Blochează însă încrederea într-un deployment reproductibil.** Fără `migrate deploy`, `db push`, `--accept-data-loss`, reset sau schimbări Prisma fără aprobare distinctă. |
| **TECH-020** | ⏸️ Erori TypeScript globale preexistente | Se remediază la nevoie pe aria schimbată; baseline separat înainte de release. Nu se refactorizează tot proiectul acum. |
| **TECH-030** | ⏸️ Extinderea suitelor DB-backed | Se rulează doar când taskul o cere, pe `127.0.0.1:5434/sanduta_test`, cu gardă de identitate și cleanup. |

## Reguli nenegociabile

1. **Preservarea funcționalităților existente**: inspectează implementarea și dependențele înainte de edit; extinde, nu rescrie; testează regresiile relevante.
2. **Un singur task activ** și cel mult un blocaj transversal de siguranță; fără audituri globale la fiecare cerere.
3. **O singură sursă de progres**: acest fișier. Nu modifica automat `ROADMAP_MIS.md`.
4. **Fără operații Git destructive**: nu `reset`, `restore`, `clean`, `stash`, `read-tree`; nu stage global; nu push public; verifică fiecare commit.
5. **Fără operații DB/migrări neautorizate**: `prisma db push` (mai ales `--accept-data-loss`), `migrate deploy`, reset, `TRUNCATE`, operații masive sau conexiuni 5432 sunt interzise fără aprobare explicită. Testele de scriere sunt permise doar când sunt autorizate separat și izolate.
6. **Nu declara PASS** pentru teste neexecutate sau rezultate doar inferate din cod.
7. **Nicio funcție existentă nu se șterge, dezactivează sau înlocuiește incompatibil** fără aprobare.

## Formatul scurt de raportat la fiecare task

```text
ROADMAP: CRM-___ | STATUS: DONE / IN PROGRESS / BLOCKED
PROGRES: X/Y taskuri prioritare acceptate
REALIZAT: ... (maxim 2 rânduri)
TESTE: PASS n / FAIL n / SKIPPED n
REGRESII: none detected in tested scope / details
GIT: commit SHA sau NOT_COMMITTED
BLOCAJ: none / descriere
URMATORUL: CRM-___ — [acțiune unică]
```

**Actualizare:** după fiecare task modifică doar starea acelui ID, proba de acceptanță și `Ultimul reper` / `Task activ`. Nu rescrie tot roadmap-ul și nu genera rapoarte de lungime mare.
