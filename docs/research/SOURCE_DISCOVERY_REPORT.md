# Source discovery report — Beleidsmonitor

**Onderzoeksmoment:** 3 augustus 2026. **Methode:** broncode en projectdocumentatie, openbare productpagina's van Polpo, en live `GET`-probes. Dit rapport gebruikt `gebruikt` alleen wanneer code of een expliciete openbare Polpo-uitspraak dit onderbouwt.

## 1. Executive findings

- Deze repository heet en brandt zichzelf als **Beleidsmonitor** (zie `README.md` en `package.json`), niet als Polpo. Er is geen `Polpo`-vermelding in code, configuratie of docs. De relatie is dus **niet aantoonbaar**: mogelijk een onafhankelijke, vergelijkbare implementatie; geen bewijs voor fork, klantimplementatie of gedeelde code.
- De app heeft **16 directe bronintegraties**: 6 NL-registraties en 10 EU-registraties. Dit zijn niet 16 onafhankelijke infrastructuren: Eerste Kamer, Rijksoverheid en Officiële Bekendmakingen delen KOOP SRU; EUR-Lex, Cellar, Publicatieblad en een aantal EU-proxy's delen Cellar SPARQL; EP Observatory en EP-documenten delen EP Open Data.
- Polpo zegt publiekelijk dat het Tweede Kamer, Eerste Kamer, Rijksoverheid, Staatscourant, Staatsblad, EU, alle provincies, 30+ gemeenten, media en 200+ stakeholders volgt. Dat bewijst **dekking op productniveau**, niet de technische endpoints, de volledige stakeholders-lijst, historische compleetheid of dat Polpo ieder hier genoemde open endpoint gebruikt.
- De grootste functionele kloof is decentraal bestuur: deze app heeft geen Open Raadsinformatie/ORI, CVDR/lokale regelingen of gerichte lokale-bekendmakingen-integratie. Daardoor kan zij niet de publiek geclaimde provincie-/gemeentedekking van Polpo evenaren.

### Live endpoint-checks

Op 3 augustus 2026 gaven de volgende endpoints HTTP 200: TK OData `$Metadata`, TK SyncFeed, `repository.overheid.nl/sru` explain, BWB- en WGK-SRU explain, Internetconsultatie REST, Have Your Say API, Cellar SPARQL landing page, ORI Elastic endpoint, en `robots.txt` van open.overheid.nl en zoek.officielebekendmakingen.nl. De Internetconsultatie-`/rss` URL gaf ook 200 maar als `text/html`; behandel die daarom niet als bewezen RSS-feed zonder parservalidatie. Een 200-status bewijst bereikbaarheid, niet semantische volledigheid.

## 2. Bronregister

