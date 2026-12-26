# Project Spec — Moving Fairy

## Overview

Moving Fairy is a web app on thefairies.ie that helps people moving from one country to another — with an optional onward move to a third country — decide what to sell, donate, discard, or ship. The primary AI agent is Aisling, who provides item-by-item relocation guidance covering voltage compatibility, import restrictions, shipping economics, and multi-leg move strategy.

The framework is route-configurable: users set their departure country, arrival country, and optional onward country (with timeline and certainty level). Aisling's advice is tailored to the configured route. At launch, the supported route is US → Ireland, with optional onward to Australia. Additional country knowledge modules are added without changing Aisling or the core framework.

---

## Tech Stack

| Concern | Choice |
|---|---|
| Language | TypeScript (strict mode) |
| Framework | Next.js 16 (App Router) |
| Package manager | pnpm |
| Database | Supabase — Postgres (Frankfurt, `eu-central-1`) |
| Auth | Supabase Auth |
| Object storage | Supabase Storage (Frankfurt, RLS-integrated) |
| CSS | CSS Modules + CSS Custom Properties (Nós Design System tokens) |
| Component library | @thefairies/design-system (Nós DS) — consumed via GitHub git reference |
| Icons | Lucide Icons |
| Animation | Framer Motion |
| Font | Source Sans 3 (weights 400/500/600/700, via `next/font/google`) |
| LLM — Aisling (assessment, item chat, sticker scan) | Newest Sonnet, found at run time (`src/lib/ai/models.ts`); pin an id only with `AISLING_MODEL` |
| LLM — Light assessment | Newest Haiku, found at run time; pin an id only with `LIGHT_ASSESSMENT_MODEL` |
| App hosting | Fly.io (EU region — Amsterdam or Frankfurt) |
| MCP server | Fly.io — separate app, TypeScript |
| E2E testing | Playwright |
| Unit testing | Vitest + `@testing-library/react` |

---

## GDPR and Data Residency

All user data — database, object storage, authentication — is hosted in the EU (Supabase Frankfurt region). The application server runs on Fly.io EU region. No user data transits US infrastructure.

Supabase and Fly.io both provide a Data Processing Agreement (DPA). These must be signed before launch.

---

## Architecture

```
Browser
  └── Next.js app (Fly.io, EU)
        ├── API routes → MCP Server (Fly.io, EU, separate Fly app)
        │                    └── Supabase Postgres (Frankfurt)
        ├── Upload endpoint → optimise (WebP, 1024px max, ~80% quality)
        │                    └── Supabase Storage (Frankfurt)
        └── Supabase Auth (Frankfurt)
```

The MCP server is a persistent TypeScript process on Fly.io. All database reads and writes go through named MCP tools — Aisling and all API routes call MCP tools exclusively; no direct DB access from the app layer.

See `.specs/architecture.md` for the full system design including all MCP tools.

---

## Project Structure

```
moving-fairy/
  .claude/
    agents/
      aisling.md              # Primary fairy — relocation advice, box management
    memory/
      decisions.md
      changelog.md
      issues.md
  .specs/
    PROJECT_SPEC.md           # This file
    architecture.md           # System design and MCP tool catalogue
    data-model.md             # DB schema and enums
    ux-flow.md                # UX design (UXicorn owns)
    features.md               # User-facing feature log (UXicorn owns)
    personas.md               # User personas (UXicorn owns)
    light-assessment.md       # Light assessment spec
  knowledge/
    countries/
      us-departure.md
      ie-arrival.md
      au-arrival.md
    voltage.md
    shipping-economics.md
  src/
    app/                      # Next.js App Router
      moving-fairy-tokens.css # Moving Fairy brand overrides for Nós DS tokens
    components/               # Shared UI components
    lib/                      # Utilities, helpers
    mcp/                      # MCP server (separate Fly app)
  e2e/                        # Playwright tests
    fixtures/
  CLAUDE.md
```

---

## Commands

| Command | Script |
|---|---|
| Dev server | `pnpm dev` |
| Build | `pnpm build` |
| Unit tests (watch) | `pnpm exec vitest` |
| Unit tests (CI) | `pnpm exec vitest run` |
| Unit tests + coverage | `pnpm exec vitest run --coverage` |
| E2E tests (all) | `pnpm exec playwright test` |
| E2E tests (mobile) | `pnpm exec playwright test --project=mobile-safari` |
| E2E tests (debug) | `pnpm exec playwright test --ui` |
| Lint | `pnpm lint` |
| Type check | `pnpm typecheck` |

