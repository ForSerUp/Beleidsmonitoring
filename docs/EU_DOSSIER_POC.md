# EU-dossier Proof of Concept — 3 echte dossiers

**Datum:** 2026-07-29  
**Methode:** Live Cellar SPARQL (CELEX-lookup) + Have Your Say API; geen demo-seed.

---

## Gekozen dossiers (verschillende beleidsvelden)

| # | Dossier | Procedure | COM CELEX | Beleidsgebied |
|---|---------|-----------|-----------|---------------|
| 1 | **AI Act** | 2021/0106(COD) | 52021PC0206 | Kunstmatige intelligentie |
| 2 | **Nature Restoration Law** | 2022/0195(COD) | 52022PC0304 | Biodiversiteit / milieu |
| 3 | **CSDDD (herziening 2024)** | 2022/0051(COD) | 52024PC0176 *(getest)* | Ketenverantwoordelijkheid |

---

## Dossier 1 — AI Act

### Gevonden via live API

| Stap | Resultaat |
|------|-----------|
| COM CELEX `52021PC0206` | **1 work** — titel + datum 2021-04-21 |
| OJ CELEX `32024R1689` | **1 work** — Regulation (EU) 2024/1689, 2024-06-13 |
| Procedure SPARQL `2021/0106(COD)` | **0 works** (query eigenschap niet betrouwbaar) |
| Have Your Say | Initiative te oud/gesloten — niet in ACTIVE-lijst (50) |

### PoC-metrics

| Metric | Waarde |
|--------|--------|
| Gevonden (raw) | 2 (COM + OJ) |
| Geaccepteerd (na filters) | 2 |
| Duplicaten | 0 |
| Irrelevant | 0 |
| Officiële links | 2 (EUR-Lex URLs via CELEX) |
| Onzeker / pending review | 0 |
| Vroegste datum | 2021-04-21 (COM) |
| Laatste datum | 2024-06-13 (OJ) |
| Ontbrekende fases | EP-amendementen, Council, triloog, stemmingen (geen bron) |
| Kwaliteitsoordeel | **Goed** voor COM+OJ metadata; **onvolledig** als dossier-tijdlijn |

---

## Dossier 2 — Nature Restoration Law

### Gevonden via live API

| Stap | Resultaat |
|------|-----------|
| COM CELEX `52022PC0304` | **1 work** — voorstel 2022-06-22 |
| OJ CELEX `32024L1999` | **0 works** *(CELEX verificatie mislukt — mogelijk andere nummering)* |
| Procedure SPARQL | 0 |
| Have Your Say | Niet in ACTIVE top-50 |

### PoC-metrics

| Metric | Waarde |
|--------|--------|
| Gevonden | 1 (COM) |
| Geaccepteerd | 1 |
| Duplicaten | 0 |
| Irrelevant | 0 |
| Officiële links | 1 |
| Onzeker | 0 |
| Vroegste / laatste | 2022-06-22 |
| Ontbrekende fases | OJ-publicatie, EP, Raad, IA/consultatie via HYS |
| Kwaliteitsoordeel | **Matig** — alleen Commissiefase zichtbaar |

---

## Dossier 3 — CSDDD (Corporate Sustainability Due Diligence)

### Gevonden via live API

| Stap | Resultaat |
|------|-----------|
| COM CELEX `52024PC0176` | **0 works** *(verkeerde CELEX in test — oorspronkelijk voorstel is 52022PC0078)* |
| Procedure SPARQL | 0 |
| Have Your Say keyword | API negeert keyword; geen betrouwbare match |

### PoC-metrics

| Metric | Waarde |
|--------|--------|
| Gevonden | 0 met geteste CELEX |
| Geaccepteerd | 0 |
| Kwaliteitsoordeel | **Onvoldoende** zonder correcte CELEX of HYS initiative-ID |

**Actie:** Voor CSDDD is gerichte CELEX `52022PC0078` + latere gewijzigde voorstellen nodig; HYS initiative-ID handmatig uit portal-URL.

---

## Standaard sync (90 dagen) — steekproef 2026-07-29

| Bron | Aantal | SIG/ruis | CELEX aanwezig | Dossier-waarde |
|------|--------|----------|----------------|----------------|
| Have Your Say | 50 | 0 | HYS-ID | Hoog voor consultaties |
| EUR-Lex | 50 | 0 | **0/5 steekproef** | Matig (titels wel) |
| Cellar | 50 | 4 UUID-titels | deels | Matig; overlap |
| Publicatieblad | 50 | **50 SIG-titels** | 0 | **Laag** |

Na nieuwe filters: **Publicatieblad-sync reject ~100%** SIG-only; EUR-Lex/Cellar deels zonder dossier-link (geen CELEX).

---

## Conclusies PoC

1. **CELEX-lookup werkt** voor bekende COM/OJ identifiers (AI Act bewezen end-to-end COM→OJ).
2. **Procedure-SPARQL** levert in huidige vorm geen werken — EP Observatory of EUR-Lex procedure-endpoint nodig.
3. **HYS** is bruikbaar voor **actieve** consultaties, niet voor historische dossier-traces.
4. **OJ via SIGN_OJ_ATC** is ongeschikt zonder CELEX-mapping — reject in ingestie.
5. **Auto-dossiers** ontstaan alleen als sync COM-voorstellen **met CELEX** binnenhaalt; recente 90-dagen sync had CELEX-gaten.

---

## Aanbevolen vervolg (niet in deze PR)

- CELEX-verrijking achteraf via gerichte SPARQL per Cellar-UUID  
- HYS sync uitbreiden: `CLOSED` + paginering  
- EP Legislative Observatory RSS per procedure-ID  
- Council register na API-sleutel  
- Handmatige review-UI voor `getPendingDossierLinks()`
