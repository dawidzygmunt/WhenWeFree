# WhenWeFree

Aplikacja do szukania wspólnego terminu. Organizator tworzy wydarzenie i wysyła link, a uczestnicy bez zakładania konta zaznaczają, kiedy mogą.

**Technologie:** Next.js 16 (App Router), React 19, TypeScript, PostgreSQL + Prisma, Clerk, Tailwind CSS, Vitest, Playwright.

## Uruchomienie

Potrzebujesz Node.js 22, Dockera i darmowego konta [Clerk](https://dashboard.clerk.com).

```bash
npm install
cp .env.example .env   # uzupełnij klucze Clerk
npm run db:up          # PostgreSQL w Dockerze, port 5432
npm run db:migrate
npx prisma generate
npm run dev
```

Aplikacja działa pod adresem http://localhost:3000.

## Testy

Testy integracyjne i E2E korzystają z osobnej bazy w Dockerze (port 5433, dane tylko w pamięci). Migracje uruchamiają się same.

```bash
npm run db:test:up
npx playwright install chromium   # tylko za pierwszym razem
```

| Polecenie | Co sprawdza | Baza |
|---|---|---|
| `npm test` | funkcje, hooki, komponenty i strony (jsdom) | nie |
| `npm run test:integration` | API na prawdziwym PostgreSQL, webhook, migracje | tak |
| `npm run test:coverage` | oba powyższe z progami pokrycia | tak |
| `npm run test:e2e` | zbudowana aplikacja w przeglądarce: komputer, telefon, tablet | tak |

- Testy czyszczą swoją bazę, dlatego nie uruchomią się na bazie bez `test` lub `e2e` w nazwie.
- W testach podstawiony jest tylko Clerk. Dlatego E2E obejmują ścieżki bez logowania, a panel organizatora sprawdzają testy komponentów i API.
- `npm run test:e2e` buduje aplikację z fikcyjnym kluczem Clerk. Przed `npm start` zbuduj ją ponownie przez `npm run build`.

GitHub Actions (`.github/workflows/ci.yml`) uruchamia lint, typy, build i wszystkie testy przy każdym pushu.

## Wdrożenie

Build nie zmienia bazy. Przed startem nowej wersji uruchom migracje z `DATABASE_URL` bazy produkcyjnej:

```bash
npm run db:migrate
```

## Struktura

- `src/app`: strony i API (`api/events`, `api/webhooks/clerk`)
- `src/components`, `src/hooks`: interfejs, siatka terminów, autozapis
- `src/lib`: walidacja, daty, tokeny edycji, limity
- `prisma`: schemat i migracje
- `tests`: `unit`, `components`, `integration`, `e2e`
