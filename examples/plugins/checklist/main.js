const itemPattern = /^\[([ x])\] (.*)$/;

function createChecklist(document) {
  const element = document.createElement("div");
  element.className = "checklist";
  const count = document.createElement("p");
  count.className = "checklist-count";
  const list = document.createElement("ul");
  element.append(count, list);

  let lines = [];
  let replace = null;

  function addRow(index) {
    const row = document.createElement("li");
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    const text = document.createElement("span");
    label.append(box, text);
    row.append(label);
    list.append(row);
    box.addEventListener("change", () => {
      const next = lines.with(
        index,
        `[${box.checked ? "x" : " "}] ${text.textContent}`,
      );
      if (!replace?.(next.join("\n"))) box.checked = !box.checked;
    });
  }

  return {
    element,
    show(source, _animate, replaceSource) {
      lines = source.split("\n").filter((line) => line.trim() !== "");
      replace = replaceSource;
      const wrong = lines.find((line) => !itemPattern.test(line));
      if (wrong !== undefined) {
        return `Start each line with [ ] or [x]: ${wrong}`;
      }
      while (list.children.length < lines.length) addRow(list.children.length);
      while (list.children.length > lines.length) list.lastChild.remove();
      let done = 0;
      lines.forEach((line, index) => {
        const [, mark, item] = itemPattern.exec(line);
        const row = list.children[index];
        const box = row.querySelector("input");
        box.checked = mark === "x";
        box.disabled = replace === null;
        row.querySelector("span").textContent = item;
        if (box.checked) done += 1;
      });
      count.textContent = `${done} of ${lines.length} done`;
      return null;
    },
    destroy() {},
  };
}

function drawDueDate([text, state, year, month, day], replace, document) {
  const element = document.createElement("span");
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  if (date.getMonth() !== Number(month) - 1) {
    element.textContent = text;
    return element;
  }
  const tomorrow = new Date(date);
  tomorrow.setDate(date.getDate() + 1);
  const done = state === "done";
  const late = !done && tomorrow <= new Date();
  const word = done ? "Done" : late ? "Overdue" : "Due";
  element.className = "checklist-due";
  element.dataset.state = word.toLowerCase();
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = done;
  box.disabled = replace === null;
  const label = `${word} ${date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  })}`;
  box.setAttribute("aria-label", label);
  box.addEventListener("change", () => {
    const next = `${box.checked ? "done" : "due"}:${year}-${month}-${day}`;
    if (!replace?.(next)) box.checked = !box.checked;
  });
  element.append(box, label);
  return element;
}

export default function activate(app) {
  app.blocks.add({ languages: ["checklist"], create: createChecklist });
  app.inline.add({
    name: "Due date",
    pattern: /\b(due|done):(\d{4})-(\d{2})-(\d{2})\b/,
    draw: drawDueDate,
  });
  app.commands.add({
    id: "insert",
    name: "Checklist",
    icon: "tasks",
    keywords: "todo list boxes",
    slash: true,
    when: ({ page }) => page !== null && page.canEdit,
    run() {
      app.editor.insert("```checklist\n[ ] First thing\n```");
    },
  });
}
