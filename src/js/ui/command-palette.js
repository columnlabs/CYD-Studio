/** Searchable action palette, modelled on VS Code/Figma command menus. */
const CommandPalette = (() => {
  let active = 0;
  let items = [];

  const refs = () => ({
    root: Utils.$('#command-palette'),
    input: Utils.$('#palette-input'),
    results: Utils.$('#palette-results')
  });

  const createRow = (command, index) => {
    const button = document.createElement('button');
    button.className = 'palette-row' + (index === active ? ' active' : '');
    button.disabled = !!(command.disabled && command.disabled());

    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = command.title;

    const group = document.createElement('span');
    group.className = 'group';
    group.textContent = command.group;

    button.append(Utils.icon(command.icon || 'bolt'), title, group);
    if (command.shortcut) {
      const key = document.createElement('kbd');
      key.textContent = command.shortcut;
      button.appendChild(key);
    }
    button.onclick = () => run(index);
    return button;
  };

  const render = () => {
    const { input, results } = refs();
    const query = input.value.trim().toLowerCase();
    const showAll = query === '?';

    items = Commands.all().filter((command) => {
      if (showAll || !query) return true;
      return [command.title, command.group, command.keywords, command.shortcut]
        .join(' ').toLowerCase().includes(query);
    }).slice(0, 60);

    active = Math.max(0, Math.min(active, items.length - 1));

    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'palette-empty';
      empty.textContent = 'No matching commands';
      results.replaceChildren(empty);
      return;
    }
    results.replaceChildren(...items.map(createRow));
  };

  const setActive = (next) => {
    if (!items.length) return;
    active = (next + items.length) % items.length;
    [...refs().results.children].forEach((row, index) => {
      row.classList.toggle('active', index === active);
    });
    refs().results.children[active].scrollIntoView({ block: 'nearest' });
  };

  const run = (index) => {
    const command = items[index];
    if (!command || (command.disabled && command.disabled())) return;
    close();
    Commands.run(command.id);
  };

  const open = (query = '') => {
    const { root, input } = refs();
    root.hidden = false;
    input.value = query;
    active = 0;
    render();
    input.focus();
    input.select();
  };

  const close = () => { refs().root.hidden = true; };

  const toggle = (query = '') => {
    if (refs().root.hidden) open(query);
    else close();
  };

  const init = () => {
    const { root, input } = refs();
    input.oninput = () => { active = 0; render(); };
    input.onkeydown = (event) => {
      if (event.key === 'ArrowDown') { event.preventDefault(); setActive(active + 1); }
      else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(active - 1); }
      else if (event.key === 'Enter') { event.preventDefault(); run(active); }
      else if (event.key === 'Escape') { event.preventDefault(); close(); }
    };
    root.onkeydown = (event) => { if (event.key === 'Escape') close(); };
    root.onmousedown = (event) => { if (event.target === root) close(); };
    Utils.$('#cmd').onclick = () => open();
  };

  return { init, open, close, toggle };
})();
