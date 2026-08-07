# Draaiboek — 3-jaars nationaal archief backfill

Venster: **2023-08-05 → vandaag** (today − 3 jaar).  
Script: `scripts/run-2year-backfill.mts` (naam historisch; `--from=` bepaalt het venster).  
`--from=` wordt gerespecteerd; `SOURCE_*_BACKFILL_FROM` in `.env.local` dekt ook coverage-defaults.

## Voorwaarden

```
ARCHIVE_PIPELINE_ENABLED=true
SOURCE_TWEEDE_KAMER_BACKFILL_ENABLED=true
SOURCE_OFFICIELE_BEKENDMAKINGEN_BACKFILL_ENABLED=true
SOURCE_BWB_BACKFILL_ENABLED=true
SOURCE_TWEEDE_KAMER_BACKFILL_FROM=2023-08-05
SOURCE_OFFICIELE_BEKENDMAKINGEN_BACKFILL_FROM=2023-08-05
SOURCE_BWB_BACKFILL_FROM=2023-08-05
```

Stop eerst alle lopende `run-2year-backfill` processen (data blijft staan; alleen processen).

## Volgorde

1. **Tweede Kamer** (eerst — bounded)
2. Officiële Bekendmakingen (OEP / KOOP)
3. BWB

Eén bron tegelijk (of bewust parallel) om checkpoint-conflicten te vermijden.

## Tweede Kamer — starten / hervatten

```powershell
npx tsx scripts/run-2year-backfill.mts --source=tweede_kamer --from=2023-08-05 --maxBatches=15 --pageBudget=5
```

Log (deze sessie): `polpo-full-tk-3y.log`

Hervatten: zelfde command opnieuw; checkpoints hervatten incomplete maandvensters.  
Bij `Window … incomplete — rerun with same args to continue` → opnieuw starten.

## OEP — later (nog niet in start-sessie)

```powershell
npx tsx scripts/run-2year-backfill.mts --source=officiele_bekendmakingen --from=2023-08-05 --maxBatches=15 --pageBudget=5
```

Aanbevolen log: `polpo-full-oep-3y.log`

## BWB — later (nog niet in start-sessie)

```powershell
npx tsx scripts/run-2year-backfill.mts --source=bwb --from=2023-08-05 --maxBatches=15 --pageBudget=5
```

Aanbevolen log: `polpo-full-bwb-3y.log`

## Monitoring

```powershell
Get-Content polpo-full-tk-3y.log -Tail 30 -Wait
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'run-2year-backfill' } | Select-Object ProcessId, CommandLine
```

Status/API: archive status/baseline endpoints indien beschikbaar.

## Stoppen (data behouden)

```powershell
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'run-2year-backfill' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
```

## Rough ETA (TK 3y)

~36 maandvensters; drukke maanden vaak 5–15 batches × ~500 docs.  
Eerste bounded slice (`maxBatches=15`): vaak tientallen minuten tot ~2 uur.  
Volledige TK 3y met hervatten: ruwweg **~6–24 uur** wall-clock (afhankelijk van volume/rate limits). OEP/BWB daarna apart.
