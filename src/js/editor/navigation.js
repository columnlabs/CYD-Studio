/** Activity rail: switch sidebar stages and focus the output dock. */
const Navigation = (() => {
  let lastPanel = 'insert';

  const activities = () => document.querySelectorAll('.activity');

  const activate = (name, scrollToOutput = false) => {
    activities().forEach((button) => {
      const on = button.dataset.panel === name;
      button.classList.toggle('on', on);
      button.setAttribute('aria-pressed', String(on));
    });

    const dock = Utils.$('#output');
    dock.classList.toggle('focus', name === 'output');

    if (name === 'output') {
      // The dock is always visible; keep the last sidebar stage available beside it.
      if (scrollToOutput) dock.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }

    lastPanel = name;
    document.querySelectorAll('[data-panel-body]').forEach((section) => {
      section.hidden = section.dataset.panelBody !== name;
    });
  };

  const init = () => {
    activities().forEach((button) => {
      button.onclick = () => activate(button.dataset.panel, button.dataset.panel === 'output');
    });
    activate(lastPanel);
  };

  return { init, activate };
})();
