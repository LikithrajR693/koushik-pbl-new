# SmartStock 2.0

[Open SmartStock](https://smart-stock-2.web.app) · [Render API health](https://koushik-pbl-new.onrender.com/api/health) · [Original AI Studio project](https://ai.studio/apps/355290b6-ca36-408b-b677-47c2e6d69750)

## Using the app

Choose **Register** to create a private Firebase account. Use the same email and password on other devices. Wait for **Cloud synced** before closing. Each account starts with sample shops. An owner can create an empty shop in Settings. Roles control the view within one account. Separate accounts do not share a store.

Choose a demo user for a browser-only workspace. Older browser accounts can use **Use an older browser-only account** on their original device. No existing browser data or credentials are uploaded automatically. Use fictional data in the shared local demo.

Under **Local Markets**, search for tomato, rice or sunflower oil. The [Department of Consumer Affairs](https://fcainfoweb.nic.in/) publishes national averages, with retail figures per kilogram and wholesale figures per quintal. These are benchmarks, not individual supplier quotes. The server checks the feed every 30 minutes on demand. Gemini may supply sourced results for other searches when quota is available. The regional comparison table contains sample data and manual quotes.

## Source map

| Area | Files |
| --- | --- |
| React frontend | [src/App.tsx](src/App.tsx), [views](src/components/views), [layout](src/components/layout) |
| Express API | [server.ts](server.ts), [market feed](backend/market.ts) |
| Firebase sign-in | [cloud.ts](src/lib/cloud.ts), [LoginView.tsx](src/components/views/LoginView.tsx) |
| Firestore | [workspace.ts](src/lib/workspace.ts), [access rules](firestore.rules), [Firebase deployment](firebase.json) |
| Demo and legacy storage | [storage.ts](src/lib/storage.ts), [auth.ts](src/lib/auth.ts), [seed data](src/lib/seedData.ts) |
| Data types and calculations | [domain.ts](src/types/domain.ts), [engines.ts](src/lib/engines.ts) |

## Development and deployment

Use Bun with the checked-in lockfile. Run `bun install --frozen-lockfile`, then `bun run dev` and open http://localhost:3000. The server reads the optional `GEMINI_API_KEY` from its environment. Keep the key out of client variables and Git. This checkout points at the live Firebase project. Use the local demo when testing without a cloud account.

- Type check with `bun run lint`. Run parser tests with `node --test tests/market.test.mjs` on Node 24 or newer.
- The opt-in `tests/cloud-smoke.ts` integration test creates and removes temporary Firebase users and test data. It requires `SMARTSTOCK_TEST_PROJECT=smart-stock-2` and runs with `bun run tsx tests/cloud-smoke.ts`.
- Render builds with `bun install --frozen-lockfile && bun run build` and starts with `NODE_ENV=production bun server.ts`. Deploy the latest commit manually for a public Git source.
- Run `bun run build` before `firebase deploy --only hosting --project smart-stock-2`. Deploy rule updates with `firebase deploy --only firestore:rules --project smart-stock-2`.
- Firebase Hosting serves the public SDK configuration at `/__/firebase/init.json`. Express mirrors that path for Render. The Firebase domains call Render for market prices. Set `VITE_API_ORIGIN` at build time to override the API host.

Firestore in Mumbai stores one metadata document per UID and up to 32 parts of 240,000 bytes each. A transaction checks the revision before writing changes. On conflicting edits, download a JSON backup and reload the cloud version. There is no automatic merge or offline disk queue. A larger multi-user installation would need an explicit membership model and a different storage layout.
