# Design System Inspired by Chess.com

> Authentic **Chess.com Puzzles & Game Review** design system for **체닷 내 실수 퍼즐 트레이너** (`chess-blunder-trainer`), reverse-engineered directly from live desktop `1424×865` **`https://www.chess.com/puzzles/rated`** and **`https://www.chess.com/analysis`** using **`rea@6.4.0`** (`list-browser-targets`, `capture-web-screenshot`, `analyze-web-bundle`) plus 504 production CSS variables.
>
> **REA Evidence IDs:**
> - Rated Puzzles desktop screenshot: `ev_f8b0e7a05216f4484c1c78e13bcc12857e7254f8926ca0a9c62c23865a69523c`
> - Analysis desktop screenshot: `ev_b4d1a4669c2bd98a2ab9695bddc03c5aeeba021e4db2b07818d50d47d93e861b`
> - Rated Puzzles web bundle: `ev_b8d8e1ec8c39718dfc23e2a596d1eccb91b67c45b92ca098c43501e211be2cc1`
> - Analysis web bundle: `ev_23f9cc38b13cef6294ebfae98745d71067bc7887350bcf245b6e40021b02e915`

---

## 1. Visual Theme & Atmosphere

- **Aesthetic Philosophy:** Tactical focus, tactile glossy-beveled controls, and low-glare dark-room concentration. The workspace layers Chess.com's exact matte charcoal tokens (`--color-gray-800` `#312E2B` → `--color-gray-900` `#262421` → dark wells `rgba(0, 0, 0, 0.20)`) with translucent white glass surfaces (`rgba(255, 255, 255, 0.05)` / `0.10`) so the iconic Classic Green chessboard (`#EBECD0` / `#739552`), crisp Neo vector pieces, polygonal green/red analysis arrows, and move-classification badges command immediate visual focus.
- **Spatial Character:** Utility-first 3-column desktop workbench (`Left Nav Rail` + `Center Board Stage` + `Right Puzzles & Game Review Panel`) that keeps the chessboard, slim vertical eval bar, player strips, coach feedback, move comparison, and primary green CTA inside a single desktop viewport with zero bloated hero banners.
- **Tactile Identity:** Chess.com's live production glossy green 3D button (`linear-gradient(180deg, #81B64C 0%, #5D9948 100%)` with multi-layer inset highlights/shadows and subtle text shadow) paired with translucent glass secondary buttons (`linear-gradient(180deg, rgba(255,255,255,0.10) 0%, rgba(255,255,255,0.05) 100%)`), honoring `prefers-reduced-motion`.
- **Theme Strategy:** Authentic **Chess.com Dark** is the default theme (`data-theme="dark"`). A crisp **Chess.com Light** theme (`data-theme="light"`) preserves the Classic Green board, glossy green CTAs, and semantic move-classification badges for bright-room review.

---

## 2. Color Palette & Official Live Production Tokens

> **Provenance:** Core dark neutrals, green/red/gold/orange scales, link blues, glass overlays, and button gradients below are sourced directly from **504 live CSS custom properties extracted from `https://www.chess.com/puzzles/rated`**.

### Core Dark Theme Surfaces (Default — `[data-theme="dark"]`)

| App Token | Official Chess.com Var | Value | Role |
|---|---|---|---|
| `--page` | `--color-gray-800` / `--globalSiteBackground` | `#312E2B` | Main application canvas behind the chessboard and content pages |
| `--surface` | `--color-gray-900` / `--color-bg-opaque` | `#262421` | Left navigation rail, right Puzzles/Game Review panel, content cards |
| `--surface-header` | `--color-bg-secondary` over `#262421` | `#1F1D1A` | Recessed panel header, footer streak bar, input wells |
| `--surface-glass` | `--color-bg-subtler` | `rgba(255, 255, 255, 0.05)` | Subtle translucent coach card & hover wash |
| `--surface-glass-strong` | `--color-bg-subtle` | `rgba(255, 255, 255, 0.10)` | Secondary button top stop & translucent highlights |
| `--surface-dark-well` | `--color-bg-container-dark` | `rgba(0, 0, 0, 0.20)` | Recessed dark container overlay |
| `--line` / `--eval-black` | `--color-gray-700` / `--color-border-opaque` | `#4B4847` | Opaque dividers, eval bar dark half, elevated surfaces |
| `--line-subtle` | `--color-border-default` | `rgba(255, 255, 255, 0.10)` | Hairline glass borders on panels and cards |

