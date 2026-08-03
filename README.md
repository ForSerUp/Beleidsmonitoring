# Beleidsmonitor

Professionele webapplicatie voor het monitoren van Nederlandse politieke en overheidsdocumenten.

## Online testen (Vercel — aanbevolen)

De app-code draait op **Vercel**; data en auth liggen in **Supabase** (`bm_*`-tabellen). Er is geen
lokale Next-server of localStorage nodig voor echte tests.

1. **Migraties** (eenmalig in Supabase SQL Editor): voer `supabase/migrations/001_initial.sql`
   uit, daarna `002_eu_persistence.sql`. Alleen `bm_*`-objecten; veilig op de gedeelde DB.
2. **Vercel env** (Project → Settings → Environment Variables), productie:
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `NEXT_PUBLIC_DEMO_MODE=false`
   - `NEXT_PUBLIC_SKIP_AUTH` weglaten of `false` (geen gastmodus)
   - `NEXT_PUBLIC_APP_URL=https://<jouw-deployment>.vercel.app`
   - `CRON_SECRET` (willekeurige string; Vercel Cron stuurt die mee)
   - `SUPABASE_SERVICE_ROLE_KEY` (voor cron-persist zonder gebruikerssessie)
3. Deploy / herdeploy. Open de productie-URL → `/register` → inloggen → groene **Live**-badge.
4. Sync: `/admin/sources` (handmatig) of wacht op cron `GET /api/cron/daily-sync` (05:00 UTC,
   zie `vercel.json`). In Supabase Auth: zet **Confirm email** uit als je zonder mail wilt testen.

> **Architectuur:** Next.js op Vercel; PostgreSQL/Auth in Supabase. Zet nooit `node_modules` of
> de Next-runtime in de database — alleen `bm_*`-tabellen + Auth.

> **Gastmodus (alleen lokaal preview):** `NEXT_PUBLIC_DEMO_MODE=false` +
> `NEXT_PUBLIC_SKIP_AUTH=true` — sync naar localStorage, geen account. **Niet** voor online testen.

> **Volledige live-modus (met account):** `NEXT_PUBLIC_SKIP_AUTH=false` (of weglaten) —
> Supabase Auth + NL/EU-persist in de gedeelde database.

## Stack

- Next.js (App Router) + TypeScript
- Tailwind CSS + shadcn/ui-componenten
- Lucide React, Recharts, date-fns
- Zod + React Hook Form
- Supabase (auth/database) — optioneel in fase 1
- PostgreSQL Full Text Search (migratie klaar voor latere koppeling)

## Snel starten (gastmodus — geen registratie)

```bash
npm install
# Zorg dat `.env.local` bevat:
#   NEXT_PUBLIC_DEMO_MODE=false
#   NEXT_PUBLIC_SKIP_AUTH=true
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) — u gaat direct naar het dashboard (geen inlog).

1. **Automatische sync:** bij het openen start een sync als de vorige run ouder is dan 24 uur
   (configureerbaar). NL- en EU-bronnen worden parallel opgehaald; voortgang staat in de banner
   bovenaan (“Bezig met dagelijkse sync…”).
2. **Zoeken:** `/monitoring/nl` en `/monitoring/eu` tonen documenten zodra de sync klaar is.
3. **Handmatig syncen (optioneel):** menu → **Bronnenbeheer** (`/admin/sources`) → per bron of
   **Alles synchroniseren**.

Controleer de configuratie:

```bash
npm run check-env
# verwacht: isDemoMode() => false, isAuthSkipped() => true, isGuestLiveMode() => true
```

Herstart `npm run dev` na elke wijziging aan `.env` of `.env.local`.

```bash
npm run build
npm start
```

## Snel starten (met Supabase-account)

```bash
npm install
# `.env`: Supabase URL + anon key
# `.env.local`: NEXT_PUBLIC_DEMO_MODE=false, NEXT_PUBLIC_SKIP_AUTH=false (of weglaten)
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) — u wordt doorgestuurd naar `/login`.

