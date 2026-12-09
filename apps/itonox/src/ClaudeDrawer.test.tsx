import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { ClaudeDrawer } from "./ClaudeDrawer";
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
  };
}

test("suggestions send a prompt for the active note", () => {
  const props = drawerProps();
  render(<ClaudeDrawer {...props} />);
  const sidebar = screen.getByRole("complementary", { name: "Claude sidebar" });
  expect(within(sidebar).getAllByText(note.title).length).toBeGreaterThan(0);
  fireEvent.click(
    within(sidebar).getByRole("button", { name: "Summarize this note" }),
  );
  expect(props.onSend).toHaveBeenCalledWith({
    text: "Read the current note and summarize its main points.",
    attachments: [],
    effort: "",
  });
});

test("live steps and streamed text render while Claude works", () => {
  const props = drawerProps();
  render(
    <ClaudeDrawer
      {...props}
      note={{
        ...note,
        conversation: { messages: [{ role: "You", text: "Summarize this" }] },
      }}
      running
      live={{
        steps: [
          {
            id: "a",
            kind: "tool",
            label: "Searched notes",
            detail: "“roadmap”",
            status: "done",
          },
          { id: "b", kind: "tool", label: "Read note", status: "running" },
        ],
        text: "Partial answer",
      }}
    />,
  );
  const transcript = screen.getByLabelText("Conversation");
  expect(within(transcript).getByText("Summarize this")).toBeInTheDocument();
  fireEvent.click(within(transcript).getByText(/Read note…/));
  expect(within(transcript).getByText("Searched notes")).toBeInTheDocument();
  expect(within(transcript).getByText("Partial answer")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Stop request" }));
  expect(props.onStop).toHaveBeenCalledOnce();
});

test("new chat clears the conversation and errors offer retry", () => {
  const props = { ...drawerProps(), onNewChat: vi.fn() };
  render(
    <ClaudeDrawer
      {...props}
      note={{
        ...note,
        conversation: {
          messages: [
            { role: "You", text: "Draw a flowchart" },
            { role: "Status", text: "Claude timed out." },
          ],
        },
      }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(props.onSend).toHaveBeenCalledWith(
    expect.objectContaining({ text: "Draw a flowchart" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "New chat" }));
  expect(props.onNewChat).toHaveBeenCalledOnce();
});
