# Note templates

A template is an ordinary note with the built-in **Template** property checked. The same workflow works for Markdown, canvas and interactive notes. The template's properties supply the defaults and its property references supply the variables.

## Make a reusable meeting note

1. Create a Markdown note named “Meeting template”. Add **Status** and **Facilitator** as text properties. Set Status to “Planned”.
2. Add this body in Source mode.

   ```markdown
   # {{title}}

   Facilitator: {{facilitator}}
   Status: {{status}}

   ## Decisions

   ## Actions
   - [ ]
   ```

3. Run **Use as template** in the command palette.
4. Run **New note from template**, choose “Meeting template” and rename the new note. Set Facilitator on the copy. The text updates without replacing the braces in the source.
5. Use **Stop using as template** on the original to remove it from the picker. Existing copies stay intact.

## What stays connected?

| Item | Behavior in the new note |
| --- | --- |
| Title and identity | Fresh note with a new ID and a default title |
| Properties and tags | Copied as defaults, except the Template property |
| Markdown, drawing elements and canvas files | Independent copy |
| Interactive source and metadata | Copied. Check external asset dependencies separately. |
| Saved widget state and chat | Start fresh |
| `{{property}}` and `itonox.useProperty` | Read the new note's own values |
| [Library components](component-library.md) | Continue to use the current shared implementation |

Editing the template changes future copies only. Use a component for an interface that should change across existing notes. To combine both, put a shared progress control in the template and give each copy its own Progress property.