1. **Registreren:** ga naar `/register` en maak een account aan.
2. **E-mail bevestigen** (indien vereist): controleer uw inbox, of zet in Supabase Dashboard →
   Authentication → Providers → Email de optie **Confirm email** uit voor lokale tests.
3. **Inloggen** via `/login`.
4. **NL-bronnen synchroniseren:** `/admin/sources` → documenten worden opgeslagen in Supabase.
5. **EU-bronnen synchroniseren:** tab EU → documenten én dossiers landen in `bm_documents` /
   `bm_eu_dossiers` (migratie `002_eu_persistence.sql` vereist).

### Demo-modus (alleen voor lokale UI-tests)

Zonder Supabase-URL/key, of met `NEXT_PUBLIC_DEMO_MODE=true`, start de app met seed-data en
demo-login `demo@beleidsmonitor.nl` / `demo123`. Optioneel: `NEXT_PUBLIC_EU_DEMO_SEED=true`
laadt ook EU-demo-documenten. **Niet gebruiken als u echte gedrag wilt verifiëren.**

## Omgevingsvariabelen

Kopieer `.env.example` naar `.env` (Next.js laadt `.env` automatisch) en vul in:

```env
NEXT_PUBLIC_SUPABASE_URL=https://jouw-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=jouw-anon-key
SUPABASE_SERVICE_ROLE_KEY=       # optioneel, alleen voor server-side/admin scripts
NEXT_PUBLIC_APP_URL=http://localhost:3000
NEXT_PUBLIC_DEMO_MODE=false
NEXT_PUBLIC_SKIP_AUTH=true   # gastmodus: geen registratie, NL/EU sync naar localStorage
# NEXT_PUBLIC_AUTO_SYNC=true          # default aan — zet op false om auto-sync uit te zetten
# NEXT_PUBLIC_SYNC_INTERVAL_HOURS=24  # minimaal interval tussen automatische syncs
# CRON_SECRET=                        # productie: Bearer-token voor /api/cron/daily-sync
```

Zolang Supabase-URL/key ontbreken blijft de app in demo-modus. In productie/lokale verificatie:
zet `NEXT_PUBLIC_DEMO_MODE=false` in `.env.local` zodra URL + anon key in `.env` staan.
Herstart daarna `npm run dev`.

> **Let op:** `.env.local` overschrijft `.env` in Next.js. Als demo-modus blijft "aan" ondanks
> geldige credentials in `.env`, controleer of `.env.local` nog een oude `NEXT_PUBLIC_DEMO_MODE=true`
> bevat en verwijder die regel.

### ⚠️ Gedeelde Supabase-database

Dit Supabase-project is **gedeeld met 3 andere tools**. Om botsingen te voorkomen:

- Beleidsmonitor gebruikt uitsluitend tabellen met het prefix **`bm_`** in het `public`-schema
  (bijv. `bm_documents`, `bm_monitors`) — zie `supabase/migrations/001_initial.sql`.
- Maak, hernoem of verwijder **nooit** tabellen zonder `bm_`-prefix; die zijn van de andere tools.
- De enige gedeelde resource die bewust wordt gebruikt is Supabase Auth (`auth.users`), zodat
  gebruikers projectbreed hetzelfde account kunnen hebben.
- Er is bewust **geen** apart `beleidsmonitor`-schema gebruikt: dat zou vereisen dat iemand het
  handmatig toevoegt onder Supabase Dashboard → Project Settings → API → Exposed schemas, wat op
  een gedeeld project makkelijk vergeten of per ongeluk teruggedraaid wordt. Het `bm_`-prefix werkt
  direct, zonder extra dashboardconfiguratie.

## Belangrijkste routes

