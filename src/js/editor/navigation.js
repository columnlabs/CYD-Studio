/** Sidebar tabs: switch between Widgets, Presets and Layers panels. */
const Navigation = (() => {
  const PANEL_MAP = { insert: 'widgets', style: 'widgets', widgets: 'widgets', presets: 'presets', layers: 'layers' };
  let lastPanel = 'widgets';

  const tabs = () => document.querySelectorAll('.sidebar-tab, .activity');

  const activate = (name, scrollToOutput = false) => {
    if (name === 'output') {
      // Code lives in the Code workspace; the bottom dock is REPL-only.
      if (typeof Workspaces !== 'undefined') Workspaces.activate('code');
      return;
    }
    const panel = PANEL_MAP[name] || name || 'widgets';
    lastPanel = panel;
    tabs().forEach((button) => {
      const on = button.dataset.panel === panel;
      button.classList.toggle('on', on);
      button.setAttribute('aria-selected', String(on));
    });
    document.querySelectorAll('[data-panel-body]').forEach((section) => {
      section.hidden = section.dataset.panelBody !== panel;
    });
  };

  const init = () => {
    tabs().forEach((button) => {
      button.onclick = () => activate(button.dataset.panel, button.dataset.panel === 'output');
    });
    activate(lastPanel);
  };

  return { init, activate };
})();
