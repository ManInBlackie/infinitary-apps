import * as m from "@shared/i18n/messages.generated";
import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { transcribeFailedWords } from "../../src/renderer/src/app/composer";
import { useShellStore } from "../../src/renderer/src/app/store";
import { MAIN_FILES_KEY, useIntakeStore } from "../../src/renderer/src/attachments/intake";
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
 * SCR-496 asks for the failure line in both cases.
 */

const failed = () =>
  useShellStore.setState({
    transcribing: false,
    voiceNotice: { kind: "error", message: transcribeFailedWords(new Error("no answer")) },
  });
const notices = () => document.querySelector("[data-prompt-notices]")?.textContent ?? "";

const DRAFT = "Please look at the failing build and";

test("the main message says it is transcribing in its own foot row when it holds words", async () => {
  const bridge = fakeBridge(subscribed(freshHome()));
  await openSize();
  await openWindow(bridge);
  await expect.poll(() => messageBox()?.disabled).toBe(false);

  stopRecording();
  await expect.poll(() => messageBox()?.placeholder).toBe(m.shellPromptTranscribing());
  expect(transcribingRow()).toBeNull();
  failed();
  await expect.poll(notices).toContain(m.shellTranscribeFailed());
  expect(messageBox()?.placeholder).not.toBe(m.shellPromptTranscribing());
  expect(messageBox()?.value).toBe("");
  expect(transcribingRow()).toBeNull();
  useShellStore.setState({ voiceNotice: null });
  await expect.poll(notices).not.toContain(m.shellTranscribeFailed());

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

  // A file still being prepared takes Submit away, which would otherwise size the row.
  useIntakeStore.setState({
    pending: { [MAIN_FILES_KEY]: [{ id: "report", name: "report.pdf" }] },
  });
  recordIntoMain();
  await expect.poll(() => messageBox()?.readOnly).toBe(true);
  const recordingHeight = shellHeight();
  stopRecording();
  await expect.poll(transcribingRow).toBe(m.shellPromptTranscribing());
  expect(
    document.querySelector(`[data-voice-input-foot] button[aria-label="${m.uiVoiceSubmit()}"]`),
  ).toBeNull();
  expect(shellHeight()).toBe(recordingHeight);
  failed();
  await expect.poll(transcribingRow).toBeNull();
  await expect.poll(notices).toContain(m.shellTranscribeFailed());
  expect(messageBox()?.value).toBe(`${DRAFT}\nthen\ntell me fix it`);
  useIntakeStore.setState({ pending: {} });
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
