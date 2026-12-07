# Angular production opt-in canary runbook

Operational runbook for dogfooding the Angular web application (`kody.codes`) on
live production traffic for allowlisted accounts before cutover, rolling back
with zero DNS changes, and completing mandatory canary retirement cleanup within
**7 days**.

This runbook adapts the proven TanStack Start opt-in canary pattern
(`kody-production` + immutable release candidate + allowlisted routing overlay)
to the Angular worker (`packages/angular-routing-worker/`).

## 1. Architecture and safety invariants

- **Traffic overlay:** `kody-angular-router-<sha>` sits on `kody.codes/*` in
  front of `LEGACY` (`kody-production`) and `ANGULAR` (`kody-angular-<sha>`).
- **Zero exposure to non-allowlisted users:**
  - `ANGULAR_ALLOWED_PERSON_IDS` holds a non-empty, deduplicated JSON array of
    approved 64-character hex `stable_user_id` hashes.
  - Opt-in uses the signed `__Host-kody_ng` cookie
    (`HttpOnly; Secure; SameSite=Lax; Path=/`), signed with a dedicated
    `ANGULAR_ROLLOUT_SECRET` (`>= 32` characters, distinct from
    `COOKIE_SECRET`).
  - `/__ng/opt-in` requires an active allowlisted session verified against
    `APP_DB` (rejects expired sessions, `suspended_at`, `deleting_at`,
    `deleted_at`, and `password_changed_at` lockouts).
  - `/__ng/opt-out` clears `__Host-kody_ng` even after session expiry and
    sanitizes `redirectTo`/`returnTo` to same-origin relative paths outside
    `/__ng/` (no open redirects).
  - Candidate assets (`/__ng/<40-char-sha>/...`) and RPCs
    (`/__ng/<40-char-sha>/_rpc/...`) verify both the exact SHA-256 asset
    manifest (`ANGULAR_ASSET_MANIFEST_SHA256`) and an active allowlisted
    session.
  - All `ANGULAR` responses carry `Cache-Control: private, no-store`,
    `CDN-Cache-Control: no-store`, `Cloudflare-CDN-Cache-Control: no-store`,
    `Vary: ..., Cookie`, and `X-Kody-Canary-Lane: angular`.
  - Protocol routes (`/mcp`, `/oauth`, `/oidc`, `/api`, `/webhooks`, `/_rpc/`,
    `/_serverFn/`, `/health`, `.git`, WebSocket upgrades, non-document requests)
    and all anonymous / non-allowlisted / non-opted-in requests route directly
    to `LEGACY` with `X-Kody-Canary-Lane: legacy`.
  - Selected service failures return `502` and **never** retry cross-lane.
- **Inactive worker isolation:**
  - Candidate and routing workers MUST have `workers_dev: false`,
    `preview_urls: false`, zero `triggers.crons`, zero `routes` /
    `custom_domains`, zero `migrations`, and zero `queues.consumers`.
  - Candidate workers bind Durable Objects and Workflows cross-script and never
    claim ownership.

## 2. Pre-activation build and verification gate

Every canary release pins a full 40-character commit SHA (`$RELEASE_SHA`).

1. **Generate the exact SHA-256 asset manifest from `dist/client/`:**

   ```sh
   node tools/ci/verify-angular-opt-in-manifest.ts generate \
     dist/client "$RELEASE_SHA" .tmp/angular-opt-in/asset-manifest.json
   ```

2. **Build the inactive candidate and router configs:**

   ```sh
   node tools/ci/angular-opt-in-config.ts build \
     .tmp/angular-opt-in/production.json \
     packages/angular-routing-worker/wrangler.jsonc \
     "$RELEASE_SHA" \
     .tmp/angular-opt-in/approved-person-ids.json \
     .tmp/angular-opt-in/asset-paths.json \
     .tmp/angular-opt-in/review.json
   ```