### Core Light Theme Surfaces (`[data-theme="light"]`)

| App Token | Value | Role |
|---|---|---|
| `--page` | `#EAE8E4` | Warm stone-gray light workspace canvas |
| `--surface` | `#FFFFFF` | Navigation rail, Puzzles/Game Review panel, content cards |
| `--surface-header` | `#F4F3F0` | Panel header, recessed wells, streak footer |
| `--surface-alt` | `#F5F4F0` | Move comparison boxes, input backgrounds |
| `--control` | `#E7E6E5` | Raised secondary action buttons (matches `--color-gray-200`) |
| `--line` | `#DAD8D6` | Clean structural borders (matches `--color-gray-300`) |

### Brand Green, Glossy CTAs & Semantic Accents

| App Token | Official Chess.com Var | Dark Theme | Light Theme | Role |
|---|---|---|---|---|
| `--chess-green` | `--color-green-300` | `#81B64C` | `#81B64C` | Brand pawn mark, active rail indicator, best-move arrow, CTA top gradient stop |
| `--chess-green-mid` | `--color-green-400` | `#5D9948` | `#5D9948` | Glossy CTA bottom gradient stop |
| `--cta` / `--chess-green-deep` | `--color-green-500` | `#45753C` | `#45753C` | Accessible solid CTA fallback & `★ 정답` pill fill (5.44:1 with `#FFFFFF`), inset bevel bottom edge |
| `--accent-wash` / `--good-wash` | `--color-green-800` | `#1C3724` | `#EBF4E1` | Best-move / active wash (`#81B64C` on `#1C3724` = 5.38:1) |
| `--danger` | `--color-red-300` | `#FA412D` | `#E02828` | Blunder border accent & red analysis arrow |
| `--bad` | `--color-red-200` / `--color-red-500` | `#FF6352` | `#AD1F24` | Blunder text & validation errors (5.28:1 on `#262421`, 5.53:1 on `#420C14`) |
| `--bad-wash` | `--color-red-800` | `#420C14` | `#FFE8E2` | Blunder move-comparison card & coach mistake wash |
| `--warn` | `--color-gold-300` | `#E3AA24` | `#99580E` | Warning & streak flame accent (7.40:1 on `#262421`) |
| `--gold` / `--badge-hint-bg` | `--color-gold-200` | `#F7C631` | `#F7C631` | Hint classification pill with `#1C1508` text (11.27:1) |
| `--puzzles-icon` | `--color-icon-puzzles` | `#FA742C` | `#DC501D` | Puzzles panel header icon accent (5.60:1 on `#262421`) |
| `--link` | `--color-text-link` | `#009FD9` | `#006EA0` | External game review & archive links (hover `#4DC3EA` / `#005882`) |

### Move Classification Badges (Game Review Language)

| Classification | Badge Background | Badge Text | Contrast | Usage |
|---|---|---|---|---|
| `?? 실수` (Blunder) | `#AD1F24` (`--color-red-500`) | `#FFFFFF` | 7.00:1 | Wrong move feedback badge |
| `★ 정답` (Best) | `#45753C` (`--color-green-500`) | `#FFFFFF` | 5.44:1 | Correct solution badge |
| `💡 힌트` (Hint) | `#F7C631` (`--color-gold-200`) | `#1C1508` | 11.27:1 | Active hint indicator |
| `복기` (Review) | `#3A3836` (dark) / `#E7E6E5` (light) | `#FFFFFF` / `#262421` | ≥ 11:1 | Default solving prompt & revealed header |

### Text Hierarchy

| Role | Official Chess.com Ref | Dark Theme | Light Theme | Contrast vs Surface |
|---|---|---|---|---|
| Primary (`--ink`) | `--color-text-boldest` | `#FFFFFF` | `#262421` | 15.48:1 (dark) / 15.48:1 (light) |
| Secondary (`--muted`) | `--color-gray-400` | `#BEBDB9` | `#575552` | 8.23:1 (dark) / 7.43:1 (light) |
| Tertiary (`--subtle`) | `--color-gray-500` tuned AA | `#A3A29E` | `#666564` | 6.08:1 (dark) / 5.83:1 (light) |

### Classic Green Chessboard & Overlays

