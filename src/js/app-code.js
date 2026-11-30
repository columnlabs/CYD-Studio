/** User-editable app.py source and handler stub generation. */
const AppCode = (() => {
  const DEFAULT = `# Your logic. Functions are looked up by handler name (ui.start(app)).
# Each one receives the ids dict of the screen that triggered it.

def unlock(ids):
    print("unlocked")
`;

  const source = () => Utils.$('#app').value;

  const init = () => {
    let value = DEFAULT;
    try { value = localStorage.getItem('cyd-app') || DEFAULT; } catch { /* ignore */ }
    const editor = Utils.$('#app');
    editor.value = value;
    editor.oninput = () => {
      try { localStorage.setItem('cyd-app', editor.value); } catch { /* ignore */ }
    };

    Utils.$('#stub').onclick = () => {
      State.flush();
      const handlers = new Set();
      State.data.S.pages.forEach((page) => page.nodes.forEach((node) => {
        if (node.act === 'call') handlers.add(node.fn || node.name);
        if (node.act === 'slide-unlock') handlers.add(node.fn || 'unlock');
      }));

      let text = editor.value;
      handlers.forEach((name) => {
        const identifier = Utils.pid(name);
        if (!text.includes('def ' + identifier + '(')) {
          text += `\ndef ${identifier}(ids):\n    pass\n`;
        }
      });
      editor.value = text;
      editor.oninput();
    };
  };

  return { DEFAULT, source, init };
})();
