/** Lightweight right-click menus for layers and the artboard. */
const ContextMenu = (() => {
  let menu;
  let openedAt = 0;

  const close = () => {
    if (!menu) return;
    openedAt = 0;
    menu.hidden = true;
    menu.replaceChildren();
  };

  const open = (x, y, entries) => {
    openedAt = Date.now();
    menu.style.left = '0px';
    menu.style.top = '0px';
    menu.replaceChildren();

    entries.forEach((entry) => {
      if (entry.sep) {
        const separator = document.createElement('div');
        separator.className = 'sep';
        menu.appendChild(separator);
        return;
      }
      const button = document.createElement('button');
      button.disabled = !!entry.disabled;
      button.append(Utils.icon(entry.icon || 'bolt'), document.createTextNode(entry.label));
      button.onclick = () => { close(); Commands.run(entry.command); };
      menu.appendChild(button);
    });

    menu.hidden = false;
    const rect = menu.getBoundingClientRect();
    const left = Math.max(6, Math.min(x, window.innerWidth - rect.width - 6));
    const top = Math.max(6, Math.min(y, window.innerHeight - rect.height - 6));
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
  };

  const fromCommand = (id, label) => {
    const command = Commands.find(id);
    return {
      label: label || (command ? command.title : id),
      icon: command ? command.icon : 'bolt',
      command: id,
      disabled: command && command.disabled ? command.disabled() : false
    };
  };

  const selectionEntries = () => [
    fromCommand('duplicate'),
    fromCommand('raise'),
    fromCommand('lower'),
    { sep: true },
    fromCommand('align-center'),
    fromCommand('align-hcenter'),
    fromCommand('align-vcenter'),
    { sep: true },
    fromCommand('delete')
  ];

  const canvasEntries = () => [
    fromCommand('add-box', 'Add box'),
    fromCommand('add-label', 'Add label'),
    fromCommand('add-button', 'Add button'),
    fromCommand('add-image', 'Add image'),
    fromCommand('add-slider', 'Add slider'),
    fromCommand('add-switch', 'Add switch'),
    fromCommand('add-checkbox', 'Add checkbox'),
    fromCommand('add-bar', 'Add bar'),
    fromCommand('add-arc', 'Add arc'),
    fromCommand('add-spinner', 'Add spinner'),
    { sep: true },
    fromCommand('zoom-fit'),
    fromCommand('grid-toggle')
  ];

  const init = () => {
    menu = Utils.$('#context-menu');

    document.addEventListener('contextmenu', (event) => {
      const layer = event.target.closest('#layers .ly');
      const node = event.target.closest('#cl .n');

      if (layer) {
        event.preventDefault();
        State.select(layer.dataset.id);
        open(event.clientX, event.clientY, selectionEntries());
      } else if (node) {
        event.preventDefault();
        State.select(node.dataset.id);
        open(event.clientX, event.clientY, selectionEntries());
      } else if (event.target.closest('#scr')) {
        event.preventDefault();
        State.select('scr');
        open(event.clientX, event.clientY, canvasEntries());
      }
    });

    document.addEventListener('pointerdown', (event) => {
      if (!event.target.closest('#context-menu')) close();
    });
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });
    // Ignore scroll events queued by the click that opened the menu; close on later scrolls.
    window.addEventListener('scroll', () => {
      if (Date.now() - openedAt > 150) close();
    }, true);
    window.addEventListener('resize', close);
  };

  return { init, open, close };
})();
