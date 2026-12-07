import { config as configureZod } from 'zod'

// Side-effect module imported first in `main.ts` so `jitless: true` runs
// before any statically imported Zod schema evaluates `allowsEval()` under
// Kody's strict `script-src 'self' 'nonce-...'` CSP.
configureZod({ jitless: true })
