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

test("desktop lists projects and renders every canonical state as a column", async ({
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
    "Inbox",
    "Backlog",
    "Refining",
    "Ready",
    "In progress",
    "Review",
    "Done",
    "Cancelled",
  ]) {
    await expect(page.getByRole("heading", { name: label })).toBeVisible();
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await expectNoSeriousViolations(page);
});

test("mobile stacks states, filters them and has no horizontal page overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await page
    .getByRole("button", { name: "Abrir board" })
    .first()
    .click();

  const statusFilter = page.getByRole("combobox", {
    name: "Estado",
    exact: true,
  });
  await expect(statusFilter).toBeVisible();
  await statusFilter.click();
  await page.getByRole("option", { name: "Review" }).click();
  await expect(page.getByRole("listbox")).toBeHidden();
  await page.waitForTimeout(300);
  await expect(page.getByRole("heading", { name: "Review" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Inbox" })).toHaveCount(0);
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
  await page.route("**/api/projects/all-states/stories/DEMO-001", async (route) => {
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
    name: "Cambiar estado de DEMO-001",
  });
  await selector.focus();
  await selector.press("Enter");
  await page.getByRole("option", { name: "Backlog" }).click();
  await expect(page.getByText(/DEMO-001 pasó a Backlog/)).toBeVisible();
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
  await mockStatusCommit(page, "DEMO-001");

  const handle = page.getByRole("button", { name: "Mover DEMO-001" });
  const target = page.locator('section[aria-labelledby="column-backlog"]');
  const from = await handle.boundingBox();
  const to = await target.boundingBox();
  expect(from).not.toBeNull();
  expect(to).not.toBeNull();
  await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
  await page.mouse.down();
  await page.mouse.move(to!.x + to!.width / 2, to!.y + 80, { steps: 12 });
  await page.mouse.up();
  await expect(page.getByText(/DEMO-001 pasó a Backlog/)).toBeVisible();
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
    "droppable area refining",
  );
  await handle.press("Enter");
  await expect(page.getByText(/DEMO-002 pasó a Refining/)).toBeVisible();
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
