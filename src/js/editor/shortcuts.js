/** Keyboard shortcuts for the design canvas. */
const Shortcuts = (() => {
  const init = () => {
    document.onkeydown = (event) => {
      if (/INPUT|TEXTAREA|SELECT/.test(event.target.tagName)) return;
      const node = State.current();
      const key = event.key;
      const command = event.ctrlKey || event.metaKey;

      if (command && key === 'z') {
        event.preventDefault();
        event.shiftKey ? State.redo() : State.undo();
      } else if (command && key === 'y') {
        State.redo();
      } else if (command && key === 'd') {
        event.preventDefault();
        State.duplicate();
      } else if (node && (key === 'Delete' || key === 'Backspace')) {
        State.remove();
      } else if (node && key.startsWith('Arrow')) {
        event.preventDefault();
        const step = event.shiftKey ? 8 : 1;
        node.x += key === 'ArrowRight' ? step : key === 'ArrowLeft' ? -step : 0;
        node.y += key === 'ArrowDown' ? step : key === 'ArrowUp' ? -step : 0;
        Canvas.render();
        Inspector.render();
        State.commit();
      }
    };
  };

  return { init };
})();
