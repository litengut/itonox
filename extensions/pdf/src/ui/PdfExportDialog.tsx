/** @jsxImportSource @solidjs/web */
import { getCommonBounds } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import {
  ALIGNMENT_OPTIONS,
  calculateTiles,
  DEFAULT_PDF_EXPORT_SETTINGS,
  FIT_TO_PAGE_OPTIONS,
  isOrientationAndTilingVisible,
  isScaleActive,
  PAGE_SIZE_OPTIONS,
  resolvePdfLayout,
  type PageOrientation,
  type PageSize,
  type PDFExportSettings,
  type PDFPageAlignment,
  type PDFPageMarginString,
  type PDFPaperColorMode,
  savedPdfSettingsSchema,
} from "../export";
import { activeNoteOf } from "@itonox/core/extensions";
import { isKind } from "@itonox/core/notes";
import type { PdfServices, PdfState } from "../state";
import { Checkbox, CheckboxIndicator } from "@ui-sdk/solid/checkbox";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { Check } from "lucide";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  Show,
} from "solid-js";
import { readPreference, writePreference } from "@itonox/core/preferences";
import { Button, buttonClass } from "@itonox/ui/Button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@itonox/ui/Dialog";
import { Icon } from "@itonox/ui/Icon";
import {
  alert,
  checkbox,
  checkboxIndicator,
  checkRow,
  dialogForm,
  field as fieldClass,
  fieldInput,
  fieldLabel,
  segmented,
  segmentedIndicator,
  segmentedItem,
} from "@itonox/ui/styles";
import { readableError } from "@itonox/ui/errors";

const PDF_PREF_KEY = "pdfExportSettings";

const selectClass = `${fieldInput} pr-7 cursor-default`;

function loadSavedPdfSettings(): PDFExportSettings {
  const saved = savedPdfSettingsSchema.safeParse(readPreference(PDF_PREF_KEY));
  return {
    ...DEFAULT_PDF_EXPORT_SETTINGS,
    ...(saved.success ? saved.data : {}),
  };
}

/**
 * Obsidian Excalidraw-style PDF exporter dialog for the active canvas.
 */