| Route | Beschrijving |
| --- | --- |
| `/` | Dashboard: zoeken, filters, monitors, analyse |
| `/lists` | Opgeslagen documentlijsten |
| `/assistant` | Gesimuleerde beleidsassistent |
| `/admin/sources` | Databronnen / synchronisatie |
| `/login` | Inloggen (Supabase Auth) |
| `/register` | Registreren |
| `/forgot-password` | Wachtwoord vergeten |

## Projectstructuur

```
src/
  app/                  # Routes (App Router)
  components/           # UI + feature-componenten
  lib/
    data/               # Seed data, in-memory store, repository
    search/             # Query parser, scoring, search service
    sources/            # DocumentSourceAdapter placeholders
    supabase/           # Client/server helpers
    types/              # Domeintypes
  store/                # Zustand dashboard state (+ URL sync)
supabase/migrations/    # SQL schema + RLS + FTS
docs/                   # Databronnenonderzoek
```

## Live databronnen

NL- en EU-bronnen worden **automatisch dagelijks** gesynchroniseerd (standaard elke 24 uur, zie
`NEXT_PUBLIC_SYNC_INTERVAL_HOURS`). De eerste sync start kort na het openen van de app als er nog
geen recente sync was. Handmatig opnieuw syncen kan op `/admin/sources`.

| Bron | Methode |
| --- | --- |
| Tweede Kamer | OData v5 (`gegevensmagazijn.tweedekamer.nl`) |
| Officiële bekendmakingen | KOOP SRU 2.0 (`repository.overheid.nl/sru`) |
| Eerste Kamer | Via KOOP (geen eigen open API) |
| Internetconsultatie | REST XML (`/rest/openconsultaties/`) |
| Rijksoverheid | Via KOOP (document-RSS is verdwenen in 2026) |

Geïmporteerde documenten landen in de catalogus en zijn doorzoekbaar op `/`. In gastmodus
(`NEXT_PUBLIC_SKIP_AUTH=true`) of demo-modus worden ze in `localStorage` bewaard. In volledige
live-modus (ingelogde Supabase-sessie) worden NL- én EU-documenten server-side weggeschreven naar
`bm_documents` (EU-dossiers naar `bm_eu_dossiers`).

Details: `docs/DATA_SOURCES.md`.

### Europese monitoring

Live EU-bronnen (Have Your Say, EUR-Lex, Cellar, EP Open Data, e.a.) worden automatisch
meegesynchroniseerd met NL-bronnen. Documenten verschijnen op `/monitoring/eu` zodra de catalogus
is bijgewerkt (localStorage in gastmodus; Supabase in full live). Handmatig syncen blijft mogelijk
via `/admin/sources`.

In productie kan Vercel Cron `GET /api/cron/daily-sync` aanroepen (met `CRON_SECRET`) om NL- én
EU-documenten/dossiers naar Supabase te schrijven. Zie `vercel.json`.

Alleen met `NEXT_PUBLIC_EU_DEMO_SEED=true` (of in demo-modus) verschijnt EU-demonstratiedata i.p.v.
live sync.


## Supabase

1. Gebruik het gedeelde Supabase-project (of maak een eigen project voor lokale tests).
2. Voer `supabase/migrations/001_initial.sql` en daarna `002_eu_persistence.sql` uit in de
   SQL-editor. Deze scripts raken alleen `bm_`-prefixed tabellen/policies/functies aan en zijn
   dus veilig op de gedeelde database.
3. Optioneel: seed via `supabase/seed.sql` (placeholder) of importeer vanuit de TypeScript seeds.
4. Zet URL + anon key in `.env` (zie hierboven) en zet `NEXT_PUBLIC_DEMO_MODE=false`.
5. Herstart `npm run dev` zodat de nieuwe omgevingsvariabelen geladen worden.

### Wat werkt er in live-modus?

Zodra `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_ANON_KEY` zijn gezet (en de migratie is
uitgevoerd), schakelt de app automatisch om — te herkennen aan de groene **"Live"**-badge in de
navigatiebalk en op `/admin/sources` (grijze **"Demo-modus"**-badge daarbuiten):