3. **Validate inactive Wrangler configs (`workers_dev: false`,
   `preview_urls: false`, zero crons):**

   ```sh
   node tools/ci/angular-opt-in-config.ts validate-wrangler \
     packages/angular-routing-worker/wrangler.jsonc kody-angular-router
   ```

4. **Deploy inactive candidate and router workers (no live route yet):**
   - Deploy `kody-angular-$RELEASE_SHA` and `kody-angular-router-$RELEASE_SHA`
     via CI with production secrets from the trusted secret store
     (`COOKIE_SECRET` matching production; `ANGULAR_ROLLOUT_SECRET` distinct and
     `>= 32` chars; never rotate live production secrets).
   - Confirm via Cloudflare API that both scripts have `workers_dev` disabled
     and `previews_enabled: false`.

5. **Run automated verification and enforce `< 1 hour` proof freshness:**
   - Capture `.tmp/angular-opt-in/verification-proof.json` proving `health`,
     `publicDocuments`, `exactAssets`, `anonymousDenial`, `invalidPreference`,
     and `openRedirectDenied` all pass for `$RELEASE_SHA` and the exact
     `ANGULAR_ASSET_MANIFEST_SHA256`.
   - Run the manifest + config + proof freshness gate
     (`maxVerificationAgeMs = 3_600_000` ms):

   ```sh
   node tools/ci/verify-angular-opt-in-manifest.ts verify \
     dist/client .tmp/angular-opt-in/asset-manifest.json \
     --wrangler packages/angular-routing-worker/wrangler.jsonc \
     --proof .tmp/angular-opt-in/verification-proof.json
   ```

   If the verification proof is `>= 1 hour` old, re-run verification before
   activating the route.

## 3. Activation (single overlay route, zero DNS change)

1. **Snapshot existing zone routes and custom domain ownership** for
   `kody.codes` (confirm `kody.codes` custom domain is owned by
   `kody-production` and no conflicting `kody.codes/*` route exists).
2. **Persist the pre-activation snapshot** to
   `.tmp/angular-opt-in/route-receipt.json` (`mode 0600`).
3. **Create the single overlay route**
   (`POST /zones/$CLOUDFLARE_ZONE_ID/workers/routes`):

   ```json
   {
   	"pattern": "kody.codes/*",
   	"script": "kody-angular-router-<40-char-sha>"
   }
   ```

4. **Record the returned route `id`** in
   `.tmp/angular-opt-in/route-receipt.json` immediately. Do **not** alter DNS
   records or the `kody-production` custom domain.

## 4. Live smoke verification

Run immediately after route creation (within 5 minutes):

1. **Anonymous traffic stays on `legacy`:**

   ```sh
   curl --silent --show-error --dump-header - --output /dev/null \
     -H "Accept: text/html" https://kody.codes/pricing | grep -i x-kody-canary-lane
   # Expect: X-Kody-Canary-Lane: legacy
   ```

2. **Anonymous access to candidate namespace is denied (`403` / `404`):**

   ```sh
   curl --silent --output /dev/null --write-out "%{http_code}\n" \
     "https://kody.codes/__ng/${RELEASE_SHA}/page-init.js"
   # Expect: 403
   curl --silent --output /dev/null --write-out "%{http_code}\n" \
     "https://kody.codes/__ng/0000000000000000000000000000000000000000/page-init.js"
   # Expect: 404
   ```

3. **Allowlisted opt-in & canary lane check:**
   - Sign in as an allowlisted account on `https://kody.codes`.
   - Visit `https://kody.codes/__ng/opt-in`, submit the form, and confirm
     `Set-Cookie: __Host-kody_ng=...; HttpOnly; Secure; SameSite=Lax; Path=/`.
   - Load `/account` and `/@<org>/-/overview` and confirm
     `X-Kody-Canary-Lane: angular`, `Cache-Control: private, no-store`, and zero
     console/hydration errors.
   - Exercise core flows: OAuth consent, credentials reveal, email, files/Yjs,
     billing, MCP, and Desktop bridge.