export function PdfExportDialog(props: { services: PdfServices; state: PdfState }) {
  const services = props.services;
  const state = props.state;

  const initial = loadSavedPdfSettings();
  const [padding, setPadding] = createSignal(initial.padding);
  const [scale, setScale] = createSignal(initial.scale);
  const [theme, setTheme] = createSignal<"light" | "dark">("light");
  const [transparent, setTransparent] = createSignal(initial.transparent);
  const [selectedOnly, setSelectedOnly] = createSignal(false);
  const [hasSelection, setHasSelection] = createSignal(false);

  const [pageSize, setPageSize] = createSignal<PageSize>(initial.pageSize);
  const [pageOrientation, setPageOrientation] = createSignal<PageOrientation>(
    initial.pageOrientation,
  );
  const [fitToPage, setFitToPage] = createSignal<number>(initial.fitToPage);
  const [margin, setMargin] = createSignal<PDFPageMarginString>(initial.margin);
  const [paperColor, setPaperColor] = createSignal<PDFPaperColorMode>(
    initial.paperColor,
  );
  const [customPaperColor, setCustomPaperColor] = createSignal(
    initial.customPaperColor,
  );
  const [alignment, setAlignment] = createSignal<PDFPageAlignment>(
    initial.alignment,
  );
  const [openAfterExport, setOpenAfterExport] = createSignal(
    initial.openAfterExport,
  );

  const [exporting, setExporting] = createSignal(false);
  const [error, setError] = createSignal("");
  const [savedNotice, setSavedNotice] = createSignal(false);
  // The canvas's elements as of opening, for the size and page-count preview.
  const [scene, setScene] = createSignal<readonly ExcalidrawElement[]>([]);

  // Sync theme, selection availability, and saved defaults each time dialog opens.
  createEffect(
    () => state.exportOpen(),
    (open) => {
      if (!open) return;
      const saved = loadSavedPdfSettings();
      setPadding(saved.padding);
      setScale(saved.scale);
      setTransparent(saved.transparent);
      setPageSize(saved.pageSize);
      setPageOrientation(saved.pageOrientation);
      setFitToPage(saved.fitToPage);
      setMargin(saved.margin);
      setPaperColor(saved.paperColor);
      setCustomPaperColor(saved.customPaperColor);
      setAlignment(saved.alignment);
      setOpenAfterExport(saved.openAfterExport);

      const view = services.canvas.view();
      setTheme(view.theme);
      setScene(state.exportElements(false).elements);

      const selectedIds = view.selectedIds;
      const selectedCount = Object.values(selectedIds).filter(Boolean).length;
      setHasSelection(selectedCount > 0);
      setSelectedOnly(false);
      setError("");
      setSavedNotice(false);
    },
  );

  const currentSettings = (): PDFExportSettings => ({
    pageSize: pageSize(),
    pageOrientation: pageOrientation(),
    fitToPage: fitToPage(),
    paperColor: paperColor(),
    customPaperColor: customPaperColor(),
    alignment: alignment(),
    margin: margin(),
    padding: padding(),
    scale: scale(),
    transparent: transparent(),
    openAfterExport: openAfterExport(),
  });

  /** Live bounding box of elements to export (for size & page-count preview). */
  const contentBounds = createMemo(() => {
    if (!state.exportOpen()) return { width: 0, height: 0 };
    const note = activeNoteOf(services);
    if (!note || !isKind(note, "canvas")) return { width: 0, height: 0 };
    const selectedIds = services.canvas.view().selectedIds;
    const elements =
      hasSelection() && selectedOnly()
        ? scene().filter((element) => selectedIds[element.id])
        : scene();
    if (!elements.length) return { width: 0, height: 0 };
    const [minX, minY, maxX, maxY] = getCommonBounds(elements);
    return {
      width: Math.max(0, maxX - minX),
      height: Math.max(0, maxY - minY),
    };
  });

  const exportSummary = createMemo(() => {
    const bounds = contentBounds();
    if (bounds.width <= 0 || bounds.height <= 0) {
      return { imageWidth: 0, imageHeight: 0, pages: 0 };
    }
    const pad = padding();
    const svgWidth = bounds.width + pad * 2;
    const svgHeight = bounds.height + pad * 2;
    const layout = resolvePdfLayout(svgWidth, svgHeight, {
      pageSize: pageSize(),
      pageOrientation: pageOrientation(),
      fitToPage: fitToPage(),
      margin: margin(),
      scale: scale(),
    });
    const { pages, zoom } = calculateTiles(
      [0, 0],
      svgWidth,
      svgHeight,
      layout.pageDimensions,
      layout.margin,
      layout.scale,
      alignment(),
    );
    return {
      imageWidth: Math.round(svgWidth * zoom),
      imageHeight: Math.round(svgHeight * zoom),
      pages,
    };
  });

  const showOrientationAndTiling = () =>
    isOrientationAndTilingVisible(pageSize());
  const scaleEnabled = () => isScaleActive(pageSize(), fitToPage());

  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(noticeTimer));

  function saveDefaults() {
    writePreference(PDF_PREF_KEY, currentSettings());
    setSavedNotice(true);
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => setSavedNotice(false), 1800);
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (exporting()) return;
    setExporting(true);
    setError("");
    const settings = currentSettings();
    writePreference(PDF_PREF_KEY, settings);
    try {
      const result = await state.exportCanvas({
        ...settings,
        theme: theme(),
        selectedOnly: hasSelection() && selectedOnly(),
      });
      if (!result.canceled) {
        state.setExportOpen(false);
        services.ui.message(`Exported PDF to ${result.filePath}`);
      }
    } catch (caught) {
      setError(readableError(caught));
    } finally {
      setExporting(false);
    }
  }

  return (
    <Dialog
      open={state.exportOpen()}
      dismissible={!exporting()}
      onOpenChange={(open) => {
        if (!open && exporting()) return;
        state.setExportOpen(open);
      }}
    >
      <DialogContent class="w-[min(500px,calc(100vw-32px))]">
        <DialogHeader>
          <DialogTitle>Export canvas as PDF</DialogTitle>
          <DialogDescription>
            <Show
              when={exportSummary().pages > 0}
              fallback="Configure page layout, scaling, margins, and paper appearance."
            >
              {`${exportSummary().imageWidth} × ${exportSummary().imageHeight} px · ${exportSummary().pages} ${exportSummary().pages === 1 ? "page" : "pages"}`}
            </Show>
          </DialogDescription>
        </DialogHeader>

        <form class={dialogForm} onSubmit={submit}>
          {/* Scene / image settings */}
          <div class="grid grid-cols-2 gap-3">
            <Field class={fieldClass}>
              <div class="flex items-center justify-between">
                <FieldLabel class={fieldLabel}>Padding</FieldLabel>
                <span class="text-xs tabular-nums text-surface-muted">
                  {padding()} px
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={padding()}
                disabled={exporting()}
                class="h-6 w-full accent-accent"
                onInput={(e) => setPadding(Number(e.currentTarget.value))}
              />
            </Field>

            <Field class={fieldClass}>
              <div class="flex items-center justify-between">
                <FieldLabel class={fieldLabel}>Scale</FieldLabel>
                <span class="text-xs tabular-nums text-surface-muted">
                  {scaleEnabled() ? `${scale().toFixed(1)}×` : "Auto"}
                </span>
              </div>
              <input
                type="range"
                min={0.2}
                max={7}
                step={0.1}
                value={scale()}
                disabled={exporting() || !scaleEnabled()}
                class="h-6 w-full accent-accent disabled:opacity-40"
                onInput={(e) => setScale(Number(e.currentTarget.value))}
              />
            </Field>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <Field class={fieldClass}>
              <FieldLabel class={fieldLabel}>Theme</FieldLabel>
              <SegmentedControl
                class={segmented}
                value={theme()}
                disabled={exporting()}
                onValueChange={(value) => {
                  if (value === "light" || value === "dark") setTheme(value);
                }}
              >
                <SegmentedControlIndicator class={segmentedIndicator} />
                <SegmentedControlItem
                  class={`${segmentedItem} flex-1 justify-center`}
                  value="light"
                >
                  Light
                </SegmentedControlItem>
                <SegmentedControlItem
                  class={`${segmentedItem} flex-1 justify-center`}
                  value="dark"
                >
                  Dark
                </SegmentedControlItem>
              </SegmentedControl>
            </Field>

            <Field class={fieldClass}>
              <FieldLabel class={fieldLabel}>Background</FieldLabel>
              <SegmentedControl
                class={segmented}
                value={transparent() ? "transparent" : "with-color"}
                disabled={exporting()}
                onValueChange={(value) =>
                  setTransparent(value === "transparent")
                }
              >
                <SegmentedControlIndicator class={segmentedIndicator} />
                <SegmentedControlItem
                  class={`${segmentedItem} flex-1 justify-center`}
                  value="with-color"
                >
                  Scene
                </SegmentedControlItem>
                <SegmentedControlItem
                  class={`${segmentedItem} flex-1 justify-center`}
                  value="transparent"
                >
                  Transparent
                </SegmentedControlItem>
              </SegmentedControl>
            </Field>
          </div>

          <Show when={hasSelection()}>
            <Field class={fieldClass}>
              <FieldLabel class={fieldLabel}>Elements</FieldLabel>
              <SegmentedControl
                class={segmented}
                value={selectedOnly() ? "selected" : "all"}
                disabled={exporting()}
                onValueChange={(value) => setSelectedOnly(value === "selected")}
              >
                <SegmentedControlIndicator class={segmentedIndicator} />
                <SegmentedControlItem
                  class={`${segmentedItem} flex-1 justify-center`}
                  value="all"
                >
                  All elements
                </SegmentedControlItem>
                <SegmentedControlItem
                  class={`${segmentedItem} flex-1 justify-center`}
                  value="selected"
                >
                  Selected only
                </SegmentedControlItem>
              </SegmentedControl>
            </Field>
          </Show>

          <hr class="my-0.5 border-0 border-t border-separator" />

          {/* PDF layout settings (matching Obsidian Excalidraw PDFExportSettingsComponent) */}
          <div class="grid grid-cols-2 gap-3">
            <Field class={fieldClass}>
              <FieldLabel class={fieldLabel}>Page size</FieldLabel>
              <select
                class={selectClass}
                value={pageSize()}
                disabled={exporting()}
                onChange={(e) => setPageSize(e.currentTarget.value as PageSize)}
              >
                <For each={PAGE_SIZE_OPTIONS}>
                  {(size) => <option value={size}>{size}</option>}
                </For>
              </select>
            </Field>

            <Field class={fieldClass}>
              <FieldLabel class={fieldLabel}>Alignment</FieldLabel>
              <select
                class={selectClass}
                value={alignment()}
                disabled={exporting()}
                onChange={(e) =>
                  setAlignment(e.currentTarget.value as PDFPageAlignment)
                }
              >
                <For each={ALIGNMENT_OPTIONS}>
                  {(option) => (
                    <option value={option.value}>{option.label}</option>
                  )}
                </For>
              </select>
            </Field>
          </div>

          <Show when={showOrientationAndTiling()}>
            <div class="grid grid-cols-2 gap-3">
              <Field class={fieldClass}>
                <FieldLabel class={fieldLabel}>Orientation</FieldLabel>
                <SegmentedControl
                  class={segmented}
                  value={pageOrientation()}
                  disabled={exporting()}
                  onValueChange={(value) => {
                    if (value === "portrait" || value === "landscape")
                      setPageOrientation(value);
                  }}
                >
                  <SegmentedControlIndicator class={segmentedIndicator} />
                  <SegmentedControlItem
                    class={`${segmentedItem} flex-1 justify-center`}
                    value="portrait"
                  >
                    Portrait
                  </SegmentedControlItem>
                  <SegmentedControlItem
                    class={`${segmentedItem} flex-1 justify-center`}
                    value="landscape"
                  >
                    Landscape
                  </SegmentedControlItem>
                </SegmentedControl>
              </Field>

              <Field class={fieldClass}>
                <FieldLabel class={fieldLabel}>Fit to page</FieldLabel>
                <select
                  class={selectClass}
                  value={String(fitToPage())}
                  disabled={exporting()}
                  onChange={(e) => setFitToPage(Number(e.currentTarget.value))}
                >
                  <For each={FIT_TO_PAGE_OPTIONS}>
                    {(option) => (
                      <option value={String(option.value)}>
                        {option.label}
                      </option>
                    )}
                  </For>
                </select>
              </Field>
            </div>
          </Show>

          <div class="grid grid-cols-2 gap-3">
            <Field class={fieldClass}>
              <FieldLabel class={fieldLabel}>Margin</FieldLabel>
              <SegmentedControl
                class={segmented}
                value={margin()}
                disabled={exporting()}
                onValueChange={(value) => {
                  if (value === "none" || value === "tiny" || value === "normal")
                    setMargin(value);
                }}
              >
                <SegmentedControlIndicator class={segmentedIndicator} />
                <SegmentedControlItem
                  class={`${segmentedItem} flex-1 justify-center`}
                  value="none"
                >
                  None
                </SegmentedControlItem>
                <SegmentedControlItem
                  class={`${segmentedItem} flex-1 justify-center`}
                  value="tiny"
                >
                  Tiny
                </SegmentedControlItem>
                <SegmentedControlItem
                  class={`${segmentedItem} flex-1 justify-center`}
                  value="normal"
                >
                  Normal
                </SegmentedControlItem>
              </SegmentedControl>
            </Field>

            <Field class={fieldClass}>
              <FieldLabel class={fieldLabel}>Paper color</FieldLabel>
              <div class="flex items-center gap-1.5">
                <SegmentedControl
                  class={`${segmented} flex-1`}
                  value={paperColor()}
                  disabled={exporting()}
                  onValueChange={(value) => {
                    if (
                      value === "white" ||
                      value === "scene" ||
                      value === "custom"
                    )
                      setPaperColor(value);
                  }}
                >
                  <SegmentedControlIndicator class={segmentedIndicator} />
                  <SegmentedControlItem
                    class={`${segmentedItem} flex-1 justify-center px-2`}
                    value="white"
                  >
                    {theme() === "dark" ? "Black" : "White"}
                  </SegmentedControlItem>
                  <SegmentedControlItem
                    class={`${segmentedItem} flex-1 justify-center px-2`}
                    value="scene"
                  >
                    Scene
                  </SegmentedControlItem>
                  <SegmentedControlItem
                    class={`${segmentedItem} flex-1 justify-center px-2`}
                    value="custom"
                  >
                    Custom
                  </SegmentedControlItem>
                </SegmentedControl>
                <Show when={paperColor() === "custom"}>
                  <input
                    type="color"
                    aria-label="Custom paper color"
                    value={customPaperColor()}
                    disabled={exporting()}
                    class="h-8 w-8 flex-none cursor-pointer rounded-sm border border-border bg-transparent p-0.5"
                    onInput={(e) => setCustomPaperColor(e.currentTarget.value)}
                  />
                </Show>
              </div>
            </Field>
          </div>

          <label class={`${checkRow} text-xs text-surface-muted`}>
            <Checkbox
              class={checkbox}
              checked={openAfterExport()}
              disabled={exporting()}
              onCheckedChange={(checked) =>
                setOpenAfterExport(checked === true)
              }
            >
              <CheckboxIndicator class={checkboxIndicator}>
                <Icon icon={Check} size={11} strokeWidth={3.5} />
              </CheckboxIndicator>
            </Checkbox>
            <span>Open PDF after export</span>
          </label>

          <Show when={error()}>
            <div class={alert("danger")} role="alert">
              {error()}
            </div>
          </Show>

          <DialogFooter class="items-center">
            <Button
              type="button"
              variant="ghost"
              class="mr-auto"
              disabled={exporting()}
              onClick={saveDefaults}
            >
              {savedNotice() ? "Defaults saved" : "Save defaults"}
            </Button>
            <DialogClose class={buttonClass("secondary")} disabled={exporting()}>
              Cancel
            </DialogClose>
            <Button type="submit" variant="primary" disabled={exporting()}>
              {exporting() ? "Exporting…" : "Export PDF"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