| Bron | Organisatie | URL / endpoint | Brontype | Documenttypen | Volledige tekst | Historische data | Updatefrequentie | Beperkingen | Gebruik door Polpo | Integratiestatus |
|---|---|---|---|---|---|---|---|---|---|---|
| Tweede Kamer Open Data | Tweede Kamer | `https://gegevensmagazijn.tweedekamer.nl/OData/v5` | OData JSON + Atom SyncFeed | stukken, zaken, activiteiten, stemmingen | Resource-download; app extraheert beperkt | ca. 2008+ | wijzigingsfeed | soft IP/fair use; cursor nodig | publiek genoemd | gebruikt; SyncFeed primair |
| Eerste Kamer | Eerste Kamer / KOOP | `https://repository.overheid.nl/sru` | SRU XML | parlementaire publicaties | links/manifestaties, niet opgehaald | via KOOP | SRU-poll | geen eigen open API; tekstfilter onnauwkeurig | publiek genoemd | gebruikt via KOOP |
| Officiële Bekendmakingen (OEP) | KOOP/Logius | `https://repository.overheid.nl/sru` | SRU XML | Stb, Stcrt, Trb, lokaal, parlementair | beschikbaar als manifestaties; app metadata-only | ruime officiële historie | `dt.modified` | fair use; 100/page | Stb/Stcrt publiek genoemd | gebruikt |
| Rijksoverheid-publicaties | KOOP/Logius | `https://repository.overheid.nl/sru` | SRU XML | ministeriële officiële publicaties | metadata-only in app | afhankelijk van OEP | `dt.modified` | geen eigen documentfeed; creator-filter deels tekstzoeking | publiek genoemd | gebruikt, afgeleide KOOP-query |
| Internetconsultatie | Overheid.nl | `https://www.internetconsultatie.nl/rest/openconsultaties/` | REST XML | open consultaties | alleen titel/meta in app | open lijst; historie niet via huidige code | poll/RSS mogelijk | huidige code alleen open; geen paginering | niet expliciet vermeld | gebruikt |
| Wetten.nl / BWB | KOOP/Logius | `https://zoekservice.overheid.nl/sru/Search?x-connection=BWB` | SRU XML | wetten, regelingen, toestanden | toestand/XML-link opgeslagen; niet opgehaald | BWB-historie | `dcterms.modified` | fair use; code default pas 2026 | niet expliciet vermeld | gebruikt |
| Wetgevingskalender | KOOP/Logius | `https://zoekservice.overheid.nl/sru/Search?x-connection=wgk` / `eur` | SRU XML | NL-wetsvoortgang, EU-implementatie | metadata | onbekend; SRU ondersteunt selectie | `dcterms.modified` | endpoint live, maar geen adapter | onbekend | **niet gebruikt** |
| Open Overheid / Woo | KOOP/Logius | `https://open.overheid.nl/` | zoekportaal + aanlever-API | Woo-besluiten, adviezen, rapporten e.d. | bronafhankelijk | gefaseerde opbouw | publicatiegestuurd | consumer-search API/KOOP-collectie nog valideren; aanlever-API vereist OAuth | onbekend | **niet gebruikt** |
| Lokale bekendmakingen | KOOP/Logius | `https://repository.overheid.nl/sru` | SRU XML | gemeenteblad, provincieblad, waterschapsblad | PDF/XML vaak beschikbaar; app metadata-only | collectiehistorie | `dt.modified` | huidige OEP-adapter is niet organisatie/gebied-gericht | Polpo claimt regio-dekking | technisch indirect, niet doelgericht |
| CVDR lokale regelingen | KOOP/Logius | `https://zoekservice.overheid.nl/sru/Search?x-connection=cvdr` | SRU XML | actuele/historische decentrale regelingen | XML | historisch + actueel | wijzigingspoll mogelijk | collectie/endpoints per actuele SRU-handleiding verifiëren | onbekend | **niet gebruikt** |
| Open Raadsinformatie (ORI) | VNG / ecosysteem | `https://api.openraadsinformatie.nl/v1/elastic/` | zoek-API / standaard | agenda's, moties, amendementen, besluiten, stukken | bronafhankelijk; links naar originelen | deelnemende organisaties | index-/bronafhankelijk | dekking niet alle gemeenten; licentie/contract per bron verifiëren | Polpo claimt 30+ gemeenten/provincies; endpoint niet bewezen | **niet gebruikt** |
| Rijksoverheid nieuws | Rijksoverheid | `https://www.rijksoverheid.nl/rss` | RSS/HTML UI | nieuws, agenda, weblogs | samenvatting/links | kanaalafhankelijk | feed | oude `feeds.rijksoverheid.nl` is niet betrouwbaar; geen documentfeed | publiek genoemd als overheid | **niet gebruikt** |
| LiDO | KOOP/Logius | `https://linkeddata.overheid.nl/front/portal/services` | linked-data services | relaties tussen overheidsinformatie | n.v.t. (verrijking) | bronafhankelijk | onbekend | sommige services vereisen credentials; geen bewezen publiek algemeen SPARQL | onbekend | **niet gebruikt** |
| data.overheid.nl | KOOP/Logius | `https://data.overheid.nl/` | datasetcatalogus | metadata van datasets | n.v.t. | catalogushistorie | catalogus | discovery, geen primaire realtime feed | onbekend | **niet gebruikt** |
| Have Your Say | Europese Commissie | `https://ec.europa.eu/info/law/better-regulation/brpapi/searchInitiatives` | REST JSON | consultaties, calls, IA, initiatieven | app bewaart titel/meta/link | ca. 2015+ volgens docs | actieve status poll; 6u UI-claim | standaard alleen `ACTIVE`; tekstzoekgedrag onzeker | EU publiek genoemd | gebruikt |
| EUR-Lex | Publications Office | `https://publications.europa.eu/webapi/rdf/sparql` | Cellar SPARQL | COM, SWD, voorstellen, recht | huidige app metadata/link-only | ca. 2000+ selectief | SPARQL date query | CELEX soms ontbreekt; overlap Cellar | EU publiek genoemd | gebruikt via Cellar |
| Cellar | Publications Office | `https://publications.europa.eu/webapi/rdf/sparql` | SPARQL RDF | EU-werken, geconsolideerde teksten | huidige app metadata/link-only | ca. 2000+ selectief | 12u UI-claim | kwaliteitsfilters, duplicate-risico | endpoint onbekend | gebruikt |
| EU Publicatieblad | Publications Office | Cellar SPARQL / `https://eur-lex.europa.eu/oj/direct-access.html` | SPARQL + publicatieportaal | OJ L/C, corrigenda | link mogelijk; niet gedownload | lange OJ-historie, code beperkt recent | 12u UI-claim | SIG-only records vaak onbruikbaar en afgewezen | EU publiek genoemd | gebruikt, lage kwaliteit |
| Commission Work Programme | Europese Commissie / PO | Cellar SPARQL; `https://commission.europa.eu/strategy-and-policy/strategic-planning/commission-work-programme_en` | SPARQL-proxy | COM/ANN met titelmatch | metadata/link-only | ca. 2020+ volgens code/docs | dagelijks | geen dedicated bulk API; titelheuristiek | EU publiek genoemd | gebruikt |
| EP Open Data | Europees Parlement | `https://data.europarl.europa.eu/api/v2` | REST/linked data | commissie-, plenaire, aangenomen teksten | PDF-link soms in metadata; niet opgehaald | ca. 2000+ selectief | 12u UI-claim | jaarfilter, 20 per endpoint/page in code | EU publiek genoemd | gebruikt |
| EP Legislative Observatory | Europees Parlement | EP Open Data `/procedures`; `https://oeil.secure.europarl.europa.eu/` | REST-proxy | proceduremetadata | metadata-only | ca. 1972+ bronclaim, app jaarfilter | 12u UI-claim | geen bulk OEIL RSS; publicatiedatum wordt syncmoment | EU publiek genoemd | gebruikt |
| Council Register | Raad EU | Cellar NOTE-proxy; `https://www.consilium.europa.eu/register/` | SPARQL-proxy | raadstukken/NOTEs | metadata/link-only | beperkt in huidige query | 12u UI-claim | directe Raad-SPARQL 404, register bot-block volgens docs | EU publiek genoemd | gebruikt, partial |
| Delegated Acts Register | Commissie | Cellar DELEG-proxy; `https://webgate.ec.europa.eu/regdel/` | SPARQL-proxy | gedelegeerde handelingen | metadata/link-only | ca. 2017+ volgens docs | 12u UI-claim | geen publieke bulk REST voor register | EU publiek genoemd | gebruikt |
| Comitology Register | Commissie | Cellar IMPL-proxy; `https://comitology-register.ec.europa.eu/` | SPARQL-proxy | uitvoerings-/comitologiedocs | metadata/link-only | beperkt | 12u UI-claim | geen open bulk endpoint; proxy is onvolledig | EU publiek genoemd | gebruikt, partial |

