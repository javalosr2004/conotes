import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openApp, treeItem } from "../support/app";
import { test } from "../support/test";
import { teamTest, expect } from "../support/teamTest";
import {
  newPage,
  newTeamspace,
  pairComputer,
  setUpOwner,
  openAsGuest,
  openShare,
  createViewLink,
} from "../support/teamSteps";

const board = `<!doctype html>
<h2>To do</h2><ul></ul><input aria-label="Card"><button>Add</button><button>Restart</button><p></p>
<script>
const store = window.conotes.storage.shared;
const input=document.querySelector("input");
const cards=new Map();
function show(key,value){
  cards.get(key)?.remove();
  if(value===undefined)return;
  const card=document.createElement("li");
  card.textContent=value;
  cards.set(key,card);
  document.querySelector("ul").append(card);
}
store.onChange(show);
store.entries().then(entries=>entries.forEach(([key,value])=>show(key,value)));
const [add,restart]=document.querySelectorAll("button");
restart.onclick=()=>location.reload();
add.onclick=async()=>{
  try{await store.set(input.value,input.value)}
  catch(error){document.querySelector("p").textContent=error.message}
};
</script>`;

teamTest(
  "kanban cards survive reload and sync with tabs, disk and a view link",
  async ({ team, people }) => {
    const owner = await people.open(1440, 900);
    await setUpOwner(owner, team.setupLink);
    await newTeamspace(owner, "Boards");
    await newPage(owner, "Plan", "Our board");
    const computer = await pairComputer(owner, team, "Boards");
    const root = computer.mirror.folder;
    const plan = join(root, "Plan.md");
    await expect.poll(() => readFile(plan, "utf8")).toContain("Our board");
    await mkdir(join(root, "Plan"), { recursive: true });
    await writeFile(join(root, "Plan", "board.html"), board);
    const text = await readFile(plan, "utf8");
    await writeFile(
      plan,
      text.replace("Our board", "![Board](Plan/board.html)"),
    );
    const selector = 'iframe[title="Board"]';
    const first = owner.frameLocator(selector);
    await first.getByLabel("Card").fill("Plant");
    await first.getByText("Add").click();
    await expect(first.getByText("Plant")).toBeVisible();
    await owner.reload();
    await expect(first.getByText("Plant")).toBeVisible();
    const url = owner.url();
    const other = await owner.context().newPage();
    await other.goto(url);
    const second = other.frameLocator(selector);
    await expect(second.getByText("Plant")).toBeVisible();
    await first.getByLabel("Card").fill("Water");
    await first.getByText("Add").click();
    await expect(second.getByText("Water")).toBeVisible();
    await second.getByLabel("Card").fill("Keep this draft");
    const data = join(root, "Plan", "board.data.json");
    await expect.poll(() => readFile(data, "utf8")).toContain("Water");
    await writeFile(data, '{"Harvest":"Harvest"}\n');
    await expect(second.getByText("Harvest")).toBeVisible();
    await expect(first.getByText("Water")).toHaveCount(0);
    await expect(second.getByLabel("Card")).toHaveValue("Keep this draft");
    const link = await createViewLink(await openShare(owner));
    const viewer = await people.open(1440, 900);
    await openAsGuest(viewer, link, "Gil");
    const guest = viewer.frameLocator(selector);
    await expect(guest.getByText("Harvest")).toBeVisible();
    await guest.getByLabel("Card").fill("Forbidden");
    await guest.getByText("Add").click();
    await expect(guest.getByText("You can only read here")).toBeVisible();
  },
);

test("pages and the file viewer share one board, and a broken data file is kept", async ({
  page,
  app,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const data = join(app.folder, "board.data.json");
  await writeFile(join(app.folder, "board.html"), board);
  await writeFile(join(app.folder, "One.md"), "![Board](board.html)\n");
  await writeFile(join(app.folder, "Two.md"), "![Board](board.html)\n");
  const embedded = page.frameLocator('iframe[title="Board"]');
  await openApp(page, "/One");
  await embedded.getByLabel("Card").fill("Plant");
  await embedded.getByText("Add").click();
  await expect(embedded.getByText("Plant")).toBeVisible();
  await embedded.getByText("Restart").click();
  await expect(embedded.getByLabel("Card")).toHaveValue("");
  await expect(embedded.getByText("Plant")).toBeVisible();
  await openApp(page, "/Two");
  await expect(embedded.getByText("Plant")).toBeVisible();
  await treeItem(page, "board.html").click();
  const viewer = page.frameLocator('iframe[title="board.html"]');
  await expect(viewer.getByText("Plant")).toBeVisible();
  await writeFile(data, "{broken");
  await viewer.getByLabel("Card").fill("Water");
  await viewer.getByText("Add").click();
  await expect(viewer.getByText("Fix the app’s data file")).toBeVisible();
  expect(await readFile(data, "utf8")).toBe("{broken");
  await writeFile(data, '{"Harvest":"Harvest"}\n');
  await expect(viewer.getByText("Harvest")).toBeVisible();
  await viewer.getByText("Add").click();
  await expect(viewer.getByText("Water")).toBeVisible();
  expect(JSON.parse(await readFile(data, "utf8"))).toEqual({
    Harvest: "Harvest",
    Water: "Water",
  });
});