| Element | Value | Notes |
|---|---|---|
| Light Squares (`--board-light`) | `#EBECD0` | Authentic Chess.com Classic Green parchment cream |
| Dark Squares (`--board-dark`) | `#739552` | Authentic Chess.com Classic Green tournament sage |
| Light-Square Coordinates (`.coord-on-light`) | `#739552` | Opposite-square Classic Green tucked top-left (`8..1`) & bottom-right (`a..h`) |
| Dark-Square Coordinates (`.coord-on-dark`) | `#EBECD0` | Opposite-square Classic Cream tucked top-left (`8..1`) & bottom-right (`a..h`) |
| Last-Move / Selection (Light) | `#F5F682` | Classic Chess.com bright yellow square highlight |
| Last-Move / Selection (Dark) | `#B9CA43` | Classic Chess.com chartreuse-yellow dark square highlight |
| Check Highlight | `#E04134` | Crisp red king-in-check alert |
| Hint Ring | `#E58F2A` | Dashed amber cue on best piece's origin square |
| Legal Move Dot / Capture Ring | `rgba(0, 0, 0, 0.20)` | Centered dot (`r=16`) and hollow capture ring (`r=42`) |
| Best-Move Arrow | `#81B64C` (`opacity: 0.86`) | Single-path polygonal Chess.com green analysis arrow |
| Blunder Arrow | `#FA412D` (`opacity: 0.86`) | Single-path polygonal Chess.com danger-red comparison arrow |
| Eval Bar (White / Black) | `#F1F1F1` / `#4B4847` | Live `--color-bg-white-eval-opaque` / `--color-bg-black-eval-opaque` |
| Pieces | Chess.com Neo SVG | Flat-sculpted dual-tone vector pieces (`docs/board.mjs`), soft drop shadow |

---

## 3. Typography Rules

- **Offline / Zero-CDN Stack:** Mirrors Chess.com's live `--font-family-system` with Korean Pretendard/Gothic fallbacks and zero external font requests (enforced by `tests/browser.mjs`).
  - **UI & Headings (`--body-font`):** `"Pretendard", -apple-system, BlinkMacSystemFont, "Segoe UI", "Apple SD Gothic Neo", "Malgun Gothic", system-ui, Helvetica, Arial, sans-serif`
  - **SAN Moves, Stats, Eval & Keycaps (`--number-font`):** `"Consolas", "SFMono-Regular", "Cascadia Mono", ui-monospace, monospace`
- **Type Scale:**
  - **Panel Title (`#training-title`):** `1.15rem` bold (`800`), `-0.02em` tracking; Analytics/Settings page `h1`: `clamp(1.55rem, 3vw, 2.05rem)` bold (`800`).
  - **Coach Headline (`#puzzle-title`):** `1.06rem` bold (`800`).
  - **Body & Coach Copy:** `0.9rem–0.94rem`, `1.5` line-height.
  - **Board Coordinates:** `700 17px` sans-serif inside-corner labels (`8..1` top-left on left edge, `a..h` bottom-right on bottom edge).

---

## 4. Layout Principles & 3-Column Architecture

### Desktop Workspace (`≥ 960px`, REA-Measured from `1424×865` Chess.com)
1. **Column 1 — Left Navigation Rail (`170px` sticky, `100dvh`, `rgba(0,0,0,0.2)` over `#302E2B` = `#262421`, `padding: 8px 8px 12px`, zero right border):**
   - Borderless top brand lockup (`체닷 복기` + green pawn emblem)
   - Borderless `40px` nav buttons (`5px` radius, `12px` gap) with Chess.com semantic colored icons (orange Puzzles `#FA742C`, blue Analytics `#009FD9`, slate Settings `#98B4D0`) and dark wash active pill (`rgba(0,0,0,0.24)`)
   - Bottom pinned rail footer (`gap: 8px`, zero hairline divider): full-width `40px` glass `새로고침` action button + subtle ghost theme toggle (`#theme`)
