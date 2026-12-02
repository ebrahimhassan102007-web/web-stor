# E-Vora design system

One token file, one set of primitives, both themes first-class. A component may
only paint itself through a token; a literal colour is a bug that
`tests/theme-system.test.ts` fails on.

## Tokens (`src/app/globals.css`)

Two blocks define the whole system — `[data-theme="dark"]` and
`[data-theme="light"]`. `:data-theme` lives on `<html>`, chosen by a cookie and
rendered by the server, so there is no flash of the wrong theme.

| Group | Tokens | Used for |
| --- | --- | --- |
| Surfaces | `--bg-deep`, `--bg-base`, `--bg-raised`, `--bg-card`, `--input-bg` | page canvas, raised panels, cards, fields |
| Lines | `--border-subtle`, `--border-strong`, `--glass-border` | card and divider borders |
| Text | `--foreground`, `--muted` | body and secondary text |
| Brand / status | `--accent-red`, `--accent-green`, `--champagne`, `--dawn-violet` | primary actions, success, ratings, info |
| Header chrome | `--mp-header-bg`, `--mp-header-sub`, `--mp-header-fg`, `--mp-header-muted`, `--mp-header-subtle`, `--mp-header-border`, `--mp-header-hover`, `--mp-header-chip`, `--mp-header-accent` | two-tier marketplace header, mobile drawer header, footer back-to-top |
| Search | `--mp-search-bg`, `--mp-search-fg`, `--mp-search-placeholder`, `--mp-search-cat-bg`, `--mp-search-cat-fg`, `--mp-search-border` | the header search field |

Rules:

- The search field belongs to the surface it sits on — dark in dark mode, light
  in light mode. It is never white inside a dark header.
- In light mode the header is light too. There is no "always dark" chrome.
- `text-white` is only correct on top of the brand fill (`bg-primary`,
  `bg-gradient-to-br from-primary`).

## Utilities

`globals.css` also registers composed utilities so pages do not repeat class
lists: `.mp-card` (the standard surface), `.btn-primary` / `.btn-secondary` /
`.btn-buy` / `.btn-ghost` / `.btn-icon`, `.badge-*`, `.eyebrow`, `.title-luxe`,
`.input-dark`, `.search-luxe`, `.lift`.

## Primitives (`src/components/ui/primitives.tsx`)

Presentation-only — no data access, no client state, so adopting one can never
change behaviour.

- `Card`, `CardHeader` — the standard surface and its heading row.
- `Badge` — tone-based status pill (`neutral | brand | success | warning | danger | info`).
- `StatTile` — KPI tile for the account, seller and admin surfaces.
- `Alert` — inline notice with a tone.
- `EmptyState` — empty list/table placeholder with one clear action.
- `DashboardShell` — sidebar + content layout that stacks on mobile.
- `SectionHeader`, `BreadcrumbNav` live in `ui/marketplace.tsx` (older module,
  still the canonical section heading).

## Adding a surface

1. Pick a token, not a hex value.
2. Check the same component in both themes (the header toggles instantly).
3. If it is a new kind of surface, add the token to **both** blocks — the theme
   test asserts every header token exists in each theme.
4. If it needs a new composite of tokens, add a utility to `globals.css` instead
   of copy-pasting class strings across pages.
