/* GTA6 离线地图 —— 主程序 */
(function () {
  'use strict';

  const BASE = new URL('./', location.href).href;
  const STORE_KEY = 'gta6map.state.v1';
  const BUNDLE_CACHE = 'gta6map-bundles-v1';
  const BOUNDS = [[-1.40625, 0], [0, 1.4061088354351563]];
  const IS_IOS = /iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const IS_STANDALONE = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // 独立于地图初始化、进度备份和离线包。
  const themeButton = $('theme-toggle');
  const root = document.documentElement;
  themeButton.setAttribute('aria-pressed', String(root.dataset.theme === 'light'));
  themeButton.onclick = () => {
    const light = root.dataset.theme !== 'light';
    root.dataset.theme = light ? 'light' : 'dark';
    themeButton.setAttribute('aria-pressed', String(light));
    document.querySelector('meta[name="theme-color"]').content = light ? '#f8fafc' : '#211829';
    try { localStorage.setItem('gta6map.theme', root.dataset.theme); } catch (_) {}
  };

  // ---------- 本地状态 ----------
  const state = loadState();
  function loadState() {
    const def = { hidden: {}, collected: {}, hideCollected: false, labels: true, size: 1, open: {}, collapsed: {}, view: null, initialized: false };
    try { return Object.assign(def, JSON.parse(localStorage.getItem(STORE_KEY) || '{}')); } catch (e) { return def; }
  }
  let saveTimer = null;
  function persistState() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (_) { toast('无法保存：本机存储不可用'); }
  }
  function saveState() {
    clearTimeout(saveTimer); saveTimer = setTimeout(persistState, 150);
  }
  window.addEventListener('pagehide', persistState);
  document.addEventListener('visibilitychange', () => { if(document.hidden) persistState(); });

  let toastTimer = null;
  function toast(msg, ms = 2600) {
    const t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
  }

  // ---------- 数据 ----------
  let DATA, S, features = [];
  const fidByKey = new Map(), idsByCategory = [], sameCard = new Map();
  let migration = {};
  function migrate(collected) {
    const out = Object.create(null);
    for (const [key, value] of Object.entries(collected || {})) {
      if (!value) continue;
      const current = fidByKey.has(key) ? key : (migration[key] || key);
      for (const id of sameCard.get(current) || [current]) out[id] = 1;
    }
    return out;
  }

  async function loadData() {
    const res = await fetch('data/map.json');
    if (!res.ok) throw new Error('地图数据加载失败');
    DATA = await res.json();
    S = DATA.strings;
    const mr = await fetch('data/key-migration.json');
    if (!mr.ok) throw new Error('旧版进度对照表未加载');
    migration = await mr.json();
    DATA.cats.forEach((c, ci) => {
      idsByCategory[ci] = [];
      const editions = new Map();
      c.markers.forEach((m, mi) => {
        fidByKey.set(m[6], features.length);
        idsByCategory[ci].push(features.length);
        if (c.group === 'collectible_cards') {
          const keys = editions.get(m[7]) || [];
          keys.push(m[6]); editions.set(m[7], keys); sameCard.set(m[6], keys);
        }
        features.push({
          type: 'Feature', id: features.length,
          properties: { r: m[8]?.r ?? -1, c: ci, m: mi, k: m[6], ic: c.icon, s: c.scale },
          geometry: { type: 'Point', coordinates: [m[0], m[1]] },
        });
      });
    });
    state.collected = migrate(state.collected);
    saveState();
    // 首次使用：默认只显示收集品/活动/彩蛋，数量巨大的“地点”“特殊载具”先隐藏
    if (!state.initialized) {
      DATA.sections.forEach((sec) => {
        if (sec.title === '地点' || sec.title === '特殊载具') {
          sec.groups.forEach((g) => g.cats.forEach((ci) => { state.hidden[DATA.cats[ci].key] = 1; }));
        }
      });
      state.initialized = true; saveState();
    }
  }
  const str = (i) => (i >= 0 ? S[i] : '');

  // ---------- 地图 ----------
  let map;
  function initMap() {
    const v = state.view;
    map = new maplibregl.Map({
      container: 'map',
      style: {
        version: 8,
        sources: {
          day: {
            type: 'raster', tileSize: 256, minzoom: 8, maxzoom: 15, bounds: [-1.40625, 0, 0, 1.4061088354351563],
            tiles: [BASE + 'tiles/day/{z}/{x}_{y}.jpg'],
            attribution: '地图画面 © Rockstar Games · 数据 GTAVIMap',
          },
        },
        layers: [
          { id: 'bg', type: 'background', paint: { 'background-color': '#4891a8' } },
          { id: 'day', type: 'raster', source: 'day', paint: { 'raster-fade-duration': 0 } },
        ],
      },
      center: v ? v.center : [-0.70, 0.67],
      zoom: v ? v.zoom : 9.6,
      minZoom: 8, maxZoom: 17.5,
      maxBounds: [[-1.9, -0.5], [0.5, 1.9]],
      dragRotate: false, pitchWithRotate: false, touchPitch: false,
      locale: {
        'Map.Title': '互动地图', 'NavigationControl.ZoomIn': '放大',
        'NavigationControl.ZoomOut': '缩小', 'Popup.Close': '关闭弹窗',
        'AttributionControl.ToggleAttribution': '显示或隐藏地图署名',
      },
      attributionControl: { compact: true },
    });
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    map.on('moveend', () => {
      const c = map.getCenter();
      state.view = { center: [+c.lng.toFixed(5), +c.lat.toFixed(5)], zoom: +map.getZoom().toFixed(2) };
      saveState();
    });
    // 缺失的瓦片（海面等）静默忽略
    map.on('error', (e) => { if (!(e && e.sourceId === 'day')) console.warn(e && e.error); });

    return new Promise((resolve) => map.on('load', resolve));
  }

  // ---------- 图标合成（与原站一致：按分类上色的底座 + 前景图案） ----------
  const iconData = new Map(); // name -> { url, image }
  const iconUrl = (name) => (iconData.get(name) || {}).url || ('icons/' + name + '.png');
  const loadImg = (src) => new Promise((resolve, reject) => {
    const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error(src)); i.src = src;
  });
  // 按亮度把图片染成指定颜色（保留透明度）
  function tint(img, hex) {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height), px = d.data;
    const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    for (let i = 0; i < px.length; i += 4) {
      const t = (px[i] + px[i + 1] + px[i + 2]) / 765;
      px[i] = Math.round(rgb[0] * t); px[i + 1] = Math.round(rgb[1] * t); px[i + 2] = Math.round(rgb[2] * t);
    }
    x.putImageData(d, 0, 0);
    return c;
  }
  async function composeIcon(name, cfg) {
    const def = cfg && cfg.icons[name];
    const color = (k) => (k ? (cfg.colors[k] || k) : null);
    const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
    let canvas;
    if (!def) {
      const img = await loadImg('icons/' + name + '.png');
      canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
      canvas.getContext('2d').drawImage(img, 0, 0);
    } else {
      const [fg, bg] = await Promise.all([
        loadImg('icons/' + def.sprite + '.png'),
        def.background ? loadImg('icons/' + def.background + '.png') : null,
      ]);
      canvas = document.createElement('canvas');
      canvas.width = canvas.height = 96;
      const ctx = canvas.getContext('2d');
      const scale = def.scale || (bg ? cfg.backgroundScale : 1);
      const draw = (img, hex) => {
        const src = isHex(hex) ? tint(img, hex) : img;
        const w = 96 * scale;
        ctx.drawImage(src, (96 - w) / 2, (96 - w) / 2, w, w);
      };
      if (bg) draw(bg, color(def.backgroundColor));
      draw(fg, color(def.foregroundColor || (bg ? cfg.foregroundColor : null)));
    }
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    iconData.set(name, {
      url: def ? canvas.toDataURL() : null,
      image: ctx.getImageData(0, 0, canvas.width, canvas.height),
    });
  }
  async function prepareIcons() {
    let cfg = null;
    try { cfg = await (await fetch('data/blip-config.json')).json(); } catch (e) { console.warn('图标配置加载失败'); }
    const names = [...new Set(DATA.cats.map((c) => c.icon))];
    await Promise.all(names.map((n) => composeIcon(n, cfg)
      .catch(() => composeIcon(n, null))            // 合成失败就用原始白色图标
      .catch(() => console.warn('图标加载失败', n))));
  }

  async function addMarkers() {
    iconData.forEach((v, name) => { if (!map.hasImage(name)) map.addImage(name, v.image); });
    map.addSource('markers', { type: 'geojson', data: { type: 'FeatureCollection', features } });
    map.addLayer({
      id: 'markers', type: 'symbol', source: 'markers',
      layout: {
        'icon-image': ['get', 'ic'],
        'icon-size': iconSize(),
        'icon-allow-overlap': true, 'icon-ignore-placement': true,
      },
      paint: { 'icon-opacity': ['case', ['boolean', ['feature-state', 'done'], false], 0.35, 1] },
    });
    features.forEach((f) => { if (state.collected[f.properties.k]) map.setFeatureState({ source: 'markers', id: f.id }, { done: true }); });
    applyFilter();

    map.on('click', 'markers', (e) => { const f = e.features && e.features[0]; if (f) openPopup(f.id, window.innerWidth <= 760); });
    map.on('mouseenter', 'markers', () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', 'markers', () => { map.getCanvas().style.cursor = ''; });
  }

  function applyFilter() {
    if (!map || !map.getLayer('markers')) return;
    const visible = DATA.cats.map((c, i) => (state.hidden[c.key] ? -1 : i)).filter((i) => i >= 0);
    const filter = ['all', ['in', ['get', 'c'], ['literal', visible]]];
    if ($('district').value !== '') filter.push(['==', ['get','r'], Number($('district').value)]);
    if (state.hideCollected) filter.push(['!', ['in', ['get', 'k'], ['literal', Object.keys(state.collected)]]]);
    map.setFilter('markers', filter); renderInView();
  }

  function applySize() {
    if (!map.getLayer('markers')) return;
    map.setLayoutProperty('markers', 'icon-size', iconSize());
  }

  // zoom 只能出现在最外层的 interpolate 里
  function iconSize() {
    const k = state.size;
    return ['interpolate', ['linear'], ['zoom'],
      8, ['*', ['get', 's'], 0.32 * k],
      11, ['*', ['get', 's'], 0.55 * k],
      14, ['*', ['get', 's'], 0.85 * k],
      16, ['*', ['get', 's'], 1.05 * k]];
  }

  // ---------- 区域名称 ----------
  const labelMarkers = [];
  function addLabels() {
    DATA.labels.forEach((l) => {
      const el = document.createElement('div');
      el.className = 'region-label ' + (l.imp || 'local');
      el.textContent = l.t;
      labelMarkers.push({ l, mk: new maplibregl.Marker({ element: el }).setLngLat([l.lng, l.lat]) });
    });
    map.on('zoomend', updateLabels);
    updateLabels();
  }
  const pinObjects = [];
  const validPins = pins => Array.isArray(pins) && pins.length <= 200 && pins.every(p => p && typeof p.name === 'string' && p.name.length > 0 && p.name.length <= 80 && Number.isFinite(p.lng) && Number.isFinite(p.lat) && Math.abs(p.lng)<2 && Math.abs(p.lat)<2);
  function renderPins() {
    pinObjects.splice(0).forEach(p=>p.remove());
    const box = $('personal-pins'); box.replaceChildren();
    if (!validPins(state.pins)) state.pins = [];
    state.pins.forEach((p,i) => {
      pinObjects.push(new maplibregl.Marker({color:'#a32e61'}).setLngLat([p.lng,p.lat]).setPopup(new maplibregl.Popup().setText(p.name)).addTo(map));
      const row = document.createElement('div'), go = document.createElement('button'), del = document.createElement('button');
      go.textContent = p.name; go.onclick = () => { closeMenu(); map.easeTo({center:[p.lng,p.lat], zoom:15}); };
      del.textContent = '删除'; del.setAttribute('aria-label',`删除标记：${p.name}`);
      del.onclick = () => { if(confirm(`删除「${p.name}」？`)){state.pins.splice(i,1); renderPins(); saveState();} };
      row.append(go,del); box.append(row);
    });
    if(!state.pins.length) box.textContent='暂无私人标记';
  }
  const inDistrict = f => $('district').value === '' || f.properties.r === Number($('district').value);
  function districtStats() {
    const box=$('district-stats');
    if ($('district').value === '') { box.textContent=''; return; }
    const inArea=features.filter(inDistrict), done=inArea.filter(f=>state.collected[f.properties.k]).length;
    box.textContent=`社区边界估算 · 已标记 ${done}/${inArea.length} 处（不等同于游戏完成度）`;
  }
  function renderInView() {
    if (!map || !$('in-view').open) return;
    const bounds=map.getBounds(), box=$('in-view-list'); box.replaceChildren();
    const visible=features.filter(f=>!state.hidden[DATA.cats[f.properties.c].key] && !(state.hideCollected && state.collected[f.properties.k]) && bounds.contains(f.geometry.coordinates) && inDistrict(f));
    box.append(document.createTextNode(`当前筛选下共 ${visible.length} 处，最多列出 30 处`));
    for(const f of visible.slice(0,30)) {const b=document.createElement('button'); b.type='button'; b.textContent=str(DATA.cats[f.properties.c].markers[f.properties.m][2]); b.onclick=()=>focusFeature(f.id); box.append(b);}
  }
  function updateLabels() {
    const z = map.getZoom();
    labelMarkers.forEach(({ l, mk }) => {
      const show = state.labels && z >= l.min && z < l.max && !(l.imp !== 'major' && z > 14.5);
      if (show && !mk._added) { mk.addTo(map); mk._added = true; }
      if (!show && mk._added) { mk.remove(); mk._added = false; }
    });
  }

  // ---------- 弹窗 ----------
  let popup = null, activeId = null;
  const dist2 = (a,b) => (a[0]-b[0])**2 + (a[1]-b[1])**2;
  function nextIds(fid) {
    const f = features[fid], here = f.geometry.coordinates;
    return idsByCategory[f.properties.c].filter(id => id !== fid && inDistrict(features[id]) && !state.collected[features[id].properties.k] && !(sameCard.get(f.properties.k) || []).includes(features[id].properties.k)).sort((a,b) => dist2(here, features[a].geometry.coordinates) - dist2(here, features[b].geometry.coordinates));
  }
  function goToLink() {
    const key = new URLSearchParams(location.hash.slice(1)).get('loc');
    if (!key) return;
    const id = fidByKey.get(key) ?? fidByKey.get(migration[key]);
    if (id === undefined) return toast('此点位不在当前数据版本中');
    focusFeature(id);
  }
  function drawRoute(fid) {
    let pos = features[fid].geometry.coordinates;
    let rest = nextIds(fid), coords = [pos], count = 0;
    while (rest.length && count < 10) {
      const id = rest.reduce((a,b) => dist2(pos, features[a].geometry.coordinates) <= dist2(pos, features[b].geometry.coordinates) ? a : b);
      const f = features[id], siblings = sameCard.get(f.properties.k) || [f.properties.k];
      pos = f.geometry.coordinates; coords.push(pos); count++;
      rest = rest.filter(i => !siblings.includes(features[i].properties.k));
    }
    if (!count) return toast('本组没有其他待收集点位');
    // A bounded 2-opt pass shortens crossed segments without moving the start.
    const length = (a,b) => Math.sqrt(dist2(a,b));
    for(let pass=0;pass<3;pass++) for(let i=1;i<coords.length-1;i++) for(let j=i+1;j<coords.length;j++) {
      const [a,b,c,d]=[coords[i-1],coords[i],coords[j],coords[j+1]];
      if(length(a,c)+(d?length(b,d):0)+1e-10<length(a,b)+(d?length(c,d):0)) coords.splice(i,j-i+1,...coords.slice(i,j+1).reverse());
    }
    const data = {type:'Feature', geometry:{type:'LineString',coordinates:coords},properties:{}};
    if (map.getSource('trip')) map.getSource('trip').setData(data);
    else { map.addSource('trip',{type:'geojson',data}); map.addLayer({id:'trip',type:'line',source:'trip',paint:{'line-color':'#ab3471','line-width':4,'line-dasharray':[2,2]}},'markers'); }
    $('clear-trip').hidden = false;
    toast(`已连起 ${count} 个待收集点，虚线为直线顺序，不是道路导航`);
  }
  // 让标记落在屏幕偏下的位置，弹窗才有空间完整显示
  const popupOffset = () => [0, Math.round(window.innerHeight * 0.28)];
  function openPopup(fid, pan) {
    const f = features[fid];
    const { c: ci, m: mi, k } = f.properties;
    const cat = DATA.cats[ci], m = cat.markers[mi];
    const name = str(m[2]), hint = str(m[3]), desc = str(m[4]), shot = str(m[5]);
    const done = !!state.collected[k];
    const extra = m[8] || {}, ids = idsByCategory[ci], next = nextIds(fid)[0];
    const note = (state.notes || {})[k] || '';
    const english = [hint,desc].filter(v=>v && !/[\u3400-\u9fff]/.test(v));
    if (extra.e !== undefined) english.push(str(extra.e));
    const isCard = cat.group === 'collectible_cards';
    const area = DATA.districts[extra.r];
    const html = `<div class="pop">
      <h3>${esc(name)}</h3>
      <div class="cat-line">${isCard ? '收藏系列：' : ''}${esc(cat.name)}${area ? ` · ${esc(area)}` : ''}</div>
      ${cat.key === 'native_1010_murals' ? '<p class="hint">攻略提示：这组壁画可能错过，建议遇到时拍照。</p>' : ''}
      ${cat.source === 'community' ? '<p class="desc">社区整理 · 近似位置（Open GTA 6 Map）</p>' : ''}
      ${hint && !english.includes(hint) ? `<p class="hint">${esc(hint)}</p>` : ''}
      ${desc && !english.includes(desc) ? `<p class="desc">${esc(desc)}</p>` : ''}
      ${english.length ? `<details><summary>查看英文线索</summary>${english.map(v=>`<p lang="en">${esc(v)}</p>`).join('')}</details>` : ''}
      ${sameCard.get(k)?.length > 1 ? '<p class="hint">此卡有两个候选位置，标记其中一处即可。</p>' : ''}
      ${extra.d ? `<p>游戏内门锁密码：<strong>${esc(extra.d)}</strong></p>` : ''}
      ${extra.c ? `<details><summary>挑战条件（${extra.c.length}）</summary><ul>${extra.c.map(i=>`<li>${esc(str(i))}</li>`).join('')}</ul></details>` : ''}
      ${[shot,...(extra.s || []).map(str)].filter(Boolean).map(url=>`<img src="${esc(BASE+url)}" alt="位置截图" loading="lazy">`).join('')}
      <div class="actions"><button data-act="prev" ${ids.length < 2 ? 'disabled' : ''}>上一处</button><button data-act="next" ${ids.length < 2 ? 'disabled' : ''}>下一处</button><button data-act="near" ${next === undefined ? 'disabled' : ''}>最近未收集</button></div>
      <div class="actions"><button data-act="share">复制点位链接</button><button data-act="route" ${next === undefined ? 'disabled' : ''}>规划附近路线</button></div>
      <details><summary>我的笔记${note ? '（已记录）' : ''}</summary><textarea maxlength="1000" aria-label="此点位的本机笔记">${esc(note)}</textarea></details>
      <div class="actions"><button type="button" class="${done ? 'done' : ''}" data-act="collect">${done ? '✓ 已收集（点击取消）' : (cat.collectible ? '标记为已收集' : '标记为已完成')}</button></div>
    </div>`;
    if (popup) popup.remove();
    popup = new maplibregl.Popup({ offset: 16, maxWidth: '340px', focusAfterOpen: true })
      .setLngLat(f.geometry.coordinates).setHTML(html).addTo(map);
    if (pan) map.easeTo({ center: f.geometry.coordinates, offset: popupOffset(), duration: 350 });
    activeId = fid;
    const own = popup; own.on('close', () => { if (popup === own) activeId = null; });
    const el = popup.getElement();
    const nav = step => focusFeature(ids[(ids.indexOf(fid)+ids.length+step)%ids.length]);
    el.querySelector('[data-act=prev]').onclick = () => nav(-1);
    el.querySelector('[data-act=next]').onclick = () => nav(1);
    el.querySelector('[data-act=near]').onclick = () => next !== undefined && focusFeature(next);
    el.querySelector('[data-act=route]').onclick = () => drawRoute(fid);
    el.querySelector('[data-act=share]').onclick = async () => {
      const url = new URL(location.href); url.hash = new URLSearchParams({loc:k}).toString();
      try { await navigator.clipboard.writeText(url.href); toast('点位链接已复制'); } catch (_) { prompt('复制点位链接', url.href); }
    };
    el.querySelector('textarea').oninput = e => { (state.notes ||= {})[k] = e.target.value; saveState(); };
    if (isCard && extra.s?.length) el.setAttribute('aria-label','收藏卡详情（多张参考图）');
    el.querySelectorAll('.pop img').forEach(img => img.addEventListener('error', () => { img.replaceWith(Object.assign(document.createElement('p'), { className: 'desc', textContent: '（截图未下载，联网后可查看）' })); }));
    el.querySelector('[data-act=collect]').addEventListener('click', () => { toggleCollected(fid); openPopup(fid); });
  }

  function toggleCollected(fid) {
    const k = features[fid].properties.k;
    const done = !state.collected[k];
    const undo = $('undo-last');
    undo.hidden = false;
    undo.onclick = () => { if (!!state.collected[k] === done) toggleCollected(fid); undo.hidden=true; if(activeId===fid) openPopup(fid); };
    for (const id of sameCard.get(k) || [k]) {
      if (done) state.collected[id] = 1; else delete state.collected[id];
      map.setFeatureState({ source:'markers', id:fidByKey.get(id) }, {done});
    }
    saveState();
    if (state.hideCollected) applyFilter();
    renderCounts();
  }

  // ---------- 侧边菜单 ----------
  const catRows = new Map();   // catIdx -> {row, checkbox, count}
  const groupRows = [];         // {g, checkbox, count}

  // 菜单合并 super 与 hyper；DATA 与车型筛选键仍沿用上游分类。
  function menuGroups(groups) {
    const superKey = 'native_vehicle_cars_super', hyperKey = 'native_vehicle_cars_hyper';
    const hyper = groups.find(g => g.key === hyperKey);
    if (!hyper || !groups.some(g => g.key === superKey)) return groups;
    return groups.filter(g => g !== hyper).map(g => g.key === superKey
      ? { ...g, cats: [...g.cats, ...hyper.cats] } : g);
  }

  function renderMenu() {
    const root = $('sections'); root.innerHTML = '';
    DATA.sections.forEach((sec) => {
      const secEl = document.createElement('div');
      secEl.className = 'section' + (state.collapsed[sec.title] ? ' collapsed' : '');
      const title = document.createElement('div');
      title.className = 'section-title';
      title.innerHTML = `<span>${esc(sec.title)}</span><span class="chev">▼</span>`;
      title.addEventListener('click', () => {
        secEl.classList.toggle('collapsed');
        state.collapsed[sec.title] = secEl.classList.contains('collapsed') ? 1 : 0; saveState();
      });
      const groupsEl = document.createElement('div'); groupsEl.className = 'groups';
      menuGroups(sec.groups).forEach((g) => groupsEl.appendChild(renderGroup(g)));
      secEl.append(title, groupsEl); root.appendChild(secEl);
    });
    renderCounts();
  }

  function renderGroup(g) {
    const el = document.createElement('div');
    el.className = 'group' + (state.open[g.key] ? ' open' : '');
    const head = document.createElement('div'); head.className = 'group-head';
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.setAttribute('aria-label', '显示 ' + g.name);
    const name = document.createElement('span'); name.className = 'name'; name.textContent = g.name;
    const count = document.createElement('span'); count.className = 'count';
    const chev = document.createElement('span'); chev.className = 'chev'; chev.textContent = '▶';
    head.append(cb, name, count, chev);
    cb.addEventListener('click', (e) => {
      e.stopPropagation();
      g.cats.forEach((ci) => { if (cb.checked) delete state.hidden[DATA.cats[ci].key]; else state.hidden[DATA.cats[ci].key] = 1; });
      saveState(); applyFilter(); renderCounts();
    });
    head.addEventListener('click', () => {
      el.classList.toggle('open'); state.open[g.key] = el.classList.contains('open') ? 1 : 0; saveState();
    });
    const cats = document.createElement('div'); cats.className = 'cats';
    g.cats.forEach((ci) => {
      const c = DATA.cats[ci];
      const row = document.createElement('label'); row.className = 'cat';
      const ccb = document.createElement('input'); ccb.type = 'checkbox';
      const img = document.createElement('img'); img.src = iconUrl(c.icon); img.alt = '';
      const nm = document.createElement('span'); nm.className = 'name'; nm.textContent = c.name;
      const cnt = document.createElement('span'); cnt.className = 'count';
      row.append(ccb, img, nm, cnt);
      ccb.addEventListener('change', () => {
        if (ccb.checked) delete state.hidden[c.key]; else state.hidden[c.key] = 1;
        saveState(); applyFilter(); renderCounts();
      });
      catRows.set(ci, { row, cb: ccb, count: cnt });
      cats.appendChild(row);
    });
    el.append(head, cats);
    groupRows.push({ g, cb, count });
    return el;
  }

  function renderCounts() {
    districtStats();
    catRows.forEach(({ row, cb, count }, ci) => {
      const c = DATA.cats[ci];
      const on = !state.hidden[c.key];
      cb.checked = on; row.classList.toggle('off', !on);
      const reps = c.group === 'collectible_cards' ? c.markers.filter(m => sameCard.get(m[6])[0] === m[6]) : c.markers;
      const n = reps.length;
      if(c.key === 'native_cocaine_flamingos') count.title = '攻略目标：125 处中收集 100 处';
      const done = reps.reduce((a, m) => a + (state.collected[m[6]] ? 1 : 0), 0);
      count.textContent = c.key === 'native_cocaine_flamingos' ? `${done}/${n} · 目标 100` : done ? `${done}/${n}` : String(n);
    });
    groupRows.forEach(({ g, cb, count }) => {
      const on = g.cats.filter((ci) => !state.hidden[DATA.cats[ci].key]).length;
      cb.checked = on === g.cats.length; cb.indeterminate = on > 0 && on < g.cats.length;
      if (g.key === 'collectible_cards') {
        const full = g.cats.filter(i => DATA.cats[i].markers.every(m => state.collected[m[6]])).length;
        count.textContent = `完整卡组 ${full}/${g.cats.length} · 攻略目标 15 组`;
      } else if(g.key === 'waink_locations') {
        const all=g.cats.flatMap(i=>DATA.cats[i].markers);
        count.textContent = `${all.filter(m=>state.collected[m[6]]).length}/${all.length} · 目标 100`;
      } else count.textContent = g.cats.reduce((a, ci) => a + DATA.cats[ci].markers.length, 0);
    });
  }

  function setAll(show) {
    DATA.cats.forEach((c) => { if (show) delete state.hidden[c.key]; else state.hidden[c.key] = 1; });
    saveState(); applyFilter(); renderCounts();
  }

  // ---------- 搜索 ----------
  let searchIndex = null;
  function buildSearchIndex() {
    searchIndex = features.map((f) => {
      const c = DATA.cats[f.properties.c], m = c.markers[f.properties.m];
      const aliases = ` ${DATA.districts[f.properties.r] || ''} ${c.originalName || ''} ${str(m[7])}` + (c.group === 'collectible_cards' ? ' 收藏卡 收集卡牌' : '');
      return (str(m[2]) + ' ' + c.name + ' ' + str(m[3]) + aliases).toLowerCase();
    });
  }
  function runSearch(q) {
    const box = $('results');
    q = q.trim().toLowerCase();
    if (!q) { box.hidden = true; $('browse').hidden = false; return; }
    if (!searchIndex) buildSearchIndex();
    const words = q.split(/\s+/);
    const hits = [];
    for (let i = 0; i < searchIndex.length && hits.length < 80; i++) {
      if (!inDistrict(features[i])) continue;
      if (words.every((w) => searchIndex[i].includes(w))) hits.push(i);
    }
    box.innerHTML = '';
    if (!hits.length) box.innerHTML = '<div class="empty">没有找到匹配的标记</div>';
    hits.forEach((fid) => {
      const f = features[fid], c = DATA.cats[f.properties.c], m = c.markers[f.properties.m];
      const b = document.createElement('button'); b.type = 'button'; b.className = 'result';
      b.innerHTML = `<img src="${esc(iconUrl(c.icon))}" alt=""><span><span class="t">${esc(str(m[2]))}${state.collected[m[6]] ? ' ✓' : ''}</span><span class="s">${esc(c.name)}</span></span>`;
      b.addEventListener('click', () => focusFeature(fid));
      box.appendChild(b);
    });
    box.hidden = false; $('browse').hidden = true;
  }
  function focusFeature(fid) {
    const f = features[fid], c = DATA.cats[f.properties.c];
    if (!inDistrict(f)) { $('district').value = ''; applyFilter(); districtStats(); }
    if (state.hidden[c.key]) { delete state.hidden[c.key]; saveState(); applyFilter(); renderCounts(); }
    closeMenu();
    map.stop();
    map.flyTo({ center: f.geometry.coordinates, zoom: Math.max(map.getZoom(), 15), speed: 1.6, offset: popupOffset() });
    openPopup(fid);
  }

  // ---------- 手机菜单 ----------
  function openMenu() { document.body.classList.add('menu-open'); $('backdrop').hidden = false; $('menu-btn').setAttribute('aria-expanded', 'true'); }
  function closeMenu() { document.body.classList.remove('menu-open'); $('backdrop').hidden = true; $('menu-btn').setAttribute('aria-expanded', 'false'); }

  // ---------- 离线下载 ----------
  // 离线包 = 约 30 个 4 MB 的大包，整包存进缓存；Service Worker 按需从包里切出底图/截图
  let pack = null, downloading = false;
  const fmtMB = (n) => (n / 1048576).toFixed(0);

  async function cachedBundles(cache) {
    const urls = new Set((await cache.keys()).map((r) => r.url));
    return pack.bundles.filter((b) => urls.has(BASE + b.file));
  }

  async function initOffline() {
    const btn = $('offline-btn'), status = $('offline-status'), hint = $('offline-hint');
    if (!('serviceWorker' in navigator) || !('caches' in window)) {
      status.textContent = '当前浏览器不支持离线功能。'; return;
    }
    try {
      await navigator.serviceWorker.register('sw.js');
    } catch (e) { status.textContent = '离线功能启动失败：' + e.message; return; }
    try { pack = await (await fetch('data/offline-pack.json')).json(); } catch (e) {
      status.textContent = '离线包清单加载失败，请联网后重试。'; return;
    }
    const cache = await caches.open(BUNDLE_CACHE);
    // 先保留旧包，直到用户确认完成完整下载；不要在浏览时删掉唯一的离线副本。
    const allCached = await cachedBundles(cache);
    const chosen = () => pack.bundles.filter(b => $('offline-tier').value !== 'base' || b.tier === 'base');
    const bundles = chosen();
    const have = allCached.filter(b => bundles.includes(b));
    $('offline-tier').onchange = () => { try { localStorage.setItem('gta6map.offlineTier',$('offline-tier').value); } catch (_) {} return initOffline(); };
    try { const {usage,quota} = await navigator.storage.estimate(); $('quota').textContent = `浏览器估算可用空间：${fmtMB(quota-usage)} MB`; } catch (_) {}
    const haveBytes = have.reduce((a, b) => a + b.bytes, 0);
    const total = bundles.reduce((v,b)=>v+b.bytes,0);
    if (IS_IOS && !IS_STANDALONE) {
      hint.textContent = 'iPhone 提示：请先点 Safari 的分享按钮 →「添加到主屏幕」，然后从桌面图标打开再下载。在 Safari 里下载的离线数据，主屏幕 App 用不了。';
    }
    if (have.length === bundles.length) {
      status.textContent = `✓ 所选离线内容已全部下载（约 ${fmtMB(total)} MB），没网也能用。`;
      btn.textContent = '重新检查'; btn.disabled = false;
    } else {
      status.textContent = have.length
        ? `已下载 ${fmtMB(haveBytes)} / ${fmtMB(total)} MB，点“继续下载”补全。`
        : `离线包约 ${fmtMB(total)} MB，下载后可离线使用所选内容。建议连 Wi-Fi 下载。`;
      btn.textContent = have.length ? '继续下载' : `下载离线地图（约 ${fmtMB(total)} MB）`;
      btn.disabled = false;
    }
    btn.onclick = () => downloadPack(cache, bundles)
  }

  async function downloadPack(cache, bundles) {
    if (downloading) return;
    downloading = true;
    const btn = $('offline-btn'), status = $('offline-status'), bar = $('offline-bar');
    btn.disabled = true; bar.parentElement.hidden = false;
    if (navigator.storage && navigator.storage.persist) { try { await navigator.storage.persist(); } catch (e) { /* 忽略 */ } }
    const have = new Set((await cachedBundles(cache)).map((b) => b.file));
    $('offline-tier').disabled = true;
    const todo = bundles.filter((b) => !have.has(b.file));
    const total = bundles.reduce((v,b)=>v+b.bytes,0);
    let done = bundles.filter((b) => have.has(b.file)).reduce((a, b) => a + b.bytes, 0);
    let failed = 0, idx = 0, fatal = null;
    const update = () => {
      bar.style.width = (done / total * 100).toFixed(1) + '%';
      status.textContent = `正在下载… ${(done / total * 100).toFixed(0)}%（${fmtMB(done)} / ${fmtMB(total)} MB）${failed ? `，${failed} 个包失败` : ''}。请保持屏幕常亮、不要切出 App。`;
    };
    update();
    async function worker() {
      while (idx < todo.length && !fatal) {
        const b = todo[idx++];
        try {
          const r = await fetch(BASE + b.file, { cache: 'no-store' });
          if (!r.ok) throw new Error('HTTP ' + r.status);
          const blob = await r.blob();
          if (blob.size !== b.bytes) throw new Error('文件不完整');
          await cache.put(BASE + b.file, new Response(blob, {
            headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(b.bytes) },
          }));
          done += b.bytes;
          update();
        } catch (e) {
          if (e && e.name === 'QuotaExceededError') { fatal = e; break; }
          failed++;
          update();
        }
      }
    }
    await Promise.all(Array.from({ length: 3 }, worker));
    if (!fatal && !failed && bundles.length === pack.bundles.length) {
      const wanted = new Set(pack.bundles.map(b=>BASE+b.file));
      for (const req of await cache.keys()) if (req.url.startsWith(BASE+'pack/') && !wanted.has(req.url)) await cache.delete(req);
    }
    downloading = false; $('offline-tier').disabled = false;
    await initOffline();
    if (fatal) toast('下载中断：手机存储空间不足', 5000);
    if (failed) $('offline-status').textContent += `（${failed} 个包下载失败，请点“继续下载”重试）`;
    else if (!fatal) toast('离线地图下载完成 🎉');
  }

  // ---------- 备份 ----------
  function exportProgress() {
    const blob = new Blob([JSON.stringify({ app: 'gta6map', v: 2, pins: state.pins || [], notes: state.notes || {}, collected: state.collected, hidden: state.hidden }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'gta6-map-进度.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  async function importProgress(file) {
    if (file.size > 10 * 1024 * 1024) return toast('进度文件超过 10 MB');
    try {
      const j = JSON.parse(await file.text());
      const record = x => x && typeof x === 'object' && !Array.isArray(x);
      if (j.app !== 'gta6map' || !record(j.collected) || !Object.values(j.collected).every(v => [1,true,0,false].includes(v))) throw new Error('不是有效的地图进度文件');
      if (j.pins !== undefined && !validPins(j.pins)) throw new Error('私人标记格式不正确');
      if (!confirm('导入将替换本机收集进度。是否继续？')) return;
      state.collected = migrate(j.collected); if (record(j.hidden)) state.hidden = j.hidden;
      if (j.pins) { state.pins = j.pins; renderPins(); }
      if (record(j.notes)) state.notes = Object.fromEntries(Object.entries(j.notes).filter(([,v])=>typeof v==='string' && v.length<=1000));
      saveState();
      features.forEach((f) => map.setFeatureState({ source: 'markers', id: f.id }, { done: !!state.collected[f.properties.k] }));
      applyFilter(); renderCounts();
      $('undo-last').hidden = true;
      toast(`已导入 ${Object.keys(j.collected).length} 条收集记录`);
    } catch (e) { toast('导入失败：' + e.message, 4000); }
  }

  // ---------- 启动 ----------
  async function main() {
    $('menu-btn').onclick = openMenu; $('close-btn').onclick = closeMenu; $('backdrop').onclick = closeMenu;
    $('show-all').onclick = () => setAll(true); $('hide-all').onclick = () => setAll(false);
    let st = null;
    $('search').addEventListener('input', (e) => { clearTimeout(st); st = setTimeout(() => runSearch(e.target.value), 180); });

    const hc = $('opt-hide-collected'); hc.checked = state.hideCollected;
    hc.onchange = () => { state.hideCollected = hc.checked; saveState(); applyFilter(); };
    const lb = $('opt-labels'); lb.checked = state.labels;
    lb.onchange = () => { state.labels = lb.checked; saveState(); updateLabels(); };
    const sz = $('opt-size'); sz.value = String(state.size);
    sz.onchange = () => { state.size = +sz.value; saveState(); applySize(); };
    $('export-btn').onclick = exportProgress;
    $('import-btn').onclick = () => $('import-file').click();
    $('import-file').onchange = (e) => { if (e.target.files[0]) importProgress(e.target.files[0]); e.target.value = ''; };
    $('reset-btn').onclick = () => {
      if (!confirm('确定清空所有收集进度吗？此操作无法撤销。')) return;
      state.collected = {}; $('undo-last').hidden = true; saveState();
      features.forEach((f) => map.setFeatureState({ source: 'markers', id: f.id }, { done: false }));
      applyFilter(); renderCounts(); toast('已清空收集进度');
    };

    try {
      await loadData();
    } catch (e) {
      document.body.insertAdjacentHTML('beforeend', `<div style="position:fixed;inset:0;display:grid;place-items:center;padding:24px;text-align:center;background:#211829;z-index:99">无法加载地图数据。<br>第一次使用请先联网打开一次。<br><small>${esc(e.message)}</small></div>`);
      return;
    }
    $('data-version').textContent = `共 ${DATA.cats.length} 个分类、${features.length} 个标记。数据更新于 ${DATA.updated || '—'}。`;
    DATA.districts.forEach((name,i)=>$('district').add(new Option(name,String(i))));
    $('district').add(new Option('未匹配地区','-1'));
    $('district').onchange=()=>{ applyFilter(); districtStats(); runSearch($('search').value); };
    await prepareIcons();
    renderMenu();
    await initMap();
    await addMarkers();
    addLabels(); renderPins();
    $('in-view').ontoggle = renderInView; map.on('moveend', renderInView);
    $('add-pin').onclick = () => { if(state.pins.length>=200) return toast('私人标记已达 200 个'); const name=prompt('给地图中心的位置取个名字（仅本机保存）')?.trim().slice(0,80); if(!name) return; const center=map.getCenter(); state.pins.push({name,lng:center.lng,lat:center.lat}); renderPins(); saveState(); toast('已添加私人标记'); };
    goToLink(); window.addEventListener('hashchange', goToLink);
    $('clear-trip').onclick = () => { if(map.getLayer('trip')) map.removeLayer('trip'); if(map.getSource('trip')) map.removeSource('trip'); $('clear-trip').hidden = true; };
    document.addEventListener('keydown', e => {
      if(e.ctrlKey || e.altKey || e.metaKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if(e.key === '/') { e.preventDefault(); if(innerWidth<=760) openMenu(); $('search').focus(); }
      else if(activeId !== null && ['ArrowLeft','ArrowRight'].includes(e.key) && popup?.getElement().contains(e.target)) { e.preventDefault(); popup.getElement().querySelector(e.key==='ArrowLeft'?'[data-act=prev]':'[data-act=next]').click(); }
    });
    try { if(localStorage.getItem('gta6map.offlineTier')==='base') $('offline-tier').value='base'; } catch (_) {}
    initOffline();
  }

  main();
})();
