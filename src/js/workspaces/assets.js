/**
 * Assets workspace: image/font/media inventory, conversion settings,
 * flash/RAM memory budget, and preview.
 */
const AssetManager = (() => {
  let selectedId = null;
  let bound = false;
  const FLASH_BUDGET_KB = 1536;

  const esc = (v) => Utils.esc(String(v ?? ''));

  const allAssets = () => {
    const out = [];
    if (typeof Images !== 'undefined' && Images.store) {
      for (const [id, dataUrl] of Object.entries(Images.store)) {
        out.push({ id, kind: 'image', bytes: Math.round(dataUrl.length * 0.75), dataUrl });
      }
    }
    const extra = State.data.S?.assets || {};
    if (Array.isArray(extra.fonts)) {
      extra.fonts.forEach((f) => out.push({ id: f.name, kind: 'font', bytes: f.bytes || 24576, meta: f }));
    }
    return out;
  };

  const renderList = () => {
    const host = Utils.$('#asset-list');
    if (!host) return;
    const items = allAssets();
    if (!selectedId && items.length) selectedId = items[0].id;
    host.innerHTML = items.length
      ? items.map((a) => `
          <button class="asset-card${a.id === selectedId ? ' on' : ''}" data-asset-id="${esc(a.id)}">
            ${a.dataUrl ? `<img src="${a.dataUrl}" alt="${esc(a.id)}">` : '<div style="height:64px;display:flex;align-items:center;justify-content:center;background:#0e0e11;color:var(--mute);font-size:11px">FONT</div>'}
            <span>${esc(a.id)} (${Math.max(1, Math.round(a.bytes / 1024))} KB)</span>
          </button>`).join('')
      : '<div class="hint" style="padding:8px">No assets yet. Click + to import images or fonts.</div>';
    host.querySelectorAll('[data-asset-id]').forEach((b) => {
      b.onclick = () => {
        selectedId = b.dataset.assetId;
        renderList();
        renderPreview();
      };
    });
  };

  const renderPreview = () => {
    const host = Utils.$('#asset-preview');
    if (!host) return;
    const item = allAssets().find((a) => a.id === selectedId);
    if (!item) {
      host.innerHTML = '<div class="hint" style="padding:16px">Select an asset to preview.</div>';
      return;
    }
    if (item.kind === 'image' && item.dataUrl) {
      host.innerHTML = `<img src="${item.dataUrl}" alt="${esc(item.id)}" style="max-width:100%;max-height:240px;border-radius:6px"><div class="hint" style="margin-top:8px">${esc(item.id)} · ${Math.round(item.bytes / 1024)} KB</div>`;
    } else {
      host.innerHTML = `<div class="hint" style="padding:16px">Font asset: <strong>${esc(item.id)}</strong> (${Math.round(item.bytes / 1024)} KB)</div>`;
    }
  };

  const renderSettings = () => {
    const host = Utils.$('#asset-settings');
    if (!host) return;
    const S = State.data.S || {};
    const cfg = S.settings || (S.settings = State.defaultSettings());
    host.innerHTML = `
      <label class="insp-field"><span>JPEG quality (%)</span><input id="as-q" type="number" min="10" max="100" value="${cfg.imageQuality || 75}"></label>
      <label class="insp-field"><span>Default downscale</span><input id="as-ds" type="number" min="1" max="4" value="${cfg.downscale || 1}"></label>`;
    Utils.$('#as-q')?.addEventListener('change', (e) => {
      cfg.imageQuality = Math.max(10, Math.min(100, +e.target.value || 75));
      State.commit();
    });
    Utils.$('#as-ds')?.addEventListener('change', (e) => {
      cfg.downscale = Math.max(1, Math.min(4, +e.target.value || 1));
      State.commit();
    });
  };

  const renderFonts = () => {
    const host = Utils.$('#font-tools');
    if (!host) return;
    host.innerHTML = `
      <div class="hint" style="margin-bottom:6px">Built-in LVGL Montserrat sizes: 12, 14, 16, 20, 24</div>
      <button id="font-add-preset">Add custom font entry</button>`;
    Utils.$('#font-add-preset')?.addEventListener('click', () => {
      const name = prompt('Font name (e.g. roboto_18)', 'roboto_18');
      if (!name) return;
      const S = State.data.S;
      if (!S.assets) S.assets = { fonts: [], audio: [] };
      if (!Array.isArray(S.assets.fonts)) S.assets.fonts = [];
      S.assets.fonts.push({ name, size: 18, bytes: 18432 });
      State.commit();
      render();
    });
  };

  const renderBudget = () => {
    const host = Utils.$('#asset-budget');
    if (!host) return;
    const totalKb = Math.round(allAssets().reduce((n, a) => n + a.bytes, 0) / 1024);
    const pct = Math.min(100, Math.round((totalKb / FLASH_BUDGET_KB) * 100));
    host.innerHTML = `
      <div class="row" style="justify-content:space-between;font-size:11px"><span>Flash asset budget</span><span>${totalKb} / ${FLASH_BUDGET_KB} KB (${pct}%)</span></div>
      <div class="budget-bar"><i class="${pct > 85 ? 'over' : ''}" style="width:${pct}%"></i></div>`;
  };

  const render = () => {
    renderList();
    renderSettings();
    renderFonts();
    renderPreview();
    renderBudget();
  };

  const init = () => {
    if (bound) return;
    bound = true;
    const btn = Utils.$('#asset-import-btn');
    const inp = Utils.$('#asset-import');
    if (btn && inp) {
      btn.onclick = () => inp.click();
      inp.onchange = async () => {
        const files = [...(inp.files || [])];
        inp.value = '';
        for (const f of files) {
          if (f.type.startsWith('image/') && typeof Images !== 'undefined') {
            const reader = new FileReader();
            reader.onload = () => {
              const id = f.name.replace(/\.[^.]+$/, '').replace(/\W+/g, '_');
              Images.store[id] = reader.result;
              Images.load(id);
              Images.save();
              selectedId = id;
              render();
            };
            reader.readAsDataURL(f);
          }
        }
      };
    }
    Utils.$('#asset-delete')?.addEventListener('click', () => {
      if (!selectedId) return;
      if (typeof Images !== 'undefined' && Images.store[selectedId]) {
        delete Images.store[selectedId];
        Images.save();
      } else if (State.data.S?.assets?.fonts) {
        State.data.S.assets.fonts = State.data.S.assets.fonts.filter((f) => f.name !== selectedId);
        State.commit();
      }
      selectedId = null;
      render();
    });
  };

  return { init, render };
})();
