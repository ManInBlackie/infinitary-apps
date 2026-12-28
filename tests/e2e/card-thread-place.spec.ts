import { expect, type Locator, test } from "@playwright/test";
import { threadJumpWords } from "../../src/renderer/src/cards/threadWords";
import { scratchDir } from "../helpers/scratchDirs";
import { waitForFirstmateIdle } from "./crew";
import {
  THREAD_ACK_REPLY,
  THREAD_ACK_TEXT,
  THREAD_CARD_TITLE,
  THREAD_PROMPT_MARKER,
} from "./crewScripts";
import { type LaunchedApp, launchApp } from "./launch";
import { SPAWN_PROMPT_MARKER } from "./mockProvider";
import { cardLeave, cardReply, closeOpenCards, shownCard, shownEntry } from "./stack";
import { pressKey, pressWindowKey, runFromSearch } from "./windowKeys";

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
 * at the far right." The card's corner (its menu, Maximize and minus) moves
 * from the card's head to the thread's head while the thread is open, drawn
 * once, at the inset and height it has on the lone card; Point at stays in
 * the card's head. Maximize and the minus still act from there.
 * Data: the crewmate card from the journey above, its answer held so nothing
 * moves while the corner is measured. Completion: the corner's box against
 * the pair's surface, and where each control is drawn.
 */
test("the card's corner sits at the pair's far top right while its thread is open", async () => {
  const { app, page, mockProvider } = launched;
  await waitForFirstmateIdle(page);
  await closeOpenCards(page);
  const input = page.getByRole("textbox", { name: "Task prompt" });
  await input.click();
  await input.fill(`${SPAWN_PROMPT_MARKER} ${THREAD_PROMPT_MARKER}`);
  await expect(input).toHaveValue(`${SPAWN_PROMPT_MARKER} ${THREAD_PROMPT_MARKER}`);
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(shownCard(page, THREAD_CARD_TITLE)).toBeVisible({ timeout: 30_000 });

  const entry = shownEntry(page);
  const surface = entry.locator("[data-card-surface]");
  const corner = entry.locator("[data-card-corner]");
  const headCorner = entry.locator("[data-card-head] [data-card-corner]");
  const thread = entry.locator("[data-card-thread]");
  const pointAt = entry.locator("[data-card-head]").getByRole("button", { name: /^Point at/ });
  /** The corner's end inset and top offset inside the pair's one surface. */
  const placeOf = async (): Promise<{ inset: number; top: number }> => {
    const [box, outer] = await Promise.all([corner.boundingBox(), surface.boundingBox()]);
    if (!box || !outer) throw new Error("the corner or the surface is not on screen");
    return {
      inset: Math.round(outer.x + outer.width - (box.x + box.width)),
      top: Math.round(box.y - outer.y),
    };
  };
  const expectPlace = async (where: Locator, lone: { inset: number; top: number }) => {
    await expect(corner).toHaveCount(1);
    await expect(where.locator("[data-card-corner]")).toHaveCount(1);
    await expect.poll(placeOf).toEqual(lone);
  };

  // Alone, the corner is the card head's: its place there is the one to keep.
  await expect(headCorner).toHaveCount(1);
  await expect(pointAt).toBeVisible();
  const lone = await placeOf();

  // The thread opens beside the card: the corner moves to the thread's head,
  // after Collapse thread, at the same place in the pair; Point at stays.
  const reply = cardReply(page);
  await reply.field.click();
  await reply.field.fill(THREAD_ACK_REPLY);
  await reply.send.click();
  await expect(thread.getByText(THREAD_ACK_TEXT)).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => mockProvider?.heldThreadAnswers() ?? 0, { timeout: 30_000 }).toBe(1);
  await expectPlace(thread, lone);
  await expect(headCorner).toHaveCount(0);
  await expect(pointAt).toBeVisible();
  const collapse = await thread.getByRole("button", { name: "Collapse thread" }).boundingBox();
  const cornerBox = await corner.boundingBox();
  expect(collapse && cornerBox && cornerBox.x >= collapse.x + collapse.width).toBe(true);

  // Maximize from the thread's head keeps the corner at the far top right.
  await corner.locator('[data-card-size-toggle="maximize"]').click();
  await expect(corner.locator('[data-card-size-toggle="restore"]')).toBeVisible();
  await expectPlace(thread, lone);
  await corner.locator('[data-card-size-toggle="restore"]').click();
  await expect(corner.locator('[data-card-size-toggle="maximize"]')).toBeVisible();

  // Folded back into the card, the corner returns to the card's head.
  await pressWindowKey(app, "\\", ["meta"]);
  await expect(thread).toHaveCount(0);
  await expectPlace(entry.locator("[data-card-head]"), lone);

  // Open again, the minus in the thread's head puts the card and its thread away.
  await pressWindowKey(app, "\\", ["meta"]);
  await expect(thread).toBeVisible();
  await cardLeave(page, thread).click();
  await expect(shownCard(page, THREAD_CARD_TITLE)).toBeHidden();

  mockProvider?.releaseThreadAnswer();
  await waitForFirstmateIdle(page);
  await closeOpenCards(page);
});
