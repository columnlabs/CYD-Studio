/** Keyboard shortcuts for the canvas, view and command palette. */
const Shortcuts = (() => {
  const init = () => {
    document.addEventListener('keydown', (event) => {
      const command = event.ctrlKey || event.metaKey;
      const editing = /INPUT|TEXTAREA|SELECT/.test(event.target.tagName) || event.target.isContentEditable;
      const key = event.key.toLowerCase();

      // Available even while typing, like VS Code's command palette.
      if (command && key === 'k') {
        event.preventDefault();
        CommandPalette.toggle();
        return;
      }
      if (event.key === '?' && !editing) {
        event.preventDefault();
        CommandPalette.open('?');
        return;
      }
      if (editing) return;

      const node = State.current();

      if (command && key === 'z') {
        event.preventDefault();
        event.shiftKey ? State.redo() : State.undo();
      } else if (command && key === 'y') {
        event.preventDefault();
        State.redo();
      } else if (command && key === 'd') {
        event.preventDefault();
        State.duplicate();
      } else if (command && (event.code === 'Quote' || key === "'")) {
        event.preventDefault();
        Toolbar.toggleGrid();
      } else if (command && (key === '=' || key === '+')) {
        event.preventDefault();
        Toolbar.stepZoom(1);
      } else if (command && key === '-') {
        event.preventDefault();
        Toolbar.stepZoom(-1);
      } else if (event.shiftKey && (event.code === 'Digit1' || key === '!')) {
        event.preventDefault();
        Canvas.fitZoom();
      } else if (event.altKey && node && !command) {
        const alignment = {
          a: 'left', h: 'hcenter', d: 'right',
          w: 'top', v: 'vcenter', s: 'bottom'
        }[key];
        if (alignment) {
          event.preventDefault();
          State.align(alignment);
        }
      } else if (node && (key === 'delete' || key === 'backspace')) {
        event.preventDefault();
        State.remove();
      } else if (node && key.startsWith('arrow')) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        node.x += key === 'arrowright' ? step : key === 'arrowleft' ? -step : 0;
        node.y += key === 'arrowdown' ? step : key === 'arrowup' ? -step : 0;
        Canvas.render();
        Inspector.render();
        State.commit();
      }
    });
  };

  return { init };
})();