## 3. Deep notes: wat de app werkelijk synchroniseert

### NL-pad

1. **Tweede Kamer:** `syncSource("tweede_kamer")` gebruikt eerst Atom SyncFeed categorie `Document`. De eerste run springt met maximaal 24 probe-requests naar circa 365 dagen terug, daarna leest hij maximaal 20 feedpagina's van maximaal 250 entries (dus hoogstens circa 5.000 wijzigingen/run). De cursor staat in `.data/tk-syncfeed.json`; wanneer die niet persistent is, blijft hij alleen in memory. Bij fout valt de app terug op OData: 100 records/pagina, maximaal 10 pagina's. Dit is nadrukkelijk geen complete historische import. Alleen maximaal 25 TK-resources/run onder 15 MiB worden verwerkt; PDF slechts eerste 25 pagina's en maximaal 20.000 tekens, HTML/platte tekst direct, andere binaries alleen als link.
2. **KOOP OEP, Eerste Kamer, Rijksoverheid, BWB:** de generieke sync haalt maximaal 10 pagina's × 100 records per adapter. OEP/EK/Rijksoverheid gebruiken standaard een datum vanaf 2025 (Rijksoverheid vanaf 2025-07); BWB vanaf 2026-01. Daarom zijn de grote historische collecties technisch beschikbaar maar in deze app niet volledig gesynchroniseerd. Records bevatten vooral identifier, titel, type, maker, datums en preferred URL; er wordt geen manifestatie/PDF/XML gedownload of geparseerd.
3. **Eerste Kamer en Rijksoverheid zijn labels op gedeelde KOOP-resultaten**, geen zelfstandige officiële API's. EK zoekt full-text op `"Eerste Kamer"`; Rijksoverheid combineert vier makers met `cql.textAndIndexes=ministerie`. Beide kunnen vals-positieven, overlap en hiaten produceren. De OEP-adapter zelf is breed en overlapt bovendien beide.
4. **Internetconsultatie:** één REST-call, geen historiek, geen bijlagen/reacties/volledige consultatietekst. De in docs genoemde `/rss` verdient nog XML-feedvalidatie, omdat de live probe HTML terugstuurde.

