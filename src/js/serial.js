/** Web Serial / MicroPython REPL connection and project deployment. */
const Serial = (() => {
  let port;
  let writer;
  let reader;
  let buffer = '';

  const log = (text) => {
    buffer += text;
    const output = Utils.$('#cout');
    output.textContent = buffer.slice(-5000);
    output.scrollTop = 1e9;
  };

  const transmit = async (text) => {
    const bytes = new TextEncoder().encode(text);
    for (let i = 0; i < bytes.length; i += 128) {
      await writer.write(bytes.subarray(i, i + 128));
      await Utils.sleep(4);
    }
  };

  const connect = async () => {
    if (port) return;
    if (!navigator.serial) throw new Error('Web Serial is not available in this view; use Download .zip');
    port = await navigator.serial.requestPort();
    await port.open({ baudRate: 115200 });
    writer = port.writable.getWriter();
    const decoder = new TextDecoderStream();
    port.readable.pipeTo(decoder.writable);
    reader = decoder.readable.getReader();
    (async () => {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        log(value);
      }
    })();
  };

  const waitFor = async (text, from, timeout) => {
    const started = Date.now();
    while (!buffer.slice(from).includes(text)) {
      if (Date.now() - started > timeout) throw new Error('device timeout');
      await Utils.sleep(15);
    }
  };

  const exec = async (command) => {
    const from = buffer.length;
    await transmit(command + '\x04');
    await waitFor('\x04>', from, 20000);
  };

  const writeFile = async (name, data) => {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    await exec(`import binascii\nf=open(${JSON.stringify(name)},'wb')`);
    for (let i = 0; i < bytes.length; i += 768) {
      const chunk = String.fromCharCode(...bytes.subarray(i, i + 768));
      await exec(`f.write(binascii.a2b_base64('${btoa(chunk)}'))`);
    }
    await exec('f.close()');
  };

  const deploy = async () => {
    try {
      await connect();
      Utils.st('connecting');
      await transmit('\x03\x03');
      await Utils.sleep(300);
      const from = buffer.length;
      await transmit('\x01');
      await waitFor('>', from, 4000);
      for (const [name, data] of PythonCodegen.projectFiles()) {
        Utils.st('uploading ' + name);
        await writeFile(name, data);
      }
      await transmit('\x02');
      await Utils.sleep(150);
      await transmit('\x04');
      Utils.st('deployed, rebooting');
    } catch (error) {
      Utils.st(error.message || String(error));
    }
  };

  const init = () => {
    Utils.$('#dp').onclick = deploy;
    Utils.$('#cn').onclick = () =>
      connect().then(() => Utils.st('connected')).catch((error) => Utils.st(error.message || String(error)));
    Utils.$('#rs').onclick = async () => {
      try { await connect(); await transmit('\x03\x04'); }
      catch (error) { Utils.st(error.message || String(error)); }
    };
    Utils.$('#ir').onclick = async () => {
      try { await connect(); await transmit('\x03\x03'); }
      catch (error) { Utils.st(error.message || String(error)); }
    };
    Utils.$('#cin').onkeydown = (event) => {
      if (event.key === 'Enter' && port) {
        transmit(event.target.value + '\r\n');
        event.target.value = '';
      }
    };
  };

  return { init, connect, deploy };
})();
