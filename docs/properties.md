# Properties, tags and search

A definition belongs to the library. Each note has its own value for that definition. For example, define **Status** once, then give one note “Planning” and another “Done”.

## Set up a field

1. Open **Properties settings** or **Settings → Properties**. Choose a name and a type. For select fields, define the available choices.
2. Choose whether the field appears on cards and whether empty values should be hidden. You can also customize icons and choice colors.
3. Open a note, expand **Properties** and use **Add property**. Edit its value there. In Markdown, use `{{status}}` to display it.

| Type | Example | Notes |
| --- | --- | --- |
| Text, URL | `Design review`, `https://example.com` | Use URL for a web address. |
| Number, checkbox | `42`, `true` | Use actual numbers and booleans in code. |
| Date | `2026-12-20` | Use a calendar date in YYYY-MM-DD format. |
| Select, multi-select | `Planning`, `["Red", "Blue"]` | Choose one option or several. |
| Array | `["Sam", "Jo", "Sam"]` | Ordered items of one scalar type. Duplicates are allowed. Drag a handle or focus it and press ↑ or ↓. |

**Created**, **Modified** and **Last opened** are automatic. Last opened is device-local. **Tags** is a built-in multi-select with free tag names. Use `work/design` to group related tags. Use **Customize tag** to change a tag's color and icon; they are saved as that tag's option on the Tags property. Hiding a tag from All notes and removing it from notes are separate operations. **Delete all notes with tag** deletes the matching notes themselves.

## Filter notes

Use free text in All notes to find matching titles and content. Add property terms to narrow results. The following examples assume you have defined the corresponding fields.

| Query | Match |
| --- | --- |
| `#work` | Notes with the work tag |
| `#project:alpha` | A literal tag containing a colon |
| `project:alpha` | The Project property's Alpha value |
| `status:"In progress"` | A value containing spaces |
| `priority:>=3` | A numeric comparison |
| `created:<2026-12-01` | Notes created before a date |
| `has:deadline` or `resources:empty` | A populated field or an empty field |
| `authors:alice` or `scores:>90` | At least one matching list item |
| `authors.length:>2` | More than two items |

In the sidebar, combine expressions with `&` (and), `|` (or), `!` (exclude) and parentheses. Try `(#work | #school) & !status:done`. Save a query in a space to reuse it. **Group by** creates branches by property value. A tree query nests results by the built-in **Path** property, a text value of folder names separated by `/` such as `Work/Clients/Acme`. Notes without a path are listed after the folders. Dropping a note on a folder sets its path, and a new note created in a folder gets that path. A new note created within a query can inherit simple values such as `project:alpha`. Check the result for range tests such as `priority:>3`, which do not specify a single value.

## Keys and IDs

Use the stable property key in searches, Markdown and blocks. For **Due date**, a typical key is `due-date`. Use `{{due-date}}` or `properties["due-date"]`. Renaming the display label preserves references that use the stable key. The current note's block API works with choice names. The library-wide [SDK](interactive-sdk.md) uses definition IDs and option IDs on note records.

Changing a definition affects every note that uses it. To clear just one value from a block, use `setProperty("status", null)`. See [Property previews](property-previews.md) for temporary edits and [Templates](templates.md) for default values.
