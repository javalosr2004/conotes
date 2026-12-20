import { appendFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "@playwright/test";
import {
  createFirstWorkspace,
  showAllWorkspaces,
  startMoveFromHome,
} from "../support/homeSteps";
import { editor } from "../support/app";
import { startHome } from "../support/startHome";
import { newPage, setUpOwner, showSidebar } from "../support/teamSteps";
import { teamTest } from "../support/teamTest";
import { expectAccessible } from "../support/test";

teamTest(
  "@team a person moves a local workspace to a server and carries on there",
  async ({ team, people }) => {
    const ana = await people.open(1440, 900);
    await setUpOwner(ana, team.setupLink);
    const home = await startHome();
    try {
      const local = await people.open(1440, 900);
      await teamTest.step("a local workspace has a page", async () => {
        await local.goto(home.link);
        await createFirstWorkspace(local, "Garden");
        await newPage(local, "Beds", "Tulips along the wall.");
      });
      const leftOpen = await local.context().newPage();
      await leftOpen.goto(local.url());
      await expect(leftOpen.getByText("Tulips along the wall.")).toBeVisible();

      await teamTest.step(
        "its menu starts a move, which waits for approval",
        async () => {
          await showAllWorkspaces(local);
          await startMoveFromHome(local, "Garden", team.url);
          await expectAccessible(local);
        },
      );

      await teamTest.step("the person approves it on the server", async () => {
        await ana.goto(home.opened[0] ?? "");
        await expect(
          ana.getByRole("heading", { name: "Move Garden to this server?" }),
        ).toBeVisible();
        await expectAccessible(ana);
        await ana.getByRole("button", { name: "Move Garden here" }).click();
        await expect(
          ana.getByRole("heading", { name: "Moving Garden here" }),
        ).toBeVisible();
      });

      await teamTest.step(
        "the home says it moved, and this computer is connected",
        async () => {
          await expect(
            local.getByText(`Garden moved to ${new URL(team.url).host}`),
          ).toBeVisible();
          await expect(local.getByText("Connected")).toBeVisible();
          await expect(
            local.getByRole("list", { name: "Workspaces on this computer" }),
          ).toHaveCount(0);
          await expectAccessible(local);
        },
      );

      await teamTest.step("the page opens on the server", async () => {
        const link = local.getByRole("link", { name: "Open", exact: true });
        await ana.goto((await link.getAttribute("href")) ?? "");
        await showSidebar(ana);
        await ana.getByRole("treeitem", { name: "Beds" }).click();
        await expect(ana.getByText("Tulips along the wall.")).toBeVisible();
      });

      await teamTest.step(
        "a tab left open on it carries on with the server's copy",
        async () => {
          await editor(leftOpen).getByText("Tulips along the wall.").click();
          await leftOpen.keyboard.press("End");
          await leftOpen.keyboard.type(" Ivy by the shed.");
          await expect(ana.getByText("Ivy by the shed.")).toBeVisible();
          await editor(ana).getByText("Ivy by the shed.").click();
          await ana.keyboard.press("End");
          await ana.keyboard.type(" Moss on the steps.");
          await expect(leftOpen.getByText("Moss on the steps.")).toBeVisible();
        },
      );

      await teamTest.step("the folder here stays in sync", async () => {
        const page = join(home.home, "CoNotes", "Garden", "Beds.md");
        await expect
          .poll(() => readFile(page, "utf8").catch(() => ""))
          .toContain("Tulips along the wall.");
        await appendFile(page, "\nRoses by the gate.\n");
        await expect(ana.getByText("Roses by the gate.")).toBeVisible();
      });

      await teamTest.step("the notice can be put away", async () => {
        await local.getByRole("button", { name: "Done" }).click();
        await expect(local.getByText(/^Garden moved to/)).toHaveCount(0);
      });
    } finally {
      await home.close();
    }
  },
);
