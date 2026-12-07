# Web app rendering and server state

See [process flow diagrams](./tanstack-start-flows.md) for ownership,
navigation, reads, writes, state, authorization, protocols, and deployment.

The web app uses Angular, Angular Router, and TanStack Query. The existing
worker services remain shared business logic. Website reads and mutations use
typed RPC endpoints under `/_rpc/*`.

[`appConfig`](../../packages/worker/angular/app.config.ts) creates a QueryClient
for each server request and each browser session, then installs Angular SSR and
Query hydration. Router owns matching, navigation, preloading, scroll
restoration, and document assets. Query owns reusable resources and remaining
page payloads. One-time authorization, verification, and approval pages use
foreground resolvers so their token results do not become reusable server-state
caches.

## Reads and navigation

Use `createPageQuery` for shared query options and `createKodyPageResolver` in
route resolvers. See [navigation freshness](#navigation-freshness) for cache
policy and [page sections](#page-sections) for rendering slow reads.

### Navigation freshness

[`createPageQuery`](../../packages/worker/angular/core/page-query.ts) builds
shared query options for resolvers and mounted components. Keys contain the
actor, resource, and normalized resource inputs, including organization and
filters where applicable. The organizations routes share
[`account-rpc.ts`](../../packages/worker/angular/pages/account/account-rpc.ts).

A fresh cache hit needs no payload request. An ordinary stale cache hit renders
the retained data and revalidates in the background. A cache miss waits for the
payload. Explicit invalidation waits for authoritative data, even during an
optimistic write. Query receives its own cancellation signal, so canceling one
navigation does not abort a read needed by another observer.

Private navigation also verifies identity in a blocking route guard,
concurrently with the destination resolvers. Router waits for that gate before
committing. Every data RPC independently authorizes its own read. The guard
check protects cached data without forcing cold reads to wait for a separate
round trip. That same verification request checks access to the destination
organization, so an authorized warm navigation can reuse its cached payload
without a second permission request unless the query has its own authorization
policy. On navigation, a query with `freshAuthorization` can reuse a read for
the exact key sent less than five seconds ago (`freshAuthorizationWindowMs`). It
awaits a qualifying in-flight read (including a hover preload) or uses its
cached result. Without a qualifying read, or after explicit invalidation,
navigation waits for a server read. The
[page-query tests](../../packages/worker/angular/core/page-query.node.test.ts)
cover reuse, invalidation, and cancellation of older in-flight reads. A
permission revoked after a successful read can leave that result eligible for
reuse within the window. The
[route access guard](../../packages/worker/angular/core/route-access-guard.ts)
still runs its separate access check on private navigations that require session
verification. Server handlers independently enforce access. Presentation-only
Credentials, Jobs, and Values filters reuse the committed page authorization.
Known static public pages skip that verification request.

The app disables Query's default focus and reconnect refetches. Its
[`activation handler`](../../packages/worker/angular/core/refresh-on-activation.ts)
checks identity before refreshing private data. Query options declare
`meta.actorKey`, so refresh and permission invalidation cover resource queries
without a registry of page or domain names. This avoids returning a new
account's data into a previous account's mounted document.

### Page sections

[`createKodyPageResolver`](../../packages/worker/angular/core/page-query.ts)
waits for the main page read. It starts optional section reads alongside it and
waits up to the render budget for them (1 second for app pages, 300 ms for
marketing pages). Pending section reads can finish during Query hydration.

#### Workspace Overview

The [Overview route](../../packages/worker/angular/routes/workspace.routes.ts)
resolver waits for `orgOverviewQuery`. The mounted
[`WorkspaceOverviewPageComponent`](../../packages/worker/angular/pages/workspace/workspace-overview-page.component.ts)
uses `KodyPageSectionComponent` to load repositories, recent runs, upcoming
jobs, billing, run locations, and skill metrics as their sections come into
view.

The
[Overview server handlers](../../packages/worker/angular/server/handlers/org-management.ts)
return not-found when the viewer has no workspace role. The main read
[checks org-wide `job:read`](../../packages/worker/src/app/run-history-access.ts)
before loading run history. When that check denies access, the page shows an
access notice instead of the run history. The
[billing summary loader](../../packages/worker/src/app/handlers/org-usage.ts)
checks `billing:read` after the workspace role check. The awaited overview read
also supplies the permission flag; the billing section is omitted when access is
denied and shows its empty state if no billing summary is available.

The main read also returns up to twelve apps through
[`loadOrgOpenableAppsData`](../../packages/worker/src/app/org-apps-data.ts),
which shares the Apps page loader. Apps the viewer opened in this workspace come
first, most recently opened first, then the rest by newest `updatedAt`.
`servePackageAppRequest` records each signed-in page visit that passes run
consent in `package_app_last_opened` with
[`recordPackageAppLastOpened`](../../packages/worker/src/app/package-app-last-opened.ts),
a deferred write that never fails the page. It applies the Apps page visibility
rules (package visibility or an `app:execute` grant) and keeps only apps the
viewer may open, so each Apps rail tile launches the app and its cog links the
package page only when the viewer may open it.

### Files feature page

The
[Files marketing route](../../packages/worker/angular/routes/public.routes.ts)
renders
[`FeatureDetailPageComponent`](../../packages/worker/angular/pages/public/feature-detail-page.component.ts)
for the scripted collaboration demo, not a live Files workspace.

## Writes

Mutation lifecycle callbacks own cache updates and reconciliation, including
after the submitting component unmounts. Submitted variables retain their actor,
organization, location, and exact query key. UI callbacks such as navigation
remain tied to the mounted submitter.

Operation-specific Query mutations return operation results rather than rebuilt
page payloads. Their lifecycle callbacks capture the submitted resource scope
and reconcile related queries, including when a response is lost because the
server may have committed the write. Entity patches target the matching cache
shape. Mutation identity does not come from document-head metadata. Pending
controls follow Query mutation state; submitter guards apply to notices, draft
resets, and navigation rather than preventing pending state from settling.
App-owned UI machines (`packages/worker/client/routes/*-state.ts`) own their
submission fences through `#client/ui-actor.ts` instead of Query pending state.

Page-shaped optimistic resources use scoped Query mutation overlays while writes
are pending, then reconcile the captured resource scope when writes settle.
Reads remain independent, including first navigation to a resource. Forms retain
local drafts; saved server data comes from Query. Secrets and one-time revealed
credentials stay outside reusable page caches.

## HTTP boundary

Website forms call typed `/_rpc/*` endpoints, not JSON companion URLs. Request
middleware applies CSRF and document identity checks. Domain boundaries enforce
session status, organization and resource authorization, rate limits, write
leases, and audit events. Organization selection is explicit input, never a
Referer hint. Deletion acquires its own exclusive lifecycle lock. Callback and
protocol requests keep their existing security checks.

Explicit HTTP route handlers under `packages/worker/angular/http-routes/` own
the remaining HTTP protocols. Unsupported methods are rejected before any
document render runs. HEAD cannot consume signed verification links. A failed
request is never redispatched to render its error, because a write may already
have committed.

The [HTTP inventory](./tanstack-start-http-contracts.md) records the retained
endpoints. The official API worker, MCP, OIDC, OAuth, and package-app protocols
keep their existing external contracts.

## Remaining custom code and checks

Actor verification, organization scoping, mutation dependencies, and
cache-driven head updates express Kody behavior. Angular owns HTTP SSR and
browser routing. Shared URL builders only construct paths and do not dispatch
requests. Retained Remix imports provide cookie, schema, data-table, and HTML
utilities; they do not match website routes or dispatch website actions.
User-authored package apps may also use Remix independently of Kody's web UI.

Browser regressions under [`e2e/start`](../../e2e/start) cover identity changes
and permission revocation.

`npm run build` verifies the Angular client and SSR bundles via
[`tools/ci/verify-angular-build.mjs`](../../tools/ci/verify-angular-build.mjs)
and rejects legacy runtime leaks. `npm run validate` runs the complete local
gate. SSR Query dehydration includes successful queries and excludes settled
errors such as authorization redirects. A protected read that depends on a
parent resource's authorization waits for that check. Independently authorized
reads, such as the Overview reads, can start together.

Passing that gate does not replace authenticated preview testing or matched
production performance measurements.

Production origin deployments retain hashed public client assets for seven days,
so an open tab can still import a lazy chunk after the next deploy. The deploy
workflow restores the latest production asset archive, merges it after Vite
builds, then saves the archive after the origin deploy succeeds. Only assets
present in the new build refresh their retention timestamp. HTML, unversioned
public files, source maps, and server bundles are excluded. Archive errors fail
the deploy instead of silently discarding assets. The first deploy starts the
archive; it cannot recover files removed before retention began.

## Matched page identity

Shared page components read their matched scope via
[`matched-page-scope.ts`](../../packages/worker/angular/core/matched-page-scope.ts).
The full displayed URL is separate from normalized Query inputs. Jobs filters
and Credentials filters therefore retain their URL state without changing their
server data identity. Search controls keep an immediate draft until their
navigation completes; functional search updates compose rapid filter changes.
Typed whitespace stays in presentation state while resource inputs normalize it.
The shell uses its committed route location; only navigation-close effects and
requested-destination error displays use the global location.

## Resource queries

Credentials filters are typed presentation search parameters. They share the
same actor/org/selection cache entry and do not remount the page. Confirmed
presentation-only changes skip both the access check and payload resolver;
actual page entries retain fresh authorization. Credentials detail visibility
depends on the authorized list, so that aggregate stays in one RPC rather than
splitting it into two calls that repeat the same permission work.

Email has separate actor/org/filter list queries, actor/org/message detail
queries, and actor notification-destination queries. The resolver starts
independent reads together. Selecting another message reuses the list and
destinations; returning to a fresh detail reuses that detail too. Cold detail
navigation uses three parallel RPCs rather than one aggregate RPC, a transport
tradeoff that must be measured rather than called a universal speedup.

Email optimistic classification is derived from Query mutation state. It does
not overwrite the shared server cache or block reads behind pending writes.
Accepted responses patch only the affected entity, and settlement reconciles
both successful and lost responses, including after unmount. Other messages can
be updated concurrently. Email reads run independently of pending writes.

The collection server boundary authenticates the original HTTP request, sharing
its request-scoped authentication lookup with middleware. A separate resource
request binds the destination organization and is checked for denial before data
access. Resource headers never establish the caller's identity.

See
[`operations.node.test.ts`](../../packages/worker/angular/pages/operations/operations.node.test.ts)
for resource reuse and independent request startup.
