import * as m from "@shared/i18n/messages.generated";
import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { transcribeFailedWords } from "../../src/renderer/src/app/composer";
import { useShellStore } from "../../src/renderer/src/app/store";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { messageBox, messageBoxLocator } from "./prompt";
import { recordIntoMain, shellHeight, stopRecording, transcribingRow } from "./transcribingRow";
import { openSize, openWindow } from "./window";

/**
 * Issue #2163: with words already in the main message its placeholder is
 * hidden, so nothing said a dictation was still being transcribed. The box's
 * own foot row says so, at the height the box had while recording, until the
 * words land or the pass fails; an empty box says it in its placeholder alone.
 */

const DRAFT = "Please look at the failing build and";

test("the main message says it is transcribing in its own foot row when it holds words", async () => {
  const bridge = fakeBridge(subscribed(freshHome()));
  await openSize();
  await openWindow(bridge);
  await expect.poll(() => messageBox()?.disabled).toBe(false);

  stopRecording();
  await expect.poll(() => messageBox()?.placeholder).toBe(m.shellPromptTranscribing());
  expect(transcribingRow()).toBeNull();
  useShellStore.setState({ transcribing: false });

  for (const draft of [DRAFT, `${DRAFT}\nthen\ntell me`]) {
    await userEvent.fill(messageBoxLocator(), draft);
    expect(transcribingRow()).toBeNull();
    recordIntoMain();
    await expect.poll(() => messageBox()?.readOnly).toBe(true);
    const recordingHeight = shellHeight();

    stopRecording();
    await expect.poll(transcribingRow).toBe(m.shellPromptTranscribing());
    expect(shellHeight()).toBe(recordingHeight);
    expect(messageBox()?.value).toBe(draft);

    useShellStore.setState({ inputText: `${draft} fix it`, transcribing: false });
    await expect.poll(transcribingRow).toBeNull();
  }

  recordIntoMain();
  stopRecording();
  await expect.poll(transcribingRow).toBe(m.shellPromptTranscribing());
  useShellStore.setState({
    transcribing: false,
    voiceNotice: { kind: "error", message: transcribeFailedWords(new Error("no answer")) },
  });
  await expect.poll(transcribingRow).toBeNull();
  await expect
    .poll(() => document.querySelector("[data-prompt-notices]")?.textContent ?? "")
    .toContain(m.shellTranscribeFailed());
  expect(messageBox()?.value).toBe(`${DRAFT}\nthen\ntell me fix it`);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
