import { existsSync } from "node:fs";
import { copyFile, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { PROJECT } from "./serve.ts";

const BUTTONS = join(PROJECT, "buttons.sounds.ts");
const SNAPSHOT = join(PROJECT, "__snapshots__/buttons.sounds/tone.wav");

async function edit(path: string, change: (text: string) => string): Promise<void> {
  await writeFile(path, change(await readFile(path, "utf8")));
}

/** Opens the playground and waits until it is on the page: keys pressed before that reach nothing. */
async function open(page: Page, address: string): Promise<void> {
  await page.goto(address);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

function sidebar(page: Page) {
  return page.getByRole("navigation", { name: "Sounds" });
}

test.describe("browsing", () => {
  test("lists every sound of the project, grouped as its files say", async ({ page }) => {
    await page.goto("./");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("fixture-sounds");
    await expect(page.getByText("3 sounds in 2 groups")).toBeVisible();
    const list = sidebar(page);
    await Promise.all(
      ["App", "Buttons", "Tap", "Tone", "Game", "Win", "Fanfare"].map((name) =>
        expect(list.getByRole("link", { name }).first()).toBeVisible(),
      ),
    );
    // A recipe is not a sound: it is not listed as one.
    await expect(list.getByRole("link", { name: "Beep" })).toHaveCount(0);
  });

  test("shows what a sound is, when to play it, and its source", async ({ page }) => {
    await page.goto("./");
    await sidebar(page).getByRole("link", { name: "Tap" }).click();
    await expect(page).toHaveURL(/#\/s\/app\/buttons\/tap$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tap");
    await expect(page.getByText("A short tap, a little different every time.")).toBeVisible();
    await expect(page.getByText("Any button pressed.")).toBeVisible();
    await expect(page.getByRole("tabpanel")).toContainText(
      "export const tap: Sound = sine(vary(880, 0.05))",
    );
    await expect(page.getByText("buttons.sounds.ts, line 15")).toBeVisible();
    await expect(page.getByText("Length")).toBeVisible();

    await page.getByRole("tab", { name: "Use it" }).click();
    await expect(page.getByRole("tabpanel")).toContainText(
      'import { tap } from "./buttons.sounds.ts";',
    );
    await page.getByRole("tab", { name: "Report" }).click();
    await expect(page.getByRole("tabpanel")).toContainText("level    peak");
  });

  test("shows a group with its sounds, and says why a recipe is not among them", async ({
    page,
  }) => {
    await page.goto("./#/g/app/buttons");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Buttons");
    await expect(page.getByText("The sounds of a small app: what its buttons say.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Play Tap" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Play Tone" })).toBeVisible();
    await expect(page.getByText("Not listed: beep")).toBeVisible();
  });

  test("finds sounds by word and by tag, and lists what it found", async ({ page }) => {
    await open(page, "./");
    const list = sidebar(page);
    await page.keyboard.press("/");
    await expect(page.getByRole("searchbox")).toBeFocused();
    await page.keyboard.type("won");
    // What is found is the page: rows to play and take, not only names in the list.
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("1 sound matches won");
    await expect(page.getByRole("button", { name: "Play Fanfare" })).toBeVisible();
    await expect(list.getByRole("link", { name: "Fanfare" })).toBeVisible();
    await expect(list.getByRole("link", { name: "Tap" })).toHaveCount(0);

    await page.getByRole("searchbox").fill("#tonal");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("1 sound tagged tonal");
    await expect(page.getByRole("button", { name: "Play Tone" })).toBeVisible();
    await expect(page).toHaveURL(/#\/find\/%23tonal$/);

    await page.getByRole("searchbox").fill("nothing like this");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("No sound matches");
    await expect(list.getByText("No sound matches.")).toBeVisible();

    // Emptied, the search goes back to where it began.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("fixture-sounds");
    await expect(list.getByRole("link", { name: "Fanfare" })).toBeVisible();
  });

  test("on a narrow screen the page that shows what was found has the search box", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await open(page, "./#/find/tone");
    const box = page.getByRole("main").getByRole("searchbox");
    await expect(box).toHaveValue("tone");
    await box.fill("fanfare");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("1 sound matches fanfare");
    // The top bar has the way back.
    const crumbs = page.getByRole("list", { name: "Where you are" });
    await expect(crumbs.getByRole("link", { name: "fixture-sounds" })).toBeVisible();
  });

  test("a tag on a sound finds every sound with that tag", async ({ page }) => {
    await open(page, "./#/s/app/buttons/tap");
    await page.getByRole("button", { name: "short" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("1 sound tagged short");
    await expect(page.getByRole("searchbox")).toHaveValue("#short");
  });

  test("shows scenes and groups on the front page, each sound by name", async ({ page }) => {
    await open(page, "./");
    const main = page.getByRole("main");
    // A folder is a scene: one link to all of it, then its groups.
    await expect(main.getByRole("link", { name: /^App 2 sounds in 1 group/ })).toHaveAttribute(
      "href",
      "#/g/app",
    );
    await expect(main.getByRole("link", { name: /Tone$/ })).toHaveAttribute(
      "href",
      "#/s/app/buttons/tone",
    );
    await main.getByRole("button", { name: "Play Fanfare" }).click();
    await expect(main.getByRole("button", { name: "Stop Fanfare" })).toBeVisible();
    await expect(main.getByText("Playing Fanfare")).toBeVisible();
  });

  test("walks through the sounds with the arrow keys", async ({ page }) => {
    await open(page, "./");
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tap");
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tone");
    await page.keyboard.press("ArrowUp");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tap");
  });

  test("becomes a drawer on a narrow screen", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("./");
    await expect(sidebar(page)).not.toBeInViewport();
    await page.getByRole("button", { name: "Show the list of sounds" }).click();
    await expect(sidebar(page)).toBeInViewport();
    // What the drawer covers is out of reach until it is closed.
    await expect(page.locator(".main")).toHaveAttribute("inert", "");
    await sidebar(page).getByRole("link", { name: "Fanfare" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Fanfare");
    await expect(sidebar(page)).not.toBeInViewport();
    // Nothing is wider than the screen.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
  });
});

test.describe("listening", () => {
  test("plays a sound, shows that it plays, and stops when it ends", async ({ page }) => {
    await page.goto("./#/s/app/buttons/tone");
    await page.getByRole("button", { name: "Play" }).click();
    await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Play" })).toBeVisible({ timeout: 3000 });
  });

  test("plays a sound picked from the list, unless told not to", async ({ page }) => {
    // Looping, so that the sound is still playing when it is looked for.
    await open(page, "./#/s/game/win/fanfare");
    await page.getByRole("button", { name: "Loop" }).click();
    await sidebar(page).getByRole("link", { name: "Tone" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tone");
    await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Stop", exact: true }).click();

    await page.getByRole("button", { name: "Settings" }).click();
    await page
      .getByRole("checkbox", { name: "Play a sound when it is picked from the list" })
      .uncheck();
    await page.keyboard.press("Escape");
    await sidebar(page).getByRole("link", { name: "Fanfare" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Fanfare");
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Stop", exact: true })).toHaveCount(0);
  });

  test("loops until told to stop, with the space bar too", async ({ page }) => {
    await page.goto("./#/s/app/buttons/tone");
    await page.getByRole("button", { name: "Loop" }).click();
    await page.locator("main").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("Space");
    await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
    // Longer than the sound: it is on its second time round.
    await page.waitForTimeout(700);
    await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
    await page.keyboard.press("Space");
    await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
  });

  test("rolls other variations of a sound with chance in it, and none of one without", async ({
    page,
  }) => {
    await page.goto("./#/s/app/buttons/tap");
    const variation = page.getByRole("group", { name: "Variation" });
    await expect(variation.getByRole("status")).toHaveText("seed 0");
    await variation.getByRole("button", { name: "Next seed" }).click();
    await expect(variation.getByRole("status")).toHaveText("seed 1");
    await variation.getByRole("button", { name: "Roll" }).click();
    await expect(variation.getByRole("status")).not.toHaveText("seed 1");

    await page.goto("./#/s/app/buttons/tone");
    await expect(page.getByText("it has no random values")).toBeVisible();
    await expect(page.getByRole("group", { name: "Variation" })).toHaveCount(0);
  });

  test("a sound played by hand ends a run through the list, and is left to play", async ({
    page,
  }) => {
    await open(page, "./#/s/game/win/fanfare");
    await page.getByRole("button", { name: "Loop" }).click();
    await page.goto("./#/g/app/buttons");
    await page.getByRole("button", { name: "Play all 2" }).click();
    await page.getByRole("button", { name: "Play Tone" }).click();
    await expect(page.getByRole("button", { name: "Stop Tone" })).toBeVisible();
    // Longer than the run would have taken to come back and cut it off.
    await page.waitForTimeout(1200);
    await expect(page.getByRole("button", { name: "Stop Tone" })).toBeVisible();
    await expect(page.getByText("Playing Tone", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Stop Tone" }).click();
    await expect(page.getByRole("button", { name: "Play all 2" })).toBeVisible();
  });

  test("plays a whole group down the list", async ({ page }) => {
    await page.goto("./#/g/app/buttons");
    await page.getByRole("button", { name: "Play all 2" }).click();
    await expect(page.getByRole("button", { name: "Stop Tap" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Stop Tone" })).toBeVisible({ timeout: 3000 });
    await expect(page.getByRole("button", { name: "Play all 2" })).toBeVisible({ timeout: 3000 });
  });
});

test.describe("taking sounds away", () => {
  test("downloads one sound as a WAV file", async ({ page }) => {
    await page.goto("./#/s/app/buttons/tone");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download WAV" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe("tone.wav");
    const bytes = await readFile(await file.path());
    expect(bytes.subarray(0, 4).toString()).toBe("RIFF");
    expect(bytes.readUInt32LE(24)).toBe(44_100);
    await expect(page.getByText("Downloaded tone.wav (44.1 kHz, 16 bit)")).toBeVisible();
  });

  test("downloads in the format chosen in the settings", async ({ page }) => {
    await page.goto("./#/s/app/buttons/tone");
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByRole("button", { name: "48 kHz" }).click();
    await page.getByRole("button", { name: "24 bit" }).click();
    await page.keyboard.press("Escape");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download WAV" }).click();
    const bytes = await readFile(await (await download).path());
    expect(bytes.readUInt32LE(24)).toBe(48_000);
    expect(bytes.readUInt16LE(34)).toBe(24);
  });

  test("downloads a group as a ZIP of WAV files with a list of what each is for", async ({
    page,
  }) => {
    await page.goto("./#/g/app/buttons");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download all as ZIP" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe("app-buttons.zip");
    const bytes = await readFile(await file.path());
    expect(bytes.subarray(0, 2).toString()).toBe("PK");
    // Nothing is compressed, so the names and the list can be read as they are.
    const text = bytes.toString("latin1");
    expect(text).toContain("app/buttons/tap.wav");
    expect(text).toContain("app/buttons/tone.wav");
    expect(text).toContain('"use": "Any button pressed."');
  });
});

test.describe("the server behind the page", () => {
  test("changes nothing for a request that is not the page's own", async ({ request }) => {
    const refused = await request.post("./__sound-playground/update", { data: { ids: [] } });
    expect(refused.status()).toBe(403);
    // And the page itself must say which sounds: "everything" is not something to send by accident.
    const page = { "x-sound-playground": "1" };
    const vague = await request.post("./__sound-playground/update", { data: {}, headers: page });
    expect(vague.status()).toBe(400);
    const wrong = await request.post("./__sound-playground/update", {
      data: { ids: "all" },
      headers: page,
    });
    expect(wrong.status()).toBe(400);
    const allowed = await request.get("./__sound-playground/status");
    expect(allowed.ok()).toBe(true);
  });

  test("hands out snapshots of the project's sounds, and nothing else", async ({ request }) => {
    const ids = [
      "../../../../etc/passwd#x",
      "buttons.sounds.ts#../../secret",
      "nowhere.ts#tap",
      "",
    ];
    const answers = await Promise.all(
      ids.map((id) => request.get(`./__sound-playground/snapshot?id=${encodeURIComponent(id)}`)),
    );
    expect(answers.map((answer) => answer.status())).toEqual([404, 404, 404, 404]);
  });
});

test.describe("snapshots", () => {
  test.describe.configure({ mode: "serial" });

  // From the fixture as it came: no snapshots, nothing edited, nothing broken.
  test.beforeAll(async () => {
    await rm(join(PROJECT, "broken.sounds.ts"), { force: true });
    await rm(join(PROJECT, "__snapshots__"), { recursive: true, force: true });
    await rm(join(PROJECT, "game/__snapshots__"), { recursive: true, force: true });
    await copyFile(join(import.meta.dirname, "fixture/buttons.sounds.ts"), BUTTONS);
  });

  test.afterAll(async () => {
    await rm(join(PROJECT, "broken.sounds.ts"), { force: true });
  });

  test("a new sound has none, until it is accepted", async ({ page }) => {
    await page.goto("./#/s/app/buttons/tone");
    await expect(page.getByRole("heading", { name: "No snapshot yet" })).toBeVisible();
    await expect(page.getByRole("link", { name: /3 new/ })).toBeVisible();
    await page.getByRole("button", { name: "Accept as snapshot" }).click();
    await expect(page.getByText("Matches its snapshot")).toBeVisible();
    await expect(page.getByText("Accepted tone as its snapshot")).toBeVisible();
    expect(existsSync(SNAPSHOT)).toBe(true);
    await expect(page.getByRole("link", { name: /2 new/ })).toBeVisible();
  });

  test("the sounds that need a look are a list to work through", async ({ page }) => {
    await open(page, "./");
    await page.getByRole("link", { name: /2 new/ }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("2 sounds need a look");
    await expect(sidebar(page).getByRole("link", { name: "Tone" })).toHaveCount(0);
    await expect(page.getByRole("main").getByRole("link", { name: /Tap/ })).toBeVisible();

    await expect(page.getByRole("main")).toContainText("No snapshot yet: nothing to compare");

    // A sound can be passed over: the next one is a link away, and so is the list.
    await page.getByRole("main").getByRole("link", { name: /Tap/ }).click();
    await expect(page.getByRole("link", { name: "1 of 2 that need a look" })).toHaveAttribute(
      "href",
      "#/review",
    );
    await page.getByRole("link", { name: "Next: Fanfare" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Fanfare");
    await expect(page.getByText("2 of 2 that need a look")).toBeVisible();

    // Accepting one moves on to what is left; accepting the last says that all is well.
    await page.getByRole("button", { name: "Accept as snapshot" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tap");
    await expect(page.getByText("1 of 1 that need a look")).toBeVisible();
    await page.getByRole("button", { name: "Accept as snapshot" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Every sound matches its snapshot",
    );
    await expect(page.getByText("All 3 snapshots match")).toBeVisible();
    await page.getByRole("button", { name: "Back to the sounds" }).click();
    await expect(sidebar(page).getByRole("link", { name: "Tone" })).toBeVisible();
  });

  test("an edit is heard without a reload, and shown against the snapshot", async ({ page }) => {
    await page.goto("./#/s/app/buttons/tone");
    await expect(page.getByText("Matches its snapshot")).toBeVisible();
    await page.evaluate(() => Object.assign(window, { untouched: true }));

    await edit(BUTTONS, (text) => text.replace("sine(440).pluck(0.3)", "sine(660).pluck(0.5)"));
    await expect(page.getByRole("heading", { name: "Changed since its snapshot" })).toBeVisible();
    const changes = page.getByRole("list", { name: "What changed" });
    await expect(changes).toContainText("Pitch+220 Hz, higher");
    await expect(changes).toContainText("longer");
    await expect(page.getByRole("tabpanel")).toContainText("sine(660).pluck(0.5)");
    // The page was updated in place: what was set on it is still there.
    expect(await page.evaluate(() => "untouched" in window)).toBe(true);
    await expect(sidebar(page).getByRole("link", { name: "Tone changed" })).toBeVisible();

    // Both can be heard, by button and by key, and the one transport button stops either.
    await page.getByRole("button", { name: "Loop" }).click();
    const both = page.getByRole("group", { name: "Hear both" });
    await both.getByRole("button", { name: "Hear the snapshot" }).click();
    await expect(both.getByRole("button", { name: "Hear the snapshot" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
    await both.getByRole("button", { name: "Hear it now" }).click();
    await expect(both.getByRole("button", { name: "Hear it now" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.getByRole("main").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("s");
    await expect(both.getByRole("button", { name: "Hear the snapshot" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.keyboard.press("Space");
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Loop" }).click();
  });

  test("accepting everything is asked twice, and says what it will do", async ({ page }) => {
    const before = await readFile(SNAPSHOT);
    await open(page, "./#/review");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("1 sound needs a look");
    // The list says what changed, so that it can be judged before anything is opened.
    await expect(page.getByRole("main")).toContainText(/Against its snapshot: .*longer.*higher/);
    await page.getByRole("button", { name: "Accept all 1…" }).click();
    await expect(page.getByRole("alertdialog")).toContainText(
      "This changes 1 snapshot file: replace 1 (Tone). Have you heard them?",
    );
    await page.getByRole("button", { name: "Cancel" }).click();
    expect((await readFile(SNAPSHOT)).equals(before)).toBe(true);

    await page.getByRole("button", { name: "Accept all 1…" }).click();
    await page.getByRole("button", { name: "Accept 1 snapshot" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Every sound matches its snapshot",
    );
    expect((await readFile(SNAPSHOT)).equals(before)).toBe(false);
  });

  test("a file that breaks says so, and the rest goes on working", async ({ page }) => {
    await open(page, "./");
    await writeFile(
      join(PROJECT, "broken.sounds.ts"),
      'import { sine } from "sound-npm-library";\n\nexport const bad = sine(-5).pluck(0.1);\n',
    );
    await expect(page.getByText("3 sounds in 3 groups")).toBeVisible();
    await sidebar(page).getByRole("link", { name: "Broken" }).click();
    await expect(page.getByRole("alert")).toContainText("broken.sounds.ts has a problem");
    await expect(page.getByRole("alert")).toContainText("frequency");
    await sidebar(page).getByRole("link", { name: "Fanfare" }).click();
    await expect(page.getByRole("button", { name: "Play" })).toBeEnabled();

    await rm(join(PROJECT, "broken.sounds.ts"));
    await expect(sidebar(page).getByRole("link", { name: "Broken" })).toHaveCount(0);
  });
});