4. **Allowlisted opt-out & open-redirect check:**
   - Submit
     `POST https://kody.codes/__ng/opt-out?redirectTo=https://evil.example` from
     the same-origin form and verify `Location: /` and `__Host-kody_ng` cleared
     (`Max-Age=0`), with subsequent navigation returning
     `X-Kody-Canary-Lane: legacy`.
5. **Canary soak acceptance gate:**
   - Run for **>= 48 hours** of real daily production usage across multiple
     `main` refreshes (confirming deploy-skew recovery via `X-Kody-Build`), with
     zero new Sentry error spikes.

## 5. Exact-route rollback (seconds, zero DNS change)

If any regression appears in Sentry, live smoke, or allowlisted dogfooding:

1. **Delete ONLY the single recorded overlay route** from
   `.tmp/angular-opt-in/route-receipt.json`:

   ```sh
   curl --fail --silent --show-error -X DELETE \
     -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
     "https://api.cloudflare.com/client/v4/zones/${CLOUDFLARE_ZONE_ID}/workers/routes/${ROUTE_ID}"
   ```

2. **Verify rollback:**
   - Confirm `GET /zones/${CLOUDFLARE_ZONE_ID}/workers/routes` no longer
     contains `${ROUTE_ID}` or any `kody-angular-router-*` script.
   - Confirm the `kody.codes` custom domain still maps to `kody-production`.
   - Confirm `curl -sI -H "Accept: text/html" https://kody.codes/health` returns
     `200` directly from `kody-production` (no `X-Kody-Canary-Lane` header).
   - Never modify or delete `kody-production` during canary rollback. For
     `kody-production` rollbacks after full cutover, follow
     [Production rollback](./rollback.md).

## 6. Mandatory canary retirement cleanup checklist (< 7 days SLA)

Open a tracked cleanup issue **before** merging the cutover PR. Temporary canary
Workers hold copies of production secrets and **must be deleted within 7 days of
cutover** (strictly avoiding the 29-day cleanup tail from the TanStack Start
migration).

The cleanup issue is **ready to close ONLY when every checkbox below is
verified:**

- [ ] **Overlay route removed within 10 minutes of cutover:**
      `GET /zones/$CLOUDFLARE_ZONE_ID/workers/routes` shows zero
      `kody-angular-router-*` routes and `kody.codes` routes directly to
      `kody-production`.
- [ ] **All temporary candidate Workers deleted:** every `kody-angular-<sha>`
      script deleted from the production Cloudflare account
      (`DELETE /accounts/$CLOUDFLARE_ACCOUNT_ID/workers/scripts/<name>`).
- [ ] **All temporary routing Workers deleted:** every
      `kody-angular-router-<sha>` and `kody-angular-router` script deleted from
      the production Cloudflare account.
- [ ] **Live Cloudflare script inventory verified:** run a live script list and
      confirm **zero** matching workers remain:

  ```sh
  curl --fail --silent --show-error \
    -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
    "https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/workers/scripts" \
    | jq -r '.result[].id' \
    | grep -E '^kody-angular(-router)?(-[a-f0-9]{40})?$' || echo "CLEAN: zero temporary Angular canary workers"
  ```

- [ ] **Canary rollout secret retired:** `ANGULAR_ROLLOUT_SECRET` removed from
      GitHub Actions secrets and any local/temporary secret stores (production
      `COOKIE_SECRET` untouched).
- [ ] **Routing worker & opt-in tooling removed from git:**
      `packages/angular-routing-worker/`, `tools/ci/angular-opt-in-config.*`,
      `tools/ci/verify-angular-opt-in-manifest.*`, and any opt-in workflow modes
      deleted in a clean follow-up PR.
- [ ] **7-day asset archive & Sentry steady-state confirmed:** no remaining
      deploy-skew or stale-chunk error spikes from pre-cutover browser tabs.
- [ ] **Cleanup completed within SLA:** completion timestamp recorded on the
      tracking issue `< 7 days` after cutover merge.
