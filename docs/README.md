# Nox handbook

Open the command palette with **⌘K** on macOS or **Ctrl+K** on Windows and Linux. Type a bold command name from a guide to find it. Commands depend on the open note and enabled extensions.

## Try a project note

1. Choose **New Markdown note**. Rename it “Launch checklist”.
2. Expand **Properties** and add a text property called **Status**. Set it to “Planning”.
3. Put `Status: {{status}}` in the body and add a task with `- [ ] Review the draft`. In Live mode, move the cursor away to see the status.
4. Choose **Use as template**, then **New note from template**. Pick “Launch checklist” and change the copy's status. The original keeps its own value.

## Find a guide

| What you want to do | Guide and agent topic |
| --- | --- |
| Navigate notes, tabs, spaces and settings | [Workspace](workspace.md) · `workspace` |
| Format text, link notes, fold sections or check tasks | [Markdown editor](markdown.md) · `markdown` |
| Define fields and tags, filter notes or save a query | [Properties and search](properties.md) · `properties` |
| Start new notes with the same layout and defaults | [Templates](templates.md) · `templates` |
| Run JSX inside Markdown or embed a control in a sentence | [Solid blocks](solid-blocks.md) · `solid-blocks` |
| Define a component once and reuse it across notes | [Component library](component-library.md) · `component-library` |
| Preview a rating or slider value locally before saving | [Property previews](property-previews.md) · `property-previews` |
| Create an interactive note, embed it or troubleshoot it | [Interactive notes](interactive-notes.md) · `interactive-notes` |
| Look up globals, Solid 2, Kit, state, assets and permissions | [Interactive SDK](interactive-sdk.md) · `interactive-sdk` or `nox` |
| Publish websites to Cloudflare and update the Worker | [Cloudflare publishing](publishing.md) · `publishing` |
| Draw, use math and formatted text, or move data in and out | [Canvas, PDF and file exchange](canvas.md) · `canvas` |
| Use chat, automatic indexing and the available agent tools | [Assistant and AI activity](assistant.md) · `assistant` |
| Move a library, sync with Git or connect OneNote | [Storage and sync](sync.md) · `sync` |
| Look up or customize key bindings | [Keyboard shortcuts](shortcuts.md) · `shortcuts` |

## Ask the built-in agent

Ask “How do I reuse the same progress bar in two notes?” or “Show me the property preview example.” The agent can call `interactive_docs` with topic `help` for this page, a topic above for one guide, or a `query` such as `progress bar` to find relevant passages. Calling the tool without arguments also lists the installed UI SDK pages.
