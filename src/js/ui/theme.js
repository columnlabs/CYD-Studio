/** Light/dark theme toggle, persisted independently of the project data. */
const Theme = (() => {
  const KEY = 'cyd-theme';

  const button = () => Utils.$('#theme-toggle');

  const effective = () => document.documentElement.dataset.theme ||
    (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

  const updateButton = () => {
    const element = button();
    if (!element) return;
    const dark = effective() === 'dark';
    const use = element.querySelector('use');
    if (use) use.setAttribute('href', dark ? '#i-sun' : '#i-moon');
    element.title = dark ? 'Switch to light theme' : 'Switch to dark theme';
    element.setAttribute('aria-label', element.title);
  };

  const apply = (mode, save = false) => {
    if (mode) document.documentElement.dataset.theme = mode;
    else delete document.documentElement.dataset.theme;
    if (save) {
      try { localStorage.setItem(KEY, mode || ''); } catch { /* storage disabled */ }
    }
    updateButton();
  };

  const toggle = () => {
    const next = effective() === 'dark' ? 'light' : 'dark';
    apply(next, true);
    Utils.st(next + ' theme');
  };

  const init = () => {
    let saved = '';
    try { saved = localStorage.getItem(KEY) || ''; } catch { /* storage disabled */ }
    apply(saved || null);
    if (button()) button().onclick = toggle;
  };

  return { init, toggle, apply, effective };
})();
