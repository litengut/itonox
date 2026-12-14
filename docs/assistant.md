# Assistant and AI activity

## Start a conversation

Open a note and choose **Show Claude** from the command palette. Use **Library chat with Claude** for questions across notes. Open **All chats** to revisit a conversation or **New chat** for a fresh one. You can expand the panel to full screen, select an available model and effort level, attach files, images or PDFs, and stop a running request. Use **Regenerate** to request a new response.

The model picker includes Claude, Antigravity and Codex providers. Available models and effort levels vary. A note chat carries context from the open note. Name the target when several notes have similar titles. For a read-only review, ask for findings in chat. For an edit, specify which part may change. For example, “In Launch checklist, add an unchecked task under Next steps. Keep the rest of the text unchanged.”

## What the assistant can do

| Task | Example |
| --- | --- |
| Find and compare notes | “List the notes tagged #work with a deadline this month. Show the source titles.” |
| Edit Markdown | “Replace only the agenda section with a numbered list.” |
| Organize properties | “Add the review tag to these three notes and preserve their other tags.” |
| Work on a canvas | “Turn this table into a chart beside the existing diagram and check for overlap.” |
| Build interactive content | “Add a slider that previews Progress while dragging and saves on release.” |
| Manage the workspace | “Create a space for Design and save the query #design & !status:done.” |
| Explain Nox | “How can I turn this note into a template?” |

The assistant uses Nox tools. It can read and modify notes, change settings, manage tabs and spaces, open export dialogs and initiate Git sync. Some actions need confirmation inside the app. Review pending dialogs and check the resulting note. A stopped request can leave earlier edits in place. Chat attachments and relevant note content can be sent to the configured AI provider.

## Indexing, tags and activity

In **Settings**, control **Automatic AI indexing** and **Automatic AI tagging** separately. Indexing can produce a description, summary and search terms and can name untitled notes. Automatic tagging can apply suggested tags. Use **Index and summarize notes with Claude** for a batch or **Regenerate AI summary and tags** on one note. Check **Show AI activity** for background work.

## Finding help from the agent

The built-in agent can read this [handbook](README.md) without opening or editing a note. These tool inputs are for the agent. In chat, just ask the question.

| Tool input for `interactive_docs` | Result |
| --- | --- |
| `{}` | Handbook topics and installed UI SDK guides, components and utilities |
| `{"topic":"help"}` | Handbook contents |
| `{"query":"inline component"}` | Matching handbook passages and topic names |
| `{"topic":"templates"}` | Complete template guide |
| `{"topic":"itonox"}` | Interactive SDK reference, including globals and permissions |
| `{"topic":"property-previews"}` | The preview API and two working examples |
| `{"topic":"slider"}` | Installed UI SDK slider reference |

For the agent, use `get_app_state` for current definitions, preferences and tabs. Use `search_notes` or `list_notes` to identify targets and `read_note` for their actual content. Read `read_interactive_note` diagnostics before repairing an interactive view. Look up available commands with `list_commands` before using `run_command`. Documentation describes features and examples. The live library determines which notes, components and options exist.
