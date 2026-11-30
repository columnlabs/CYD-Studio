/** Bootstrap: initialise modules in dependency order and render the first frame. */
(() => {
  State.init();
  Images.init();
  Board.init();
  AppCode.init();
  PythonCodegen.init();
  Skeuomorph.init();
  Playback.init();
  Toolbar.init();
  Navigation.init();
  Interaction.init();
  Shortcuts.init();
  Serial.init();
  Tabs.init();

  Canvas.render();
  Inspector.render();
})();