- **Auth**: `/login`, `/register`, `/forgot-password` en uitloggen gebruiken echte Supabase Auth
  (`auth.users`); een database trigger maakt automatisch een `bm_profiles`-rij aan bij registratie.
- **Data**: monitors, lijsten (`bm_lists`/`bm_list_documents`), notificaties en gelezen/verborgen
  status per document worden gelezen/geschreven via Supabase in plaats van de in-memory demo store
  (`src/lib/data/live-store.ts`), met Row Level Security zodat gebruikers alleen hun eigen data zien.
- **Sync**: `/api/sources/sync` schrijft geïmporteerde documenten naar `bm_documents` (best-effort;
  een mislukte opslag toont een waarschuwing maar blokkeert de sync niet).
- **Full-text search (optioneel)**: `bm_search_documents` (Postgres `websearch_to_tsquery`) is
  beschikbaar via `searchFts()` in `src/lib/data/repository.ts` voor relevantie-gerangschikt zoeken
  over de *volledige* Supabase-catalogus (niet beperkt tot de ~3000 meest recente dat de client-cache
  laadt). De standaard zoekbalk gebruikt nog steeds de snelle, synchrone client-side zoekmachine
  (`search-service.ts`) over de gehydrateerde cache; `searchFts()` is een aanvullende laag die apps/
  scripts kunnen aanroepen wanneer bredere server-side dekking nodig is.
- Lijst-**delen** (`bm_list_shares`) is nog niet gemigreerd en blijft ook in live-modus in-memory.

### "Invalid login credentials" in live-modus

Dit betekent dat Supabase Auth de combinatie e-mail/wachtwoord niet herkent — meestal omdat:

- er nog geen account bestaat (registreer via `/register`), of
- de demo-inloggegevens (`demo@beleidsmonitor.nl` / `demo123`) zijn geprobeerd tegen een echt
  Supabase-project. Die combinatie bestaat alleen in demo-modus, niet in `auth.users`.

Na registreren kan Supabase, afhankelijk van je projectinstellingen, een bevestigingsmail
vereisen voordat inloggen werkt:

1. Ga naar Supabase Dashboard → **Authentication → Providers → Email**.
2. Staat **"Confirm email"** aan? Dan moet de gebruiker eerst op de link in de bevestigingsmail
   klikken (de app toont hiervoor de melding "Bevestig eerst uw e-mailadres…" na registratie/login).
3. Wil je dat voor lokale tests uitschakelen, zet **"Confirm email"** uit — nieuwe accounts zijn dan
   direct ingelogd na registratie. Niet aanbevolen voor productie op een gedeeld project.

De migratie (`supabase/migrations/001_initial.sql`) bevat al een trigger die automatisch een
`bm_profiles`-rij aanmaakt zodra een gebruiker zich registreert (`bm_on_auth_user_created`), dus
handmatig een profiel aanmaken is niet nodig. Controleer alleen of die migratie daadwerkelijk is
uitgevoerd op het gedeelde Supabase-project (SQL Editor → plak het bestand → Run).

## Zoeken

Ondersteund in v1:

- losse woorden
- exacte woordgroepen (`"..."`)
- OR via `|`
- trailing wildcards (`natuurherstel*`)
- negatieve termen (`-meststoffen`)

Contextscore weegt titel zwaarder dan samenvatting/body, met bonussen voor meerdere termen, organisatie en thema.

## Nog niet geïmplementeerd

- Lijst-delen (`bm_list_shares`) blijft in-memory, ook in live-modus (geen migratie/tabel)
- Geavanceerde Boolean AND-parsing
- Infinite scroll (nu paginering)
- PDF full-text extractie uit Kamerstukken/resources

## Licentie

Intern project — niet voor hergebruik van derden zonder toestemming.
