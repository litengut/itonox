import { z } from "zod";

export const color = z.string().regex(/^#[0-9a-f]{6}$/i);

const style = {
  strokeColor: color.optional(),
  backgroundColor: color
    .or(z.literal("transparent"))
    .optional()
    .describe("Fill for a shape or closed line."),
  fillStyle: z.enum(["solid", "hachure", "cross-hatch", "zigzag"]).optional(),
  strokeWidth: z.number().min(0.5).max(16).optional(),
  strokeStyle: z.enum(["solid", "dashed", "dotted"]).optional(),
  roughness: z
    .number()
    .min(0)
    .max(2)
    .optional()
    .describe("0 is clean, 1 is hand-drawn (default), 2 is sketchy."),
  opacity: z.number().min(0).max(100).optional(),
  angle: z.number().optional().describe("Rotation in degrees."),
  fontSize: z.number().min(6).max(200).optional(),
  locked: z.boolean().optional(),
};

const element = z.object({
  id: z
    .string()
    .max(80)
    .optional()
    .describe(
      "Your own ID for this element, so arrows (start/end) and frames (children) in the same call can refer to it.",
    ),
  type: z.enum([
    "text",
    "rectangle",
    "ellipse",
    "diamond",
    "arrow",
    "line",
    "frame",
  ]),
  x: z.number(),
  y: z.number(),
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
  text: z.string().max(20000).optional().describe("Content of a text element."),
  label: z
    .string()
    .max(4000)
    .optional()
    .describe(
      "Text centered inside a rectangle, ellipse, or diamond, or on an arrow. Shapes grow to fit it.",
    ),
  subtype: z
    .enum(["markdown", "math"])
    .optional()
    .describe("Text rendering mode. Omit for plain canvas text."),
  customData: z
    .object({
      useTex: z.boolean().default(false),
      mathMode: z.enum(["mixed", "math"]).default("mixed"),
    })
    .optional()
    .describe("Excalimath settings for subtype math."),
  textAlign: z.enum(["left", "center", "right"]).optional(),
  rounded: z
    .boolean()
    .optional()
    .describe(
      "Rounded corners for shapes; a curved path for lines and arrows.",
    ),
  points: z
    .array(z.tuple([z.number(), z.number()]))
    .min(2)
    .max(400)
    .optional()
    .describe(
      "Line or arrow points relative to x,y. Repeat the first point last to close a line into a fillable polygon.",
    ),
  start: z
    .string()
    .optional()
    .describe(
      "Arrow: the element it starts at, by an id from this call or an existing element ID. The arrow stays attached when shapes move.",
    ),
  end: z.string().optional().describe("Arrow: the element it points to."),
  startArrowhead: z
    .enum(["arrow", "triangle", "bar", "circle", "diamond", "none"])
    .optional(),
  endArrowhead: z
    .enum(["arrow", "triangle", "bar", "circle", "diamond", "none"])
    .optional(),
  name: z.string().max(120).optional().describe("Frame title."),
  children: z
    .array(z.string())
    .optional()
    .describe("Frame: ids (from this call) of the elements inside it."),
  ...style,
});

const elementChange = z.object({
  id: z.string(),
  x: z.number().optional(),
  y: z.number().optional(),
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
  text: z
    .string()
    .max(20000)
    .optional()
    .describe("New text for a text element or a shape's label."),
  ...style,
});

const at = {
  x: z
    .number()
    .optional()
    .describe("Left edge. Omit to place beside existing content."),
  y: z.number().optional(),
};

const noteId = z
  .string()
  .optional()
  .describe("Note ID. Omit for the open note.");

const propertyScalar = z.union([z.string(), z.number(), z.boolean()]);
const propertyValue = z.union([
  propertyScalar,
  z.array(propertyScalar).max(200),
]);
const propertyId = z
  .string()
  .min(1)
  .max(80)
  .describe(
    'Property ID, key or name from get_app_state.properties, e.g. "tags".',
  );
const propertyValues = z
  .record(z.string().max(80), propertyValue)
  .optional()
  .describe(
    'Initial property values by property ID or key, e.g. { "tags": ["research"], "status": "Draft" }.',
  );

/** What the app's own agent tools take; their handlers are in agentTools.ts. */
export const coreToolDefs = {
  get_app_state: {
    label: "Checked the app",
    description:
      "Inspect the current view, open note, active space and tabs, pins, saved queries, spaces, Essentials and settings. Includes every property definition with its options (for Tags: each tag with note count and look), and valid colors and icons.",
    inputSchema: {},
  },
  find_notes: {
    label: "Searched notes",
    detail: ["query", "filter"],
    description:
      "Find or list notes, newest update first. With query, return ranked matches (titles, content, PDF text, AI descriptions) with short previews; query also accepts filters like #project/alpha or status:done. filter keeps notes matching a property query and kind keeps one note kind. Without query it lists the library. Pass nextOffset as offset for the next page. For active space tabs use get_app_state.",
    inputSchema: {
      query: z.string().max(1000).optional().describe("Words to rank by."),
      filter: z
        .string()
        .max(500)
        .optional()
        .describe(
          'Property query, e.g. "#project" (includes sub-tags), "status:done & priority:>2" or "!has:tags" for untagged notes.',
        ),
      kind: z.enum(["canvas", "markdown", "interactive"]).optional(),
      limit: z
        .number()
        .int()
        .min(1)
        .max(200)
        .optional()
        .describe("Default 20 with query, else 50."),
      offset: z.number().int().nonnegative().optional(),
    },
  },
  read_note: {
    label: "Read note",
    description:
      "Read property values and a page of Markdown, interactive source or canvas elements. Canvas text is capped at 2,500 characters per element. Includes coordinates and live selection when available. Pass nextOffset as offset until null.",
    inputSchema: {
      noteId,
      offset: z.number().int().nonnegative().optional(),
    },
  },
  open_note: {
    label: "Opened note",
    description:
      "Show a note to the user. elementId scrolls the canvas to and selects that element. keep makes it a kept tab instead of the preview tab.",
    inputSchema: {
      noteId: z.string(),
      elementId: z.string().optional(),
      keep: z.boolean().optional(),
    },
  },
  open_view: {
    label: "Opened view",
    detail: ["view"],
    description:
      "Open all_notes with an optional filter, activity for AI activity, or settings with an optional section.",
    inputSchema: {
      view: z.enum(["all_notes", "activity", "settings"]),
      filter: z
        .string()
        .max(200)
        .optional()
        .describe(
          "Search filter for All notes, e.g. #tag, status:done or words.",
        ),
      section: z
        .string()
        .regex(/^[a-z][a-z0-9-]*$/)
        .optional()
        .describe(
          "Settings section id: appearance, sidebar, claude, storage, tags, extensions, or an enabled extension's section (e.g. git); an unknown id's error lists them.",
        ),
    },
  },
  create_note: {
    label: "Created note",
    detail: ["title"],
    description:
      "Create a canvas or Markdown note with an optional title and property values (Tags included). Pass markdown only for Markdown notes. Opens the new note unless open is false. Returns its ID.",
    inputSchema: {
      kind: z.enum(["canvas", "markdown"]),
      title: z.string().max(80).optional(),
      properties: propertyValues,
      markdown: z.string().max(60000).optional(),
      open: z.boolean().optional(),
    },
  },
  rename_note: {
    label: "Renamed note",
    detail: ["title"],
    description:
      "Rename a note. Use the requested title or, when asked to choose, a concise title naming its topic.",
    inputSchema: { noteId, title: z.string().min(1).max(80) },
  },
  set_property: {
    label: "Set property",
    detail: ["propertyId"],
    description:
      "Change one property on one or many notes (omit noteIds for the open note). Pass value to replace it (null clears), or add/remove to change the values of a Tags, multi-select or array property while keeping the rest. Works for Tags and custom properties; automatic ones are read-only. Options may be IDs or names.",
    inputSchema: {
      noteIds: z.array(z.string()).max(500).optional(),
      propertyId,
      value: z.union([propertyValue, z.null()]).optional(),
      add: z.array(propertyScalar).max(50).optional(),
      remove: z.array(propertyScalar).max(50).optional(),
    },
  },
  manage_property: {
    label: "Updated property",
    detail: ["option", "name", "propertyId"],
    description:
      "Create, change or delete a property definition (target property, the default) or one of its options (target option). Property: action create needs name and type; update changes name, type (converting values when lossless), icon, showOnCard or hideWhenEmpty (built-ins only take icon and card settings); delete asks for confirmation. Option of a select, multi-select or Tags property: action set adds the option or changes it (newName renames it on every note, color like sky-500, icon, and for Tags hiddenOnCards); delete asks for confirmation and removes it from every note.",
    inputSchema: {
      target: z.enum(["property", "option"]).optional(),
      action: z.enum(["create", "update", "set", "delete"]),
      propertyId: propertyId.optional(),
      name: z.string().max(60).optional(),
      type: z
        .enum([
          "text",
          "number",
          "date",
          "checkbox",
          "url",
          "select",
          "multi-select",
          "array",
        ])
        .optional(),
      itemType: z
        .enum(["text", "number", "date", "checkbox", "url"])
        .optional(),
      icon: z.string().optional(),
      showOnCard: z.boolean().optional().describe("Show on All notes cards."),
      hideWhenEmpty: z.boolean().optional(),
      option: z
        .string()
        .min(1)
        .max(60)
        .optional()
        .describe("Option target: option ID or name; for Tags the tag name."),
      newName: z.string().min(1).max(60).optional(),
      color: z.string().optional(),
      hiddenOnCards: z.boolean().optional(),
    },
  },
  delete_note: {
    label: "Asked to delete note",
    description:
      "Ask the user to confirm deleting a note. Opens a confirmation dialog; the note is deleted only if they confirm.",
    inputSchema: { noteId: z.string() },
  },
  append_markdown: {
    label: "Appended Markdown",
    description:
      "Append text to a Markdown note. A blank line is inserted after existing content automatically.",
    inputSchema: { noteId, text: z.string().min(1).max(30000) },
  },
  edit_markdown: {
    label: "Edited Markdown",
    description:
      "Replace an exact passage in a Markdown note. find must occur exactly once unless all is true.",
    inputSchema: {
      noteId,
      find: z.string().min(1).max(30000),
      replace: z.string().max(30000),
      all: z.boolean().optional(),
    },
  },
  set_markdown: {
    label: "Rewrote Markdown",
    description:
      "Overwrite the entire Markdown note body. For a local change use edit_markdown.",
    inputSchema: { noteId, markdown: z.string().max(120000) },
  },
  edit_canvas: {
    label: "Edited canvas",
    detail: ["delete", "update", "add"],
    description:
      "Change a canvas in one undo step: delete by ID (labels go too, attached arrows come loose), then update by ID (move, resize, rotate, restyle, change text or font size, lock or unlock; text keeps its rendering mode, labels move with their shapes, attached arrows follow), then add elements in scene coordinates: text (including Markdown and Excalimath), rectangles, ellipses, diamonds, arrows, lines and frames. Shapes and arrows take a label. Arrows attach with start/end, by an id from this call or an existing element ID. Returns the real IDs of created elements (added.createdIds, and ids mapping yours). Opens the canvas.",
    inputSchema: {
      noteId,
      delete: z.array(z.string()).max(500).optional(),
      update: z.array(elementChange).max(300).optional(),
      add: z.array(element).max(300).optional(),
    },
  },
  arrange_elements: {
    label: "Arranged elements",
    detail: ["action"],
    description:
      "Arrange canvas elements by ID: align (left, center, right, top, middle, bottom), distribute evenly, move together by dx/dy, group or ungroup, change stacking order, or duplicate (offset by dx/dy, default to the right). Groups are kept together.",
    inputSchema: {
      noteId,
      ids: z.array(z.string()).min(1).max(500),
      action: z.enum([
        "align_left",
        "align_center",
        "align_right",
        "align_top",
        "align_middle",
        "align_bottom",
        "distribute_horizontally",
        "distribute_vertically",
        "move",
        "group",
        "ungroup",
        "bring_forward",
        "send_backward",
        "bring_to_front",
        "send_to_back",
        "duplicate",
      ]),
      dx: z.number().optional(),
      dy: z.number().optional(),
    },
  },
  create_diagram: {
    label: "Drew diagram",
    detail: ["nodes"],
    description:
      "Draw a laid-out flowchart from nodes and edges (automatic layout, attached arrows, optional groups). Best for flows, architectures, processes, and dependency graphs. Returns each node's element ID.",
    inputSchema: {
      noteId,
      direction: z.enum(["down", "right", "up", "left"]).optional(),
      nodes: z
        .array(
          z.object({
            id: z.string().max(80),
            label: z.string().max(400).optional(),
            shape: z
              .enum([
                "rectangle",
                "rounded",
                "diamond",
                "circle",
                "stadium",
                "database",
              ])
              .optional(),
            color: color.optional().describe("Fill color."),
            strokeColor: color.optional(),
            group: z
              .string()
              .max(120)
              .optional()
              .describe("Title of a box drawn around related nodes."),
          }),
        )
        .min(1)
        .max(150),
      edges: z
        .array(
          z.object({
            from: z.string(),
            to: z.string(),
            label: z.string().max(200).optional(),
            dashed: z.boolean().optional(),
            thick: z.boolean().optional(),
          }),
        )
        .max(300),
      ...at,
    },
  },
  create_mermaid_diagram: {
    label: "Drew Mermaid diagram",
    description:
      "Render Mermaid on a canvas. Flowcharts become editable shapes and arrows. Sequence and class diagrams are supported. Other types can render as a single image. Use returned node IDs when available.",
    inputSchema: { noteId, mermaid: z.string().min(1).max(20000), ...at },
  },
  create_table: {
    label: "Drew table",
    detail: ["rows"],
    description:
      "Draw an editable table as a grid of labeled cells, grouped together.",
    inputSchema: {
      noteId,
      columns: z.array(z.string().max(200)).min(1).max(20),
      rows: z.array(z.array(z.string().max(500)).max(20)).max(100),
      columnWidth: z.number().positive().optional(),
      rowHeight: z.number().positive().optional(),
      headerColor: color.optional(),
      zebra: z.boolean().optional(),
      fontSize: z.number().min(8).max(48).optional(),
      ...at,
    },
  },
  create_chart: {
    label: "Drew chart",
    detail: ["title", "type"],
    description:
      "Draw a grouped, editable chart with one value per label in each series. For pie charts supply one series of nonnegative values with a positive total.",
    inputSchema: {
      noteId,
      type: z.enum(["column", "bar", "line", "pie"]),
      title: z.string().max(200).optional(),
      labels: z.array(z.string().max(80)).min(1).max(60),
      series: z
        .array(
          z.object({
            name: z.string().max(80).optional(),
            values: z.array(z.number()).min(1).max(60),
            color: color.optional(),
            colors: z
              .array(color)
              .optional()
              .describe("Pie: a color per slice."),
          }),
        )
        .min(1)
        .max(8),
      valueFormat: z
        .string()
        .max(40)
        .optional()
        .describe(
          'Value label format with {value}, e.g. "${value}k" or "{value}%".',
        ),
      highlight: z
        .array(z.string())
        .optional()
        .describe("Category labels to emphasize."),
      width: z.number().positive().optional(),
      height: z.number().positive().optional(),
      ...at,
    },
  },
  take_screenshot: {
    label: "Looked at note",
    description:
      "See a canvas or interactive note: returns a PNG of the canvas (whole drawing or chosen elements, with frames including their contents) or of the rendered interactive note. Use it after drawing or building a component to check the result.",
    inputSchema: {
      noteId,
      ids: z.array(z.string()).max(500).optional(),
      maxSize: z.number().int().min(200).max(2000).optional(),
    },
  },
  describe_canvas: {
    label: "Read canvas structure",
    description:
      "Summarize the canvas structure: element counts, shapes with their labels and positions, arrow connections between labeled elements, groups, and frames.",
    inputSchema: { noteId, offset: z.number().int().nonnegative().optional() },
  },
  search_canvas: {
    label: "Searched canvas",
    detail: ["query"],
    description:
      "Find canvas elements whose text, label, or frame name contains the query, without reading the whole canvas.",
    inputSchema: {
      noteId,
      query: z.string().min(1).max(200),
      types: z
        .array(z.string())
        .optional()
        .describe("Element types to include."),
    },
  },
  check_layout: {
    label: "Checked layout",
    description:
      "Find layout problems without rendering: partly overlapping elements, content clipped by its frame, and arrows with a loose end.",
    inputSchema: { noteId, ids: z.array(z.string()).max(500).optional() },
  },
  canvas_snapshot: {
    label: "Canvas snapshot",
    detail: ["name", "action"],
    description:
      "Save, list, or restore named snapshots of a canvas (kept until the app restarts). Save one before large rewrites; restoring is one undo step.",
    inputSchema: {
      noteId,
      action: z.enum(["save", "restore", "list"]),
      name: z.string().max(80).optional(),
    },
  },
  focus_canvas: {
    label: "Focused canvas",
    description:
      "Open a canvas and scroll to elements (selecting them), or fit all content when ids is omitted.",
    inputSchema: { noteId, ids: z.array(z.string()).max(200).optional() },
  },
  manage_tab: {
    label: "Updated tab",
    detail: ["action"],
    description:
      "Tab actions for a note in the active space: keep (turn the preview tab into a kept tab), close, pin, unpin, add_to_essentials, remove_from_essentials. reopen_closed, go_back, and go_forward ignore noteId.",
    inputSchema: {
      action: z.enum([
        "keep",
        "close",
        "pin",
        "unpin",
        "add_to_essentials",
        "remove_from_essentials",
        "reopen_closed",
        "go_back",
        "go_forward",
      ]),
      noteId,
    },
  },
  switch_space: {
    label: "Switched space",
    description: "Switch to a space by ID.",
    inputSchema: { spaceId: z.string() },
  },
  create_space: {
    label: "Created space",
    detail: ["name"],
    description: "Create a space and switch to it.",
    inputSchema: {
      name: z.string().min(1).max(60),
      icon: z
        .string()
        .optional()
        .describe("A space icon name from get_app_state."),
    },
  },
  edit_space: {
    label: "Edited space",
    detail: ["name"],
    description:
      "Rename a space, change its icon, or force its appearance. Omit spaceId for the active space.",
    inputSchema: {
      spaceId: z.string().optional(),
      name: z.string().min(1).max(60).optional(),
      icon: z.string().optional(),
      appearance: z.enum(["auto", "light", "dark"]).optional(),
    },
  },
  delete_space: {
    label: "Asked to delete space",
    description:
      "Ask the user to confirm deleting a space (its notes are kept). Opens a confirmation dialog.",
    inputSchema: { spaceId: z.string() },
  },
  move_note_to_space: {
    label: "Moved note",
    description:
      "Move a note's tab from the space it is open in to another space.",
    inputSchema: {
      noteId,
      spaceId: z.string(),
      follow: z
        .boolean()
        .optional()
        .describe("Switch to the target space afterwards."),
    },
  },
  manage_saved_query: {
    label: "Updated saved query",
    detail: ["name", "expression"],
    description:
      "Add, rename, or remove a saved query (sidebar folder) in the active space. expression uses the property query syntax, e.g. '#project & !status:done'. tree nests results by their Path property (folders separated by a slash).",
    inputSchema: {
      action: z.enum(["add", "rename", "remove"]),
      expression: z.string().min(1).max(200),
      name: z.string().max(60).optional(),
      tree: z.boolean().optional(),
    },
  },
  set_preferences: {
    label: "Changed settings",
    description:
      "Change app settings. canvasTheme sets the open canvases' theme; tabLayout puts tabs in the sidebar (vertical) or on top (horizontal).",
    inputSchema: {
      appearance: z.enum(["light", "dark"]).optional(),
      canvasTheme: z.enum(["light", "dark"]).optional(),
      sidebarMode: z.enum(["expanded", "compact"]).optional(),
      sidebarCollapsed: z.boolean().optional(),
      collapsedStyle: z.enum(["rail", "hidden"]).optional(),
      tabLayout: z.enum(["vertical", "horizontal"]).optional(),
      autoIndex: z.boolean().optional(),
      autoTag: z.boolean().optional(),
      markdownPreview: z.boolean().optional(),
    },
  },
  export_note: {
    label: "Exported note",
    detail: ["format"],
    description:
      "Export a note: file saves .md or .excalidraw, svg saves a canvas as SVG. Any other format is the id of an export target from an enabled extension (such as pdf), which opens that extension's export dialog for a canvas; an unavailable format's error lists the available ones. Opens the note.",
    inputSchema: {
      noteId,
      format: z
        .string()
        .regex(/^[a-z][a-z0-9-]*$/)
        .describe('"file", "svg", or an export target id'),
    },
  },
  index_notes: {
    label: "Indexing notes",
    description:
      "Start background AI indexing. A noteId refreshes one note and applies suggested tags. Omitting it indexes a batch of up to 60 notes needing updates and respects auto-tag settings. Indexing can rename untitled notes.",
    inputSchema: { noteId: z.string().optional() },
  },
  list_commands: {
    label: "Listed commands",
    description:
      "List the command palette commands available right now, with their choices.",
    inputSchema: {},
  },
  run_command: {
    label: "Ran command",
    detail: ["label", "option"],
    description:
      "Run a command palette command by its exact label. For commands with choices (like 'Switch to space'), pass the choice label as option.",
    inputSchema: {
      label: z.string().min(1).max(200),
      option: z.string().max(200).optional(),
    },
  },
};

export type CoreToolName = keyof typeof coreToolDefs;
export const isCoreToolName = (name: string): name is CoreToolName => Object.hasOwn(coreToolDefs, name);
export type ToolArgs = {
  [T in CoreToolName]: z.output<
    z.ZodObject<typeof coreToolDefs[T]["inputSchema"]>
  >;
};
