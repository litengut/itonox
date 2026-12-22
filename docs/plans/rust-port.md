# Rust port: two studies

**Status: feasibility study, 2026-12-22. Nothing here is implemented.**

- **Study A** moves Nox to native Rust and keeps the Excalidraw fork in a webview.
- **Study B** also rewrites the fork one to one in Rust.
- [Interactive components](#interactive-components) compares seven ways to run user-written controls in either one.

## Verdict

|  | Study A: webview | Study B: full rewrite |
| --- | --- | --- |
| TypeScript to replace | about 77,000 lines | about 192,000 lines, of which [an existing port](#an-existing-port-excali-rust) already covers most of the drawing engine |
| Difficulty | Hard, mostly known work | Harder, but no longer from scratch |
| Hardest part | Live Markdown editor, native UI polish | GPUI drawing and panels, your fork's additions, trusting the port |
| Risk to existing drawings | None, same code draws them | High until proven by comparison tests |
| JavaScript left | Fork, canvas host, component sandbox | Only the component sandbox, if kept |
| Excalidraw updates | Still mergeable | Ported by hand, forever |
| Can stop halfway | Yes, after each phase | Only while the webview canvas still exists |

**Recommendation:** do Study A. Put the canvas behind a small protocol, so a Rust canvas can replace the webview later. Try Study B with `excali-rust` instead of a new rewrite, and only if a native canvas is a goal in itself.

Two reasons to be careful about the motive:

- **App size.** `Nox.app` is 728 MB. The bundled Claude executable is 366 MB of that and Electron's frameworks are 255 MB. Rust removes the second. Using the installed `claude` command instead of a bundled copy removes the first, and that needs no port.
- **Speed.** This study did not profile Nox. Profile first: a slow library load or search can move to a Rust module without replacing the UI.

## Where Nox is today

Lines of production code, without tests, locales or generated files:

| Part | Lines | Notes |
| --- | --- | --- |
| Nox (`packages/nox*`, `extensions`, `apps`) | 86,000 | 53,100 `.ts`, 28,800 `.tsx`, 4,200 CSS |
| Excalidraw fork (`excalidraw`, `element`, `common`, `math`, `utils`) | 115,000 | Plus 38,200 lines of tests in 94 files |

Three existing decisions help:

- [`packages/nox-host`](../../packages/nox-host/src/channels.ts) is already free of Electron and lists every fixed channel with its type. A Rust host can implement the same table.
- Few files import Excalidraw: 24 outside the fork, in the canvas, agent, OneNote, PDF, store and interactive packages. They mostly use `updateScene`, `getSceneElements…`, `getAppState`, `addFiles` and `scrollToContent`.
- Interactive code already talks to Nox only through [messages](../../packages/nox-interactive/src/renderer/protocol.ts). It never calls app code directly.

## Toolkit

Use **GPUI** with **GPUI Kit**. Alternatives checked on 2026-12-22:

| Toolkit | State | Fit |
| --- | --- | --- |
| [GPUI Kit](https://github.com/longbridge/gpui-kit) 1.1 | Released, used in a shipping trading app, 75+ components, code editor, Markdown, accessibility | **Best match** |
| [Blitz / Dioxus Native](https://github.com/DioxusLabs/blitz) 0.3 beta | Real HTML and CSS without a browser. Its README still lists "many bugs and missing features" | Watch it. Could draw interactive components later |
| [Tauri](https://github.com/tauri-apps/tauri) | Mature. Its UI is a webview | Rust backend only. The Solid UI would stay |
| [Xilem](https://github.com/linebender/xilem), [Floem](https://github.com/lapce/floem) | Xilem calls itself experimental. Floem's last crates.io release is from 2024 | No |

**Webview layering decides the design.** A system webview normally covers every native popover, menu and dialog above it. [GPUI Kit's webview](https://github.com/longbridge/gpui-kit/blob/main/crates/webview/README.md) solves this on macOS and Linux (X11) when built with its `gpui-fast` fork of GPUI. On Windows the webview still covers overlays. The crate calls itself experimental.

## Study A: Excalidraw in a webview

```text
Rust app (GPUI)                         one canvas webview (WKWebView)
sidebar, tabs, palette, properties      canvas host (TypeScript)
Markdown, chat, settings                  ├─ up to 3 kept-alive Excalidraw canvases
library, query, Git, AI, sync   ◄─────►   ├─ interactive embeds (sandboxed iframes)
        canvas protocol                   └─ canvas tools for the agent
```

### Canvas protocol

| Direction | Messages |
| --- | --- |
| Rust → canvas | `open(note)`, `activate(id)`, `apply(change)`, `setAppearance`, `setReadOnly`, `focus(element)`, `insert`, `runTool`, `renderPreview` |
| Canvas → Rust | `changed(delta)`, `selection`, `viewport`, `openNote`, `shortcut`, `dropped`, `toolResult`, `preview` |

- **Send deltas, not scenes.** Today `onChange` passes the whole element array by reference, which costs nothing inside one window. Across a webview it would be serialized each time. The fork already emits deltas through `onIncrement`.
- **Load images by URL.** Serve them through a `nox://` handler and never send base64 through messages.
- **Keep one webview for all canvases.** Move today's pool of three from [`Canvas.tsx`](../../packages/nox-canvas/src/Canvas.tsx) into it.
- **Keep Excalidraw-specific logic beside Excalidraw.** That covers [`canvasTools.ts`](../../packages/nox-agent/src/ui/canvasTools.ts), properties cards, stamps, previews and the OneNote element builder. With the component sandbox, roughly 9,000 lines of Nox stay TypeScript.

### What gets rewritten

| Part | Lines | Difficulty | Rust route |
| --- | --- | --- | --- |
| Model, query, library, store, property logic | 17,600 | Low to medium | Plain Rust and `serde`. Port the existing tests with it |
| Host, desktop shell, AI providers | 5,000 | Medium | Start the `claude` and `codex` commands directly. I found only community Rust versions of the Claude Agent SDK |
| Sidebar, palette, settings, properties, chat UI | 25,000 | Medium, high volume | GPUI Kit. Blur, grain, drag and drop and swiping between spaces need custom work |
| Markdown workspace | 4,400 | **High** | Live mode depends on CodeMirror replacing text with widgets in place. Not verified in GPUI Kit |
| Extensions | 23,600 | Medium | PDF: `pdfium-render`. Map: keep the Swift view, drop the Node bridge. OneNote: port the current parser |

The groups overlap slightly at the edges. Treat them as proportions.

### Risks

| Risk | Check before committing |
| --- | --- |
| The fork moves from Chromium to WebKit. Text widths, pointer events, clipboard and sandboxed frames can differ | Load the current canvas bundle in a WKWebView with 20 real drawings |
| Native menus, rounded corners and resizing over the webview | One GPUI window: canvas webview, a menu on top, a sidebar animating beside it |
| Keyboard focus and drag and drop across the boundary | Drag a native tab into the canvas. Press ⌘K while editing canvas text |
| Live Markdown editor | One note with folding, a table, inline math and one interactive block |

If WebKit fails the first check, `cef` or Tauri 3's CEF runtime (alpha 8) brings Chromium back, along with most of the size Rust saved.

## Study B: Excalidraw rewritten in Rust

"One to one" has three levels. Each needs its own proof:

1. **File:** every drawing opens and saves without losing a field, including unknown ones.
2. **Picture:** the same drawing looks the same.
3. **Behavior:** the same pointer and key events produce the same elements.

### An existing port: `excali-rust`

[`HutsonLabs/excali-rust`](https://github.com/HutsonLabs/excali-rust) is an MIT-licensed port of Excalidraw, translated file by file from a September 2026 version. Checked on 2026-12-22:

| Question | Finding |
| --- | --- |
| Does it work? | All 2,384 tests passed on this Mac. Many compare against output recorded from the original |
| How much is there? | About 99,000 lines of native Rust: file format, strokes, text measuring, drawing instructions, tools, binding, elbow arrows, snapping, undo |
| Is it tied to a browser? | Not the engine. Pointer and key handling is a plain Rust struct, though it sits in the `excali-wasm` crate and would need moving out. The panels (28,000 lines) are web-only and would be rewritten in GPUI |
| Does it draw natively? | To PNG and SVG. It has no GPUI window backend, but a local prototype (not in the repository) adds one in about 250 lines. Drawing, dragging, undo and typing work there. With 1,000 shapes on screen a redraw takes about 70 ms, so shapes need caching |
| Do Nox drawings survive? | In a five-element sample, `subtype`, `customData`, `frameRole`, `nox://` links and unknown fields were kept. `rawText` was dropped, which the fork uses. Math showed as plain `$…$` text and embeds as empty boxes |
| Is it maintained? | One author, 912 commits in two weeks, written in an agent-driven workflow, quiet since October. Treat it as code to adopt, not a dependency to follow |

Left out on purpose: live embeds, Mermaid import, AI features, collaboration and other languages. The fork's math, Markdown and roughly 900 marked changes would be added on top. The port follows a newer Excalidraw than the fork, so compare both on real drawings first.

Others I checked:

- [`gpui-excalidraw`](https://github.com/LittleGuest/gpui-excalidraw) (MIT) is a new editor on GPUI Kit, not a translation. Smaller and with features removed, but a useful example of the UI.
- [Lightweight Excalidraw](https://github.com/Dappner/lightweight-excalidraw) (MIT) is a working macOS app with ported interaction code. It aims for "pretty close" and cannot re-route elbow arrows yet.
- [`Excalidraw-rs`](https://github.com/adamosophy/Excalidraw-rs) is a redesign for the browser and has no license file.
- [Boundless](https://github.com/tsingliuwin/boundless) is a GPUI whiteboard under AGPL. Do not copy its code into Nox without deciding on that license.

### Breakdown

This is the size of the original. `excali-rust` covers most rows except the UI and subtypes.

| Fork part | Lines | Difficulty | Main problem |
| --- | --- | --- | --- |
| `element`, `common`, `math`, `utils` | 37,800 | Medium | Mostly pure geometry with good tests. Binding, elbow arrows and deltas are intricate |
| `App.tsx` and actions | 22,300 | **Very high** | One 13,700-line state machine for pointer, keyboard, selection, clipboard and tools |
| UI components | 29,300 | Medium, high volume | Color and font pickers, stats panel, menus, search, dialogs |
| Renderer and scene | 5,400 | High | Caching at each zoom level, clipping, dark mode, SVG and PNG export |
| Text editing | 1,100 | **High** | Rotated and zoomed text input with IME, plus identical wrapping |
| Subtypes (math, Markdown) | 3,800 | **High** | Laying out text mixed with formulas |
| Data | 4,200 | Medium | Migrations in `restore.ts`, clipboard formats, scenes embedded in PNG files |

Another 11,000 lines are fonts, snapping, hooks, history and similar support code.

Dropping features Nox may not need saves only about 8,000 lines: text-to-diagram AI (3,600), the shape library (2,900), the mobile UI (800) and collaborator display (800). Even then it is not strictly one to one.

### What I tested

**Hand-drawn strokes can match exactly, but not with the existing crate.** I drew 20,000 rectangles with the same seeds in three ways and compared every coordinate:

| Implementation                    | Matches rough.js 4.6.4        |
| --------------------------------- | ----------------------------- |
| Direct Rust port of its line code | 20,000 of 20,000, bit for bit |
| `roughr` 0.14                     | 0 of 20,000                   |

`roughr` uses a different random generator, so every existing drawing would get different wobble. Porting rough.js itself is the answer, and it is small. The test covered straight outlines. Curves and fills use trigonometry and still need the same check.

**Formulas: KaTeX layout, plus our own AsciiMath to LaTeX transpiler.** KaTeX itself is JavaScript and outputs HTML, which a canvas cannot draw directly. In Rust that means [RaTeX](https://crates.io/crates/ratex-layout) (MIT), a KaTeX port that returns a list of glyphs and lines to draw.

I compared the options with the fork's own MathJax 3.2.2:

| Route | Result | Existing drawings |
| --- | --- | --- |
| **RaTeX 0.1.16 (chosen)** | Accepted all 48 TeX formulas, about 4 ms for all of them. Of the 47 comparable ones, 39 were within 5% of MathJax's width and 34 within 5% of its height | Formulas shift slightly |
| [`d2-rs-math`](https://crates.io/crates/d2-rs-math) 0.1.14, a Rust translation of MathJax (MPL-2.0) | 46 of 48 had identical shapes and positions. `\boldsymbol{\nabla}` came out wrong, and `\ce{…}` renders although the fork has it switched off | Nearly all unchanged |
| MathJax itself in QuickJS, inside a Rust program | 7 of 7 gave the same SVG, including 3 in AsciiMath | Unchanged, but keeps a small JavaScript engine |

- **Largest differences in RaTeX.** `align` was twice as wide, `array` and `\xrightarrow` about 45% wider, and nested `\cfrac` 20% narrower. I compared sizes only, not the drawn pictures.
- **The transpiler is needed for either Rust crate**, since both only read TeX. It also makes the choice reversible: `d2-rs-math` can replace RaTeX without touching the rest.
- **What it must cover.** AsciiMath is the fork's default input. MathJax's parser for it is 1,543 lines with about 260 symbols. The fork adds `$` and backtick delimiters and its own color codes.
- **How to test it.** Run the same AsciiMath through MathJax, and compare that with the transpiled LaTeX run through MathJax. This checks the transpiler without KaTeX's layout differences getting in the way.
- **Keep the stored sizes** of formulas in existing drawings until they are edited, so bound arrows and frames do not move.
- **Drawing is ours to write.** `ratex-gpui` exists but uses the `gpui-pre` crates, while GPUI Kit pins `gpui` 0.3.0. Drawing from Rust was not tested.

### What cannot be identical for free

- **Text.** Browsers measure and shape text themselves, and saved elements store those sizes. Use the saved sizes when opening a drawing, and measure again only on edit. Wrapping can still differ then.
- **Math next to text.** In mixed text, the fork puts the words and formulas in a hidden page element and asks the browser for their positions. A Rust version has to reproduce that layout, plus wrapping around bound arrows.
- **Mermaid.** [`merman`](https://github.com/Latias94/merman) lays out diagrams in Rust. Turning the result into editable elements is still our work.

### How to do it safely

1. Record real sessions in the TypeScript editor as input events plus resulting elements.
2. Replay them in Rust and compare the elements. The fork's 1,169 tests supply more cases, though many run through React and cannot be reused as they are.
3. Port in this order: file format, geometry, strokes, read-only renderer, selection and moving, drawing tools, text, arrows, panels.
4. Ship the **read-only renderer first**, for previews. It is useful alone and shows picture differences without risking edits.
5. Let users switch to the Rust canvas per note. Remove the webview only when recorded sessions match.

## Effort

If I write the code, output is about 7 seconds per 1,000 tokens. This assumes 12 tokens per line and reworking code several times:

|  | Rust to write | Rework factor | My writing time |
| --- | --- | --- | --- |
| Study A | 75,000 to 90,000 lines | 2 to 3 times | about 4 to 7 hours |
| Study B on `excali-rust`, on top of A | 30,000 to 45,000 lines | 3 to 4 times | about 2 to 5 hours more |
| Study B from scratch, on top of A | 90,000 to 120,000 lines | 3 to 4 times | about 7 to 12 hours more |

**Writing is not the bottleneck.** The table leaves out compiling, running tests, debugging and your review, and I have no solid basis for estimating those. They will take much longer than the writing. Study B is worse than its line count suggests, because "does dragging this arrow feel the same" needs a person or a recorded comparison for every case.

## Interactive components

Today a component is Solid JSX with Tailwind, compiled by Babel and run in a sandboxed iframe. It appears in three places: as a whole note, inside Markdown, and on a canvas. It can also be [published as a website](../interactive-notes.md#export-or-publish-a-website). The iframe is free in Electron. In a native app it is the last reason to ship a browser engine.

| Concept | Existing notes work | Sandbox | On a rotated or layered canvas | Many at once | Effort |
| --- | --- | --- | --- | --- | --- |
| 1. One webview each | Yes | Strong | No | Poor | Low |
| 2. Live when active, picture otherwise | Yes | Strong | Yes, as a picture | Good | Medium |
| 3. Off-screen Chromium | Yes | Strong | Yes | Fair | High |
| 4. Same JSX, native drawing | Partly | Medium | Yes | Very good | High |
| 5. Native building blocks | No, new format | Nothing to run | Yes | Very good | Low |
| 6. GPUI Shell scripts | No, rewrite | Medium | Yes | Good | Medium |
| 7. WebAssembly | No, rewrite | Strong | Yes | Good | High |

### 1. One webview per component

Load today's sandbox page in a small system webview placed over the note. Everything keeps working. Each one costs a web view, scrolling can lag behind native text, and it cannot sit between two shapes. Good for a full interactive note, bad for ten controls in a paragraph.

### 2. Live when active, picture otherwise

Show a saved picture of each component. On hover, click or focus, swap in one of a few reused webviews. When a component's data changes, refresh its picture in the background.

The picture scrolls, rotates and layers like any image. The costs are a short delay on first use and no continuous animation while inactive. Let a component ask to stay live, with a limit per note.

### 3. Off-screen Chromium

Chromium draws into a GPU texture that Rust places anywhere. This gives the best fidelity in Study B, including rotation. It also ships Chromium again and needs its own code for input, IME and accessibility.

### 4. Same JSX, native drawing

Compile the same source for Solid's _universal_ target, run it in QuickJS, and draw the result with GPUI:

```text
index.jsx → Solid universal compiler → QuickJS → createElement / setProp / insert → GPUI
```

I compiled a sample block with a synced counter, `Kit.Button`, `For` and an input. The compiler version in this repo already produces calls like `createElement("div", …)` with no DOM code. Running it was not tested.

`Kit` would become native Rust controls, which suits it because notes already use it as a global. Anything touching `window`, `<canvas>`, element refs, arbitrary CSS or `@ui-sdk/solid` directly would not work. Such notes fall back to concept 2.

### 5. Native building blocks

Ship common controls in Rust and describe them as data:

````markdown
```nox
rating property=rating max=5
slider property=progress min=0 max=100
board query="#project" group=status
```
````

There is no code, so there is nothing to compile, review or trust. It loads instantly and is easy for the assistant to write correctly. It can only do what Nox ships.

### 6. GPUI Shell scripts

[GPUI Shell](https://github.com/longbridge/gpui-kit/blob/main/docs/gpui-shell.md) runs JavaScript in QuickJS and draws native controls, with each capability granted explicitly. It deliberately has no JSX, HTML or CSS, so every existing component would be rewritten. It is marked experimental. It fits app extensions better than notes, and its code is a good reference for concept 4.

### 7. WebAssembly

The strongest isolation, with memory and time limits, from any language. But notes are edited in place, and this needs a compiler on the user's machine. Better for distributed plugins.

### Recommended mix

Keep **one message protocol** and let several renderers implement it. The current one already covers rendering, note updates, property changes, local state, size and errors.

| Use | Renderer |
| --- | --- |
| Rating, slider, progress, board, query list | 5, native blocks |
| Existing and complex JSX | 2, live when active. In Study A, components on a canvas stay iframes in its webview |
| Simple JSX that uses only `Kit`, `nox` and basic layout | 4, later, chosen automatically when the code qualifies |
| Published websites | Today's DOM build |

JSX stays the source format, because publishing needs a browser version anyway. The trust review stays for everything except native blocks.

**Consequence for Study B:** even with a Rust canvas, full compatibility keeps a webview for complex components. Removing it entirely means dropping some existing notes or shipping Chromium.

## Order of work

1. **Checks.** Run the four checks from Study A. Stop if WebKit or the Markdown editor fails without an acceptable workaround.
2. **Rust core.** Port the model, library, query and sync, reading the same notes folder. Compare results with the TypeScript version on a copy of a real library.
3. **Native shell** with the canvas webview, sidebar, tabs and search. Never let both apps open one library at once, because the write queue protects only a single process.
4. **Markdown and components**, using concepts 2 and 5.
5. **AI and extensions**, one at a time. Retire Electron here. **Study A is complete.**
6. **Decide on Study B.** Draw `excali-rust`'s output in a GPUI window, open 20 real drawings read-only and compare them with the fork. Then add editing, math and embeds.

## Decisions needed

- **Why Rust?** Size, speed, native feel and removing JavaScript lead to different first steps.
- **Is macOS enough for now?** On Windows, native menus cannot appear above the canvas webview yet.
- **Must every existing component keep working?** If yes, a webview stays.
- **How close is "one to one"?** Identical files and strokes are realistic. Formulas shift slightly with the chosen KaTeX layout. Identical text layout is not realistic, including text mixed with formulas.
