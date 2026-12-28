import { expect, type Locator, test } from "@playwright/test";
import { threadJumpWords } from "../../src/renderer/src/cards/threadWords";
import { POINT_AT } from "../../src/shared/cardNotes";
import { scratchDir } from "../helpers/scratchDirs";
import { waitForFirstmateIdle } from "./crew";
import {
  THREAD_ACK_REPLY,
  THREAD_ACK_TEXT,
  THREAD_CARD_TITLE,
  THREAD_PROMPT_MARKER,
} from "./crewScripts";
import { type LaunchedApp, launchApp } from "./launch";
import { intersects, type Rect, settled, within } from "./layout";
import { SPAWN_PROMPT_MARKER } from "./mockProvider";
import { promptInput } from "./prompt";
import { cardLeave, cardReply, cardSurface, closeOpenCards, shownCard, shownEntry } from "./stack";
import { focusOn, pressKey, pressWindowKey, runFromSearch } from "./windowKeys";

/**
 * A card's thread keeps the captain's place (INF-3124, direction B). The
 * captain: "interacting with a thread on a card: currently, it auto scroll
 * down to the latest message update at the bottom. That disrupts my flow...
 * Optional: there is a UI floating component indicating there are new
 * messages." Through the real path - a crewmate on the mock provider whose
 * answer the journey holds - the captain rereads a long reply from its
 * start while the answer lands: the thread stays, the jump down counts the
 * new lines, and the keys reach it: Shift+Tab from the reply field past
 * Add files, then Enter and command search.
 * Data: a reply of 25 lines, the crewmate's acknowledgement, then its
 * revision line and answer. Completion: the list's own scroll position and
 * the jump down's words; it runs on the desktop lane.
 */

let launched: LaunchedApp;

test.beforeAll(async () => {
  launched = await launchApp({
    withMockProvider: true,
    userDataDir: scratchDir("infinitary-card-thread-place-"),
  });
});

test.afterAll(async () => {
  await launched.close();
});

test("a thread read above keeps its place as the answer lands, and its jump down works by keys", async () => {
  const { app, page, mockProvider } = launched;
  await waitForFirstmateIdle(page);
  const input = page.getByRole("textbox", { name: "Task prompt" });
  await input.click();
  await input.fill(`${SPAWN_PROMPT_MARKER} ${THREAD_PROMPT_MARKER}`);
  await expect(input).toHaveValue(`${SPAWN_PROMPT_MARKER} ${THREAD_PROMPT_MARKER}`);
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(shownCard(page, THREAD_CARD_TITLE)).toBeVisible({ timeout: 30_000 });

  // A reply longer than the thread, which the crewmate acknowledges and holds its answer on.
  const lines = Array.from({ length: 24 }, (_, i) => `${i + 1}. a line of the note to reread`);
  const reply = cardReply(page);
  await reply.field.click();
  await reply.field.fill([THREAD_ACK_REPLY, ...lines].join("\n"));
  await reply.send.click();
  const thread = shownEntry(page).locator("[data-card-thread]");
  await expect(thread.getByText(THREAD_ACK_TEXT)).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => mockProvider?.heldThreadAnswers() ?? 0, { timeout: 30_000 }).toBe(1);
  const list = thread.locator("[data-thread-messages]");
  const jump = thread.locator("[data-thread-jump]");
  const fromFoot = () =>
    list.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight);
  await expect.poll(fromFoot).toBeLessThanOrEqual(24);
  await expect(jump).toHaveCount(0);

  // The captain scrolls back to the reply's start; the jump down shows its plain arrow.
  await list.hover();
  await expect
    .poll(async () => {
      await page.mouse.wheel(0, -2000);
      return list.evaluate((node) => node.scrollTop);
    })
    .toBe(0);
  await expect(jump).toHaveText(threadJumpWords(0));

  // The crewmate's revision line and answer land below; the list stays at the start.
  mockProvider?.releaseThreadAnswer();
  await expect(jump).toHaveText(threadJumpWords(2), { timeout: 30_000 });
  await expect(thread.locator('[data-thread-message="host"]')).toHaveCount(1);
  expect(await list.evaluate((node) => node.scrollTop)).toBe(0);

  // Add files, inside the field at its left end, is the stop before it, and the jump
  // the one before that: Point at sits in the card's head (INF-9039).
  await pressKey(reply.field, "Shift+Tab");
  const addFiles = reply.row.getByRole("button", { name: "Add files to this reply", exact: true });
  await expect(addFiles).toBeFocused();
  await pressKey(addFiles, "Shift+Tab");
  await expect(jump).toBeFocused();
  await pressKey(jump, "Enter");
  await expect(thread.locator('[data-thread-message="host"]')).toBeInViewport();
  await expect(list).toBeFocused();

  // Read above again, command search's "Go to the thread's new messages" goes to the foot.
  await list.evaluate((node) => {
    node.scrollTop = 0;
  });
  await expect(jump).toHaveText(threadJumpWords(0));
  await runFromSearch(app, page, "cards.thread-new");
  await expect.poll(fromFoot).toBeLessThanOrEqual(24);
  await expect(jump).toHaveCount(0);
});

