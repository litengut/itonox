import { useState } from "react";
import { flushSync } from "react-dom";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import { expect, test, vi } from "vitest";
import { PromptInput } from "./prompt-input";

test("the prompt exposes its controls and submits agent-edited text with Enter", async () => {
  Element.prototype.checkVisibility ??= () => true;
  const agent = createAgent();
  const onSend = vi.fn();

  function Composer() {
    const [draft, setDraft] = useState("");
    return (
      <PromptInput
        inputRef={null}
        draft={draft}
        onDraft={(value) => flushSync(() => setDraft(value))}
        onSend={onSend}
        onStop={vi.fn()}
        running={false}
        stopping={false}
        blocked={false}
      />
    );
  }

  render(<Composer />);
  const prompt = screen.getByRole("textbox", { name: "Prompt Claude" });
  // jsdom 22 reports a missing textarea maxlength as 0.
  Object.defineProperty(prompt, "maxLength", { value: -1 });
  const entries = agent.snapshot().filter((entry) => !entry.offPage);
  for (const entry of entries) {
    expect(entry.label, entry.ref).toBeTruthy();
  }
  expect(entries.map((entry) => entry.label)).toEqual(
    expect.arrayContaining([
      "Prompt Claude",
      "Prompt attachments",
      "Send to Claude",
    ]),
  );
  expect(
    screen.getByRole("button", { name: "Model and reasoning" }),
  ).toHaveTextContent("Opus 5.5Medium");
  expect(
    screen.getByRole("button", { name: "Attach files" }),
  ).toBeEnabled();
  expect(screen.getByRole("button", { name: "Send to Claude" })).toBeDisabled();

  await act(async () => {
    const result = await agent.act({
      steps: [
        {
          ref: "Prompt Claude",
          action: "setValue",
          args: ["Summarize this note"],
        },
      ],
    });
    expect(result.ok, result.error?.message).toBe(true);
  });

  fireEvent.keyDown(prompt, {
    key: "Enter",
    shiftKey: true,
  });
  expect(onSend).not.toHaveBeenCalled();
  fireEvent.keyDown(prompt, {
    key: "Enter",
  });
  expect(onSend).toHaveBeenCalledWith({
    text: "Summarize this note",
    effort: "",
    model: "claude-opus-5-5",
    attachments: [],
  });
});