2. **Column 2 — Center Board Stage (`minmax(0, 1fr)`, `#312E2B`, `16px` outer viewport gutters):**
   - Top & bottom player strips (`40px` height, `40×40` crisp `3px`-radius square avatars, aligned strictly to the board's left edge — `padding-left: 40px` past eval bar)
   - Flush board assembly: `30px` vertical **Eval Bar** (`#403D39` / `#FFFFFF`, `2px` radius, `10px` score) + `10px` gap + shadowless `3px`-radius **Classic Green Board** (flat sharp Neo pieces without drop-shadow blur, `2.8%` / `22px` opposite-square coordinates)
3. **Column 3 — Full-Height Right Puzzles & Review Panel (`minmax(356px, 420px)`, `min-height: calc(100dvh - 32px)`, `5px` radius, `#262421`, zero outer border):**
   - Full-bleed darker top header (`#1F1D1A`) with large orange puzzle glyph + `실수 복기` title, dataset pill, and dark segmented mode switcher
   - Chess.com's iconic **Coach Avatar (`54×54`) + Crisp White Speech Bubble (`#FFFFFF` / `#312E2B`, left-pointing tail)** with semantic move-classification badges (`복기` / `★ 정답` / `?? 실수` / `💡 힌트`)
   - Borderless translucent metadata well + Game Review move-comparison/variation study module
   - Bottom-docked darker footer (`margin-top: auto`, matching `rated-sidebar-footer-component`) housing glass secondary actions (`힌트 / 다시 두기 / 해답`), glossy 3D green primary CTA (`다음 퍼즐`), and compact solved/streak counters
3. **Column 3 — Right Puzzles / Game Review Panel (`356px–408px`, `#262421`, stretched flush to board height):**
   - Recessed `#1F1D1A` header: orange Puzzles icon (`#FA742C`) + `실수 복기`, `#dataset-source` pill, segmented mode bar (`오늘의 복습`, `전체 실수`, `집중 훈련`), collapsible focus filters
   - Coach / Move Classification glass card + compact 3-row facts
   - Game Review Move Comparison card (`?? 실수 수` `#420C14` / `★ 최선의 수` `#1C3724` / `평가 손실`, variation toggle, SAN chips, `#009FD9` `원본 대국 보기 ↗`)
   - Bottom-anchored tactile action dock: 3-up glass secondary row (`힌트 H`, `다시 두기 R`, `해답 S`) + glossy 3D green `다음 퍼즐 N` CTA
   - Recessed `#1F1D1A` Puzzle Streak footer (`해결한 퍼즐`, `연속 풀이`)

### Responsive Breakpoints
- **Tablet & Mobile (`< 960px`):** Left rail becomes a compact horizontal top bar; workspace stacks cleanly as `Panel Header & Mode Bar → Board Stage → Coach & Controls Panel → Library`.
- **Ultra-Narrow Mobile (`390px` & `320px`):** Eval bar hides below `520px`, keycaps hide below `400px`, `#flip` stays single-line, and zero horizontal overflow (`scrollWidth === viewport.width`) is enforced across all 3 pages.

---

## 5. Component Stylings & Elevation

- **Primary Glossy Green CTA (`button.primary` — live Chess.com `.cc-button-primary`):**
  ```css
  background-color: #45753c;
  background-image: linear-gradient(180deg, #81b64c 0%, #5d9948 100%);
  color: #ffffff;
  text-shadow: 0 1px 0 rgba(0, 0, 0, 0.2);
  border-radius: 5px;
  box-shadow:
    inset 0 1px 0 rgba(178, 224, 104, 0.4),
    inset 0 -1px 0 #45753c,
    inset 0 2px 4px rgba(178, 224, 104, 0.5),
    inset 0 -2px 4px rgba(69, 117, 60, 0.5),
    0 1px 2px rgba(0, 0, 0, 0.14),
    0 2px 4px rgba(0, 0, 0, 0.1);
  ```
- **Secondary Glass Buttons (`.actions-secondary button`, `.quiet-button`, `.backup-actions button` — live Chess.com `.cc-button-secondary`):**
  ```css
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.10) 0%, rgba(255, 255, 255, 0.05) 100%);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.08),
    0 1px 2px rgba(0, 0, 0, 0.14),
    0 2px 4px rgba(0, 0, 0, 0.1);
  ```

---

## 6. Accessibility & Verification

- **WCAG 2.1 AA Compliance:** Every UI text, CTA fallback, link, icon, badge, focus ring, and chart pair across both Dark and Light themes is verified via `node .work/contrast.mjs` (`50/50` checks passing).
- **Board Accessibility:** Inside-corner `#739552` / `#EBECD0` coordinates live inside `aria-hidden="true"` SVG art while 64 native `<button data-square>` controls provide full ARIA square/piece names, roving arrow-key navigation, and dual-ring keyboard focus indicators.
- **Reduced Motion:** Button press travel and eval-bar height transitions run only under `@media (prefers-reduced-motion: no-preference)`.
