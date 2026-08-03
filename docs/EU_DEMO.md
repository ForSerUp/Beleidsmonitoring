# Gastmodus — EU-monitoring (echte data)

Handleiding voor gebruik **zonder account** en **zonder demo-seed**.

## Configuratie (`.env.local`)

```env
NEXT_PUBLIC_DEMO_MODE=false
NEXT_PUBLIC_SKIP_AUTH=true
# NEXT_PUBLIC_EU_DEMO_SEED niet zetten
```

Controleer: `npm run check-env` → `MODE => guest live (echte bronnen, geen auth)`.

## Gebruik

1. `npm run dev` — herstart na elke `.env`-wijziging
2. Open http://localhost:3000 — auto-sync start (NL + EU)
3. **NL:** `/monitoring/nl`
4. **EU Documenten:** `/monitoring/eu` → tab Documenten
5. **EU Dossiers:** tab Dossiers → open dossier → tijdlijn + documenten per fase
6. **Verrijk dossier** — extra Cellar/EUR-Lex werken via CELEX/COM
7. Handmatig syncen: `/admin/sources` tab EU

## Wat u ziet

- Banner: *Gastmodus — echte bronnen, geen account*
- Geen demo-badges op gesynchroniseerde documenten
- Dossiers uit COM-voorstellen; lege fases: *Nog geen officiële bron gekoppeld*
- Tijdlijn rule-based (geen AI zonder API-key)

## Bekende beperkingen

- EP/Raad/triloog: gedeeltelijke API-dekking
- Gastmodus: data blijft in localStorage (deze browser)
- Full live (Supabase Auth): EU-documenten én dossiers in `bm_documents` / `bm_eu_dossiers`
- Council-register: gedeeltelijk via Cellar-proxy

## Troubleshooting

| Probleem | Actie |
|----------|--------|
| Nog demo/seed | `check-env` — `DEMO_MODE` moet `false` zijn |
| 0 EU-docs | Sync via Documenten-tab of `/admin/sources` |
| 0 dossiers | Tab Dossiers → *Dossiers opnieuw koppelen* |
| Lege tijdlijn | Verrijk dossier of opnieuw syncen |