---

## UI/UX Standards

### Component library: Nós Design System (@thefairies/design-system)

The Nós Design System is the shared component library for thefairies.ie platform, consumed as a GitHub git reference dependency. It provides fully styled, accessible components built to the thefairies.ie design language.

**Components in use:**
`Navigation`, `Button`, `Badge`, `AuthCard`, `ChatContainer`, `ChatMessage`, `ChatInput`, `ThinkingDots`, `TypingCursor`, `EditPanel`, `OnboardingWizard`, `EmptyState`, `Spinner`, `Skeleton`, `Toast`, `RecommendationCard`, `ConfirmDialog`, `CostStrip`, `SidePanel`

**Dependencies removed:** Tailwind CSS, tailwind-merge, class-variance-authority, tw-animate-css, and the shadcn CLI have all been removed from the project.

### Design tokens

Design tokens come from `@thefairies/design-system/styles/tokens.css` and are CSS Custom Properties. Moving Fairy brand overrides are applied in `src/app/moving-fairy-tokens.css`.

**Colour direction:**
- Primary: warm, confident green (clover, not corporate teal)
- Accent: warm amber
- Neutral: warm greys
- Verdict colours: green (SHIP/CARRY), amber (SELL), warm grey (DONATE/DISCARD), soft blue (REVISIT)
- Error: warm red
- All colours must pass WCAG 2.2 AA contrast (4.5:1 body text, 3:1 UI components)

### CSS: CSS Modules + CSS Custom Properties

CSS Modules are the styling layer for any component-level styles not covered by Nós DS components. No Tailwind, no styled-components.

- Use `cn()` (wraps clsx) for conditional class joining
- Tokens from `@thefairies/design-system/styles/tokens.css` are available as CSS Custom Properties everywhere
- Responsive breakpoints: mobile < 768px, tablet 768–1024px, desktop > 1024px
- Respect `prefers-reduced-motion` for all animated components

### Layout

- **Top navigation:** DS `Navigation` component (Decisions, Boxes, Settings)
- **Primary layout:** decisions-first — the decisions list (`/decisions`) is home. Items are added via batch photo upload or text description. Each item is assessed in the background by Aisling and displayed as a `RecommendationCard`.
- **Item detail:** per-item view at `/decisions/:id` with assessment card and per-item chat (Phase 2)
- **Boxes:** box management at `/boxes` with box detail at `/boxes/:id`

### Icons: Lucide Icons

Default for shadcn/ui, tree-shakeable, MIT-licensed. Early icon set: `Camera`, `Send`, `ChevronDown`, `ChevronUp`, `ArrowLeft`, `X`, `Check`, `AlertCircle`, `Loader2`, `Image`, `Package`, `RotateCcw`.

### Animation: Framer Motion

Justified by three specific patterns in the UX spec:

1. **Stepped form transitions** — directional slide animations between onboarding steps; `AnimatePresence` for exit animations
2. **Cost calculator updates** — number pulse (scale 110%, 300ms ease-out), fade on data change
3. **Collapsible panels** — spring-based height animations for calculator, box cards, profile slide-over

**Rules:**
- Every animation must respect `prefers-reduced-motion` via `useReducedMotion()` hook — fall back to instant
- No decorative motion. If removing the animation changes nothing, remove it
- Duration: 150–300ms for most transitions. Snappy, not cinematic

### Font: Source Sans 3

Source Sans 3 via `next/font/google` (`display: 'swap'`, `subsets: ['latin']`, weights 400/500/600/700). Source Sans 3 is Adobe's open-source humanist sans-serif — formerly Source Sans Pro — and is the standard font across the thefairies.ie design system. It is clean and highly legible at all sizes, equally suited to UI chrome and long-form text.

```
font-family: 'Source Sans 3', 'Segoe UI', Arial, ui-sans-serif, system-ui, -apple-system, sans-serif;
```

