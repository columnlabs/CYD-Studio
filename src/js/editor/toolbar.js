/** Header and palette buttons: create elements, presets and history controls. */
const Toolbar = (() => {
  const PRESET_ICONS = {
    'Step button': 'pointer',
    'Lock slider': 'sliders',
    'Nav bar': 'layers',
    'Status bar': 'screen'
  };

  const init = () => {
    document.querySelectorAll('[data-add]').forEach((button) => {
      button.onclick = () => State.add(State.mk(button.dataset.add, 20, 20));
    });

    for (const [name, build] of Object.entries(State.PRESETS)) {
      const button = document.createElement('button');
      button.className = 'chip';
      button.append(
        Utils.icon(PRESET_ICONS[name] || 'sparkle'),
        Object.assign(document.createElement('span'), { textContent: name })
      );
      button.onclick = () => {
        const nodes = build();
        State.data.S.nodes.push(...nodes);
        State.select(nodes[0].id);
        State.commit();
      };
      Utils.$('#pre').appendChild(button);
    }

    Utils.$('#undo').onclick = State.undo;
    Utils.$('#redo').onclick = State.redo;
    Utils.$('#dup').onclick = State.duplicate;
    Utils.$('#del').onclick = State.remove;
    Utils.$('#up').onclick = () => State.moveLayer(1);
    Utils.$('#dn').onclick = () => State.moveLayer(-1);

    Utils.$('#grid').onchange = (event) => { State.data.grid = +event.target.value; };
    Utils.$('#zoom').onchange = (event) => {
      State.data.zoom = +event.target.value;
      Canvas.render();
    };
  };

  return { init };
})();
