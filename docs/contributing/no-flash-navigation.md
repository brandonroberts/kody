# No-flash navigation

Router retains the committed page while the destination's required loaders run.
Query provides either cached data or the read that those loaders await. The
page, its document metadata, and its styles must remain consistent during that
transition.

## Data readiness

[`appConfig`](../../packages/worker/angular/app.config.ts) configures Angular
Router and TanStack Query with intent preloading and blocking stale reloads.
Router's preload stale time is zero because Query owns payload freshness.

A route shares its query options between its resolver and component. The
resolver uses `createKodyPageResolver`; the component reads the same entry with
`injectQuery`. A normal stale cache hit can render immediately and refresh in
the background. A cache miss or required authorization check keeps the committed
page visible until the destination is ready. A not-found result (including when
a read uses it to deny access) goes to the route's not-found UI even if the
cache still holds data;
[`page-query.ts`](../../packages/worker/angular/core/page-query.ts) throws that
result on background reads too.

[`page-query.ts`](../../packages/worker/angular/core/page-query.ts) contains
those policies. [Web app rendering and server state](./tanstack-start.md)
explains identity checks, organization scoping, and mutation reconciliation.

## Document and styles

The root shell owns the HTML document independently of resolver success. The
loaded app layout owns the header, rail, footer, and page outlet. Error and
not-found components render inside that document.

[`DocumentHeadService`](../../packages/worker/angular/core/document-head.service.ts)
follows the committed page's metadata while Router retains responsibility for
document assets. A background payload update can update metadata without another
request or another copy of page data.

Feature styles are bundled alongside the lazy feature routes so content and
styles commit together and remain together while another route loads.

## Motion and verification

[`presentation-navigation.ts`](../../packages/worker/angular/core/presentation-navigation.ts)
handles presentation-only URL updates and navigation coordination without a
second click interceptor or navigation-data slot.

The browser suites cover account/admin navigation, query caching, document
metadata, and history. Their assertions check rendered content and data
freshness as well as the URL. Run them through `npm run test:e2e:run`; the full
local gate is `npm run validate`.
