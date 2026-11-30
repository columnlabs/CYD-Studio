/** Code panel tabs, JSON project loading, clipboard copy and ZIP download. */
const Tabs = (() => {
  const PANELS = { 1: 'code', 2: 'pj', 3: 'appw', 4: 'mainpy', 5: 'cfg', 6: 'con', 7: 'asp' };
  let current = 1;

  const select = (number) => {
    current = number;
    for (const key in PANELS) {
      Utils.$('#' + PANELS[key]).hidden = +key !== number;
      Utils.$('#t' + key).className = +key === number ? 'on' : '';
    }
    if (number === 2) Utils.$('#pjt').value = JSON.stringify(State.data.S, null, 1);
    if (number === 4) Utils.$('#mainpy').textContent = Templates.MAIN;
    if (number === 7) Utils.$('#asp').textContent = PythonCodegen.assetSource();
    if (number === 5) Board.render();
  };

  const currentText = () => ({
    1: () => Utils.$('#code').textContent,
    2: () => Utils.$('#pjt').value,
    3: () => AppCode.source(),
    4: () => Templates.MAIN,
    5: () => Board.generate(),
    6: () => Utils.$('#cout').textContent,
    7: () => PythonCodegen.assetSource()
  })[current]();

  const init = () => {
    for (const key in PANELS) Utils.$('#t' + key).onclick = () => select(+key);

    Utils.$('#ap').onclick = () => {
      try {
        State.load(Utils.$('#pjt').value);
        State.commit();
      } catch {
        Utils.$('#ap').textContent = 'Invalid JSON';
      }
      setTimeout(() => { Utils.$('#ap').textContent = 'Load JSON'; }, 1500);
    };

    Utils.$('#cp').onclick = async (event) => {
      try {
        await navigator.clipboard.writeText(currentText());
        event.target.textContent = 'Copied';
      } catch {
        event.target.textContent = 'Select and copy manually';
      }
      setTimeout(() => { event.target.textContent = 'Copy'; }, 1500);
    };

    Utils.$('#zp').onclick = async () => {
      try {
        const module = await claude.use('downloads');
        if (!module) throw new Error('unavailable');
        await module.save({ filename: 'cyd-project.zip', data: Zip.create(PythonCodegen.projectFiles()) });
      } catch {
        Utils.st('Download unavailable here');
      }
    };
  };

  return { init, select, currentText };
})();
