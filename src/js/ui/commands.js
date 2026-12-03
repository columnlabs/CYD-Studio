/** Shared command registry used by the palette and context menus. */
const Commands = (() => {
  const click = (selector) => {
    const element = Utils.$(selector);
    if (element) element.click();
  };

  const runPreset = (name) => {
    const button = [...document.querySelectorAll('#pre button')]
      .find((element) => element.textContent.trim() === name);
    if (button) button.click();
  };

  const presetCommands = () => Object.keys(State.PRESETS).map((name) => ({
    id: 'preset-' + Utils.pid(name),
    title: 'Preset: ' + name,
    group: 'Insert',
    icon: 'box',
    keywords: 'preset ' + name.toLowerCase(),
    run: () => runPreset(name)
  }));

  const all = () => [
    { id: 'palette', title: 'Command palette', group: 'View', icon: 'command', shortcut: 'Ctrl K',
      keywords: 'search actions commands', run: () => CommandPalette.open() },
    { id: 'quick-open', title: 'Quick open file', group: 'View', icon: 'search', shortcut: 'Ctrl P',
      keywords: 'file open vfs', run: () => typeof CodeWorkspace !== 'undefined' && CodeWorkspace.quickOpen() },
    { id: 'open-docs', title: 'Offline API Reference', group: 'Help', icon: 'code',
      keywords: 'docs help reference lvgl api', run: () => typeof Docs !== 'undefined' && Docs.open() },
    { id: 'tutorial-restart', title: 'Restart tutorial', group: 'Help', icon: 'sparkle',
      keywords: 'tutorial guide walkthrough', run: () => typeof Tutorial !== 'undefined' && Tutorial.restart() },
    { id: 'open-settings', title: 'Studio Settings', group: 'View', icon: 'sliders',
      keywords: 'settings theme grid reset', run: () => typeof SettingsModal !== 'undefined' && SettingsModal.open() },

    { id: 'undo', title: 'Undo', group: 'Edit', icon: 'undo', shortcut: 'Ctrl Z',
      disabled: () => State.data.hist.length <= 1, run: State.undo },
    { id: 'redo', title: 'Redo', group: 'Edit', icon: 'redo', shortcut: 'Ctrl Y',
      disabled: () => !State.data.fut.length, run: State.redo },
    { id: 'duplicate', title: 'Duplicate selection', group: 'Edit', icon: 'copy', shortcut: 'Ctrl D',
      disabled: () => !State.current(), run: State.duplicate },
    { id: 'delete', title: 'Delete selection', group: 'Edit', icon: 'trash', shortcut: 'Delete',
      disabled: () => !State.current(), run: State.remove },
    { id: 'raise', title: 'Raise layer', group: 'Arrange', icon: 'up',
      disabled: () => !State.current(), run: () => State.moveLayer(1) },
    { id: 'lower', title: 'Lower layer', group: 'Arrange', icon: 'down',
      disabled: () => !State.current(), run: () => State.moveLayer(-1) },

    { id: 'select-screen', title: 'Select screen', group: 'Edit', icon: 'screen',
      run: () => State.select('scr') },

    { id: 'add-box', title: 'Add box', group: 'Insert', icon: 'box',
      run: () => click('[data-add="box"]') },
    { id: 'add-label', title: 'Add label', group: 'Insert', icon: 'type',
      run: () => click('[data-add="label"]') },
    { id: 'add-button', title: 'Add button', group: 'Insert', icon: 'pointer',
      run: () => click('[data-add="button"]') },
    { id: 'add-image', title: 'Add image', group: 'Insert', icon: 'image',
      run: () => click('[data-add="image"]') },
    { id: 'add-slider', title: 'Add slider', group: 'Insert', icon: 'sliders',
      run: () => click('[data-add="slider"]') },
    { id: 'add-switch', title: 'Add switch', group: 'Insert', icon: 'toggle',
      run: () => click('[data-add="switch"]') },
    { id: 'add-checkbox', title: 'Add checkbox', group: 'Insert', icon: 'check-square',
      run: () => click('[data-add="checkbox"]') },
    { id: 'add-bar', title: 'Add progress bar', group: 'Insert', icon: 'bar',
      run: () => click('[data-add="bar"]') },
    { id: 'add-arc', title: 'Add arc gauge', group: 'Insert', icon: 'arc',
      run: () => click('[data-add="arc"]') },
    { id: 'add-spinner', title: 'Add spinner', group: 'Insert', icon: 'spinner',
      run: () => click('[data-add="spinner"]') },

    { id: 'align-left', title: 'Align left', group: 'Arrange', icon: 'align-left', shortcut: 'Alt A',
      disabled: () => !State.current(), run: () => State.align('left') },
    { id: 'align-hcenter', title: 'Align horizontal centers', group: 'Arrange', icon: 'align-hcenter', shortcut: 'Alt H',
      disabled: () => !State.current(), run: () => State.align('hcenter') },
    { id: 'align-right', title: 'Align right', group: 'Arrange', icon: 'align-right', shortcut: 'Alt D',
      disabled: () => !State.current(), run: () => State.align('right') },
    { id: 'align-top', title: 'Align top', group: 'Arrange', icon: 'align-top', shortcut: 'Alt W',
      disabled: () => !State.current(), run: () => State.align('top') },
    { id: 'align-vcenter', title: 'Align vertical centers', group: 'Arrange', icon: 'align-vcenter', shortcut: 'Alt V',
      disabled: () => !State.current(), run: () => State.align('vcenter') },
    { id: 'align-bottom', title: 'Align bottom', group: 'Arrange', icon: 'align-bottom', shortcut: 'Alt S',
      disabled: () => !State.current(), run: () => State.align('bottom') },
    { id: 'align-center', title: 'Center on screen', group: 'Arrange', icon: 'fit',
      disabled: () => !State.current(), run: () => State.align('center') },

    { id: 'zoom-in', title: 'Zoom in', group: 'View', icon: 'plus', shortcut: 'Ctrl +',
      run: () => Toolbar.stepZoom(1) },
    { id: 'zoom-out', title: 'Zoom out', group: 'View', icon: 'minus', shortcut: 'Ctrl -',
      run: () => Toolbar.stepZoom(-1) },
    { id: 'zoom-fit', title: 'Zoom to fit', group: 'View', icon: 'fit', shortcut: 'Shift 1',
      run: () => Canvas.fitZoom() },
    { id: 'grid-toggle', title: 'Toggle pixel grid', group: 'View', icon: 'grid', shortcut: "Ctrl '",
      run: Toolbar.toggleGrid },
    { id: 'theme-toggle', title: 'Toggle light / dark theme', group: 'View', icon: 'moon',
      keywords: 'dark mode appearance', run: Theme.toggle },

    { id: 'view-widgets', title: 'Show Widgets panel', group: 'Navigate', icon: 'box',
      run: () => Navigation.activate('widgets') },
    { id: 'view-presets', title: 'Show Presets panel', group: 'Navigate', icon: 'layers',
      run: () => Navigation.activate('presets') },
    { id: 'view-layers', title: 'Show Layers panel', group: 'Navigate', icon: 'layers',
      run: () => Navigation.activate('layers') },
    { id: 'view-code', title: 'Open Code workspace', group: 'Navigate', icon: 'code',
      run: () => Navigation.activate('output') },
    { id: 'toggle-orientation', title: 'Toggle orientation', group: 'View', icon: 'rotate',
      keywords: 'portrait landscape', run: () => { if (typeof State.toggleOrientation === 'function') State.toggleOrientation(); } },
    { id: 'home', title: 'Go to projects home', group: 'Project', icon: 'home',
      keywords: 'projects list manage', run: () => { if (typeof Projects !== 'undefined') { Projects.saveCurrent(true); Projects.showHome(); } } },
    { id: 'new-project', title: 'New project', group: 'Project', icon: 'plus',
      keywords: 'create', run: () => { if (typeof Projects !== 'undefined') Projects.createProject(); } },

    { id: 'connect', title: 'Connect board', group: 'Run', icon: 'plug',
      keywords: 'serial repl usb port', run: () => click('#connect-btn') },
    { id: 'detect-board', title: 'Detect board', group: 'Hardware', icon: 'search',
      keywords: 'detect probe board setup wizard', run: () => { if (typeof Workspaces !== 'undefined') Workspaces.activate('hardware'); const btn = document.getElementById('hw-detect-board'); if (btn) btn.click(); } },
    { id: 'run', title: 'Run on board', group: 'Run', icon: 'play',
      keywords: 'deploy reset sync', run: () => click('#ib-run-btn') },
    { id: 'deploy', title: 'Sync files to board', group: 'Run', icon: 'deploy',
      keywords: 'deploy upload changed', run: () => { if (typeof Serial !== 'undefined') Serial.syncNow(false).catch(() => {}); } },
    { id: 'sync-force', title: 'Force full resync', group: 'Run', icon: 'deploy',
      keywords: 'deploy upload all manifest', run: () => { if (typeof Serial !== 'undefined') Serial.syncNow(true).catch(() => {}); } },
    { id: 'stop', title: 'Stop running program', group: 'Run', icon: 'stop',
      keywords: 'interrupt ctrl-c cancel', run: () => { if (typeof Serial !== 'undefined') Serial.stop().catch(() => {}); } },
    { id: 'copy', title: 'Copy console output', group: 'Run', icon: 'clipboard',
      run: () => click('#cp') },
    { id: 'download-zip', title: 'Download project .zip', group: 'Run', icon: 'download',
      run: () => { if (typeof Tabs !== 'undefined') Tabs.downloadZip(); } },
    { id: 'export-cyd', title: 'Export .cyd project', group: 'Run', icon: 'download',
      keywords: 'save cyd archive assets', run: () => { if (typeof Tabs !== 'undefined') Tabs.exportCyd().catch(() => {}); } },
    { id: 'import-cyd', title: 'Import .cyd project', group: 'Run', icon: 'plus',
      keywords: 'open cyd archive assets', run: () => { if (typeof Tabs !== 'undefined') Tabs.importDialog(); } },
    { id: 'project-settings', title: 'Open project settings', group: 'Run', icon: 'tag',
      run: () => { if (typeof Workspaces !== 'undefined') Workspaces.activate('project'); } }
  ].concat(presetCommands());

  const find = (id) => all().find((command) => command.id === id);

  const run = (id) => {
    const command = find(id);
    if (!command || (command.disabled && command.disabled())) return;
    command.run();
  };

  return { all, find, run };
})();
