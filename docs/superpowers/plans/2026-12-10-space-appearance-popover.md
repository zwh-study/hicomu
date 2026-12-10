# Space Appearance Popover Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Return first-screen space to the layout preview by moving appearance forms into one dropdown.

**Architecture:** Keep all existing form state and API actions in `SpaceAppearance`; add one controlled disclosure with an absolutely positioned, labelled panel. Keep styling local to the existing settings stylesheet.

**Tech Stack:** Next.js 16, React 19, CSS, Vitest and browser acceptance checks.

**Spec:** `docs/superpowers/specs/2026-12-10-space-appearance-popover-design.md`

## Global Constraints

- Closed appearance toolbar occupies 48px and has one single-line trigger labelled 「外观设置」.
- One dropdown panel; default category 「基本信息」; no change to preview layout, existing API, permissions or save semantics.
- Community categories 「基本信息 / 头像 / 主题 / 样式」; home and explore categories 「基本信息 / 主题」.
- No new dependencies.

## Review Focus

- A 320px viewport: trigger remains one line and the panel and its actions remain usable.
- Keyboard-only: Enter/Space opens, all controls are reachable, and Esc restores trigger focus.
- Drafts: switch categories or close and reopen without saving; typed values remain.
- Avatar: file picker, upload feedback and removal still work after switching sections.
- Preview: its top coordinate is unchanged when opening, switching, or dismissing the popover.

---

### Task 1: Replace the appearance cards with one dropdown

**Files:**
- Modify: `components/SpaceAppearance.tsx` (disclosure, category controls, existing forms and feedback)
- Modify: `app/styles/settings.css` (toolbar and panel layout)
- Test: `scripts/check-space-studio.mjs` (Chromium acceptance on a disposable local instance)

**Interfaces:**
- Consumes: existing `SpaceAppearance({ space, apiBase }: { space: Space; apiBase?: string })` props and form state.
- Produces: same component API; a 48px toolbar, one button, and one category-selecting popover.

- [x] **Step 1: Establish the failing browser acceptance check.** Open a community layout settings page and assert the appearance area measures 48px with one visible button named 「外观设置」 and no visible name field. Expected before implementation: the forms are visible and the button is absent.
- [x] **Step 2: Read the installed Next.js client components and CSS guides.** Use `node_modules/next/dist/docs/01-app/01-getting-started/05-server-and-client-components.md` and `11-css.md` in that same directory.
- [x] **Step 3: Update `SpaceAppearance`.** Track disclosure state and active category (initially info). Render one trigger with `aria-expanded` and `aria-controls`, then one labelled non-modal panel containing buttons with selection state and the existing forms. Keep draft values in the parent component and status feedback inside the panel. Dismiss on outside pointer interaction or Escape; return focus on Escape.
- [x] **Step 4: Update `settings.css`.** Replace the two-column appearance rules with a 48px positioned toolbar and a single absolutely positioned, scrollable panel with a responsive width. Use existing surface, border and focus styles and ensure the panel layers above the preview without changing its position.
- [x] **Step 5: Re-run acceptance.** At desktop and 320px, measure the toolbar at 48px and check the preview's top coordinate before and after opening and switching. Check the exact categories on all three page types. Close by trigger, outside click and Escape; check keyboard focus, persistent drafts, existing saving/feedback and community avatar upload/removal.
- [x] **Step 6: Run regressions.** `npx tsc --noEmit`, Chromium smoke and `git diff --check` passed. `npm test` reported the same three failures as the baseline (`plugin-api`, `plugins`, `support`); 392 of 395 tests passed. A Q&A timestamp-ordering assertion failed on an earlier run and passed on rerun.
- [x] **Step 7: Commit verified changes.** Stage the affected files explicitly, leaving unrelated workspace changes untouched.
