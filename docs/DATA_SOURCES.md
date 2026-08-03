# Databronnen voor monitoring van Nederlandse politieke en overheidsdocumenten

**Versie:** 2026-07-29  
**Doel:** Inventarisatie van echte, verifieerbare publieke databronnen en API’s als basis om demo/seed-data later te vervangen.  
**Scope:** Officiële en semi-officiële bronnen voor Kamerstukken, bekendmakingen, wetgeving, consultaties, Woo-documenten en gerelateerde beleidsfeeds.

> **Methodiek:** URLs en API’s zijn waar mogelijk geverifieerd via officiële documentatie en live HTTP-checks (juli 2026). Items die niet hard bevestigd konden worden, staan expliciet als **onzeker**. Er zijn geen niet-bestaande API’s verzonnen.

## Implementatiestatus (juli 2026)

| Item | Status | Bestand(en) |
|---|---|---|
| PDF/tekst-extractie Tweede Kamer-bijlagen | **Geïmplementeerd** — `/Document({id})/resource` wordt opgehaald; PDF via `pdf-parse` (eerste 25 pagina’s), `text/plain`/`text/html` direct; overige contenttypes blijven gekoppeld zonder extractie | `src/lib/sources/tweede-kamer-resource.ts` (`enrichDocumentWithResourceText`) |
| BWB / wetten.nl adapter | **Geïmplementeerd** — SRU tegen `zoekservice.overheid.nl/sru/Search?x-connection=BWB`, geverifieerd met live `explain`- en `searchRetrieve`-calls (147.588 records in BWB Repository, juli 2026) | `src/lib/sources/bwb.ts` |
| Incrementele SyncFeed Tweede Kamer | **Geïmplementeerd** — Atom-feed met `skiptoken`-cursor, persistent in `.data/tk-syncfeed.json`; eerste run "bootstrapt" via gallop/binary search naar ~30 dagen terug i.p.v. de volledige historie (2008–nu) te verwerken; valt terug op OData bij fouten | `src/lib/sources/tweede-kamer-syncfeed.ts`, aansturing in `src/lib/sources/adapters.ts` |

---

## Inhoudsopgave

