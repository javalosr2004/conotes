const markup = `<h2>Plant a bed</h2>
<p>Pick a bed and say <a href="https://example.com/">what goes in it</a>.</p>
<label>Name <input type="text" placeholder="South bed" /></label>
<label>Rows <input type="number" value="4" /></label>
<label>Planted <input type="date" value="2026-04-12" /></label>
<label>Notes <textarea rows="3" placeholder="Anything to remember"></textarea></label>
<label>Crop
  <select><option>Tomatoes</option><option>Beans</option></select>
</label>
<fieldset>
  <legend>Water</legend>
  <label><input type="radio" name="water" checked /> Daily</label>
  <label><input type="radio" name="water" /> Weekly</label>
</fieldset>
<label><input type="checkbox" checked /> Mulched</label>
<label><input type="checkbox" /> Staked</label>
<label>Sun <input type="range" value="60" /></label>
<label>Photo <input type="file" /></label>
<label>Locked <input type="text" value="Not yours to change" disabled /></label>
<table>
  <thead><tr><th>Bed</th><th>Crop</th></tr></thead>
  <tbody><tr><td>South</td><td>Tomatoes</td></tr><tr><td>North</td><td>Beans</td></tr></tbody>
</table>
<p><button type="button">Save</button> <button type="button" disabled>Undo</button></p>
`;

function draw(element) {
  element.innerHTML = markup;
}

export default function activate(app) {
  app.ui.addPanel({
    id: "controls",
    name: "Controls",
    icon: "artifact",
    mount(element) {
      draw(element);
      return () => element.replaceChildren();
    },
  });
  app.ui.setSettings((element) => {
    draw(element);
    return () => element.replaceChildren();
  });
  app.blocks.add({
    languages: ["bed"],
    create(doc) {
      const element = doc.createElement("div");
      return {
        element,
        show() {
          draw(element);
          return null;
        },
        destroy() {
          element.remove();
        },
      };
    },
  });
}
