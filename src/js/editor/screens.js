/** Screen tabs: add, rename, delete and switch pages. */
const Screens = (() => {
  const goTo = (index, noFlush) => {
    if (!noFlush) State.flush();
    const S = State.data.S;
    S.cur = index;
    const page = S.pages[index];
    S.scr = page.scr;
    S.nodes = page.nodes;
    State.data.sel = 'scr';
    Canvas.render();
    Inspector.render();
    if (!State.data.play) State.commit();
  };

  const render = () => {
    const bar = Utils.$('#pages');
    bar.replaceChildren();
    const S = State.data.S;

    S.pages.forEach((page, index) => {
      const button = document.createElement('button');
      button.textContent = page.name;
      button.className = index === S.cur ? 'pri' : '';
      button.onclick = () => goTo(index);
      bar.appendChild(button);
    });

    const add = document.createElement('button');
    add.title = 'Add a screen';
    add.append(Utils.icon('plus'), document.createTextNode('Screen'));
    add.onclick = () => {
      State.flush();
      S.pages.push({
        name: 'screen' + (S.pages.length + 1),
        scr: { bg: '#ffffff', bg2: '#cccccc', grad: 0, dir: 'v', s1: 0, s2: 100 },
        nodes: []
      });
      goTo(S.pages.length - 1);
    };
    bar.appendChild(add);

    const name = document.createElement('input');
    name.type = 'text';
    name.value = S.pages[S.cur].name;
    name.style.width = '110px';
    name.title = 'Screen name';
    name.oninput = () => {
      S.pages[S.cur].name = Utils.pid(name.value) || 'screen';
    };
    name.onchange = () => {
      State.commit();
      render();
    };
    bar.appendChild(name);

    if (S.pages.length > 1) {
      const remove = document.createElement('button');
      remove.title = 'Delete the current screen';
      remove.append(Utils.icon('trash'), document.createTextNode('Delete'));
      remove.onclick = () => {
        S.pages.splice(S.cur, 1);
        goTo(0, 1);
      };
      bar.appendChild(remove);
    }
  };

  return { render, goTo };
})();
