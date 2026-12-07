import { useState } from "react";
import { flushSync } from "react-dom";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import { expect, test, vi } from "vitest";
import { CodexDrawer } from "./CodexDrawer";
import type { Note } from "./notes";

const note: Note = {
  id: "planning",
  title: "Project planning",
  kind: "markdown",
  updated: 0,
  markdown: "",
  elements: [],
  files: {},
};

function drawerProps() {
  return {
    note,
    draft: "",
    onDraft: vi.fn(),
    onSend: vi.fn(),
    onStop: vi.fn(),
    onClose: vi.fn(),
    running: false,
    stopping: false,
    unavailableReason: null,
    activity: null,
  };
}

test("suggestions are discoverable and load an editable prompt for the active note", async () => {
  Element.prototype.checkVisibility ??= () => true;
  const agent = createAgent();
  const props = drawerProps();

  function Drawer() {
    const [draft, setDraft] = useState("");
    return (
      <CodexDrawer
        {...props}
        draft={draft}
        onDraft={(value) => flushSync(() => setDraft(value))}
      />
    );
  }

  render(<Drawer />);
  const sidebar = screen.getByRole("complementary", { name: "Codex sidebar" });
  expect(within(sidebar).getByText(note.title)).toBeInTheDocument();
  expect(agent.snapshot().map(({ label }) => label)).toContain(
    "Summarize this note",
  );

  fireEvent.click(
    within(sidebar).getByRole("button", { name: "Summarize this note" }),
  );
  const composer = within(sidebar).getByRole("textbox", {
    name: "Prompt Codex",
  });
  expect(composer).toHaveFocus();
  expect(composer).toHaveValue(
    "Read the current note and summarize its main points.",
  );
  // jsdom 22 reports a missing textarea maxlength as 0.
  Object.defineProperty(composer, "maxLength", { value: -1 });
  await act(async () => {
    const result = await agent.act({
      steps: [
        {
          ref: "Prompt Codex",
          action: "setValue",
          args: ["Focus on the open decisions."],
        },
      ],
    });
    expect(result.ok, result.error?.message).toBe(true);
  });
  fireEvent.click(
    within(sidebar).getByRole("button", { name: "Summarize this note" }),
  );
  expect(composer).toHaveValue(
    "Focus on the open decisions.\n\nRead the current note and summarize its main points.",
  );
  expect(props.onSend).not.toHaveBeenCalled();
});

test("run status and stop remain outside the scrollable transcript", () => {
  const props = drawerProps();
  render(
    <CodexDrawer
      {...props}
      note={{
        ...note,
        conversation: { messages: [{ role: "You", text: "Summarize this" }] },
      }}
      running
      activity="Reading the active note"
    />,
  );
  const transcript = screen.getByLabelText("Conversation");
  expect(within(transcript).getByText("Summarize this")).toBeInTheDocument();
  expect(within(transcript).queryByText("Working…")).toBeNull();
  expect(screen.getByText("Working…")).toBeInTheDocument();
  expect(screen.getByText("Reading the active note")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Stop request" }));
  expect(props.onStop).toHaveBeenCalledOnce();
});