1. [Samenvatting & prioriteiten](#1-samenvatting--prioriteiten)
2. [Tweede Kamer Open Data](#2-tweede-kamer-open-data)
3. [Eerste Kamer](#3-eerste-kamer)
4. [Officiële Bekendmakingen / KOOP SRU](#4-officiële-bekendmakingen--koop-sru)
5. [Internetconsultatie.nl](#5-internetconsultatienl)
6. [Rijksoverheid.nl](#6-rijksoverheidnl)
7. [Overige relevante bronnen](#7-overige-relevante-bronnen)
8. [Architectuuraanbeveling DocumentSourceAdapter](#8-architectuuraanbeveling-documentsourceadapter)
9. [Bronnenmatrix](#9-bronnenmatrix)

---

## 1. Samenvatting & prioriteiten

| Prioriteit | Bron | Publieke API | Waarom |
|---|---|---|---|
| **Hoog** | Tweede Kamer OData v5 + SyncFeed | Ja | Rijkste parlementaire dataset; zoeken én incrementele sync |
| **Hoog** | KOOP SRU (`repository.overheid.nl`) | Ja | Staatsblad, Staatscourant, Tractatenblad, lokale bladen, parlementaire stukken via zoek.officielebekendmakingen.nl |
| **Hoog** | Wetten.nl / BWB SRU | Ja | Geconsolideerde wet- en regelgeving + wijzigingsdetectie |
| **Medium** | Internetconsultatie REST + RSS | Gedeeltelijk | Vroege signalen in wetgevingsproces |
| **Medium** | Wetgevingskalender SRU (`wgk` / `eur`) | Ja | Voortgang NL-regelgeving & EU-implementatie |
| **Medium** | open.overheid.nl (via SRU/repository) | Gedeeltelijk | Woo-documenten; consumer-API minder eenduidig dan aanlever-API |
| **Medium** | Rijksoverheid RSS (nieuws) | Gedeeltelijk | Alleen nieuws/agenda; documenten verhuisd naar open.overheid.nl |
| **Laag** | LiDO (Linked Data Overheid) | Gedeeltelijk | Relaties tussen publicaties; deels auth vereist |
| **Laag** | OpenKamer / tkapi | Nee (hergebruik) | Handige client/wrapper, geen primaire bron |
| **Laag** | Parlement.com | Nee | Geen publieke API; auteursrecht |
| **Laag** | Eerste Kamer eigen API | Nee | Geen open-data-API; wel parlementaire stukken via KOOP/zoek |
| **Optioneel** | EUR-Lex / Cellar | Ja | EU-beleid relevant voor NL-implementatie |

---

## 2. Tweede Kamer Open Data

### Officiële naam
Open Data Portaal van de Tweede Kamer der Staten-Generaal (Gegevensmagazijn)

### Website / documentatie
- Portaal: https://opendata.tweedekamer.nl/
- Introductie: https://opendata.tweedekamer.nl/documentatie/introductie
- OData: https://opendata.tweedekamer.nl/documentatie/odata-api
- SyncFeed: https://opendata.tweedekamer.nl/documentatie/syncfeed-api
- Informatiemodel: https://opendata.tweedekamer.nl/documentatie/informatiemodel
- Disclaimer: https://opendata.tweedekamer.nl/disclaimer
- Migratienieuws OData v5: https://opendata.tweedekamer.nl/nieuws/nieuwe-versie-odata-api

### Publieke API
**Ja** — twee API’s: OData (zoeken) en SyncFeed (synchronisatie).

### Authenticatie
**Geen** — gratis, zonder registratie (disclaimer van toepassing).

### Dataformaten
| API | Formaat | Protocol |
|---|---|---|
| OData | JSON | OData v4 |
| SyncFeed | XML (Atom 1.0) | SyncFeed 2.0 |
| Resources | binaire bestanden (PDF e.d.) via `/resource` | HTTP GET |

### Base URLs (geverifieerd juli 2026)

| Doel | URL | Status juli 2026 |
|---|---|---|
| **OData v5 (aanbevolen)** | `https://gegevensmagazijn.tweedekamer.nl/OData/v5` | Live (200) |
| OData v4/2.0 (legacy) | `https://gegevensmagazijn.tweedekamer.nl/OData/v4/2.0` | Nog live, maar uitfasering aangekondigd |
| SyncFeed | `https://gegevensmagazijn.tweedekamer.nl/SyncFeed/2.0` | Live; **wijzigt niet** bij OData-migratie |
| Metadata v5 | `https://gegevensmagazijn.tweedekamer.nl/OData/v5/$Metadata` | Live |

> **Migratie:** Volgens het nieuwsbericht is OData v5 beschikbaar vanaf 12 juni (aangekondigd 2025), met nieuwe attribuutnamen. De oude URL zou vanaf **1 oktober** stoppen. In juli 2026 reageren **beide** versies nog. **Integreer op v5**; verifieer de exacte cut-off-datum opnieuw vóór productie. Documentatiepagina’s noemen soms nog v4/2.0 — volg het migratiebericht en `$Metadata`.

### Beschikbare entiteiten (OData v5 service root, geverifieerd)

**Parlementair proces:** `Activiteit`, `ActiviteitActor`, `Agendapunt`, `Besluit`, `Stemming`, `Zaak`, `ZaakActor`, `Vergadering`, `Verslag`, `Toezegging`, `ToegezegdAan`, `Reservering`, `Zaal`

**Documenten:** `Document`, `DocumentActor`, `DocumentVersie`, `DocumentPublicatie`, `DocumentPublicatieMetadata`, `Kamerstukdossier`

**Actor/organisatie:** `Persoon` (+ contact/loopbaan/nevenfunctie/reis/geschenk/onderwijs), `Commissie` (+ zetels/vacatures), `Fractie` (+ zetels/vacatures)

### Documentsoorten (entiteit `Document.Soort`, selectie)
Moties, amendementen, wetsvoorstellen, MvT, nota’s van wijziging, schriftelijke vragen/antwoorden, brieven (regering/Kamer/commissie), verslagen (AO, commissiedebat, wetgevingsoverleg, …), agenda’s, stemmingslijsten, stenogrammen, initiatiefnota’s, rapporten, EU-voorstellen, enz. Zie https://opendata.tweedekamer.nl/documentatie/document.

Data in het Gegevensmagazijn vanaf ca. **1 september 2008** (Parlis).

### Zoeken / filteren (OData)

Standaard OData-queryopties:

| Parameter | Functie |
|---|---|
| `$filter` | Filter op attributen (`eq`, `ne`, `gt`, `lt`, `ge`, `le`, `and`/`or`/`not`, `contains`, `startswith`, `endswith`, datumfuncties) |
| `$select` | Beperk velden |
| `$expand` | Gerelateerde entiteiten |
| `$orderby` | Sortering (`asc`/`desc`) |
| `$top` / `$skip` | Paginering |
| `$count` | Totaaltelling |
| `$format` | Metadataniveau (`none` / `minimal` / `full`) |

**Belangrijk:** filter altijd op `Verwijderd eq false` (placeholders van verwijderde entiteiten blijven bestaan).

**Voorbeelden (v5 — attribuutnamen kunnen afwijken van oude docs):**

```http
GET https://gegevensmagazijn.tweedekamer.nl/OData/v5/Document?$filter=Verwijderd eq false&$top=50&$orderby=Datum desc
GET https://gegevensmagazijn.tweedekamer.nl/OData/v5/Zaak?$filter=Verwijderd eq false and Soort eq 'Motie'
GET https://gegevensmagazijn.tweedekamer.nl/OData/v5/Document(guid)/resource
GET https://gegevensmagazijn.tweedekamer.nl/OData/v5/Commissie?$filter=Verwijderd eq false&$select=NaamNL,Afkorting
```

Datum-/type-/organisatiefilters: via attributen zoals `Datum`, `Soort`, `Kamer` (v5; voorheen o.a. `Organisatie`/`Kamer` — check `$Metadata`).

### SyncFeed — incrementele sync

| Eindpunt | Doel |
|---|---|
| `/SyncFeed/2.0/Feed` | Change-feed over tijd |
| `/SyncFeed/2.0/Entiteiten/{id}` | Enkele entiteit |
| `/SyncFeed/2.0/Resources/{id}` | Bestand bij entiteit |

Parameters o.a.: `category=` (entiteitsoort), `skiptoken=`, `content=internal|external`.

- Max. **250** entiteiten per feedpagina; volg Atom `link rel="next"`.
- Hervat met `skiptoken` / laatst verwerkte entry.
- Voorbeeld: `https://gegevensmagazijn.tweedekamer.nl/SyncFeed/2.0/Feed?category=Document`

### Rate limits / ToS
- Geen vast gepubliceerd numeriek quotum.
- Disclaimer: bandbreedte kan per **IP** worden beperkt; IP’s worden alleen voor kwaliteitsbewaking gebruikt.
- Geen aansprakelijkheid voor fouten/omissies; data kan wijzigen of verdwijnen.
- Bron: https://opendata.tweedekamer.nl/disclaimer

### Geschiktheid

| Zoeken | Incrementele sync | Full-text | Metadata |
|---|---|---|---|
| Uitstekend (OData) | Uitstekend (SyncFeed) | Beperkt in API (metadata + download); geen Elasticsearch-achtige full-text over PDF | Uitstekend |

### Integratieprioriteit
**Hoog**

---

## 3. Eerste Kamer

### Officiële naam
Eerste Kamer der Staten-Generaal

### Website / docs
- Website: https://www.eerstekamer.nl/
- FAQ TK Open Data: https://opendata.tweedekamer.nl/veelgestelde-vraag/zijn-er-ook-data-van-de-eerste-kamer-der-staten-generaal-beschikbaar
- Datarequest (afgewezen): https://data.overheid.nl/community/datarequest/open-data-eerste-kamer

### Publieke API
**Nee** — er is geen equivalent van het Tweede Kamer Open Data Portaal.

### Authenticatie
n.v.t.

### Wat wél beschikbaar is
- **Parlementaire publicaties** van de Eerste Kamer via **zoek.officielebekendmakingen.nl** / KOOP SRU (Kamerstukken, Handelingen, Kamervragen, agenda’s e.d.).
- Website-inhoud (wetsvoorstellen, stemmingen); geen gedocumenteerde machineleesbare sync-API.
- URL’s op `api.eerstekamer.nl/...` lijken **CMS-/pagina-URL’s**, geen open developer-API (**onzeker** of er interne JSON-endpoints bestaan; niet officieel gedocumenteerd — niet als product-API behandelen).

### Geschiktheid

| Zoeken | Sync | Full-text | Metadata |
|---|---|---|---|
| Via KOOP SRU (parlementair) | Via KOOP `dt.modified` | Via KOOP `cql.textAndIndexes` | Via KOOP metadata |

### Integratieprioriteit
**Laag** als aparte adapter; **hoog** als onderdeel van KOOP/zoek.officielebekendmakingen (parlementaire collectie). Scraping van eerstekamer.nl wordt afgeraden (geen ToS-vriendelijke bulkbron).

---

## 4. Officiële Bekendmakingen / KOOP SRU

### Officiële naam
Officiële bekendmakingen / Officiële Publicaties (beheer: **KOOP** / Logius)

### Website / documentatie
- Portaal: https://www.officielebekendmakingen.nl/
- Zoeken: https://zoek.officielebekendmakingen.nl/
- Hergebruik & API-info: https://www.overheid.nl/help/officiele-bekendmakingen/bestanden-en-hergebruik
- KOOP over bekendmakingen: https://www.koopoverheid.nl/officiele-overheidspublicaties/officiele-bekendmakingen
- Handleiding SRU 2.0: link vanaf hergebruik-pagina (actuele PDF); nieuws v1.4: https://www.koopoverheid.nl/actueel/nieuws/2025/06/02/nieuwe-handleiding-sru-2.0-v1.4-beschikbaar
- SRU-standaard/XSD: https://standaarden.overheid.nl/sru
- Instructie collectie OP: https://www.koopoverheid.nl/documenten/2021/02/09/handleiding-voor-het-uitvragen-van-de-collectie-officiele-publicaties

### Publieke API
**Ja** — SRU 2.0 (Search/Retrieve via URL) met CQL.

### Authenticatie
**Geen** voor zoeken/ophalen via SRU (fair use).

### Dataformaten
- SRU-response: **XML**
- Publicaties zelf: **PDF/A** (authentiek), plus vaak HTML, XML, ODT
- Permanente URL-patronen bekendmakingen:  
  `https://zoek.officielebekendmakingen.nl/[blad]-[jaargang]-[nummer].html`  
  (parlementaire deeplinks kunnen incidenteel wijzigen)

### Base / voorbeeld-endpoints (geverifieerd)

```http
GET https://repository.overheid.nl/sru?operation=explain&version=2.0
GET https://repository.overheid.nl/sru?operation=searchRetrieve&version=2.0&query=c.product-area==officielepublicaties&maximumRecords=1
```

Historisch ook: `zoek.officielebekendmakingen.nl/sru/Search` met `x-connection=oep` (oudere docs). **Voorkeur huidige praktijk:** `https://repository.overheid.nl/sru`.

### Documenttypen / collectie
Via product-area `officielepublicaties` o.a.:
- **Staatsblad** (stb)
- **Staatscourant** (stcrt)
- **Tractatenblad** (trb)
- Gemeenteblad, provinciaal blad, waterschapsblad, blad gemeenschappelijke regeling
- **Parlementaire** stukken (Kamerstukken, Handelingen, Kamervragen, agenda’s) — vindbaar op zoek.officielebekendmakingen.nl; formeel géén “officiële bekendmaking” volgens Bekendmakingswet, wel in dezelfde zoekinfrastructuur

Sinds handleiding SRU 2.0 v1.4 (juni 2025): aparte SRU-collectie **lokale bekendmakingen is uitgefaseerd**; gebruik de collectie officiële publicaties.

### Zoeken / filteren (CQL, voorbeelden)

```http
# Recent gewijzigd
.../sru?operation=searchRetrieve&version=2.0&query=(c.product-area==officielepublicaties and dt.modified>=2026-07-01)&maximumRecords=50

# Full-text
.../sru?query=(c.product-area==officielepublicaties and cql.textAndIndexes=klimaat)

# Organisatie / creator
.../sru?query=(c.product-area==officielepublicaties and dt.creator=="Ministerie van Economische Zaken")
```

Paginering: `startRecord`, `maximumRecords`. Facetten o.a. via `facetLimit` (zie handleiding).

### Rate limits / ToS
- Bulk via API **heeft voorkeur** boven scraping.
- Extensieve scraping wordt afgeraden (belasting site).
- Fair use policy op de webservice (details in handleiding).
- Geen auteursrecht op wetten/besluiten/verordeningen (Auteurswet art. 11), tenzij anders aangegeven; privacygevoelige content (`/noindex/`) met zorg hergebruiken.

### Geschiktheid

| Zoeken | Incrementele sync | Full-text | Metadata |
|---|---|---|---|
| Uitstekend | Goed via `dt.modified` + paginering | Goed (`cql.textAndIndexes`) | Uitstekend (+ links naar PDF/XML) |

### Integratieprioriteit
**Hoog**

---

## 5. Internetconsultatie.nl

### Officiële naam
Internetconsultatie (Overheid.nl)

### Website / docs
- Site: https://www.internetconsultatie.nl/ / https://internetconsultatie.nl/
- RSS-info: https://www.internetconsultatie.nl/rss
- Vermelding REST op data.overheid.nl datarequest: https://data.overheid.nl/community/datarequest/268

### Publieke API
**Gedeeltelijk**
- Officiële **REST-interface** (XML) voor open consultaties — gedocumenteerd via data.overheid.nl-request, niet via uitgebreide OpenAPI.
- **RSS** voor nieuwe consultaties.
- Geen volledige moderne JSON-API voor alle historiek/reacties bekend.

### Authenticatie
**Geen** (voor de bekende publieke endpoints).

### Dataformaten
XML (REST), RSS/XML (feed).

### Endpoints (live check juli 2026: HTTP 200)

```http
GET https://www.internetconsultatie.nl/rest/openconsultaties/
GET https://www.internetconsultatie.nl/rest/openconsultaties/{departementsafkorting}
GET https://www.internetconsultatie.nl/rss
```

Voorbeeld departement: `/rest/openconsultaties/minfin`  
(Afkortingen in oudere docs: AZ, BZK, BuZa, DEF, EZ, MINFIN, Justitie, LNV, OCW, SoZaWe, V&W, VWS, VROM — **let op:** namen/afkortingen van ministeries wijzigen; valideren tegen actuele site.)

### Documenttypen
Concept-wet- en regelgeving in consultatie (open + historisch via websitezoekfunctie). Bijlagen/reacties: vooral via website; community-tools scrapen soms HTML (**niet aanbevolen** als primaire strategie).

### Rate limits / ToS
Niet expliciet gevonden. Respecteer fair use; prefer REST/RSS boven scraping.

### Geschiktheid

| Zoeken | Sync | Full-text | Metadata |
|---|---|---|---|
| Beperkt (open lijst + dept-filter) | RSS + periodieke REST-poll | Beperkt in REST | Basis (titel, dept, data, URL) |

### Integratieprioriteit
**Medium** — sterke vroege-signalwaarde in de beleidscyclus.

### Scraping
Alleen documenteren als fallback: HTML-pagina’s per consultatie. **Niet bouwen** in deze fase; eerst REST/RSS uitputten.

---

## 6. Rijksoverheid.nl

### Officiële naam
Rijksoverheid.nl

### Website / docs
- RSS-uitleg: https://www.rijksoverheid.nl/rss
- Wijzigingen april 2026: https://www.rijksoverheid.nl/actueel/nieuws/2026/04/28/veranderingen-op-rijksoverheid.nl
- Wijzigingen juni 2026: https://www.rijksoverheid.nl/actueel/nieuws/2026/06/02/veranderingen-op-rijksoverheid-nl
- Open data: https://www.rijksoverheid.nl/opendata

### Publieke API
**Gedeeltelijk / veranderlijk**
- **RSS** voor nieuws, agenda’s, weblogs (en zoekterm-feeds via UI “Abonneren”).
- **Geen** document-RSS meer: documenten staan op **open.overheid.nl**.
- Open datasets sterk ingeperkt (juni 2026: o.a. Schoolvakanties, Ontwikkelingssamenwerking).

### Authenticatie
Geen voor RSS.

### Dataformaten
RSS/Atom (nieuws). Documenten: via open.overheid.nl / KOOP.

### Belangrijke status juli 2026
| Item | Status |
|---|---|
| `https://feeds.rijksoverheid.nl/...` | **DNS bestaat niet meer** (geverifieerd) — oude catalogus-URL’s dood |
| Nieuwe RSS-URL’s | Via UI “RSS-link kopiëren” op pagina’s; vaste catalogus onzeker |
| Kamerstukken-feed | Historisch `feeds.rijksoverheid.nl/kamerstukken.rss` — **verouderd/dood**; gebruik TK Open Data of KOOP |
| Documentmonitoring | **open.overheid.nl** + SRU |

### Geschiktheid

| Zoeken | Sync | Full-text | Metadata |
|---|---|---|---|
| Via site/RSS | RSS-poll voor nieuws | Nee (alleen samenvattingen) | Dun |

### Integratieprioriteit
**Medium** voor nieuwssignalen; **laag** voor documenten (vervang door open.overheid.nl / TK / KOOP).

---

## 7. Overige relevante bronnen

### 7.1 OpenKamer (openkamer.org)

| Veld | Waarde |
|---|---|
| Officiële naam | OpenKamer |
| Website | https://www.openkamer.org/ |
| Docs / code | https://github.com/openkamer/openkamer · https://github.com/openkamer/tkapi |
| Publieke API | **Nee** als primaire overheidsbron — aggregeert TK OData, WikiData, overheid.nl |
| Auth | n.v.t. |
| Formaten | Eigen Django-app / DB dumps |
| Geschiktheid | Referentie-implementatie / client (`tkapi`), niet als bron-of-truth |
| Prioriteit | **Laag** (optioneel als SDK-inspiratie) |

### 7.2 Parlement.com

| Veld | Waarde |
|---|---|
| Website | https://www.parlement.com/ |
| Publieke API | **Nee** |
| Auth | n.v.t. |
| ToS | Auteursrecht op teksten; hergebruik alleen na contact redactie |
| Prioriteit | **Laag** — niet integreren zonder toestemming |

### 7.3 KOOP (organisatie)

| Veld | Waarde |
|---|---|
| Officiële naam | Kennis- en Exploitatiecentrum Officiële Overheidspublicaties (onderdeel Logius) |
| Website | https://www.koopoverheid.nl/ |
| Rol | Beheerder OEP, wetten.nl/BWB, wetgevingskalender, DiWoo/open.overheid.nl, STOP |
| Publieke API | Via SRU-producten (niet één “KOOP-API”) |
| Prioriteit | **Hoog** als platformeigenaar van meerdere adapters |

### 7.4 data.overheid.nl

| Veld | Waarde |
|---|---|
| Website | https://data.overheid.nl/ |
| Publieke API | Catalogus/CKAN-achtig voor datasets; wijst door naar bron-API’s |
| Relevante datasets | Wetgevingskalender, BWB-documentatie, diverse KOOP-producten |
| Prioriteit | **Medium** als discovery; niet als realtime documentfeed |

### 7.5 PDS / publicatiestandaarden

| Veld | Waarde |
|---|---|
| “Publicatie Document Standaard (PDS)” | **Geen actuele, zo genoemde publieke API gevonden** (juli 2026) |
| Huidige standaard | **STOP** (STandaard Officiële Publicaties) + **IMOP** (XML) — https://standaarden.overheid.nl/stop · https://koop.gitlab.io/STOP/standaard/ |
| Rol voor monitoring | Inhouds-/uitwisselingsstandaard bij aanlevering; consumers lezen meestal PDF/XML-manifestaties via SRU |
| Prioriteit | **Laag** voor adapter; **medium** voor parsing van XML-manifestaties |

### 7.6 Linked Data / LiDO

| Veld | Waarde |
|---|---|
| Officiële naam | Linked Data Overheid (LiDO) |
| Docs | https://linkeddata.overheid.nl/front/portal/services |
| Publieke API | **Gedeeltelijk** — enkele GET-services publiek; uitgebreidere services met username/password |
| Auth | Deels **geen**, deels **credentials** (aanvraag via feedback) |
| Formaten | XML, RDF+XML |
| Voorbeelden | `https://linkeddata.overheid.nl/service/get-id?...` · `/get-aantal` · `/get-links` (links deels niet-publiek) |
| SPARQL | **Geen algemeen publiek SPARQL-endpoint** voor BWB/LiDO gevonden; wel REST-achtige services |
| Geschiktheid | Relaties tussen OEP/BWB/jurisprudentie — verrijking, niet primaire ingest |
| Prioriteit | **Laag–medium** (fase 2 verrijking) |

### 7.7 Wetten.overheid.nl / BWB

| Veld | Waarde |
|---|---|
| Officiële naam | Basiswettenbestand (BWB) / wetten.nl |
| Help | https://www.overheid.nl/help/wet-en-regelgeving/een-eigen-kopie-van-het-basiswettenbestand-opbouwen |
| Standaarden | https://standaarden.overheid.nl/bwb |
| Publieke API | **Ja** — SRU |
| Auth | Geen |
| Endpoint | `https://zoekservice.overheid.nl/sru/Search` met `x-connection=BWB` |
| Formaten | XML (toestand, WTI, manifests) |
| Voorbeelden | `...?operation=explain&version=2.0&x-connection=BWB` (200, geverifieerd) · `query=dcterms.modified>=2026-01-01` · `query=dcterms.identifier==BWBR0001840` |
| Geschiktheid | Zoeken + incrementele sync op `dcterms.modified` + full metadata; full-text via SRU-velden |
| Prioriteit | **Hoog** voor wetgevingsmonitoring |

### 7.8 Zoek.officielebekendmakingen.nl

Zie [§4](#4-officiële-bekendmakingen--koop-sru). UI-laag boven dezelfde collectie; deeplinks naar publicaties; SRU is de machineleesbare route.

### 7.9 open.overheid.nl (Woo / DiWoo)

| Veld | Waarde |
|---|---|
| Website | https://open.overheid.nl/ (200, geverifieerd) |
| DiWoo-standaarden | https://standaarden.overheid.nl/diwoo |
| KOOP Open Overheid | https://www.koopoverheid.nl/voor-overheden/rijksoverheid/open-overheid |
| Publieke API (consumer) | **Gedeeltelijk / onzeker** — aanlevering via Generieke aanlever-API (OAuth client credentials voor bestuursorganen). Zoeken door derden vaak via **dezelfde KOOP SRU** (`repository.overheid.nl`); exacte Woo-`product-area` in handleiding valideren |
| Auth aanlevering | **Client credentials** (niet voor monitoring-consumers) |
| Documenttypen | Woo-categorieën (kamerstukken-achtige Woo-docs, rapporten, besluitenlijsten, Woo-besluiten, …) |
| Prioriteit | **Medium–hoog** voor Rijksoverheid-documenten na migratie 2026 |

### 7.10 Wetgevingskalender

| Veld | Waarde |
|---|---|
| Dataset | https://data.overheid.nl/dataset/wetgevingskalender |
| UI | https://wetgevingskalender.overheid.nl/ |
| Publieke API | **Ja** — SRU |
| Endpoints | `x-connection=wgk` (NL regelgeving), `x-connection=eur` (EU-richtlijnen implementatie) op `zoekservice.overheid.nl/sru/Search` |
| Auth | Geen |
| Formaat | XML |
| Prioriteit | **Medium** |

### 7.11 EU-gerelateerd (NL-relevant)

| Bron | API | Notes | Prioriteit |
|---|---|---|---|
| Wetgevingskalender `eur` | SRU | NL-implementatie EU-richtlijnen | Medium |
| EUR-Lex / Cellar | REST + SPARQL | https://eur-lex.europa.eu/ · Cellar SPARQL vaak via `https://publications.europa.eu/webapi/rdf/sparql` | Laag–medium |
| EUR-Lex RSS alerts | RSS | Account/UI-gebaseerd | Laag |
| TK Document-soorten EU | OData | o.a. EU-voorstellen, groenboek/witboek | Via TK-adapter |

### 7.12 Samenwerkende Catalogi / overige SRU

| Collectie | Endpoint-voorbeeld | Prioriteit |
|---|---|---|
| Overheidsdiensten (SC) | `https://zoekdienst.overheid.nl/sru/Search?x-connection=sc&...` | Laag (niet documentmonitoring) |
| Lokale wet- en regelgeving / Berichten over uw Buurt | Via Overheid.nl SRU-handleiding | Laag tenzij lokale beleidsscope |

---

## 8. Architectuuraanbeveling DocumentSourceAdapter

### 8.1 Adaptercontract (voorstel)

Elke bron implementeert hetzelfde interface-oppervlak:

```text
DocumentSourceAdapter
  - sourceId: string
  - capabilities: { search, incrementalSync, fullText, binaryDownload }
  - listUpdated(since: DateTime, cursor?: string) -> Page<DocumentMeta>
  - search(query: SearchQuery) -> Page<DocumentMeta>
  - getDocument(id: string) -> DocumentDetail
  - getContent(id: string) -> Stream|Url   // PDF/XML
  - healthCheck() -> Status
```

Normaliseer intern naar een common model: `id`, `source`, `title`, `publishedAt`, `modifiedAt`, `documentType`, `organisation`, `identifiers[]` (dossiernr, BWB-id, stb/stcrt-id), `urls`, `language`, `rawMetadata`.

### 8.2 Integratievolgorde

```text
Fase 0  Seed/demo vervangen door smoke-tests tegen echte endpoints
    │
Fase 1  TweedeKamerSyncFeedAdapter      ← incrementele sync Document/Zaak/Activiteit
        TweedeKamerODataAdapter          ← ad-hoc search & detail + /resource
    │
Fase 2  KoopSruOfficielePublicatiesAdapter  ← stb/stcrt/trb + parlementair + lokale bladen
        BwbSruAdapter                       ← wetten (modified-based sync)
    │
Fase 3  InternetconsultatieAdapter (REST + RSS)
        WetgevingskalenderAdapter (wgk + eur)
    │
Fase 4  OpenOverheidAdapter (SRU product-area valideren; geen aanlever-API)
        RijksoverheidRssAdapter (alleen nieuws; URL’s via UI vastleggen)
    │
Fase 5  LidoEnrichmentAdapter (optioneel, deels auth)
        EurLexCellarAdapter (optioneel)
```

### 8.3 Sync-strategie per bron

| Adapter | Strategie |
|---|---|
| TK SyncFeed | Cursor/`skiptoken` per `category`; upsert op GUID; soft-delete via `verwijderd` |
| TK OData | On-demand search; niet voor full dump (250/page, rate fairness) |
| KOOP SRU | Watermark op `dt.modified`; pagineren; download manifestations |
| BWB SRU | Watermark op `dcterms.modified`; manifests voor toestand-XML |
| Internetconsultatie | RSS voor nieuw; dagelijkse REST-poll open consultaties |
| Wetgevingskalender | Periodieke SRU op `dcterms.modified` |
| Rijksoverheid RSS | Alleen news-items → apart `Signal` type, geen `Document` tenzij link naar OP/open.overheid |

### 8.4 Deduplicatie

Zelfde Kamerstuk kan voorkomen in:
1. Tweede Kamer Gegevensmagazijn  
2. zoek.officielebekendmakingen.nl / KOOP  
3. (historisch) Rijksoverheid / open.overheid.nl  

**Aanbeveling:** primary key per bron + cross-walk op Kamerstuknummer / dossier+ondernummer / OEP-id (`stb-jjjj-n`, `kst-...`). Prefer TK als canonical voor TK-procesmetadata; KOOP als canonical voor authentic PDF van bekendmakingen.

### 8.5 Wat níet doen

- Scrapen van eerstekamer.nl, parlement.com, of massaal HTML van officielebekendmakingen.nl  
- Afhankelijk blijven van dode `feeds.rijksoverheid.nl`-URL’s  
- OpenKamer als enige bron (single point of failure / derivative)  
- OData v4 hardcoden zonder migratiepad naar v5  

---

## 9. Bronnenmatrix

| Bron | API | Auth | Formaten | Types | Rate/ToS | Search | Incr. sync | Full-text | Meta | Prio |
|---|---|---|---|---|---|---|---|---|---|---|
| TK OData v5 | Ja | Geen | JSON | Kamerstukken, stemmingen, activiteiten, commissies, … | Soft IP limit | +++ | + | + | +++ | **Hoog** |
| TK SyncFeed | Ja | Geen | Atom/XML | Idem + resources | Soft IP limit | + | +++ | + | +++ | **Hoog** |
| KOOP SRU OEP | Ja | Geen | XML + PDF/XML | Stb, Stcrt, Trb, lokaal, parlementair | Fair use; geen scraping | +++ | ++ | +++ | +++ | **Hoog** |
| BWB SRU | Ja | Geen | XML | Wetten/regelingen | Fair use | +++ | ++ | ++ | +++ | **Hoog** |
| Internetconsultatie | Gedeeltelijk | Geen | XML, RSS | Consultaties | Onbekend | + | ++ | + | ++ | **Medium** |
| Wetgevingskalender | Ja | Geen | XML | Wetsvoortgang, EU-impl. | Onbekend | ++ | ++ | + | ++ | **Medium** |
| open.overheid.nl | Gedeeltelijk | Consumer ≈ geen; aanlever OAuth | PDF/meta via SRU | Woo-docs | Fair use | ++ | ++ | + | ++ | **Medium** |
| Rijksoverheid RSS | Gedeeltelijk | Geen | RSS | Nieuws (geen docs) | UI-feeds; oude URL’s dood | + | ++ | − | + | **Medium** |
| LiDO | Gedeeltelijk | Deels credentials | XML/RDF | Links/relaties | Onbekend | + | − | − | ++ | **Laag** |
| Eerste Kamer | Nee | — | — | Via KOOP | — | via KOOP | via KOOP | via KOOP | via KOOP | **Laag*** |
| OpenKamer | Nee | — | — | Derivative | MIT code | — | — | — | — | **Laag** |
| Parlement.com | Nee | — | HTML | Biografieën | Auteursrecht | − | − | − | − | **Laag** |
| EUR-Lex/Cellar | Ja | Deels registratie | XML/RDF/PDF | EU-recht | ToS EU | +++ | ++ | ++ | +++ | **Laag–medium** |
| STOP/IMOP (PDS?) | Standaard | — | XML | Publicatiestructuur | — | − | − | − | parse | **Laag** |

\*Eerste Kamer-inhoud wel via KOOP met hoge prio, maar geen eigen adapter tenzij later een officiële API verschijnt.

---

## Bijlage A — Snelle smoke-test URLs

```text
https://gegevensmagazijn.tweedekamer.nl/OData/v5
https://gegevensmagazijn.tweedekamer.nl/OData/v5/Document?$top=1
https://gegevensmagazijn.tweedekamer.nl/SyncFeed/2.0/Feed?category=Document
https://repository.overheid.nl/sru?operation=explain&version=2.0
https://repository.overheid.nl/sru?operation=searchRetrieve&version=2.0&query=c.product-area==officielepublicaties&maximumRecords=1
https://zoekservice.overheid.nl/sru/Search?operation=explain&version=2.0&x-connection=BWB
https://zoekservice.overheid.nl/sru/Search?operation=explain&version=1.2&x-connection=wgk
https://www.internetconsultatie.nl/rest/openconsultaties/
https://www.internetconsultatie.nl/rss
https://open.overheid.nl/
https://zoek.officielebekendmakingen.nl/
```

## Bijlage B — Open punten / opnieuw verifiëren

1. Exacte **cut-off-datum** OData v4 → alleen v5 (aangekondigd “1 oktober”; beide nog live in juli 2026).  
2. Actuele **Rijksoverheid RSS-basis-URL** na platformmigratie (oude `feeds.rijksoverheid.nl` DNS weg).  
3. Exacte SRU **`product-area` / connection** voor Woo-documenten op open.overheid.nl (handleiding SRU 2.0 PDF raadplegen).  
4. Of Eerste Kamer ooit een open-data-API publiceert (datarequest was “niet beschikbaar”).  
5. Of “PDS” intern een legacy-naam is voor OP-XML/STOP — geen huidige productnaam gevonden.

---

*Dit document is bedoeld als drop-in voor `docs/DATA_SOURCES.md` en als basis voor DocumentSourceAdapter-planning.*