**Type scale:**
- Body: 16px (never smaller on mobile)
- Small/secondary: 14px
- H1: 32px mobile / 40px desktop
- H2: 24px mobile / 28px desktop
- Verdict labels: 16px, semibold (600), uppercase, letter-spacing +0.05em
- Line height: 1.5 body, 1.3 headings
- Tabular numbers enabled (OpenType) for cost calculator figures

---

## Accessibility

**Standard:** WCAG 2.2 AA minimum.

### Tooling

**Build-time:**
- oxlint's `jsx-a11y` rules (the full jsx-a11y recommended set) — catch missing alt text, invalid ARIA, missing labels. `npm run lint`.
- TypeScript strict mode — ARIA prop typo detection

**Test-time:**
- `@axe-core/playwright` — axe scan as final assertion in every Playwright E2E flow
- `vitest-axe` — axe scans in Vitest component tests

**Manual protocol (before each release):**
- Keyboard-only navigation of every new feature
- VoiceOver (macOS/iOS) and NVDA (Windows) for chat live regions and form flows
- `prefers-reduced-motion` toggle test for all animated components

---

## Testing

### E2E: Playwright

**Config:** `playwright.config.ts` at project root. Tests in `e2e/`.

**Browser projects:**
```
desktop-chrome:   1280x720, Chromium
mobile-safari:    iPhone 14 viewport, WebKit   ← primary use case
tablet:           iPad viewport, WebKit
```

**Conventions:**
- One file per UX flow: `onboarding.spec.ts`, `chat.spec.ts`, `cost-calculator.spec.ts`, `box-management.spec.ts`
- Selectors: `data-testid` only — never CSS classes or DOM structure
- Every test file ends with an axe accessibility scan
- AI responses mocked at API route level via `route.fulfill()` — test UI behaviour, not AI
- Photo uploads tested via `setInputFiles()` with fixtures in `e2e/fixtures/`
- `prefers-reduced-motion` tested via `page.emulateMedia({ reducedMotion: 'reduce' })`
- Use `webServer` config to auto-start Next.js dev server before tests

### Unit: Vitest

**Config:** `vitest.config.ts` at project root. Test files co-located as `*.test.ts` / `*.test.tsx`.

**What to unit test:**
- Form validation logic (departure/destination rules, conditional fields)
- Cost calculator computations (totals, item count aggregation)
- Box label generation (sequential numbering, room name normalisation)
- Verdict colour/display mapping
- Currency formatting and utility functions
- Individual component rendering and interaction states

**What NOT to unit test (use Playwright instead):**
- Multi-step form flows
- Chat message sequencing and scroll behaviour
- Photo upload end-to-end flows
- Navigation between views
- Anything depending on the Next.js router or server components

---

## Code Style

- TypeScript strict mode: `"strict": true` in `tsconfig.json`
- oxlint (`.oxlintrc.json`): Next.js, React and React hooks, jsx-a11y, TypeScript and import rules, carried over rule by rule from the former ESLint config (eslint-config-next core-web-vitals + typescript, jsx-a11y recommended). Replaced ESLint so TypeScript could move to its current major (owner's decision, 18 Dec 2026). `eslint-disable` comments are honoured by oxlint.
- Prettier for formatting
- No `any` types without an `// eslint-disable-next-line` comment explaining why (oxlint reads these)
- Server Components by default; opt into `"use client"` only when needed (event handlers, browser APIs, Framer Motion)
- `cn()` (wraps clsx) for all conditional class strings

---

## Known Constraints

- All advice is specific to the US → Ireland (→ Australia) emigration route. Additional routes can be added by adding country knowledge modules — no changes to Aisling required.
- All DB access must go through the MCP server. Aisling and API routes never touch Supabase directly.
- Images stored only for SHIP and CARRY verdicts. All others get lightweight records only.
- GDPR: all user data stays in EU. No exceptions.
- The Dynastar DS-5500 transformer (5,500W, bi-directional) may be part of a user's move — factor into all electrical item assessments when present in user profile.
- At launch, users provide their own Anthropic API key (from console.anthropic.com — separate from a claude.ai subscription). The key is stored encrypted at rest and used server-to-server only.

---

## Repo-specific rules

- **Aisling answers every user-facing relocation question.** Her agent definition, `.claude/agents/aisling.md`, is the single source of truth for item decisions, customs, voltage and shipping knowledge: it holds all of it inline and depends on no external reference files. Change her knowledge there, not in a separate document.
