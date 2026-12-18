export const storageScript = Buffer.from(`<script>(() => {
  const {port1, port2} = new MessageChannel();
  const follow = event => {
    if (event.defaultPrevented) return;
    const link = event.composedPath().find(node => node.matches?.("a[href],area[href],a[*|href]"));
    if (!link) return;
    const href = (link.getAttribute("href") ?? link.getAttributeNS("http://www.w3.org/1999/xlink", "href") ?? "").trim();
    event.preventDefault();
    if (!href || event.button > 1) return;
    if (href.startsWith("#")) location.hash = href;
    else port1.postMessage({href});
  };
  window.addEventListener("click", follow);
  window.addEventListener("auxclick", follow);
  const pending = new Map();
  const listeners = new Set();
  let previous;
  let next = 0;
  const request = operation => new Promise((resolve, reject) => {
    const id = ++next;
    port1.postMessage({id, operation});
    pending.set(id, {resolve, reject});
  });
  port1.onmessage = ({data: {id, result}}) => {
    const task = pending.get(id);
    pending.delete(id);
    if (result.error) {
      task?.reject(new Error(result.error));
      return;
    }
    const entries = Object.entries(JSON.parse(result.json));
    const current = new Map(entries.map(([key, value]) => [key, JSON.stringify(value)]));
    if (previous) {
      for (const key of new Set([...previous.keys(), ...current.keys()])) {
        const value = current.get(key);
        if (previous.get(key) === value) continue;
        for (const callback of listeners) {
          queueMicrotask(() => callback(key, value === undefined ? undefined : JSON.parse(value)));
        }
      }
    }
    previous = current;
    task?.resolve(entries);
  };
  const entries = () => request({op: "read"});
  const shared = {
    entries,
    get: async key => new Map(await entries()).get(key),
    set: async (key, value) => {
      await request({op: "set", key, json: JSON.stringify(value)});
    },
    delete: async key => { await request({op: "delete", key}); },
    onChange(callback) {
      listeners.add(callback);
      return () => listeners.delete(callback);
    }
  };
  window.conotes = {storage: {shared}};
  parent.postMessage({conotesStorage: new URLSearchParams(location.search).get("bridge")}, "*", [port2]);
})();</script>`);
