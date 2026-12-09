import { FileInput, createFileInputController } from "@ui-sdk/react/file-input";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { appBranch } from "./branch";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import { OneNoteExportDialog } from "./OneNoteExportDialog";
import {
  OneNoteConflictBanner,
  OneNoteSyncFooter,
  SyncSettingsPage,
  uploadNoteToOneNoteSection,
} from "../onenote/OneNotePanel";
import { ensureOneNoteTag, migrateLegacyOneNoteTags } from "../onenote/sync";
import type { OneNoteSectionTarget } from "../onenote/types";
import { CommandPalette, type LayoutCommand } from "./CommandPalette";
import { Badge, BadgeButton } from "./components/ui/badge";
import { MenuItem, MenuSeparator } from "@ui-sdk/react/menu";
import { TagContextMenu, type TagAppearance } from "./TagMenu";
import { AddTagInput } from "./AddTagInput";
import { isCardBodyClick } from "./cardClick";
import { TimeBadge } from "./noteTimes";
import { recordOpened, useLastOpened, useToday } from "./timeTags";
import { Input } from "./components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "./components/ui/input-group";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Textarea } from "./components/ui/textarea";
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
  EmptyMedia,
} from "./components/ui/empty";
import { Alert, AlertDescription } from "./components/ui/alert";
import { Button, buttonVariants } from "./components/ui/button";
import {
  Card,
  CardAction,
  CardDescription,
  CardHeader,
  CardTitle,
} from "./components/ui/card";
import {
  ArrowDownToLine,
  Command as CommandIcon,
  Eye,
  History,
  FileText,
  Tags,
  GitBranch,
  RefreshCw,
  LayoutGrid,
  PanelLeft,
  Moon,
  Sun,
  PenLine,
  Pin,
  Plus,
  MessageSquare,
  Search,
  ScrollText,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Excalidraw,
  convertToExcalidrawElements,
  exportToBlob,
  exportToSvg,
  restoreElements,
  serializeAsJSON,
  useMathSubtype,
} from "@excalidraw/excalidraw";
import {
  CaptureUpdateAction,
  getContainerElement,
  newElementWith,
  refreshTextDimensions,
} from "@excalidraw/element";
import type { ExcalidrawElement, FileId } from "@excalidraw/element/types";
import type {
  BinaryFiles,
  DataURL,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";
import {
  elementText,
  indexInput,
  isUntitled,
  cleanTitle,
  mergeAITags,
  needsIndex,
  newNote,
  noteCreationDate,
  noteDescription,
  noteSummary,
  parseTags,
  preview,
  searchNotes,
  activityTab,
  activityTabId,
} from "./notes";
import type { AgentStep, ChatMessage, Note } from "./notes";
import { ClaudeDrawer } from "./ClaudeDrawer";
import { loadModel, promptModels } from "./components/ui/models";
import type { PromptSubmission } from "./components/ui/prompt-input";
import { DrawingPreview } from "./DrawingPreview";
import { NoteSidebar } from "./NoteSidebar";
import {
  loadHiddenOverviewTags,
  loadTagIcon,
  saveHiddenOverviewTags,
  sidebarTags,
  defaultTagColor,
  loadTagColor,
  tagColorClass,
  tagIcons,
  tagForeground,
  type Category,
} from "./sidebarModel";
import { normalizeTag } from "./tagQuery";
import { ResizableNoteSidebar } from "./ResizableNoteSidebar";
import "@excalidraw/excalidraw/css/styles.scss";
import "./theme.css";
import "./style.css";

import type { AgentEvent, GitSettings } from "../bridge";
import type { ToolCall } from "../agent";

type Form = {
  title: string;
  label: string;
  value: string;
  detail?: string;
  columns?: boolean;
  confirm: (value: string, columns: number, crop: string) => void;
  cancel?: () => void;
};
const isMac = navigator.platform.startsWith("Mac");
const appTitle = appBranch ? `Itonox (${appBranch})` : "Itonox";
const autoIndexKey = "itonox-auto-index";
const indexLogKey = "itonox-index-log";
type IndexLogEntry = {
  id: string;
  at: number;
  kind?: "index" | "chat";
  auto: boolean;
  model: string;
  durationMs: number;
  error?: string;
  prompt?: string;
  stopped?: boolean;
  actions?: number;
  tokens?: number;
  notes: {
    id: string;
    title: string;
    description?: string;
    added: string[];
    skipped?: boolean;
  }[];
};
function loadIndexLog(): IndexLogEntry[] {
  try {
    const value = JSON.parse(localStorage.getItem(indexLogKey) ?? "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}
const autoTagKey = "itonox-auto-tag";
function loadFlag(key: string) {
  try {
    return localStorage.getItem(key) !== "off";
  } catch {
    return true;
  }
}
function saveFlag(key: string, value: boolean) {
  try {
    localStorage.setItem(key, value ? "on" : "off");
  } catch {}
}
export type LiveTurn = {
  noteId: string;
  steps: AgentStep[];
  text: string;
};
function applyAgentEvent(turn: LiveTurn, event: AgentEvent): LiveTurn {
  if (event.noteId !== turn.noteId) return turn;
  if (event.text !== undefined) return { ...turn, text: event.text };
  const step = event.step;
  if (!step) return turn;
  const index = turn.steps.findIndex((item) => item.id === step.id);
  const steps =
    index < 0
      ? [...turn.steps, step]
      : turn.steps.map((item, i) => (i === index ? step : item));
  return { ...turn, steps };
}
const shortcutLabel = (shortcut: string) =>
  isMac ? `⌘${shortcut.replace("Shift+", "⇧")}` : `Ctrl+${shortcut}`;

type Appearance = "light" | "dark";
const categoryKey = "itonox-sidebar-categories";

function loadCategories(): Category[] {
  try {
    const categories: unknown = JSON.parse(
      localStorage.getItem(categoryKey) ?? "[]",
    );
    if (!Array.isArray(categories)) return [];
    return categories.flatMap((entry) => {
      if (typeof entry === "string")
        return { tag: entry, color: defaultTagColor(entry), icon: "Tag" };
      if (typeof entry?.tag !== "string") return [];
      return {
        tag: entry.tag,
        color: loadTagColor(entry.color) ?? defaultTagColor(entry.tag),
        icon: loadTagIcon(entry.icon),
      };
    });
  } catch {
    return [];
  }
}

function Canvas({
  note,
  appearance,
  agentToggle,
  onApi,
  onChange,
}: {
  note: Note;
  appearance: Appearance;
  agentToggle: React.ReactElement;
  onApi: (api: ExcalidrawImperativeAPI) => void;
  onChange: (
    elements: readonly ExcalidrawElement[],
    files: BinaryFiles,
  ) => void;
}) {
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const [initialData] = useState(() => ({
    elements: structuredClone(note.elements),
    files: { ...note.files },
    scrollToContent: true,
  }));
  useMathSubtype(api);
  return (
    <Excalidraw
      theme={appearance}
      renderTopRightUI={() => agentToggle}
      initialData={initialData}
      excalidrawAPI={(instance) => {
        setApi(instance);
        onApi(instance);
      }}
      onChange={(elements, _, files) => onChange(elements, files)}
      UIOptions={{
        getFormFactor: () => "desktop",
        desktopUIMode: "full",
        canvasActions: {
          loadScene: false,
          saveToActiveFile: false,
          export: false,
          toggleTheme: false,
        },
      }}
    />
  );
}

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function trackWorkspaceScroll(workspace: HTMLDivElement | null) {
  if (!workspace) return;

  const hideTimers = new Map<HTMLElement, number>();
  const onScroll = ({ target }: Event) => {
    if (
      !(target instanceof HTMLElement) ||
      !target.matches(".scroll-on-move")
    ) {
      return;
    }

    target.setAttribute("data-scrolling", "");
    window.clearTimeout(hideTimers.get(target));
    hideTimers.set(
      target,
      window.setTimeout(() => {
        target.removeAttribute("data-scrolling");
        hideTimers.delete(target);
      }, 180),
    );
  };

  workspace.addEventListener("scroll", onScroll, {
    capture: true,
    passive: true,
  });
  return () => {
    workspace.removeEventListener("scroll", onScroll, true);
    for (const [target, timeout] of hideTimers) {
      window.clearTimeout(timeout);
      target.removeAttribute("data-scrolling");
    }
  };
}

export function App() {
  const [appearance, setAppearance] = useState<Appearance>(() =>
    localStorage.getItem("itonox-appearance") === "light" ? "light" : "dark",
  );
  useEffect(() => {
    document.documentElement.classList.toggle("dark", appearance === "dark");
    localStorage.setItem("itonox-appearance", appearance);
  }, [appearance]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [ready, setReady] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const lastOpened = useLastOpened();
  const today = useToday();
  useEffect(() => {
    if (active && active !== activityTabId) recordOpened(active);
  }, [active]);
  const [{ kept: tabIds, preview: previewTabId }, setTabs] = useState<{
    kept: string[];
    preview: string | null;
  }>({ kept: [], preview: null });
  const closedTabs = useRef<string[]>([]);
  const [showSidebar, setShowSidebar] = useState(true);
  const [categories, setCategories] = useState(loadCategories);
  const visibleCategories = useMemo(
    () => sidebarTags(notes, categories),
    // Time tags (opened:today, …) depend on these too.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [notes, categories, lastOpened, today],
  );
  const categoriesByName = useMemo(
    () =>
      new Map(visibleCategories.map((item) => [normalizeTag(item.tag), item])),
    [visibleCategories],
  );
  const [copiedTag, setCopiedTag] = useState<Category | null>(null);
  const [hiddenOverviewTags, setHiddenOverviewTags] = useState(
    loadHiddenOverviewTags,
  );
  const hiddenOverviewTagSet = useMemo(
    () => new Set(hiddenOverviewTags),
    [hiddenOverviewTags],
  );
  useEffect(() => {
    saveHiddenOverviewTags(hiddenOverviewTags);
  }, [hiddenOverviewTags]);
  const [editingTag, setEditingTag] = useState<string | null>(null);
  const [palette, setPalette] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [showClaude, setShowClaude] = useState(false);
  const claudeToggle = useRef<HTMLButtonElement>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [runningNote, setRunningNote] = useState<string | null>(null);
  const [liveTurn, setLiveTurn] = useState<LiveTurn | null>(null);
  const [stopping, setStopping] = useState(false);
  const busy = runningNote !== null;
  const [indexing, setIndexing] = useState(false);
  const indexingRef = useRef(false);
  const [indexProgress, setIndexProgress] = useState<string | null>(null);
  const [autoIndex, setAutoIndex] = useState(() => loadFlag(autoIndexKey));
  const [autoTag, setAutoTag] = useState(() => loadFlag(autoTagKey));
  const indexBackoff = useRef(0);
  const [indexLog, setIndexLog] = useState(loadIndexLog);
  function logIndex(entry: Omit<IndexLogEntry, "id">) {
    setIndexLog((log) => {
      const next = [{ id: crypto.randomUUID(), ...entry }, ...log].slice(0, 50);
      try {
        localStorage.setItem(indexLogKey, JSON.stringify(next));
      } catch {}
      return next;
    });
  }
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState("Saved locally");
  const [gitForm, setGitForm] = useState<GitSettings | null>(null);
  const [gitError, setGitError] = useState("");
  const [gitConfiguring, setGitConfiguring] = useState(false);
  const [oneNoteOpen, setOneNoteOpen] = useState(false);
  const [oneNoteSyncOpen, setOneNoteSyncOpen] = useState(false);
  const [oneNoteAutoSync, setOneNoteAutoSync] = useState(false);
  const [oneNoteSyncVersion, setOneNoteSyncVersion] = useState(0);
  const [deleteOneNoteTarget, setDeleteOneNoteTarget] = useState<Note | null>(
    null,
  );
  const [deleteOneNoteAck, setDeleteOneNoteAck] = useState(false);
  const [deleteOneNoteBusy, setDeleteOneNoteBusy] = useState(false);
  const [deleteOneNoteError, setDeleteOneNoteError] = useState("");
  const [syncing, setSyncing] = useState(false);
  const syncLock = useRef(false);
  const [form, setForm] = useState<Form | null>(null);
  const [formValue, setFormValue] = useState("");
  const [formColumns, setFormColumns] = useState(1);
  const [formCrop, setFormCrop] = useState("");
  const [formError, setFormError] = useState("");
  const [markdownPreview, setMarkdownPreview] = useState(false);
  const currentNotes = useRef(notes);
  const importing = useRef(false);
  const currentActive = useRef(active);
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  const focusElement = useRef<string | null>(null);
  const [fileInput] = useState(createFileInputController);
  const tool = useRef<(call: ToolCall) => unknown>(() => null);
  const saveVersion = useRef(0);
  const latestSave = useRef(Promise.resolve());
  const saveFailed = useRef(false);
  const note = notes.find((item) => item.id === active);
  const notesById = useMemo(
    () => new Map(notes.map((item) => [item.id, item])),
    [notes],
  );
  const tabs = (previewTabId ? [...tabIds, previewTabId] : tabIds).flatMap(
    (id) => (id === activityTabId ? activityTab : notesById.get(id) ?? []),
  );
  const showIndexLog = active === activityTabId;
  const [activityFilter, setActivityFilter] = useState<
    "all" | "index" | "chat" | "error"
  >("all");
  const showActivity = () => open(activityTabId, undefined, true);
  useEffect(() => {
    setTabs((state) => {
      const exists = (id: string) => id === activityTabId || notesById.has(id);
      const kept = state.kept.filter(exists);
      const preview =
        state.preview && exists(state.preview) ? state.preview : null;
      return kept.length === state.kept.length && preview === state.preview
        ? state
        : { kept, preview };
    });
  }, [notesById]);
  useEffect(() => {
    localStorage.setItem(categoryKey, JSON.stringify(categories));
  }, [categories]);
  const title = note?.title;
  useEffect(() => {
    document.title = [title, appTitle].filter(Boolean).join(" — ");
  }, [title]);
  const overviewResults = useMemo(
    () => searchNotes(notes, filter),
    // Time filters (opened:today, …) depend on these too.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [notes, filter, lastOpened, today],
  );

  function commit(next: Note[]) {
    if (syncLock.current) return;
    const previous = new Map(
      currentNotes.current.map((item) => [item.id, item]),
    );
    const upserts = next.filter((item) => {
      const changed = previous.get(item.id) !== item;
      previous.delete(item.id);
      return changed;
    });
    currentNotes.current = next;
    setNotes(next);
    const version = ++saveVersion.current;
    setStatus("Saving…");
    latestSave.current = window.itonox
      .saveChanges({ upserts, removed: [...previous.keys()] })
      .then(() => {
        if (version === saveVersion.current) setStatus("Saved locally");
      })
      .catch((error) => {
        saveFailed.current = true;
        if (version === saveVersion.current) setStatus("Save failed");
        setMessage(String(error));
      });
  }

  function keepTab(id: string) {
    setTabs((state) =>
      state.preview === id
        ? { kept: [...state.kept, id], preview: null }
        : state,
    );
  }

  function update(id: string, change: (item: Note) => Note) {
    if (syncLock.current) return;
    const next = currentNotes.current.map((item) =>
      item.id === id ? change(item) : item,
    );
    if (next.some((item, index) => item !== currentNotes.current[index])) {
      commit(next);
      keepTab(id);
    }
  }

  function open(id: string | null, element?: string, keepOpen = false) {
    setOneNoteSyncOpen(false);
    setOneNoteAutoSync(false);
    if (id)
      setTabs((state) => {
        if (state.kept.includes(id)) return state;
        return keepOpen
          ? {
              kept: [...state.kept, id],
              preview: state.preview === id ? null : state.preview,
            }
          : { ...state, preview: id };
      });
    else setShowClaude(false);
    if (currentActive.current !== id) {
      api.current = null;
      setMarkdownPreview(false);
    }
    currentActive.current = id;
    focusElement.current = element ?? null;
    setActive(id);
    if (api.current) focus(api.current);
  }

  function closeTab(id: string) {
    if (id !== previewTabId) {
      closedTabs.current = [
        id,
        ...closedTabs.current.filter((item) => item !== id),
      ];
    }
    if (id === active) {
      const index = tabs.findIndex((tab) => tab.id === id);
      open((tabs[index + 1] ?? tabs[index - 1])?.id ?? null);
    }
    setTabs((state) => ({
      kept: state.kept.filter((tabId) => tabId !== id),
      preview: state.preview === id ? null : state.preview,
    }));
  }

  function moveTab(id: string, targetId: string, after: boolean) {
    if (id === targetId) return;
    setTabs((state) => {
      const ids = state.kept;
      if (!ids.includes(id) || !ids.includes(targetId)) return state;
      const next = ids.filter((tabId) => tabId !== id);
      next.splice(next.indexOf(targetId) + Number(after), 0, id);
      return next.every((tabId, index) => ids[index] === tabId)
        ? state
        : { ...state, kept: next };
    });
  }

  function reopenTab() {
    const index = closedTabs.current.findIndex(
      (id) => notesById.has(id) && !tabIds.includes(id),
    );
    if (index >= 0) {
      const [id] = closedTabs.current.splice(index, 1);
      open(id, undefined, true);
    }
  }

  function addCategory() {
    ask({
      title: "Add tag",
      label: "Tag name",
      detail: "Use name:value for a tag with data, such as project:alpha.",
      value: "",
      confirm: (value) => {
        const [tag] = parseTags(value);
        if (!tag) throw new Error("Enter a tag name.");
        if (value.includes(",")) {
          throw new Error("Enter one tag name.");
        }
        if (
          visibleCategories.some((item) => item.tag.toLowerCase() === tag.toLowerCase())
        )
          throw new Error("This tag is already in the sidebar.");
        setCategories((items) => [
          ...items,
          {
            tag,
            icon: "Tag",
            color: defaultTagColor(tag),
          },
        ]);
      },
    });
  }

  function toggleTag(id: string, tag: string) {
    update(id, (item) => {
      const tags = item.tags ?? [];
      const remaining = tags.filter(
        (value) => value.toLowerCase() !== tag.toLowerCase(),
      );
      return {
        ...item,
        tags: remaining.length < tags.length ? remaining : [...tags, tag],
        updated: Date.now(),
      };
    });
  }

  function setTagAppearance(tag: string, appearance: TagAppearance) {
    const category = visibleCategories.find((item) => item.tag === tag);
    if (!category) return;
    const { color, icon } = category;
    setCategories((items) =>
      items.some((item) => item.tag === tag)
        ? items.map((item) =>
            item.tag === tag ? { ...item, ...appearance } : item,
          )
        : [...items, { tag, color, icon, ...appearance }],
    );
  }

  /** Remove a tag from every note and from the sidebar, after confirming. */
  function deleteTag(tag: string) {
    const key = tag.toLowerCase();
    const hasTag = (item: Note) =>
      !!item.tags?.some((value) => value.toLowerCase() === key);
    const count = currentNotes.current.filter(hasTag).length;
    ask({
      title: "Delete tag",
      label: "",
      value: "",
      detail: count
        ? `Remove “${tag}” from ${count} ${count === 1 ? "note" : "notes"} and the sidebar?`
        : `Remove “${tag}” from the sidebar?`,
      confirm: () => {
        if (count) {
          const updated = Date.now();
          commit(
            currentNotes.current.map((item) =>
              hasTag(item)
                ? {
                    ...item,
                    tags: item.tags!.filter(
                      (value) => value.toLowerCase() !== key,
                    ),
                    updated,
                  }
                : item,
            ),
          );
        }
        setCategories((items) =>
          items.filter((item) => item.tag.toLowerCase() !== key),
        );
        if (editingTag?.toLowerCase() === key) setEditingTag(null);
        if (filter.toLowerCase() === `#${key}`) setFilter("");
      },
    });
  }

  function deleteNoteById(id: string) {
    const target = currentNotes.current.find((item) => item.id === id);
    if (!target) return;
    if (target.oneNote) {
      setDeleteOneNoteTarget(target);
      setDeleteOneNoteAck(false);
      setDeleteOneNoteBusy(false);
      setDeleteOneNoteError("");
      return;
    }
    ask({
      title: "Delete note",
      label: "",
      value: "",
      detail: `Delete “${target.title}” from this device?`,
      confirm: () => {
        commit(currentNotes.current.filter((item) => item.id !== target.id));
        closeTab(target.id);
        if (currentActive.current === target.id) open(null);
      },
    });
  }

  async function confirmDeleteOneNote(remote: boolean) {
    const target = deleteOneNoteTarget;
    if (!target) return;
    if (!remote) {
      commit(currentNotes.current.filter((item) => item.id !== target.id));
      closeTab(target.id);
      if (currentActive.current === target.id) open(null);
      setDeleteOneNoteTarget(null);
      setMessage(
        `Removed local copy of “${target.title}”. It will return on the next OneNote sync unless deleted in OneNote.`,
      );
      return;
    }
    if (!target.oneNote || !deleteOneNoteAck) return;
    setDeleteOneNoteBusy(true);
    setDeleteOneNoteError("");
    try {
      await window.itonox.oneNote.deletePage({
        siteUrl: target.oneNote.siteUrl,
        sectionPath: target.oneNote.sectionPath,
        pageId: target.oneNote.pageId,
      });
      commit(currentNotes.current.filter((item) => item.id !== target.id));
      closeTab(target.id);
      if (currentActive.current === target.id) open(null);
      setOneNoteSyncVersion((v) => v + 1);
      setDeleteOneNoteTarget(null);
      setMessage(
        `Permanently deleted “${target.title}” from ${target.oneNote.sectionName} in OneNote.`,
      );
    } catch (error) {
      setDeleteOneNoteError(
        String(error instanceof Error ? error.message : error).replace(
          /^Error invoking remote method '[^']+': Error: /,
          "",
        ),
      );
    } finally {
      setDeleteOneNoteBusy(false);
    }
  }

  async function uploadToOneNote(
    noteId: string,
    section: OneNoteSectionTarget,
  ) {
    const target = currentNotes.current.find((item) => item.id === noteId);
    if (!target) return;
    setMessage(`Uploading “${target.title}” to ${section.sectionName}…`);
    try {
      const scene =
        currentActive.current === noteId && api.current
          ? {
              elements: api.current.getSceneElements(),
              files: api.current.getFiles(),
              background:
                api.current.getAppState().viewBackgroundColor ?? "#ffffff",
            }
          : undefined;
      const linked = await uploadNoteToOneNoteSection(target, section, scene);
      commit(
        currentNotes.current.map((item) =>
          item.id === noteId ? { ...linked, updated: Date.now() } : item,
        ),
      );
      setOneNoteSyncVersion((v) => v + 1);
      setMessage(`Uploaded “${target.title}” to ${section.sectionName}.`);
    } catch (error) {
      setMessage(
        String(error instanceof Error ? error.message : error).replace(
          /^Error invoking remote method '[^']+': Error: /,
          "",
        ),
      );
    }
  }

  function createInOneNote(section: OneNoteSectionTarget) {
    if (!ready) return;
    ask({
      title: `New note in ${section.sectionName}`,
      label: "Note title",
      value: "Untitled canvas",
      confirm: (value) => {
        const title = value.trim() || "Untitled canvas";
        const created = newNote("canvas", title);
        commit([created, ...currentNotes.current]);
        open(created.id, undefined, true);
        void uploadToOneNote(created.id, section);
      },
    });
  }

  function tagNote(id: string, tag: string) {
    update(id, (item) => {
      const tags = item.tags ?? [];
      return tags.some((value) => value.toLowerCase() === tag.toLowerCase())
        ? item
        : { ...item, tags: [...tags, tag], updated: Date.now() };
    });
    if (tag.toLowerCase().startsWith("onenote/")) {
      const donor = currentNotes.current.find(
        (n) =>
          n.oneNote &&
          n.tags?.some((t) => t.toLowerCase() === tag.toLowerCase()),
      );
      if (donor?.oneNote) {
        void uploadToOneNote(id, {
          siteUrl: donor.oneNote.siteUrl,
          notebookId: donor.oneNote.notebookId,
          notebookName: donor.oneNote.notebookName,
          sectionPath: donor.oneNote.sectionPath,
          sectionName: donor.oneNote.sectionName,
          groupPath: donor.oneNote.groupPath,
        });
      }
    }
  }

  function focus(instance: ExcalidrawImperativeAPI) {
    const target = instance
      .getSceneElements()
      .find((element) => element.id === focusElement.current);
    if (!target) return;
    focusElement.current = null;
    instance.scrollToContent([target], { fitToViewport: true, animate: true });
    instance.updateScene({
      appState: { selectedElementIds: { [target.id]: true } },
    });
  }

  function create(kind: Note["kind"]) {
    if (!ready) return;
    const created = newNote(
      kind,
      kind === "canvas" ? "Untitled canvas" : "Untitled note",
    );
    commit([created, ...currentNotes.current]);
    open(created.id);
  }

  const loaded = useRef(false);
  useEffect(() => {
    let cancelled = false;
    if (!loaded.current) {
      void window.itonox
        .load()
        .then((items) => {
          if (cancelled) return;
          loaded.current = true;
          currentNotes.current = items;
          setNotes(items);
          setReady(true);
          const migrated = ensureOneNoteTag(migrateLegacyOneNoteTags(items));
          if (migrated.some((item, index) => item !== items[index])) {
            commit(migrated);
          }
        })
        .catch((error) => {
          if (!cancelled) setMessage(`Could not open notes. ${error}`);
        });
    }
    const unsubscribeEvents = window.itonox.onAgentEvent((event) =>
      setLiveTurn((turn) => (turn ? applyAgentEvent(turn, event) : turn)),
    );
    const unsubscribe = window.itonox.onTool((call) => {
      try {
        window.itonox.reply({ id: call.id, result: tool.current(call) });
      } catch (error) {
        window.itonox.reply({ id: call.id, error: (error as Error).message });
      }
    });
    return () => {
      cancelled = true;
      unsubscribe();
      unsubscribeEvents();
    };
  }, []);

  function ask(value: Form) {
    setFormValue(value.value);
    setFormColumns(1);
    setFormCrop("");
    setFormError("");
    setForm(value);
  }

  async function importFile(file?: File) {
    if (!file || !ready || importing.current) return;
    importing.current = true;
    const title = file.name.replace(/\.[^.]+$/, "");
    try {
      if (/\.pdf$/i.test(file.name)) {
        const target = currentNotes.current.find(
          (item) => item.id === currentActive.current && item.kind === "canvas",
        );
        const [{ parseCrop, parsePages, renderPdf }, bytes] = await Promise.all([
          import("@itonox/pdf"),
          file.arrayBuffer(),
        ]);
        const rendered = await renderPdf(
          bytes,
          (count) =>
            new Promise((resolve) =>
              ask({
                title: "Import PDF",
                label: "Pages",
                value: "",
                columns: true,
                detail: `${file.name} · ${count} pages. Leave Pages blank to import the whole document.`,
                confirm: (pages, columns, crop) => {
                  parsePages(pages, count);
                  resolve({ pages, columns, crop: parseCrop(crop) });
                },
                cancel: () => resolve(null),
              }),
            ),
        );
        if (!rendered) return;
        const existing =
          target && currentNotes.current.find((item) => item.id === target.id);
        const item = existing ?? newNote("canvas", title);
        const files = { ...item.files };
        const gap = 32;
        const width =
          Math.max(...rendered.pages.map((page) => page.width)) + gap;
        const height =
          Math.max(...rendered.pages.map((page) => page.height)) + gap;
        const start = item.elements.reduce(
          (right, element) =>
            element.isDeleted
              ? right
              : Math.max(right, element.x + element.width + gap),
          0,
        );
        const elements = convertToExcalidrawElements(
          rendered.pages.map((page, index) => {
            const id = crypto.randomUUID() as FileId;
            files[id] = {
              id,
              dataURL: page.image as DataURL,
              mimeType: "image/png",
              created: Date.now(),
            };
            return {
              type: "image",
              fileId: id,
              width: page.width,
              height: page.height,
              x: start + (index % rendered.columns) * width,
              y: Math.floor(index / rendered.columns) * height,
              status: "saved",
              locked: true,
              customData: {
                pdfName: file.name,
                pdfPage: page.page,
                pdfText: page.text,
                pdfRotation: page.rotation,
              },
            };
          }),
        );
        const next = {
          ...item,
          updated: Date.now(),
          elements: [...item.elements, ...elements],
          files,
        };
        commit(
          existing
            ? currentNotes.current.map((value) =>
                value.id === next.id ? next : value,
              )
            : [next, ...currentNotes.current],
        );
        if (currentActive.current === next.id && api.current) {
          keepTab(next.id);
          api.current.addFiles(Object.values(files));
          api.current.updateScene({
            elements: next.elements,
            captureUpdate: CaptureUpdateAction.IMMEDIATELY,
          });
          api.current.scrollToContent(elements, { fitToViewport: true });
        } else open(next.id, elements[0]?.id, true);
        setMessage(
          `Imported ${elements.length} PDF ${
            elements.length === 1 ? "page" : "pages"
          }.`,
        );
      } else {
        const item = newNote(
          /\.md$/i.test(file.name) ? "markdown" : "canvas",
          title,
        );
        if (item.kind === "markdown") item.markdown = await file.text();
        else {
          const scene = JSON.parse(await file.text());
          if (!Array.isArray(scene.elements))
            throw new Error("Choose an Excalidraw scene file.");
          item.elements = restoreElements(scene.elements, null);
          item.files = scene.files ?? {};
        }
        commit([item, ...currentNotes.current]);
        open(item.id, undefined, true);
      }
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      importing.current = false;
    }
  }

  function addElements(
    instance: ExcalidrawImperativeAPI,
    value: Extract<ToolCall, { name: "add_elements" }>["args"]["elements"],
  ) {
    const skeletons = value.map(({ type, text, ...element }) =>
      type === "text"
        ? { ...element, type, text: text ?? "" }
        : {
            ...element,
            type,
            fillStyle: element.backgroundColor ? ("solid" as const) : undefined,
          },
    );
    const elementsMap = instance.getSceneElementsMapIncludingDeleted();
    const elements = convertToExcalidrawElements(skeletons).map((element) => {
      if (element.type !== "text" || !element.subtype) return element;
      const dimensions = refreshTextDimensions(element, null, elementsMap);
      return newElementWith(element, dimensions ?? {});
    });
    instance.updateScene({
      elements: [...instance.getSceneElementsIncludingDeleted(), ...elements],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    instance.scrollToContent(elements, { animate: true });
    return { ids: elements.map((element) => element.id) };
  }

  tool.current = (call) => {
    const { name, args, noteId } = call;
    const item = currentNotes.current.find((entry) => entry.id === noteId);
    if (!item) throw new Error("The note was deleted.");
    const instance = currentActive.current === noteId ? api.current : null;
    if (name === "search_notes")
      return searchNotes(currentNotes.current, args.query)
        .slice(0, 20)
        .map(({ note }) => ({
          id: note.id,
          title: note.title,
          kind: note.kind,
          tags: note.tags ?? [],
          description: noteDescription(note),
          preview: preview(note).slice(0, 320),
          isOpenNote: note.id === noteId,
        }));
    if (name === "read_note" && args.noteId && args.noteId !== noteId) {
      const other = currentNotes.current.find(
        (entry) => entry.id === args.noteId,
      );
      if (!other) throw new Error("No note has that ID.");
      return tool.current({
        ...call,
        noteId: other.id,
        args: { offset: args.offset },
      } as ToolCall);
    }
    if (name === "read_note") {
      const offset = args.offset ?? 0;
      const elements = (instance?.getSceneElements() ?? item.elements).filter(
        (element) => !element.isDeleted,
      );
      return {
        id: item.id,
        title: item.title,
        kind: item.kind,
        tags: item.tags ?? [],
        description: noteDescription(item),
        markdown:
          item.kind === "markdown"
            ? item.markdown.slice(offset, offset + 16000)
            : undefined,
        selected: instance?.getAppState().selectedElementIds,
        elements:
          item.kind === "canvas"
            ? elements.slice(offset, offset + 100).map((e) => ({
                id: e.id,
                type: e.type,
                subtype: e.subtype,
                text: elementText(e).slice(0, 2500),
                strokeColor: e.strokeColor,
                backgroundColor: e.backgroundColor,
                customData:
                  e.subtype === "math"
                    ? {
                        useTex: e.customData?.useTex,
                        mathMode:
                          e.customData?.mathMode ??
                          (e.customData?.mathOnly === undefined
                            ? undefined
                            : e.customData.mathOnly
                            ? "math"
                            : "mixed"),
                      }
                    : undefined,
                x: e.x,
                y: e.y,
                width: e.width,
                height: e.height,
              }))
            : undefined,
        nextOffset:
          item.kind === "markdown"
            ? item.markdown.length > offset + 16000
              ? offset + 16000
              : null
            : elements.length > offset + 100
            ? offset + 100
            : null,
      };
    }
    if (currentActive.current !== noteId)
      throw new Error("Open the original note to allow edits.");
    if (name === "set_title") {
      const title = cleanTitle(args.title);
      if (!title) throw new Error("Enter a title.");
      update(noteId, (value) => ({ ...value, title, updated: Date.now() }));
      return { title };
    }
    if (name === "set_tags") {
      const tags = parseTags(args.tags.join(","));
      update(noteId, (value) => ({ ...value, tags, updated: Date.now() }));
      return { tags };
    }
    if (name === "delete_elements" && instance) {
      const ids = new Set(args.ids);
      let deleted = 0;
      instance.updateScene({
        elements: instance.getSceneElementsIncludingDeleted().map((element) => {
          if (!ids.has(element.id) || element.isDeleted || element.locked)
            return element;
          deleted++;
          return newElementWith(element, { isDeleted: true });
        }),
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      return { deleted };
    }
    if (name === "append_markdown" && item.kind === "markdown") {
      update(noteId, (value) => ({
        ...value,
        markdown: [value.markdown, args.text].filter(Boolean).join("\n\n"),
        updated: Date.now(),
      }));
      return { changed: true };
    }
    if (name === "add_elements" && instance)
      return addElements(instance, args.elements);
    if (name === "edit_text" && instance) {
      const original = instance
        .getSceneElements()
        .find((element) => element.id === args.id);
      if (original?.type !== "text" || original.locked)
        throw new Error("Choose an unlocked text element.");
      const elementsMap = instance.getSceneElementsMapIncludingDeleted();
      const source = {
        text: args.text,
        originalText: args.text,
        rawText: args.text,
      };
      const dimensions = refreshTextDimensions(
        { ...original, ...source },
        getContainerElement(original, elementsMap),
        elementsMap,
        args.text,
      );
      const next = newElementWith(original, {
        ...source,
        ...dimensions,
      });
      instance.updateScene({
        elements: instance
          .getSceneElementsIncludingDeleted()
          .map((element) => (element.id === original.id ? next : element)),
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      return { changed: true };
    }
    throw new Error("This tool requires a matching open note.");
  };

  function appendChat(id: string, entry: ChatMessage, threadId?: string) {
    update(id, (item) => ({
      ...item,
      conversation: {
        threadId: threadId ?? item.conversation?.threadId,
        messages: [
          ...(item.conversation?.messages ?? []),
          { createdAt: Date.now(), ...entry },
        ],
      },
    }));
  }

  const liveTurnRef = useRef(liveTurn);
  liveTurnRef.current = liveTurn;

  function newChat(id: string) {
    if (runningNote === id) return;
    update(id, (item) => ({ ...item, conversation: undefined }));
  }

  async function send({ text, attachments, effort, model }: PromptSubmission) {
    const prompt = text.trim();
    if (!note || !prompt || busy) return;
    const id = note.id;
    const started = Date.now();
    const metadata = () => {
      const steps = liveTurnRef.current?.steps ?? [];
      return {
        elapsedMs: Date.now() - started,
        steps: steps.length ? steps : undefined,
      };
    };
    setDrafts((old) => ({ ...old, [id]: "" }));
    setRunningNote(id);
    setLiveTurn({ noteId: id, steps: [], text: "" });
    appendChat(id, {
      role: "You",
      text: prompt,
      createdAt: started,
      attachmentNames: attachments.length
        ? attachments.map(({ name }) => name)
        : undefined,
    });
    const chosen = model ?? loadModel();
    const logChat = (extra: Partial<IndexLogEntry>) =>
      logIndex({
        kind: "chat",
        at: started,
        auto: false,
        model:
          promptModels.find(({ value }) => value === chosen)?.label ?? chosen,
        durationMs: Date.now() - started,
        prompt: prompt.length > 160 ? prompt.slice(0, 157) + "…" : prompt,
        actions: liveTurnRef.current?.steps.filter((s) => s.kind === "tool")
          .length,
        notes: [{ id, title: note.title, added: [] }],
        ...extra,
      });
    try {
      const result = await window.itonox.agent({
        prompt,
        attachments,
        effort,
        model: chosen,
        noteId: id,
        threadId: note.conversation?.threadId,
      });
      logChat(
        "stopped" in result
          ? { stopped: true }
          : {
              tokens: result.usage
                ? result.usage.input + result.usage.output
                : undefined,
              actions: result.steps.filter((s) => s.kind === "tool").length,
            },
      );
      if ("stopped" in result)
        appendChat(id, {
          role: "Status",
          text: liveTurnRef.current?.text
            ? liveTurnRef.current.text + "\n\n_Stopped._"
            : "Request stopped.",
          ...metadata(),
        });
      else
        appendChat(
          id,
          {
            role: "Codex",
            text: result.text || "Done.",
            ...metadata(),
            steps: result.steps.length ? result.steps : metadata().steps,
            tokens: result.usage
              ? result.usage.input + result.usage.output
              : undefined,
          },
          result.threadId,
        );
    } catch (error) {
      logChat({
        error: String(error).replace(
          /^Error invoking remote method '[^']+': Error: /,
          "",
        ),
      });
      appendChat(id, {
        role: "Status",
        ...metadata(),
        text: String(error).replace(
          /^Error invoking remote method '[^']+': Error: /,
          "",
        ),
      });
    } finally {
      setRunningNote(null);
      setLiveTurn(null);
      setStopping(false);
    }
  }

  async function buildIndex(noteId?: string, auto = false) {
    if (indexingRef.current) return;
    const candidates = currentNotes.current.filter((item) =>
      noteId ? item.id === noteId : needsIndex(item),
    );
    const input = candidates
      .slice(0, auto ? 12 : 60)
      .map(indexInput)
      .filter((entry) => entry.body.trim() || noteId);
    if (!input.length) {
      if (!auto) setMessage("Every note is indexed and summarized.");
      return;
    }
    indexingRef.current = true;
    setIndexing(true);
    setIndexProgress(
      `Indexing ${input.length} note${input.length === 1 ? "" : "s"}…`,
    );
    const vocabulary = [
      ...new Set(currentNotes.current.flatMap((item) => item.tags ?? [])),
    ].filter((tag) => !tag.toLowerCase().startsWith("onenote/"));
    const started = Date.now();
    const logged: IndexLogEntry["notes"] = [];
    try {
      const generated = await window.itonox.index(input, vocabulary);
      let tagged = 0;
      commit(
        currentNotes.current.map((item) => {
          const original = input.find((entry) => entry.id === item.id);
          const result = generated.find((entry) => entry.id === item.id);
          if (!original) return item;
          if (
            !result ||
            original.fingerprint !== indexInput(item).fingerprint
          ) {
            logged.push({
              id: item.id,
              title: item.title,
              added: [],
              skipped: true,
            });
            return item;
          }
          const suggested = parseTags((result.tags ?? []).join(","));
          const tags =
            autoTag || noteId ? mergeAITags(item, suggested) : item.tags;
          if (tags !== item.tags) tagged++;
          const suggestedTitle = cleanTitle(result.title ?? "");
          const title =
            suggestedTitle && isUntitled(item.title)
              ? suggestedTitle
              : item.title;
          const renamed = { ...item, title };
          logged.push({
            id: item.id,
            title: item.title,
            description: result.description.trim(),
            added: (tags ?? []).filter((tag) => !item.tags?.includes(tag)),
          });
          return {
            ...renamed,
            tags,
            ai: {
              // Title is hashed into the fingerprint; use the renamed note so it isn't re-indexed.
              fingerprint: indexInput(renamed).fingerprint,
              terms: result.terms,
              summary: result.summary.trim(),
              description: result.description.trim(),
              tags: [...new Set([...(item.ai?.tags ?? []), ...suggested])],
              indexedAt: Date.now(),
            },
          };
        }),
      );
      indexBackoff.current = 0;
      logIndex({
        at: started,
        auto,
        model: "Haiku 5.5",
        durationMs: Date.now() - started,
        notes: logged,
      });
      if (!auto)
        setMessage(
          `Indexed ${generated.length} note${
            generated.length === 1 ? "" : "s"
          }${tagged ? ` and tagged ${tagged}` : ""}.`,
        );
    } catch (error) {
      indexBackoff.current = Date.now() + 5 * 60 * 1000;
      logIndex({
        at: started,
        auto,
        model: "Haiku 5.5",
        durationMs: Date.now() - started,
        error: String(error).replace(
          /^Error invoking remote method '[^']+': Error: /,
          "",
        ),
        notes: input.map(({ id, title }) => ({ id, title, added: [] })),
      });
      setMessage(
        `${auto ? "Automatic AI indexing paused for 5 minutes. " : ""}${String(
          error,
        ).replace(/^Error invoking remote method '[^']+': Error: /, "")}`,
      );
    } finally {
      indexingRef.current = false;
      setIndexing(false);
      setIndexProgress(null);
    }
  }

  // Index changed notes in the background once editing settles.
  useEffect(() => {
    if (!ready || !autoIndex || syncing) return;
    if (!notes.some(needsIndex)) return;
    const wait = Math.max(12000, indexBackoff.current - Date.now());
    const timer = window.setTimeout(() => {
      if (!syncLock.current) void buildIndex(undefined, true);
    }, wait);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes, ready, autoIndex, syncing, indexing]);

  async function exportNote(svg = false) {
    if (!note) return;
    const name = note.title.replace(/[\\/:*?"<>|]/g, "-");
    try {
      if (note.kind === "markdown")
        download(name + ".md", note.markdown, "text/markdown");
      else if (svg) {
        const image = await exportToSvg({
          elements: note.elements,
          files: note.files,
          appState: { exportBackground: true, viewBackgroundColor: "#ffffff" },
        });
        download(name + ".svg", image.outerHTML, "image/svg+xml");
      } else
        download(
          name + ".excalidraw",
          serializeAsJSON(note.elements, {}, note.files, "local"),
          "application/json",
        );
    } catch (error) {
      setMessage(String(error));
    }
  }

  async function exportDrawingToOneNote(sectionPath: string) {
    if (note?.kind !== "canvas") throw new Error("Open a canvas to export.");
    const elements = (api.current?.getSceneElements() ?? note.elements).filter(
      (element) => !element.isDeleted,
    );
    if (!elements.length) {
      throw new Error("Add something to the canvas before exporting.");
    }
    const png = await exportToBlob({
      elements,
      files: api.current?.getFiles() ?? note.files,
      appState: {
        exportBackground: true,
        viewBackgroundColor:
          api.current?.getAppState().viewBackgroundColor ?? "#ffffff",
      },
      maxWidthOrHeight: 4096,
    });
    return window.itonox.publishDrawing(sectionPath, await png.arrayBuffer());
  }

  async function showGitSettings() {
    setGitError("");
    try {
      setGitForm(await window.itonox.gitSettings());
    } catch (error) {
      setMessage(String(error));
    }
  }

  async function syncNotes() {
    if (!ready || syncLock.current) return;
    if (busy || indexingRef.current || importing.current) {
      setMessage("Wait for the current operation to finish before syncing.");
      return;
    }
    syncLock.current = true;
    setSyncing(true);
    open(null);
    setMessage("");
    let saved = false;
    try {
      const settings = await window.itonox.gitSettings();
      if (!settings.remote) {
        setGitError("");
        setGitForm(settings);
        return;
      }
      // The desktop queue runs incremental writes in order. Repair partial
      // writes with the full snapshot only when an incremental save failed.
      await latestSave.current;
      if (saveFailed.current) {
        await window.itonox.save(currentNotes.current);
        saveFailed.current = false;
      }
      saved = true;
      const result = await window.itonox.syncGit();
      currentNotes.current = result.notes;
      setNotes(result.notes);
      setStatus("Saved locally");
      setMessage(result.message);
    } catch (error) {
      // A pull can succeed even if pushing fails. Reload the files before allowing edits.
      if (saved) {
        try {
          const disk = await window.itonox.load();
          currentNotes.current = disk;
          setNotes(disk);
        } catch (reloadError) {
          setReady(false);
          setMessage(
            `Git sync failed and notes could not be reloaded. ${reloadError}`,
          );
          return;
        }
      }
      setMessage(
        String(error).replace(
          /^Error invoking remote method '[^']+': Error: /,
          "",
        ),
      );
    } finally {
      syncLock.current = false;
      setSyncing(false);
    }
  }

  const commands: LayoutCommand[] = [
    {
      group: "Quick actions",
      label: "All notes",
      icon: LayoutGrid,
      shortcut: "O",
      run: () => open(null),
    },
    {
      group: "Workspace",
      label: showSidebar ? "Hide notes sidebar" : "Show notes sidebar",
      icon: PanelLeft,
      shortcut: "Shift+B",
      run: () => setShowSidebar(!showSidebar),
    },
    {
      group: "Workspace",
      label: "Add tag",
      icon: Plus,
      shortcut: "Shift+A",
      run: addCategory,
    },
    {
      group: "Workspace",
      label: "Reopen closed tab",
      icon: FileText,
      shortcut: "Shift+T",
      run: reopenTab,
    },
    {
      group: "Settings and sync",
      label: "Sync notes with Git",
      icon: RefreshCw,
      shortcut: "Shift+G",
      run: () => void syncNotes(),
    },
    {
      group: "Settings and sync",
      label: "Git sync settings",
      icon: GitBranch,
      run: () => void showGitSettings(),
    },
    {
      group: "Settings and sync",
      label: "Settings",
      icon: RefreshCw,
      shortcut: ".",
      run: () => {
        setOneNoteAutoSync(false);
        setOneNoteSyncOpen((open) => !open);
      },
    },
    {
      group: "Settings and sync",
      label: "Sync OneNote notebooks",
      icon: RefreshCw,
      run: () => {
        setOneNoteAutoSync(true);
        setOneNoteSyncOpen(true);
      },
    },
    {
      group: "Settings and sync",
      label:
        appearance === "dark" ? "Switch to light mode" : "Switch to dark mode",
      icon: appearance === "dark" ? Sun : Moon,
      run: () => setAppearance(appearance === "dark" ? "light" : "dark"),
    },
    {
      group: "Quick actions",
      label: "New canvas",
      icon: PenLine,
      shortcut: "T",
      run: () => create("canvas"),
    },
    {
      group: "Quick actions",
      label: "New Markdown note",
      icon: FileText,
      shortcut: "Shift+N",
      run: () => create("markdown"),
    },
    {
      group: "Quick actions",
      label: "Import PDF, Markdown, or Excalidraw",
      icon: Upload,
      shortcut: "Shift+O",
      run: () => fileInput.open(),
    },
    {
      group: "Claude",
      label: "Index and summarize notes with Claude",
      icon: Search,
      run: () => void buildIndex(),
    },
    {
      group: "Claude",
      label: "Show AI activity",
      icon: ScrollText,
      run: showActivity,
    },
    {
      group: "Claude",
      label: autoIndex
        ? "Turn off automatic AI indexing"
        : "Turn on automatic AI indexing",
      icon: Sparkles,
      run: () => {
        saveFlag(autoIndexKey, !autoIndex);
        setAutoIndex(!autoIndex);
      },
    },
    {
      group: "Claude",
      label: autoTag
        ? "Turn off automatic AI tagging"
        : "Turn on automatic AI tagging",
      icon: Tags,
      run: () => {
        saveFlag(autoTagKey, !autoTag);
        setAutoTag(!autoTag);
      },
    },
  ];
  if (note)
    commands.push(
      {
        group: "Current note",
        label: "Keep note open",
        icon: Pin,
        shortcut: "S",
        run: () => keepTab(note.id),
      },
      {
        group: "Current note",
        label: "Close active note tab",
        icon: X,
        shortcut: "W",
        run: () => closeTab(note.id),
      },
      {
        group: "Claude",
        label: showClaude ? "Hide Claude" : "Show Claude",
        icon: Sparkles,
        shortcut: "Shift+J",
        run: () => setShowClaude(!showClaude),
      },
      {
        group: "Current note",
        label: "Regenerate AI summary and tags",
        icon: Sparkles,
        run: () => void buildIndex(note.id),
      },
      {
        group: "Claude",
        label: "New Claude chat",
        icon: Sparkles,
        run: () => {
          newChat(note.id);
          setShowClaude(true);
        },
      },
      {
        group: "Current note",
        label: "Edit note tags",
        icon: Tags,
        run: () =>
          ask({
            title: "Edit tags",
            label: "Tags",
            detail: "Separate tags with commas.",
            value: (note.tags ?? []).join(", "),
            confirm: (value) =>
              update(note.id, (item) => ({ ...item, tags: parseTags(value) })),
          }),
      },
      {
        group: "Current note",
        label: "Rename note",
        icon: PenLine,
        run: () =>
          ask({
            title: "Rename note",
            label: "Title",
            value: note.title,
            confirm: (title) => {
              if (!title.trim()) throw new Error("Enter a title.");
              update(note.id, (item) => ({
                ...item,
                title: title.trim(),
                updated: Date.now(),
              }));
            },
          }),
      },
      {
        group: "Current note",
        label: "Export note",
        icon: ArrowDownToLine,
        run: () => void exportNote(),
      },
      {
        group: "Current note",
        label: "Delete note",
        icon: X,
        run: () =>
          ask({
            title: "Delete note",
            label: "",
            value: "",
            detail: `Delete “${note.title}” from this device?`,
            confirm: () => {
              commit(
                currentNotes.current.filter((item) => item.id !== note.id),
              );
              open(null);
            },
          }),
      },
    );
  if (note?.kind === "canvas") {
    const tools = [
      { label: "Selection tool", type: "selection" },
      { label: "Text tool", type: "text" },
      { label: "Rectangle tool", type: "rectangle" },
      { label: "Arrow tool", type: "arrow" },
      { label: "Freehand tool", type: "freedraw" },
      { label: "Eraser tool", type: "eraser" },
    ] as const;
    commands.push(
      ...tools.map(({ label, type }) => ({
        group: "Canvas" as const,
        label,
        icon: PenLine,
        run: () => api.current?.setActiveTool({ type }),
      })),
    );
    commands.push(
      {
        group: "Canvas",
        label: "Excalidraw commands",
        icon: CommandIcon,
        run: () =>
          requestAnimationFrame(() =>
            api.current?.updateScene({
              appState: { openDialog: { name: "commandPalette" } },
            }),
          ),
      },
      {
        group: "Canvas",
        label: "Undo canvas edit",
        icon: PenLine,
        run: () => api.current?.history.undo(),
      },
      {
        group: "Canvas",
        label: "Redo canvas edit",
        icon: PenLine,
        run: () => api.current?.history.redo(),
      },
      {
        group: "Canvas",
        label: "Export canvas as SVG",
        icon: ArrowDownToLine,
        run: () => void exportNote(true),
      },
      {
        group: "Canvas",
        label: "Export canvas to OneNote",
        icon: Upload,
        run: () => setOneNoteOpen(true),
      },
      {
        group: "Canvas",
        label: "Fit canvas to content",
        icon: LayoutGrid,
        run: () =>
          api.current?.scrollToContent(undefined, {
            fitToViewport: true,
            animate: true,
          }),
      },
    );
  }
  if (note?.kind === "markdown")
    commands.push({
      group: "Current note",
      label: markdownPreview ? "Edit Markdown" : "Preview Markdown",
      icon: FileText,
      shortcut: "Shift+P",
      run: () => setMarkdownPreview(!markdownPreview),
    });
  if (visibleCategories.length)
    commands.push({
      group: "Tags",
      label: "Customize tag",
      icon: PenLine,
      run: () => {},
      options: visibleCategories.map(({ tag, color, icon }) => ({
        group: "Tags",
        label: tag,
        icon: tagIcons[icon],
        color,
        run: () => {
          setShowSidebar(true);
          setEditingTag(tag);
        },
      })),
    });
  for (const { tag, automatic } of visibleCategories) {
    if (note && ready && !automatic) {
      commands.push({
        group: "Tags",
        label: note.tags?.some(
          (value) => value.toLowerCase() === tag.toLowerCase(),
        )
          ? `Remove tag from note: ${tag}`
          : `Add tag to note: ${tag}`,
        icon: Plus,
        run: () => toggleTag(note.id, tag),
      });
    }
  }
  if (message)
    commands.push({
      group: "Workspace",
      label: "Dismiss message",
      icon: X,
      run: () => setMessage(""),
    });

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (
        event.altKey ||
        event.isComposing ||
        event.getModifierState("AltGraph")
      )
        return;
      const primary = isMac ? event.metaKey : event.ctrlKey;
      const key = event.key.toUpperCase();
      const cycle = event.ctrlKey && !event.metaKey && event.key === "Tab";
      if (!primary && !cycle) return;

      const digit = !event.shiftKey && /^[1-9]$/.test(key) ? Number(key) : 0;
      const shortcut = event.shiftKey
        ? `Shift+${key}`
        : key === "N"
        ? "T"
        : key;
      const command = commands.find((item) => item.shortcut === shortcut);
      if (!command && !digit && !cycle && shortcut !== "K" && shortcut !== "W")
        return;
      if (
        form ||
        gitForm ||
        oneNoteOpen ||
        oneNoteSyncOpen ||
        editingTag ||
        document.querySelector(
          '[role="dialog"][aria-modal="true"]:not(.palette)',
        )
      )
        return;

      event.preventDefault();
      event.stopImmediatePropagation();
      if (syncLock.current || (event.repeat && !cycle && !digit)) return;
      if (shortcut === "K") {
        setQuery("");
        setPalette(!palette);
        return;
      }

      if (cycle || digit) {
        if (!tabs.length) return;
        const index = tabs.findIndex((tab) => tab.id === active);
        const step = event.shiftKey ? -1 : 1;
        const start = index < 0 && step === -1 ? 0 : index;
        const target = cycle
          ? tabs[(start + step + tabs.length) % tabs.length]
          : digit === 9
          ? tabs.at(-1)
          : tabs[digit - 1];
        if (target) {
          setPalette(false);
          open(target.id);
        }
        return;
      }
      if (command) {
        setPalette(false);
        command.run();
      }
    }
    window.addEventListener("keydown", keydown, true);
    return () => window.removeEventListener("keydown", keydown, true);
  });

  const agentToggle = (
    <Button
      type="button"
      variant={showClaude ? "secondary" : "ghost"}
      size="icon-sm"
      ref={claudeToggle}
      className="agent-panel-toggle"
      aria-label="Toggle Claude"
      aria-pressed={showClaude}
      title={`Toggle Claude (${shortcutLabel("Shift+J")})`}
      onClick={() => setShowClaude(!showClaude)}
    >
      <Sparkles size={16} />
    </Button>
  );

  return (
    <>
      <div className="workspace" ref={trackWorkspaceScroll}>
        <ResizableNoteSidebar
          visible={showSidebar}
          onVisibilityChange={setShowSidebar}
          syncing={syncing}
          sidebar={
            <NoteSidebar
              macTitlebar={isMac}
              onCollapse={() => setShowSidebar(false)}
              onReveal={() => setShowSidebar(true)}
              onRenameQuery={(name, rename) =>
                ask({
                  title: "Rename query",
                  label: "Query name",
                  value: name,
                  confirm: (value) => {
                    const trimmed = value.trim();
                    if (!trimmed) throw new Error("Enter a query name.");
                    rename(trimmed);
                  },
                })
              }
              collapsed={!showSidebar}
              tabs={tabs}
              previewTabId={previewTabId}
              shortcutLabel={shortcutLabel}
              notes={notes}
              active={note}
              activeTabId={showIndexLog ? activityTabId : null}
              categories={visibleCategories}
              editingTag={editingTag}
              onEditTag={setEditingTag}
              ready={ready}
              onOpen={open}
              onKeepOpen={(id) => open(id, undefined, true)}
              onRenameNote={(id, title) =>
                update(id, (item) => ({ ...item, title, updated: Date.now() }))
              }
              onClose={closeTab}
              onMoveTab={moveTab}
              onTagNote={tagNote}
              onGrid={() => open(null)}
              onCreate={() => create("canvas")}
              onAddCategory={addCategory}
              onRemoveCategory={(tag) =>
                setCategories((items) =>
                  items.filter((item) => item.tag !== tag),
                )
              }
              onSetAppearance={setTagAppearance}
              onDeleteTag={deleteTag}
              copiedTag={copiedTag}
              onCopyTag={setCopiedTag}
              onToggleTag={(tag) => {
                if (note) toggleTag(note.id, tag);
              }}
              onDeleteNote={deleteNoteById}
              onCreateInOneNote={createInOneNote}
              onUploadToOneNote={(noteId, section) =>
                void uploadToOneNote(noteId, section)
              }
              footer={
                <OneNoteSyncFooter
                  syncVersion={oneNoteSyncVersion}
                  settingsOpen={oneNoteSyncOpen}
                  shortcutHint={shortcutLabel(".")}
                  onToggleSettings={() => {
                    setOneNoteAutoSync(false);
                    setOneNoteSyncOpen((open) => !open);
                  }}
                  getLatestNotes={() => currentNotes.current}
                  activeNote={note}
                  getActiveScene={() => ({
                    elements:
                      api.current?.getSceneElements() ?? note?.elements ?? [],
                    files: api.current?.getFiles() ?? note?.files ?? {},
                    background:
                      api.current?.getAppState().viewBackgroundColor ??
                      "#ffffff",
                  })}
                  onCommitNotes={commit}
                  onStatusMessage={setMessage}
                  onSynced={() => setOneNoteSyncVersion((v) => v + 1)}
                />
              }
            />
          }
        >
          <main className="main">
            {showIndexLog ? (
              <section className="ai-page scroll-on-move">
                <header className="ai-page-head">
                  <span className="ai-page-icon">
                    <Sparkles size={18} aria-hidden="true" />
                  </span>
                  <div>
                    <h1>AI activity</h1>
                    <p>
                      Background indexing by Haiku 5.5 and Claude sidebar
                      requests. Keeps the last 50 jobs.
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={!indexLog.length}
                    onClick={() => {
                      setIndexLog([]);
                      try {
                        localStorage.removeItem(indexLogKey);
                      } catch {}
                    }}
                  >
                    Clear log
                  </Button>
                </header>

                <dl className="ai-stats">
                  {[
                    ["Jobs", indexLog.length],
                    [
                      "Notes indexed",
                      indexLog
                        .filter((e) => e.kind !== "chat")
                        .reduce(
                          (n, e) =>
                            n + e.notes.filter((x) => x.description).length,
                          0,
                        ),
                    ],
                    [
                      "Tags added",
                      indexLog.reduce(
                        (n, e) =>
                          n + e.notes.reduce((m, x) => m + x.added.length, 0),
                        0,
                      ),
                    ],
                    ["Errors", indexLog.filter((e) => e.error).length],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{Number(value).toLocaleString()}</dd>
                    </div>
                  ))}
                </dl>

                <div
                  className="ai-filters"
                  role="tablist"
                  aria-label="Filter jobs"
                >
                  {(
                    [
                      ["all", "All"],
                      ["index", "Indexing"],
                      ["chat", "Sidebar"],
                      ["error", "Errors"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      role="tab"
                      aria-selected={activityFilter === value}
                      onClick={() => setActivityFilter(value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {(indexProgress || runningNote) && (
                  <div className="ai-running">
                    <span className="ai-pulse" aria-hidden="true" />
                    <div>
                      {indexProgress && <p>{indexProgress}</p>}
                      {runningNote && (
                        <p>
                          Claude is working on “
                          {notesById.get(runningNote)?.title || "Untitled"}”…
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {(() => {
                  const shown = indexLog.filter((entry) =>
                    activityFilter === "all"
                      ? true
                      : activityFilter === "error"
                      ? !!entry.error
                      : activityFilter === "chat"
                      ? entry.kind === "chat"
                      : entry.kind !== "chat",
                  );
                  if (!shown.length)
                    return (
                      <div className="ai-empty">
                        <Sparkles size={22} aria-hidden="true" />
                        <p>No AI jobs here yet.</p>
                      </div>
                    );
                  return (
                    <ol className="ai-jobs">
                      {shown.map((entry) => {
                        const chat = entry.kind === "chat";
                        const Icon = chat ? MessageSquare : Search;
                        const status = entry.error
                          ? "error"
                          : entry.stopped
                          ? "stopped"
                          : "done";
                        return (
                          <li
                            key={entry.id}
                            className="ai-job"
                            data-status={status}
                          >
                            <span className="ai-job-icon">
                              <Icon size={15} aria-hidden="true" />
                            </span>
                            <div className="ai-job-body">
                              <div className="ai-job-head">
                                <strong>
                                  {chat
                                    ? "Sidebar request"
                                    : entry.auto
                                    ? "Background indexing"
                                    : "Manual indexing"}
                                </strong>
                                <span className="ai-chip">{entry.model}</span>
                                {status !== "done" && (
                                  <span
                                    className="ai-chip"
                                    data-status={status}
                                  >
                                    {status === "error" ? "Failed" : "Stopped"}
                                  </span>
                                )}
                                <time
                                  dateTime={new Date(entry.at).toISOString()}
                                  title={new Date(entry.at).toLocaleString()}
                                >
                                  {new Date(entry.at).toLocaleString(
                                    undefined,
                                    {
                                      month: "short",
                                      day: "numeric",
                                      hour: "numeric",
                                      minute: "2-digit",
                                    },
                                  )}
                                </time>
                              </div>
                              <p className="ai-job-meta">
                                {[
                                  `${(entry.durationMs / 1000).toFixed(1)}s`,
                                  chat
                                    ? entry.actions
                                      ? `${entry.actions} action${
                                          entry.actions === 1 ? "" : "s"
                                        }`
                                      : ""
                                    : `${entry.notes.length} note${
                                        entry.notes.length === 1 ? "" : "s"
                                      }`,
                                  entry.tokens
                                    ? `${entry.tokens.toLocaleString()} tokens`
                                    : "",
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                              {entry.prompt && (
                                <blockquote className="ai-job-prompt">
                                  {entry.prompt}
                                </blockquote>
                              )}
                              {entry.error && (
                                <p className="ai-job-error">{entry.error}</p>
                              )}
                              {entry.notes.length > 0 && (
                                <ul className="ai-job-notes">
                                  {entry.notes.map((item) => (
                                    <li key={item.id}>
                                      <div className="ai-job-note-head">
                                        <button
                                          type="button"
                                          className="ai-job-note"
                                          disabled={!notesById.has(item.id)}
                                          onClick={() => open(item.id)}
                                        >
                                          {item.title || "Untitled"}
                                        </button>
                                        {item.added.map((tag) => (
                                          <span key={tag} className="ai-tag">
                                            +#{tag}
                                          </span>
                                        ))}
                                        {item.skipped && (
                                          <span className="ai-job-muted">
                                            changed during the run, will retry
                                          </span>
                                        )}
                                      </div>
                                      {item.description && (
                                        <p className="ai-job-muted">
                                          {item.description}
                                        </p>
                                      )}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  );
                })()}
              </section>
            ) : oneNoteSyncOpen ? (
              <SyncSettingsPage
                autoSync={oneNoteAutoSync}
                appearance={appearance}
                shortcutHint={shortcutLabel(".")}
                onSetAppearance={setAppearance}
                hiddenOverviewTags={hiddenOverviewTags}
                onSetHiddenOverviewTags={setHiddenOverviewTags}
                onClose={() => {
                  setOneNoteAutoSync(false);
                  setOneNoteSyncOpen(false);
                }}
                onOpenGitSettings={() => void showGitSettings()}
                onSyncGit={() => void syncNotes()}
                getLatestNotes={() => currentNotes.current}
                activeNote={note}
                getActiveScene={() => ({
                  elements:
                    api.current?.getSceneElements() ?? note?.elements ?? [],
                  files: api.current?.getFiles() ?? note?.files ?? {},
                  background:
                    api.current?.getAppState().viewBackgroundColor ?? "#ffffff",
                })}
                onCommitNotes={commit}
                onStatusMessage={setMessage}
                onSynced={() => setOneNoteSyncVersion((v) => v + 1)}
              />
            ) : note ? (
              <>
                <OneNoteConflictBanner
                  note={note}
                  notes={notes}
                  getActiveScene={() => ({
                    elements:
                      api.current?.getSceneElements() ?? note.elements ?? [],
                    files: api.current?.getFiles() ?? note.files ?? {},
                    background:
                      api.current?.getAppState().viewBackgroundColor ??
                      "#ffffff",
                  })}
                  onOpenNote={(id) => open(id, undefined, true)}
                  onCommitNotes={commit}
                  onStatusMessage={setMessage}
                  onSynced={() => setOneNoteSyncVersion((v) => v + 1)}
                />
                {note.kind === "markdown" && (
                  <div className="markdown-actions">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setMarkdownPreview(!markdownPreview)}
                    >
                      {markdownPreview ? "Edit" : "Preview"}
                    </Button>
                    {agentToggle}
                  </div>
                )}
                {note.kind === "canvas" ? (
                  <div className="canvas">
                    <Canvas
                      key={note.id}
                      note={note}
                      appearance={appearance}
                      agentToggle={agentToggle}
                      onApi={(instance) => {
                        api.current = instance;
                        requestAnimationFrame(() => {
                          if (api.current === instance) focus(instance);
                        });
                      }}
                      onChange={(elements, files) => {
                        if (currentActive.current !== note.id) return;
                        update(note.id, (item) => {
                          const unchanged =
                            item.elements.length === elements.length &&
                            elements.every((element, index) => {
                              const before = item.elements[index];
                              return (
                                before.id === element.id &&
                                before.version === element.version &&
                                before.versionNonce === element.versionNonce
                              );
                            });
                          const filesUnchanged =
                            Object.keys(item.files).length ===
                              Object.keys(files).length &&
                            Object.values(files).every(
                              (file) =>
                                item.files[file.id]?.dataURL === file.dataURL,
                            );
                          if (unchanged && filesUnchanged) return item;
                          return {
                            ...item,
                            elements: unchanged
                              ? item.elements
                              : structuredClone(elements),
                            files: filesUnchanged ? item.files : { ...files },
                            updated: Date.now(),
                          };
                        });
                        const instance = api.current;
                        if (instance && focusElement.current)
                          requestAnimationFrame(() => {
                            if (api.current === instance) focus(instance);
                          });
                      }}
                    />
                  </div>
                ) : markdownPreview ? (
                  <article className="markdown markdown-content scroll-on-move">
                    <Markdown
                      remarkPlugins={[remarkGfm]}
                      components={{ img: ({ alt }) => <span>{alt}</span> }}
                    >
                      {note.markdown}
                    </Markdown>
                  </article>
                ) : (
                  <Textarea
                    className="markdown editor scroll-on-move"
                    aria-label="Markdown source"
                    value={note.markdown}
                    placeholder="Start writing…"
                    onValueChange={(markdown) => {
                      update(note.id, (item) =>
                        item.markdown === markdown
                          ? item
                          : { ...item, markdown, updated: Date.now() },
                      );
                    }}
                  />
                )}
              </>
            ) : (
              <section className="overview scroll-on-move">
                <div className="overview-title">
                  <div>
                    <h1>All notes</h1>
                    <p>
                      {notes.length} {notes.length === 1 ? "note" : "notes"}
                    </p>
                  </div>
                  <div className="actions">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Sync notes with Git"
                      title={`Sync notes with Git (${shortcutLabel(
                        "Shift+G",
                      )})`}
                      disabled={!ready || syncing}
                      onClick={() => void syncNotes()}
                    >
                      <RefreshCw size={14} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Import file"
                      title={`Import file (${shortcutLabel("Shift+O")})`}
                      onClick={() => fileInput.open()}
                    >
                      <Upload size={14} />
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => create("markdown")}
                      disabled={!ready}
                    >
                      <FileText size={15} /> Markdown
                    </Button>
                    <Button onClick={() => create("canvas")} disabled={!ready}>
                      <Plus size={16} /> New canvas
                    </Button>
                  </div>
                </div>
                {indexProgress && (
                  <button
                    type="button"
                    className="index-progress"
                    role="status"
                    onClick={showActivity}
                  >
                    <Sparkles size={13} aria-hidden="true" /> {indexProgress}
                  </button>
                )}
                <InputGroup className="overview-search">
                  <InputGroupAddon>
                    <Search aria-hidden="true" />
                  </InputGroupAddon>
                  <InputGroupInput
                    value={filter}
                    onValueChange={setFilter}
                    aria-label="Filter notes"
                    placeholder="Filter notes"
                  />
                </InputGroup>
                {!overviewResults.length && (
                  <Empty className="border border-dashed">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <LayoutGrid />
                      </EmptyMedia>
                      <EmptyTitle>
                        {!ready
                          ? "Opening notes…"
                          : filter
                          ? "No matching notes"
                          : "Your notes will appear here"}
                      </EmptyTitle>
                      {ready && !filter && (
                        <EmptyDescription>
                          Create a canvas, start a Markdown note, or import a
                          file.
                        </EmptyDescription>
                      )}
                    </EmptyHeader>
                  </Empty>
                )}
                <div className="note-grid">
                  {overviewResults.map(({ note: item, match }) => (
                    <Card
                      className="note-card"
                      key={item.id}
                      onClick={(event) => {
                        if (!isCardBodyClick(event)) return;
                        open(item.id, filter ? match?.id : undefined);
                      }}
                    >
                      {item.kind === "canvas" && (
                        <DrawingPreview
                          key={appearance}
                          elements={item.elements}
                          files={item.files}
                          dark={appearance === "dark"}
                        />
                      )}
                      <CardHeader>
                        <CardTitle className="min-w-0">
                          <Button
                            className="note-card-action"
                            variant="link"
                            aria-label={`Open ${item.title}`}
                            onClick={() =>
                              open(item.id, filter ? match?.id : undefined)
                            }
                          >
                            <span className="truncate">{item.title}</span>
                          </Button>
                        </CardTitle>
                        <CardAction>
                          <Badge variant="secondary">
                            {item.kind === "canvas" ? "Canvas" : "Markdown"}
                          </Badge>
                        </CardAction>
                        <CardDescription
                          className="line-clamp-2 wrap-anywhere"
                          title={noteSummary(item) || undefined}
                        >
                          {noteDescription(item) ||
                            preview(item) ||
                            (item.kind === "canvas" &&
                            item.elements.some((element) => !element.isDeleted)
                              ? "Canvas drawing"
                              : "Empty note")}
                        </CardDescription>
                        <div className="col-span-full flex flex-wrap items-center gap-1.5">
                          {(item.tags ?? [])
                            .filter(
                              (tag) =>
                                !hiddenOverviewTagSet.has(normalizeTag(tag)),
                            )
                            .map((tag) => {
                            const category = categoriesByName.get(
                              normalizeTag(tag),
                            ) ?? {
                              tag,
                              color: defaultTagColor(tag),
                              icon: "Tag" as const,
                            };
                            const { color } = category;
                            const TagIcon = tagIcons[category.icon];
                            const query = `#${tag}`;
                            return (
                              <span key={tag} className="note-card-tag">
                              <TagContextMenu
                                label={
                                  <>
                                    <TagIcon
                                      aria-hidden="true"
                                      data-icon="inline-start"
                                    />
                                    {tag}
                                  </>
                                }
                                trigger={
                                  <BadgeButton
                                    variant="secondary"
                                    className={`${tagColorClass(color)} ${tagForeground(color)} hover:underline`}
                                    type="button"
                                    aria-pressed={filter === query}
                                    onClick={() =>
                                      setFilter(filter === query ? "" : query)
                                    }
                                  />
                                }
                                tag={category}
                                copiedTag={copiedTag}
                                onCopyTag={setCopiedTag}
                                onSetAppearance={setTagAppearance}
                                onEditTag={setEditingTag}
                              >
                                <MenuItem
                                  value="filter-tag"
                                  className="note-tag-menu-item"
                                  onSelect={() =>
                                    setFilter(filter === query ? "" : query)
                                  }
                                >
                                  {filter === query
                                    ? "Clear tag filter"
                                    : "Show notes with this tag"}
                                </MenuItem>
                                <MenuItem
                                  value="remove-tag-from-note"
                                  className="note-tag-menu-item"
                                  disabled={!ready}
                                  onSelect={() => toggleTag(item.id, tag)}
                                >
                                  Remove tag from this note
                                </MenuItem>
                                <MenuSeparator className="note-context-separator" />
                              </TagContextMenu>
                              <button
                                type="button"
                                className="note-card-tag-remove"
                                aria-label={`Remove tag ${tag} from ${item.title}`}
                                title="Remove tag from this note"
                                disabled={!ready}
                                onClick={() => toggleTag(item.id, tag)}
                              >
                                <X aria-hidden="true" />
                              </button>
                              </span>
                            );
                          })}
                          <AddTagInput
                            categories={visibleCategories}
                            noteTags={item.tags ?? []}
                            disabled={!ready}
                            onAdd={(tag) => tagNote(item.id, tag)}
                          />
                          <BadgeButton
                            variant="outline"
                            type="button"
                            aria-label={`Filter by creation date ${noteCreationDate(
                              item,
                            )}`}
                            aria-pressed={
                              filter === `date:${noteCreationDate(item)}`
                            }
                            onClick={() => {
                              const query = `date:${noteCreationDate(item)}`;
                              setFilter(filter === query ? "" : query);
                            }}
                          >
                            <time dateTime={noteCreationDate(item)}>
                              {noteCreationDate(item)}
                            </time>
                          </BadgeButton>
                          <TimeBadge
                            label="Modified"
                            icon={History}
                            value={item.updated}
                          />
                          {lastOpened[item.id] !== undefined && (
                            <TimeBadge
                              label="Opened"
                              icon={Eye}
                              value={lastOpened[item.id]}
                            />
                          )}
                        </div>
                      </CardHeader>
                    </Card>
                  ))}
                </div>
              </section>
            )}
          </main>

          {showClaude && note && (
            <ClaudeDrawer
              key={note.id}
              note={note}
              draft={drafts[note.id] ?? ""}
              onDraft={(text) =>
                setDrafts((old) => ({ ...old, [note.id]: text }))
              }
              onSend={(submission) => void send(submission)}
              onClose={() => {
                setShowClaude(false);
                claudeToggle.current?.focus({ preventScroll: true });
              }}
              onStop={() => {
                setStopping(true);
                window.itonox.stopAgent();
              }}
              running={runningNote === note.id}
              stopping={stopping}
              unavailableReason={
                busy && runningNote !== note.id
                  ? "Claude is working in another note. You can draft a prompt here."
                  : null
              }
              live={liveTurn?.noteId === note.id ? liveTurn : null}
              onNewChat={() => newChat(note.id)}
              onReindex={() => void buildIndex(note.id)}
              indexing={indexing}
            />
          )}
        </ResizableNoteSidebar>

        {message && (
          <Alert className="workspace-notice" role="status">
            <AlertDescription>{message}</AlertDescription>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Dismiss message"
              onClick={() => setMessage("")}
            >
              <X size={14} />
            </Button>
          </Alert>
        )}
        <FileInput
          controller={fileInput}
          aria-label="Import source file"
          accept=".pdf,.md,.excalidraw,.json"
          value={[]}
          onValueChange={([file]) => void importFile(file)}
          onReject={() =>
            setMessage("Choose a PDF, Markdown, or Excalidraw file.")
          }
        />
      </div>

      <CommandPalette
        open={palette}
        onOpenChange={setPalette}
        query={query}
        onQueryChange={setQuery}
        commands={commands}
        notes={notes}
        categories={visibleCategories}
        onOpenNote={open}
        shortcutLabel={shortcutLabel}
      />

      <OneNoteExportDialog
        open={oneNoteOpen}
        onOpenChange={setOneNoteOpen}
        onExport={exportDrawingToOneNote}
      />

      <Dialog
        open={!!gitForm}
        onOpenChange={(visible, details) => {
          if (visible) return;
          if (gitConfiguring) details.cancel();
          else setGitForm(null);
        }}
      >
        {gitForm && (
          <DialogContent showCloseButton={false}>
            <DialogHeader>
              <DialogTitle>Git sync</DialogTitle>
              <DialogDescription>
                Use a dedicated Git branch. Sync sends your note files,
                including embedded files and saved Claude conversations, to this
                remote.
              </DialogDescription>
            </DialogHeader>
            <form
              className="dialog-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (gitConfiguring) return;
                setGitConfiguring(true);
                setGitError("");
                void window.itonox
                  .configureGit(gitForm)
                  .then(() => {
                    setGitForm(null);
                    setMessage(
                      gitForm.remote.trim()
                        ? "Git settings saved. Use Sync notes with Git to sync."
                        : "Git sync is disabled.",
                    );
                  })
                  .catch((error) => {
                    setGitError(
                      String(error).replace(
                        /^Error invoking remote method '[^']+': Error: /,
                        "",
                      ),
                    );
                  })
                  .finally(() => setGitConfiguring(false));
              }}
            >
              <Field className="dialog-field">
                <FieldLabel>Remote repository</FieldLabel>
                <Input
                  value={gitForm.remote}
                  placeholder="git@host:account/notes.git"
                  onValueChange={(remote) => setGitForm({ ...gitForm, remote })}
                />
              </Field>
              <Field className="dialog-field">
                <FieldLabel>Branch</FieldLabel>
                <Input
                  value={gitForm.branch}
                  required
                  onValueChange={(branch) => setGitForm({ ...gitForm, branch })}
                />
              </Field>
              {gitError && (
                <Alert variant="destructive">
                  <AlertDescription>{gitError}</AlertDescription>
                </Alert>
              )}
              <DialogFooter>
                <DialogClose
                  className={buttonVariants({ variant: "outline" })}
                  disabled={gitConfiguring}
                >
                  Cancel
                </DialogClose>
                <Button type="submit" disabled={gitConfiguring}>
                  Save settings
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>

      <Dialog
        open={!!form}
        onOpenChange={(visible) => {
          if (!visible) {
            form?.cancel?.();
            setForm(null);
          }
        }}
      >
        {form && (
          <DialogContent showCloseButton={false}>
            <DialogHeader>
              <DialogTitle>{form.title}</DialogTitle>
              {form.detail && (
                <DialogDescription>{form.detail}</DialogDescription>
              )}
            </DialogHeader>
            <form
              className="dialog-form"
              onSubmit={(event) => {
                event.preventDefault();
                try {
                  form.confirm(formValue, formColumns, formCrop);
                  setForm(null);
                } catch (error) {
                  setFormError((error as Error).message);
                }
              }}
            >
              {form.label && (
                <Field className="dialog-field">
                  <FieldLabel>{form.label}</FieldLabel>
                  <Input
                    autoFocus
                    value={formValue}
                    onValueChange={setFormValue}
                  />
                </Field>
              )}
              {form.columns && (
                <Field className="dialog-field">
                  <FieldLabel>Columns</FieldLabel>
                  <Input
                    type="number"
                    min={1}
                    max={10}
                    value={String(formColumns)}
                    required
                    onValueChange={(value) => setFormColumns(Number(value))}
                  />
                </Field>
              )}
              {form.columns && (
                <Field className="dialog-field">
                  <FieldLabel>Crop to PDF coordinates (optional)</FieldLabel>
                  <Input
                    placeholder="left, bottom, right, top"
                    value={formCrop}
                    onValueChange={setFormCrop}
                  />
                </Field>
              )}
              {formError && (
                <Alert variant="destructive">
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              )}
              <DialogFooter>
                <DialogClose className={buttonVariants({ variant: "outline" })}>
                  Cancel
                </DialogClose>
                <Button type="submit">{form.title.split(" ")[0]}</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>

      <Dialog
        open={!!deleteOneNoteTarget}
        onOpenChange={(visible) => {
          if (!visible && !deleteOneNoteBusy) {
            setDeleteOneNoteTarget(null);
          }
        }}
      >
        {deleteOneNoteTarget?.oneNote && (
          <DialogContent showCloseButton={false}>
            <DialogHeader>
              <DialogTitle>Permanently delete OneNote page?</DialogTitle>
              <DialogDescription>
                “{deleteOneNoteTarget.title}” in{" "}
                {deleteOneNoteTarget.oneNote.notebookName} /{" "}
                {deleteOneNoteTarget.oneNote.sectionName}
              </DialogDescription>
            </DialogHeader>
            <div className="dialog-form">
              <Alert variant="destructive">
                <AlertDescription>
                  <strong>You should not delete this unless you are sure.</strong>{" "}
                  Deleting a page from OneNote directly rewrites the{" "}
                  <code>.one</code> section file on SharePoint, skips OneNote’s
                  recycle bin, and is <strong>permanent and irreversible</strong>.
                </AlertDescription>
              </Alert>
              <label className="flex items-start gap-2 text-sm cursor-pointer select-none">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={deleteOneNoteAck}
                  disabled={deleteOneNoteBusy}
                  onChange={(event) => setDeleteOneNoteAck(event.target.checked)}
                />
                <span>
                  I understand that deleting this page from OneNote is
                  irreversible and cannot be undone.
                </span>
              </label>
              {deleteOneNoteError && (
                <Alert variant="destructive">
                  <AlertDescription>{deleteOneNoteError}</AlertDescription>
                </Alert>
              )}
              <DialogFooter>
                <DialogClose
                  className={buttonVariants({ variant: "outline" })}
                  disabled={deleteOneNoteBusy}
                >
                  Cancel
                </DialogClose>
                <Button
                  type="button"
                  variant="outline"
                  disabled={deleteOneNoteBusy}
                  onClick={() => void confirmDeleteOneNote(false)}
                >
                  Local copy only
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={!deleteOneNoteAck || deleteOneNoteBusy}
                  onClick={() => void confirmDeleteOneNote(true)}
                >
                  {deleteOneNoteBusy ? "Deleting…" : "Delete from OneNote"}
                </Button>
              </DialogFooter>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