### EU-pad

De gewone EU-sync leest **één pagina per adapter**. Historisch is maximaal vijf pagina's per bron via API-schema en `EU_HISTORY_YEARS`; niet onbeperkt. Limieten: HYS 50 per status, EUR-Lex 40, Cellar 35, OJ 15, CWP 25, EP-documenten 20 per elk van drie endpoints (= maximaal 60 vóór filtering), EP-procedures 40, Council/DELEG/IMPL 30. `filterEuDocuments` verwerpt SIG- en UUID-titels/records zonder identifier; deduplicatie werkt op CELEX/Cellar/HYS. Geen EU-adapter haalt volledige tekst op: documenten bewaren titel, samenvatting, identifiers en officiële URL.

### Compleetheid, verificatie en voorwaarden

- **OData/SRU:** vraag `$count=true` respectievelijk `numberOfRecords` op, loop `$skip`/`startRecord` volledig af, leg cursor/watermark vast, en vergelijk dagelijkse totalen met de bron. De huidige app gebruikt de totals alleen voor status en stopt op een batch onder 100.
- **SyncFeed:** verifieer Atom `rel="next"` en `rel="resume"`, cursor-duurzaamheid en `caughtUp`; een eerste run met 365-dagen bootstrap is een productkeuze, geen bronlimiet.
- **Licentie/voorwaarden:** TK noemt IP-bandbreedte/fair use; KOOP adviseert SRU/bulk boven scraping; data.overheid.nl vermeldt OEP als CC0. Controleer steeds bron-specifieke disclaimer vóór herpublicatie. BWB/OEP-wetsteksten kennen bovendien een aparte wettelijke hergebruikstatus; dit rapport geeft geen juridisch advies.
- **Robots:** `robots.txt` werd alleen opgehaald, niet geïnterpreteerd als API-licentie. API/SRU/feeds blijven de voorkeur boven HTML-scraping.

## 4. Polpo: publiek bewijs versus hypotheses