/**
 * Issue #2164: "Please keep the controls in the top-right corner of the
 * entire card in both layouts. With the thread open, they should sit above it
 * at the far right." With the thread open, the card's menu, Maximize and minus
 * stand over the thread's head, inside the pair and clear of Collapse thread,
 * while Point at stays over the card; they keep the keyboard order they have
 * on a lone card (after Point at and before the card's body, as a merge
 * card's risk dots need), a focus on them survives the thread opening by itself on the
 * author's answer, and Maximize and the minus still act from there.
 * Data: the crewmate card from the journey above, its answer held until the
 * journey lets it land. Completion: the controls' boxes against the pair's,
 * the focused control, and the card put aside in the core.
 */
test("the card's corner sits over its open thread at the pair's top right and keeps its keys", async () => {
  const { app, page, mockProvider } = launched;
  await waitForFirstmateIdle(page);
  await closeOpenCards(page);
  const input = promptInput(page);
  await input.click();
  await input.fill(`${SPAWN_PROMPT_MARKER} ${THREAD_PROMPT_MARKER}`);
  await expect(input).toHaveValue(`${SPAWN_PROMPT_MARKER} ${THREAD_PROMPT_MARKER}`);
  await pressKey(input, "Enter");
  await expect(shownCard(page, THREAD_CARD_TITLE)).toBeVisible({ timeout: 30_000 });

  const entry = shownEntry(page);
  const surface = cardSurface(page);
  const thread = entry.locator("[data-card-thread]");
  const collapse = thread.locator("[data-thread-collapse]");
  const messages = thread.locator("[data-thread-messages]");
  const minus = cardLeave(page);
  const size = entry.locator("[data-card-size-toggle]");
  const pointAt = entry.getByRole("button", { name: new RegExp(`^${POINT_AT}`) });
  const boxOf = async (target: Locator): Promise<Rect> => {
    const box = await target.boundingBox();
    if (!box) throw new Error("a control the journey needs is not on screen");
    return box;
  };
  /** Every way the corner's controls miss the top right over the open thread. */
  const misses = () =>
    settled(page, async () => {
      const [pair, column, list, fold, leave, grow, point] = await Promise.all(
        [surface, thread, messages, collapse, minus, size, pointAt].map(boxOf),
      );
      return [
        ...within(leave, pair).map((edge) => `minus out of the pair: ${edge}`),
        ...within(leave, column).map((edge) => `minus off the thread: ${edge}`),
        ...within(grow, column).map((edge) => `Maximize off the thread: ${edge}`),
        ...(leave.y + leave.height > list.y ? ["minus over the messages"] : []),
        ...(intersects(leave, fold) || intersects(grow, fold) ? ["over Collapse thread"] : []),
        ...(intersects(point, column) ? ["Point at left the card"] : []),
      ];
    });

  // Alone, the corner is the card's and inside it.
  await expect(minus).toBeVisible();
  expect(within(await boxOf(minus), await boxOf(surface))).toEqual([]);

  const reply = cardReply(page);
  await reply.field.click();
  await reply.field.fill(THREAD_ACK_REPLY);
  await reply.send.click();
  await expect(thread.getByText(THREAD_ACK_TEXT)).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => mockProvider?.heldThreadAnswers() ?? 0, { timeout: 30_000 }).toBe(1);
  await expect(minus).toHaveCount(1);
  expect(await misses()).toEqual([]);

  // The corner still follows Point at in keyboard order, before the card's body.
  await focusOn(pointAt);
  await pressKey(pointAt, "Tab");
  await expect(entry.locator("[data-card-corner] :focus")).toHaveCount(1);

  // Maximize from over the thread keeps the corner there.
  await pressKey(size, "Enter");
  await expect(page.locator("html[data-card-maximized]")).toHaveCount(1);
  expect(await misses()).toEqual([]);
  await pressKey(size, "Enter");
  await expect(page.locator("html[data-card-maximized]")).toHaveCount(0);

  // Folded, the corner is the lone card's again; a focus on it holds when the
  // author's answer opens the thread by itself.
  await pressWindowKey(app, "\\", ["meta"]);
  await expect(thread).toHaveCount(0);
  expect(within(await boxOf(minus), await boxOf(surface))).toEqual([]);
  await focusOn(size);
  mockProvider?.releaseThreadAnswer();
  await expect(thread).toBeVisible({ timeout: 30_000 });
  await expect(size).toBeFocused();
  expect(await misses()).toEqual([]);

  // The minus over the thread puts the card and its thread away.
  const cardId = (await cardReply(page).row.getAttribute("data-card-reply")) ?? "";
  await minus.click();
  await expect(shownCard(page, THREAD_CARD_TITLE)).toBeHidden();
  await expect
    .poll(
      async () =>
        (await page.evaluate(() => window.infinitary.cards.list())).find(
          (card) => card.id === cardId,
        )?.minimized,
    )
    .toBe(true);
  await waitForFirstmateIdle(page);
  await closeOpenCards(page);
});
