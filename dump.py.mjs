import './smoke.mjs';
import vm from 'node:vm';
const files = vm.runInThisContext('PythonCodegen.projectFiles()');
console.log('NAMES', files.map((f) => f[0]));
for (const [name, data] of files) {
  if (name === 'scr_main.py' || name === 'ui.py') {
    console.log('===== ' + name + ' =====');
    console.log(typeof data === 'string' ? data : '(binary)');
  }
}
