# KaosTilSystem

KaosTilSystem er en gratis, nettleserbasert PWA for studenter som vil gjøre kaotiske pensumbilder, PDF-er, notater og tekstfiler søkbare lokalt.

Appen er bevisst laget uten backend, konto, cloud-database, serverless functions, betalte AI-API-er eller skjulte kostnader. Den kan kjøres lokalt i nettleseren eller deployes som statiske filer.

## Hva appen gjør

- Importerer bilder, PDF, TXT og Markdown
- Har nytt importsystem for bokbilder, presentasjoner og andre filer
- Støtter mange filer samtidig med importkø og status per fil
- Samler flere boksidebilder under én bok/importgruppe
- Samler PDF-/slidefiler som én presentasjon når de importeres sammen
- Kjører OCR lokalt i nettleseren med Tesseract.js
- Trekker ut PDF-tekst lokalt med pdf.js
- Lagrer alt lokalt i IndexedDB via Dexie.js
- Lager nøkkelord og enkle sammendrag med algoritmer
- Finner relaterte filer basert på bok, samling og felles nøkkelord
- Har bibliotek, søk, tags, samlinger og metadata
- Har “Spør arkivet”, en smart lokal søkefunksjon
- Har flashcards
- Har JSON-backup, restore, TXT-eksport og Markdown-eksport
- Fungerer som installert PWA på iPhone/Mac når den er åpnet fra Safari/Chrome

## Viktig kostnadsprinsipp

Ikke bruk eller legg til:

- OpenAI API, Anthropic API, Gemini API eller ekstern AI
- Supabase, Firebase, AWS, Azure eller Google Cloud
- Vercel/Netlify/Railway/Render serverless functions
- eksterne embeddings, pgvector, Pinecone eller Redis Cloud
- konto, auth, betalingssystemer eller API-nøkler

Dette prosjektet skal være frontend-only og statisk.

## Teknologi

- Vite
- React
- TypeScript
- Tailwind CSS
- vite-plugin-pwa
- Dexie.js / IndexedDB
- Tesseract.js med lokale OCR-assets
- pdf.js
- MiniSearch

## Kjør lokalt

```bash
npm install
npm run dev
```

Åpne adressen Vite viser, vanligvis:

```text
http://127.0.0.1:5173/
```

## Bygg produksjonsversjon

```bash
npm run build
```

Den statiske produksjonsappen bygges til:

```text
dist/
```

Du kan teste bygget lokalt med:

```bash
npm run preview
```

## Bruk uten terminal

`npm run dev` starter bare en lokal utviklingsserver. Når terminalen lukkes, stopper `localhost`. Det er normalt, og appen skal ikke prøve å holde `localhost` levende.

Riktig hverdagsbruk er:

1. Bygg appen som statisk PWA.
2. Publiser `dist/` på gratis statisk hosting.
3. Åpne produksjonslenken fra Safari/Chrome.
4. Installer PWA-en på iPhone/Mac.
5. Bruk appen fra fast URL uten terminal.

Kommando:

```bash
npm run build
```

Output-folder:

```text
dist
```

Viktig: ikke aktiver Workers, Functions, KV, D1, R2, serverless functions, databaser, auth eller andre eksterne tjenester. KaosTilSystem trenger bare statiske filer.

Ta JSON-backup før du bytter domene eller deploy-lenke. IndexedDB-data er knyttet til nettleserdomenet.

## Gratis deploy med Cloudflare Pages

Anbefalt metode: Cloudflare Pages som statisk hosting. Ikke opprett Workers, Functions, KV, D1, R2 eller andre tjenester.

1. Push prosjektet til GitHub.
2. Gå til Cloudflare Dashboard.
3. Velg Workers & Pages.
4. Velg Create application -> Pages.
5. Koble til GitHub-repoet.
6. Framework preset: Vite.
7. Build command: `npm run build`
8. Output directory: `dist`
9. Ikke aktiver Workers, Functions, KV, D1, R2, Queues, AI eller andre ekstra Cloudflare-tjenester.
10. Deploy.

Filen `public/_redirects` gjør at ruter som `/app/library` fungerer som statisk SPA på Cloudflare Pages.

## Installere på iPhone

1. Åpne produksjonslenken i Safari.
2. Trykk Del.
3. Velg Legg til på Hjem-skjerm.
4. Åpne KaosTilSystem fra Hjem-skjermen.

Etter at appen og statiske assets er cachet, kan allerede lagret innhold brukes offline. Første lasting av selve appen krever naturligvis at URL-en åpnes minst én gang.

## Bruk uten kostnader

1. Gå til Skann/importer.
2. Velg importtype: bokbilder, presentasjon/undervisningsmateriell eller annen fil.
3. Dra inn én eller mange filer.
4. Legg inn eller godta foreslått emne og tittel.
5. Importer lokalt.
6. Bilder OCR-kjøres lokalt. PDF og tekst analyseres lokalt.
7. Bruk Bibliotek for bøker, presentasjoner, filer, søk og filtrering.
8. Bruk Spør arkivet for lokale, kildebaserte svar.

“Spør arkivet” er ikke GPT-chat. Den bruker MiniSearch, nøkkelord, fuzzy matching, setningsrangering og utdrag fra dine egne filer.

## Backup

Gå til Innstillinger og bruk Eksporter JSON. Backupen inneholder importerte filer, OCR-tekst, metadata, bøker, importgrupper, presentasjoner, samlinger, sitater, spørsmål og flashcards.

Importer JSON brukes til restore.

Eksporter backup jevnlig, særlig før du:

- sletter nettleserdata
- bytter telefon eller Mac
- rydder Safari/Chrome-lagring
- installerer appen på nytt

## Unngå datatap

All data ligger lokalt i nettleserens IndexedDB. Hvis du sletter nettsteddata for appens domene, kan arkivet forsvinne. Det finnes ingen cloud sync i MVP.

Beste praksis:

- eksporter JSON-backup jevnlig
- behold backupfilen i iCloud Drive, Dropbox, ekstern disk eller lokal mappe
- ikke stol på nettleserdata som eneste kopi

## Begrensninger

- Ingen ekte GPT-chat
- Ingen automatisk sky-synkronisering
- Ingen konto eller flerbruker
- OCR kan være tregt på store bilder
- PDF-tekstuttrekk fungerer best på PDF-er med tekstlag
- Skannede PDF-er kan kreve OCR per bilde senere
- Veldig mange store filer kan fylle nettleserlagringen

## Fremtidige oppgraderinger

- Bedre batch-import
- OCR av skannede PDF-sider
- Valgfri lokal LLM, hvis den kan kjøres gratis på enheten
- Valgfri manuell OpenAI-modus, tydelig merket som betalt og aldri aktivert automatisk
- iCloud/Drive-basert manuell sync
- Companion iPhone-app
- Native app senere, hvis PWA ikke er nok
