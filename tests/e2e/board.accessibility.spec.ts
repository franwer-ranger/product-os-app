import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Contraseña").fill("poa-accessibility-test");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("heading", { name: "fixture/product-os" })).toBeVisible();
}

async function expectNoSeriousViolations(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const serious = result.violations.filter((violation) =>
    ["serious", "critical"].includes(violation.impact ?? ""),
  );
  expect(serious).toEqual([]);
}

test("desktop shows the four default columns and can reveal the hidden ones", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await login(page);
  await expect(
    page.getByText("Proyecto con todos los estados", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Proyecto sin stories", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Abrir board" })
    .first()
    .click();

  for (const label of [
    "Refining",
    "Backlog",
    "Ready",
    "In progress",
    "Review",
    "Done",
  ]) {
    await expect(page.getByRole("heading", { name: label })).toBeVisible();
  }
  await expect(page.getByRole("heading", { name: "Inbox" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Cancelled" })).toHaveCount(0);

  const boardScroll = page.getByTestId("story-board-scroll");
  expect(
    await boardScroll.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);

  await page.getByRole("button", { name: "Columnas · 4/6" }).click();
  await page.getByRole("checkbox", { name: "Inbox" }).check();
  await page.getByRole("checkbox", { name: "Cancelled" }).check();
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("heading", { name: "Inbox" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Cancelled" })).toBeVisible();
  expect(
    await boardScroll.evaluate(
      (element) => element.scrollWidth > element.clientWidth,
    ),
  ).toBe(true);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await expectNoSeriousViolations(page);
});

test("mobile keeps one horizontal row and uses the same column selector", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await page
    .getByRole("button", { name: "Abrir board" })
    .first()
    .click();

  const boardScroll = page.getByTestId("story-board-scroll");
  expect(
    await boardScroll.evaluate(
      (element) => element.scrollWidth > element.clientWidth,
    ),
  ).toBe(true);
  await expect(page.getByRole("heading", { name: "Inbox" })).toHaveCount(0);

  await page.getByRole("button", { name: "Columnas · 4/6" }).click();
  await page.getByRole("checkbox", { name: "Inbox" }).check();
  await page.getByRole("checkbox", { name: "Review" }).uncheck();
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("heading", { name: "Inbox" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Review" })).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await expectNoSeriousViolations(page);
});

test("the touch/keyboard status control performs the same state move", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await page
    .getByRole("button", { name: "Abrir board" })
    .first()
    .click();
  await page.route("**/api/projects/all-states/stories/DEMO-002", async (route) => {
    if (route.request().method() === "PATCH") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          commitSha: "commit-from-accessible-control",
          blobSha: "blob-after-move",
          revision: "fixture-revision-002",
          path: "01 Projects/all-states/stories/DEMO-001-inbox.md",
        }),
      });
      return;
    }
    await route.continue();
  });

  const selector = page.getByRole("combobox", {
    name: "Cambiar estado de DEMO-002",
  });
  await selector.focus();
  await selector.press("Enter");
  await page.getByRole("option", { name: "Review" }).click();
  await expect(page.getByText(/DEMO-002 pasó a Review/)).toBeVisible();
});

test("pointer drag moves a card to another canonical status", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await login(page);
  await page
    .getByRole("button", { name: "Abrir board" })
    .first()
    .click();
  await mockStatusCommit(page, "DEMO-003");

  const handle = page.getByRole("button", { name: "Mover DEMO-003" });
  const target = page.locator('section[aria-labelledby="column-review"]');
  const from = await handle.boundingBox();
  const to = await target.boundingBox();
  expect(from).not.toBeNull();
  expect(to).not.toBeNull();
  await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
  await page.mouse.down();
  await page.mouse.move(to!.x + to!.width / 2, to!.y + 80, { steps: 12 });
  await page.mouse.up();
  await expect(page.getByText(/DEMO-003 pasó a Review/)).toBeVisible();
});

test("dnd-kit keyboard sensor moves a focused card in one arrow step", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await login(page);
  await page
    .getByRole("button", { name: "Abrir board" })
    .first()
    .click();
  await mockStatusCommit(page, "DEMO-002");

  const handle = page.getByRole("button", { name: "Mover DEMO-002" });
  await handle.focus();
  await handle.press("Enter");
  await expect(handle).toHaveAttribute("aria-pressed", "true");
  await handle.press("ArrowRight");
  await expect(page.getByRole("status")).toContainText(
    "droppable area in-progress",
  );
  await handle.press("Enter");
  await expect(page.getByText(/DEMO-002 pasó a In progress/)).toBeVisible();
});

async function mockStatusCommit(page: Page, storyId: string) {
  await page.route(
    `**/api/projects/all-states/stories/${storyId}`,
    async (route) => {
      if (route.request().method() === "PATCH") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            ok: true,
            commitSha: `commit-${storyId}`,
            blobSha: `blob-after-${storyId}`,
            revision: "fixture-revision-002",
            path: `01 Projects/all-states/stories/${storyId}.md`,
          }),
        });
        return;
      }
      await route.continue();
    },
  );
}
