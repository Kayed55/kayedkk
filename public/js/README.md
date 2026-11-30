# Miyar pages and URLs

All pages use the same domain and authenticated session. `routes.js` maps URLs to pages. Vercel rewrites direct requests to the bootstrap HTML; server-side authorization remains unchanged.

| URL | Page |
| --- | --- |
| `/` | Main dashboard |
| `/mahzam`, `/azwa`, `/creative-gene` | Department home |
| `/<section>/evaluations`, `.../new`, `.../:id`, `.../:id/edit` | Evaluation list, create, details, edit |
| `/<section>/objections`, `.../:id` | Objections and details |
| `/<section>/evaluations/:id/objections/new` | Submit objection |
| `/<section>/reports`, `.../monthly`, `.../errors`, `.../actions` | Department reports |
| `/creative-gene/requests`, `/creative-gene/upload`, `/creative-gene/team` | CG workflows |
| `/creative-gene/evaluations/:id/workflow` | CG evaluation workflow |
| `/creative-gene/weeks/:date` | Selected CG week |
| `/creative-gene/objections/review` | CG objection review |
| `/creative-gene/reports/criteria`, `.../supervisor-actions` | Specialized CG reports |
| `/admin` | Administration home |
| `/admin/employees`, `.../:id` | Employees and employee details |
| `/admin/users`, `.../deleted` | Users and deleted users |
| `/admin/departments`, `/admin/templates?dept=:id` | Departments and evaluation templates |
| `/admin/settings/:tab` | Settings tabs |
| `/admin/audit-log`, `/admin/quality-report` | Audit and quality reports |
| `/account`, `/notifications` | Account and notifications |
| `/login?next=...` | Login with validated return path |

The legacy CG approval page remains addressable at `/creative-gene/pending-approval` without reintroducing its menu entry.

## Source and build

- Edit `04-pages.js`, the canonical UI and shared-handler source.
- Run `npm run build:pages` to extract 31 page renderers using Acorn. Do not edit generated `page-modules/` files directly.
- `page-modules/core.js` contains shared UI and handlers. `page-loader.js` loads only the requested renderer and its renderer dependencies, with deduplication, timeout and retry.
- `index.html` defines bootstrap order. The browser does not load the original `04-pages.js` file.
- `npm test` covers route round trips, history, login return, unsaved forms, lazy modules and generated-source consistency.
- `npm run validate` and `npm run check:rpc` check syntax, assets and RPC sources.

URL separation does not create additional databases. Scoped reads and the existing sync layer continue to control data loading.
