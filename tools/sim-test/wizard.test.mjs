import { boot, waitBtn, sleep, modalText } from './run.mjs';
const fail = []; const check = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail.push(m); };

// A: Esc during the test restores main.py
{
  const { w, board } = await boot();
  w.eval('BoardWizard.launch()'); await sleep(100);
  (await waitBtn(w, 'Connect', 5000)).click();
  (await waitBtn(w, 'Start display test', 60000)).click();
  await sleep(1500);
  check(board.fs.has('main.py.cydwiz') && !board.fs.has('main.py'), 'A: main.py parked while wizard runs');
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' })); w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' }));
  await sleep(9000);
  check(board.fs.has('main.py') && !board.fs.has('main.py.cydwiz'), 'A: Esc restores main.py');
  check(w.eval('localStorage.getItem("cyd-wizard-parked")') === null, 'A: crash flag cleared');
}
// B: blank -> next board; st7789 driver uploaded; rotation/invert variants
{
  const { w, board } = await boot();
  w.eval('BoardWizard.launch()'); await sleep(100);
  (await waitBtn(w, 'Connect', 5000)).click();
  (await waitBtn(w, 'Start display test', 60000)).click();
  (await waitBtn(w, 'Blank', 60000)).click(); await sleep(300);           // board 1 (ili9341) blank -> board 2 (st7789)
  (await waitBtn(w, 'Colours inverted', 60000)).click(); await sleep(300);
  (await waitBtn(w, 'Mirrored / rotated', 60000)).click(); await sleep(300);
  (await waitBtn(w, 'Looks right', 60000)).click();
  check(board.fs.has('st7789.py') && board.fs.has('_st7789_init_type1.py'), 'B: st7789 driver + init uploaded');
  const last = board.tests.at(-1);
  console.log('   tests:', JSON.stringify(board.tests.map(t => [t.driver, t.inv, t.deg, t.rot])));
  check(last.driver === 'st7789' && last.inv && last.deg === '270', 'B: variant carried inversion + rotation index');
  (await waitBtn(w, 'Save & continue', 10000)).click();
  (await waitBtn(w, 'Save to project', 10000)).click();
  await sleep(6000);
  const gen = w.eval('Board.generate()');
  check(/import st7789/.test(gen) && /display\.set_params\(0x21\)/.test(gen) && /DISPLAY_ROTATION\._270/.test(gen), 'B: generated lv_config matches the tested config');
  check(/import xpt2046/.test(gen), 'B: touch code emitted after wizard save');
  check(board.fs.has('main.py'), 'B: main.py restored');
}
// C: leftover main.py.cydwiz from a crashed run is healed at start
{
  const { w, board } = await boot({ files: { 'boot.py': '', 'main.py.cydwiz': 'generated' } });
  w.eval('BoardWizard.launch()'); await sleep(100);
  (await waitBtn(w, 'Connect', 5000)).click();
  (await waitBtn(w, 'Start display test', 60000)).click();
  (await waitBtn(w, 'Cancel', 5000)).click();
  await sleep(9000);
  check(board.fs.has('main.py') && !board.fs.has('main.py.cydwiz'), 'C: stranded main.py recovered');
}
// D: firmware without LVGL
{
  const { w } = await boot({ firmware: { lvgl: false } });
  w.eval('BoardWizard.launch()'); await sleep(100);
  (await waitBtn(w, 'Connect', 5000)).click();
  await waitBtn(w, 'Select manually', 60000);
  check(/no LVGL/.test(modalText(w)), 'D: clear message when firmware lacks LVGL');
  (await waitBtn(w, 'Close', 5000)).click(); await sleep(3000);
}
console.log(fail.length ? 'FAILURES: ' + fail.join(' | ') : 'ALL PASS');
process.exit(0);