**Direct bewijs (publieke Polpo-pagina's):** [NL Monitoring](https://polpo.com/nl/dashboards/nl-monitoring/), [hoofdpagina](https://polpo.com/nl/) en [Provincie- en Gemeentemonitor](https://polpo.com/nl/dashboards/provincie-en-gemeentemonitor/) noemen TK, EK, Rijksoverheid, Staatscourant, Staatsblad, EU, alle provincies, 30+ gemeenten, en 200+ stakeholder-/mediabronnen. De pagina's noemen voorbeelden: CBS, DNB, Raad van State, SER, VNG, VNO-NCW, FNV en Milieudefensie. Ze noemen **geen** technische API's, crawlingmethode, volledige lijst, contractuele feeds, retentie of exacte update-SLA.

**Niet bewezen / hypothese:** dat Polpo KOOP SRU, ORI, TK SyncFeed, Cellar SPARQL, RSS of scraping gebruikt; dat alle 200+ partijen afzonderlijk realtime worden opgehaald; en dat alle 12 provincies/30+ gemeenten via één uniforme API binnenkomen. Zulke beweringen horen niet als feit in productdocumentatie.

**Repo-relatie:** geen code-evidence voor een relatie. Functioneel is de app een beleidsmonitor en daarmee een mogelijke comparator; Polpo heeft aantoonbaar bredere publiek geclaimde bestuurslaag- en stakeholderdekking.

## 5. Gapanalyse

| Domein | Beschikbaar | Polpo publiek geclaimd | Deze app synchroon | Tekort / oordeel |
|---|---|---|---|---|
| Landelijke parlementaire procesdata | TK OData + SyncFeed | TK/EK | TK goed; EK heuristisch via KOOP | Voeg betrouwbare EK-procesbron pas toe bij officiële API; verbeter KOOP-selectie/dedup |
| Officiële publicaties | KOOP OEP SRU | Stb/Stcrt | ja, breed maar metadata-only | Manifestaties/full-text, watermarks en collectiefilters ontbreken |
| Wet- en regelgeving | BWB, CVDR, WGK | niet specifiek | BWB ja | WGK/EUR en CVDR ontbreken |
| Vroege beleidsfase | Internetconsultatie, HYS, CWP | EU/NL algemeen | IC + HYS + CWP | NL consultatiehistoriek/bijlagen en WGK ontbreken |
| Rijk/Woo | open.overheid.nl / DiWoo | Rijksoverheid | KOOP-afgeleide query | Woo-consumentencollectie en PPR/portal-searchstrategie niet gevalideerd |
| Gemeenten/provincies/waterschappen | OEP lokaal, CVDR, ORI | alle provincies, 30+ gemeenten | alleen mogelijk als ruis in OEP | grootste productgap |
| Stakeholders/media/adviesorganen | per organisatie RSS/API/site | 200+ + media | geen adapters | tweede grootste productgap; voer catalogus + toestemming/ToS per bron |
| EU-proces | Cellar, HYS, EP, Council-register | EU | 10 adapters | veel metadata-only/proxy, overlap, geen betrouwbare procedure-koppeling/full text |

## 6. Prioriteiten voor integratie

1. **Wetgevingskalender (`wgk` + `eur`)** — officiële SRU, live bewezen, zeer hoge signaalwaarde voor Nederlandse wetgevingsvoortgang en EU-implementatie; kleinste implementatierisico.
2. **Gerichte KOOP lokale bekendmakingen + CVDR** — benut bestaande SRU-parser, voeg organisatie-, gebied-, bladtype- en watermarkfilters toe. Hiermee ontstaat landelijke decentrale regelgeving/bekendmakingendekking zonder scraping.
3. **Open Raadsinformatie** — document- en besluitmetadata voor deelnemende gemeenten/provincies/waterschappen; eerst live zoekschema, dekking, licence en bron-attributie valideren. Dit is de beste route richting Polpo's aantoonbare regionale productpropositie, maar geen garantie voor volledige landelijke dekking.
4. **Open Overheid/Woo consumer discovery** — onderzoek de juiste publieke zoekcollectie en manifestaties; gebruik nooit de OAuth-aanlever-API als leeskanaal. Vooral waardevol voor Woo-besluiten, adviezen, rapporten en beschikkingen.
5. **KOOP manifestatie/full-text pipeline** — haal alleen toegestane PDF/XML/HTML op, cache met checksum en beperk documentgrootte. Dit verbetert de huidige OEP/BWB-metadata-only index fundamenteel.
6. **Stakeholder- en adviesorganenregister** — start met expliciet publieke feeds/APIs (Raad van State, SER, CBS, DNB, VNG), per bron ToS/licentie/robots vastleggen. Niet claimen dat dit Polpo's concrete 200+ lijst reproduceert.

## 7. Exacte start- en controle-URLs

```text
https://gegevensmagazijn.tweedekamer.nl/OData/v5/$Metadata
https://gegevensmagazijn.tweedekamer.nl/SyncFeed/2.0/Feed?category=Document
https://repository.overheid.nl/sru?operation=explain&version=2.0
https://zoekservice.overheid.nl/sru/Search?operation=explain&version=2.0&x-connection=BWB
https://zoekservice.overheid.nl/sru/Search?operation=explain&version=1.2&x-connection=wgk
https://www.internetconsultatie.nl/rest/openconsultaties/
https://publications.europa.eu/webapi/rdf/sparql
https://ec.europa.eu/info/law/better-regulation/brpapi/searchInitiatives?language=EN&page=0&size=1&initiativeStatuses=ACTIVE
https://data.europarl.europa.eu/api/v2
https://api.openraadsinformatie.nl/v1/elastic/
https://open.overheid.nl/
```

Machine-readable counterpart: [`source-register.json`](./source-register.json).
