import { useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import { expect, test, vi } from "vitest";
import { OneNoteExportDialog } from "./OneNoteExportDialog";

test("exports to the entered section and offers the verified OneNote link", async () => {
  CSS.supports ??= () => false;
  Element.prototype.getAnimations ??= () => [];
  const agent = createAgent();
  const href = "https://example.sharepoint.com/sites/Team/_layouts/15/Doc.aspx";
  const onExport = vi.fn().mockResolvedValue({ name: "drawing.one", href });

  function ExportDialog() {
    const [open, setOpen] = useState(true);
    return (
      <OneNoteExportDialog
        open={open}
        onOpenChange={setOpen}
        onExport={onExport}
      />
    );
  }

  render(<ExportDialog />);
  expect(
    screen.getByRole("dialog", { name: "Export canvas to OneNote" }),
  ).toBeVisible();
  expect(agent.snapshot().map(({ label }) => label)).toContain(
    "SharePoint section path",
  );
  expect(
    screen.getByRole("textbox", { name: "SharePoint section path" }),
  ).toBeRequired();
  const section = "/sites/Team/SiteAssets/Notebook/Section.one";
  await act(async () => {
    const result = await agent.act({
      steps: [
        { ref: "SharePoint section path", action: "setValue", args: [section] },
      ],
    });
    expect(result.ok, result.error?.message).toBe(true);
  });
  fireEvent.click(screen.getByRole("button", { name: "Upload copy" }));
  expect(
    await screen.findByRole("link", { name: "Open in OneNote" }),
  ).toHaveAttribute("href", href);
  expect(onExport).toHaveBeenCalledExactlyOnceWith(section);
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});
