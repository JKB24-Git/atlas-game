// SVG map: Mercator projection, per-continent layers, smooth zoom and pan.

const NS = 'http://www.w3.org/2000/svg';
const MERC_LAT = 85.05112878;

const CONTINENT_VIEWS = {
  europe: [-26, 34, 47, 72],
  asia: [25, -11, 148, 56],
  africa: [-19, -36, 52, 38],
  'north-america': [-170, 5, -30, 75],
  'south-america': [-83, -56, -34, 13],
  oceania: [110, -50, 190, 8],
  world: [-170, -52, 196, 76],
};

const MIN_WIDTH = 0.9;
const MAX_WIDTH = 380;

// A wrong pick glows red for a moment. The country you find keeps a colour
// that shows how many tries you needed: green, then yellow, then red.
const FOUND_GREEN = [52, 211, 153];
const FOUND_YELLOW = [251, 191, 36];
const FOUND_RED = [244, 63, 94];

function foundRgb(level) {
  const k = Math.max(0, Math.min(1, level));
  const low = k <= 0.5;
  const from = low ? FOUND_GREEN : FOUND_YELLOW;
  const to = low ? FOUND_YELLOW : FOUND_RED;
  const f = low ? k * 2 : (k - 0.5) * 2;
  return from.map((v, i) => Math.round(v + (to[i] - v) * f)).join(', ');
}

function mercY(lat) {
  const l = Math.max(-MERC_LAT, Math.min(MERC_LAT, lat));
  return -(180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (l * Math.PI) / 360));
}

function el(name, attrs) {
  const node = document.createElementNS(NS, name);
  if (attrs) for (const key in attrs) node.setAttribute(key, attrs[key]);
  return node;
}

function num(value) {
  return Math.round(value * 100) / 100;
}

function ringToPath(points) {
  let d = '';
  for (let i = 0; i < points.length; i++) {
    const [x, y] = points[i];
    d += (i === 0 ? 'M' : 'L') + num(x) + ' ' + num(y);
  }
  return d + 'Z';
}

function buildGeometry(country) {
  const shift = country.continent === 'oceania';
  const geom = country.geometry;
  const polygons = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  let d = '';
  let bestArea = -1;
  let marker = null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const polygon of polygons) {
    for (let r = 0; r < polygon.length; r++) {
      const ring = polygon[r];
      let meanLon = 0;
      for (const p of ring) meanLon += p[0];
      meanLon /= ring.length;
      const offset = shift && meanLon < 0 ? 360 : 0;

      const pts = [];
      let rMinX = Infinity;
      let rMaxX = -Infinity;
      let rMinY = Infinity;
      let rMaxY = -Infinity;
      for (const p of ring) {
        const lon = p[0] + offset;
        const y = mercY(p[1]);
        pts.push([lon, y]);
        if (lon < rMinX) rMinX = lon;
        if (lon > rMaxX) rMaxX = lon;
        if (y < rMinY) rMinY = y;
        if (y > rMaxY) rMaxY = y;
      }
      d += ringToPath(pts);
      if (rMinX < minX) minX = rMinX;
      if (rMaxX > maxX) maxX = rMaxX;
      if (rMinY < minY) minY = rMinY;
      if (rMaxY > maxY) maxY = rMaxY;

      if (r === 0) {
        let area = 0;
        for (let i = 0; i < pts.length - 1; i++) {
          area += pts[i][0] * pts[i + 1][1] - pts[i + 1][0] * pts[i][1];
        }
        area = Math.abs(area);
        if (area > bestArea) {
          bestArea = area;
          marker = { x: (rMinX + rMaxX) / 2, y: (rMinY + rMaxY) / 2 };
        }
      }
    }
  }

  return { d, marker, bbox: { minX, maxX, minY, maxY } };
}

function easeInOut(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function createMap(svg, countries, handlers = {}) {
  const grat = el('g', { class: 'grat' });
  const labels = el('g', { class: 'labels' });
  const arrow = el('g', { class: 'hint-arrow', display: 'none' });
  arrow.appendChild(el('path', { d: 'M0 -13 L10 7 L0 2.2 L-10 7 Z' }));
  const layers = new Map(); // continent -> { hits, land, markers, hitsGroup, landGroup }
  const shapes = new Map(); // id -> { land, marker, markerHit, hit }
  const data = new Map();
  const markerNodes = [];

  // --- graticule ---------------------------------------------------------
  let gridD = '';
  for (let lon = -180; lon <= 200; lon += 20) {
    gridD += `M${lon} ${Number(mercY(84)).toFixed(2)}L${lon} ${Number(mercY(-84)).toFixed(2)}`;
  }
  for (let lat = -80; lat <= 80; lat += 20) {
    const y = Number(mercY(lat)).toFixed(2);
    gridD += `M-180 ${y}L200 ${y}`;
  }
  grat.appendChild(el('path', { d: gridD }));

  // --- country layers, one group set per continent -----------------------
  const grouped = new Map();
  for (const country of countries) {
    if (!grouped.has(country.continent)) grouped.set(country.continent, []);
    grouped.get(country.continent).push(country);
    data.set(country.id, country);
  }

  for (const [continent, list] of grouped) {
    const hitsGroup = el('g', { class: 'layer-hits' });
    const landGroup = el('g', { class: 'layer-country' });
    const markerGroup = el('g', { class: 'layer-markers' });
    const markerHits = el('g', { class: 'layer-marker-hits' });
    const layer = { hitsGroup, landGroup, markerGroup, markerHits };
    layers.set(continent, layer);

    for (const country of list) {
      const geo = buildGeometry(country);
      country._geo = geo;
      const id = country.id;
      const isTiny = country.area < 0.65 && geo.marker;

      const hit = el('path', {
        class: 'hit',
        d: geo.d,
        'data-id': id,
        'data-continent': continent,
      });
      hitsGroup.appendChild(hit);

      const land = el('path', {
        class: 'land',
        d: geo.d,
        'data-id': id,
        'data-continent': continent,
      });
      landGroup.appendChild(land);

      shapes.set(id, { land, hit });

      if (isTiny) {
        const cx = num(geo.marker.x);
        const cy = num(geo.marker.y);
        const markerHit = el('circle', {
          class: 'marker-hit',
          cx,
          cy,
          r: 3,
          'stroke-width': 12,
          'data-id': id,
          'data-continent': continent,
        });
        markerHits.appendChild(markerHit);

        const marker = el('circle', {
          class: 'marker',
          cx,
          cy,
          r: 1.2,
          'data-id': id,
          'data-continent': continent,
        });
        markerGroup.appendChild(marker);
        markerNodes.push(marker);
        Object.assign(shapes.get(id), { marker, markerHit });
      }
    }
  }

  const hitsLayer = el('g');
  const landLayer = el('g');
  const markerLayer = el('g');
  const markerHitLayer = el('g');
  for (const [, layer] of layers) {
    hitsLayer.appendChild(layer.hitsGroup);
    landLayer.appendChild(layer.landGroup);
    markerLayer.appendChild(layer.markerGroup);
    markerHitLayer.appendChild(layer.markerHits);
  }

  svg.appendChild(grat);
  svg.appendChild(hitsLayer);
  svg.appendChild(landLayer);
  svg.appendChild(markerHitLayer);
  svg.appendChild(markerLayer);
  svg.appendChild(labels);
  svg.appendChild(arrow);

  // --- viewport ----------------------------------------------------------
  const view = { cx: 0, cy: 0, w: 360 };
  let rect = { width: 1000, height: 620, left: 0, top: 0 };
  let animation = null;
  let currentContinent = null;
  let labelBase = 360; // view width at continent fit: the reference for label size
  let hintId = null;
  let lastMarkerPx = 0;

  function measure() {
    const r = svg.getBoundingClientRect();
    if (r.width > 4 && r.height > 4) {
      rect = { width: r.width, height: r.height, left: r.left, top: r.top };
    }
    return rect;
  }

  function viewHeight(width = view.w) {
    return width * (rect.height / rect.width);
  }

  // A label keeps its size in map units, so it grows and shrinks with the zoom.
  // The size is clamped so labels stay readable but do not overflow.
  function styleLabel(node) {
    const ratio = labelBase / Math.max(MIN_WIDTH, view.w); // 1 at continent fit
    const px = 11 * Math.min(3.2, Math.max(0.62, ratio));
    const unit = px * (view.w / Math.max(1, rect.width)); // screen px into map units
    node.setAttribute('font-size', unit.toFixed(3));
    node.setAttribute('stroke-width', (unit * 0.27).toFixed(3));
    node.setAttribute('dy', (-unit * 0.82).toFixed(3));
  }

  // Yellow arrow on the map edge when the hinted country is not fully on screen.
  function updateHintArrow() {
    const country = hintId ? data.get(hintId) : null;
    const geo = country && country._geo;
    if (!geo) {
      arrow.setAttribute('display', 'none');
      return;
    }
    const h = viewHeight();
    const left = view.cx - view.w / 2;
    const top = view.cy - h / 2;
    const b = geo.bbox;
    const fully =
      b.minX >= left && b.maxX <= left + view.w && b.minY >= top && b.maxY <= top + h;
    if (fully) {
      arrow.setAttribute('display', 'none');
      return;
    }
    let dx = (b.minX + b.maxX) / 2 - view.cx;
    let dy = (b.minY + b.maxY) / 2 - view.cy;
    if (!dx && !dy) dy = 1;
    const halfW = (view.w / 2) * 0.86;
    const halfH = (h / 2) * 0.74;
    const k = Math.min(
      dx ? Math.abs(halfW / dx) : Infinity,
      dy ? Math.abs(halfH / dy) : Infinity
    );
    const ax = view.cx + dx * k;
    const ay = view.cy + dy * k;
    const unit = view.w / Math.max(1, rect.width);
    const angle = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
    arrow.setAttribute(
      'transform',
      `translate(${num(ax)} ${num(ay)}) rotate(${num(angle)}) scale(${(unit * 1.7).toFixed(3)})`
    );
    arrow.setAttribute('display', '');
  }

  function applyView() {
    const h = viewHeight();
    svg.setAttribute(
      'viewBox',
      `${(view.cx - view.w / 2).toFixed(3)} ${(view.cy - h / 2).toFixed(3)} ${view.w.toFixed(
        3
      )} ${h.toFixed(3)}`
    );
    const px = view.w / Math.max(1, rect.width);
    if (px !== lastMarkerPx) {
      lastMarkerPx = px;
      for (const node of markerNodes) node.setAttribute('r', (3.4 * px).toFixed(3));
    }
    for (const node of labels.childNodes) styleLabel(node);
    updateHintArrow();
  }

  function stopAnimation() {
    if (animation) cancelAnimationFrame(animation);
    animation = null;
  }

  function animateTo(target, duration = 620) {
    stopAnimation();
    const from = { cx: view.cx, cy: view.cy, w: view.w };
    const to = {
      cx: target.cx,
      cy: target.cy,
      w: Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, target.w)),
    };
    const start = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const k = easeInOut(t);
      view.cx = from.cx + (to.cx - from.cx) * k;
      view.cy = from.cy + (to.cy - from.cy) * k;
      view.w = from.w + (to.w - from.w) * k;
      applyView();
      if (t < 1) animation = requestAnimationFrame(step);
      else animation = null;
    };
    animation = requestAnimationFrame(step);
  }

  function continentBounds(continent) {
    // eslint-disable-next-line no-unused-vars
    const box = CONTINENT_VIEWS[continent];
    if (!box) return null;
    const [lonMin, latMin, lonMax, latMax] = box;
    return {
      minX: lonMin,
      maxX: lonMax,
      minY: mercY(latMax),
      maxY: mercY(latMin),
    };
  }

  function fitBounds(bounds, animate = true, pad = 1.04) {
    measure();
    if (!bounds) return;
    const aspect = rect.width / Math.max(1, rect.height);
    const boxW = (bounds.maxX - bounds.minX) * pad;
    const boxH = (bounds.maxY - bounds.minY) * pad;
    let w = Math.max(boxW, boxH * aspect);
    labelBase = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, w));
    const target = {
      cx: (bounds.minX + bounds.maxX) / 2,
      cy: (bounds.minY + bounds.maxY) / 2,
      w,
    };
    if (animate) animateTo(target);
    else {
      stopAnimation();
      Object.assign(view, { cx: target.cx, cy: target.cy, w: Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, target.w)) });
      applyView();
    }
  }

  function fitContinent(continent, animate = true) {
    fitBounds(continentBounds(continent), animate);
  }

  // --- interaction -------------------------------------------------------
  const localPoint = (clientX, clientY) => {
    const h = viewHeight();
    return {
      x: view.cx - view.w / 2 + ((clientX - rect.left) / Math.max(1, rect.width)) * view.w,
      y: view.cy - h / 2 + ((clientY - rect.top) / Math.max(1, rect.height)) * h,
    };
  };

  function zoomAt(factor, clientX, clientY, animate = false) {
    stopAnimation();
    const anchor = localPoint(clientX, clientY);
    const nextW = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, view.w * factor));
    const k = nextW / view.w;
    const target = {
      cx: anchor.x + (view.cx - anchor.x) * k,
      cy: anchor.y + (view.cy - anchor.y) * k,
      w: nextW,
    };
    if (animate) animateTo(target, 260);
    else {
      Object.assign(view, target);
      applyView();
    }
  }

  function centerPoint() {
    const r = svg.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  let pointer = null;
  let dragged = false;
  let suppressClick = false;
  let pressedId = null;

  // Pan and zoom change the viewbox, so the browser repaints the whole map.
  // Coalesce the updates into one per frame and drop the costly paint effects
  // while the user is moving, so dragging stays smooth.
  let frameHandle = 0;
  let interactTimer = 0;
  let pendingZoom = 1;
  let pendingZoomPoint = null;

  function beginInteract() {
    svg.classList.add('is-interacting');
    clearTimeout(interactTimer);
  }

  function endInteractSoon() {
    clearTimeout(interactTimer);
    interactTimer = setTimeout(() => {
      svg.classList.remove('is-interacting');
      applyView();
    }, 160);
  }

  function scheduleApply() {
    if (frameHandle) return;
    frameHandle = requestAnimationFrame(() => {
      frameHandle = 0;
      if (pendingZoom !== 1 && pendingZoomPoint) {
        const factor = pendingZoom;
        const point = pendingZoomPoint;
        pendingZoom = 1;
        pendingZoomPoint = null;
        zoomAt(factor, point.x, point.y);
        return;
      }
      applyView();
    });
  }

  svg.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    measure();
    stopAnimation();
    beginInteract();
    pointer = {
      x: event.clientX,
      y: event.clientY,
      cx: view.cx,
      cy: view.cy,
      id: event.pointerId,
      moved: false,
    };
    dragged = false;
    // Remember the country under the pointer: pointer capture changes the click target.
    pressedId = event.target.closest('[data-id]')?.getAttribute('data-id') || null;
  });

  svg.addEventListener('pointermove', (event) => {
    if (!pointer) return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    if (!pointer.moved && Math.hypot(dx, dy) > 4) {
      pointer.moved = true;
      dragged = true;
      pressedId = null;
      svg.classList.add('is-dragging');
      if (!svg.hasPointerCapture(event.pointerId)) svg.setPointerCapture(event.pointerId);
    }
    if (!pointer.moved) return;
    const px = view.w / Math.max(1, rect.width);
    view.cx = pointer.cx - dx * px;
    view.cy = pointer.cy - dy * px;
    scheduleApply();
  });

  const endPointer = () => {
    if (!pointer) return;
    suppressClick = dragged;
    if (svg.hasPointerCapture && svg.hasPointerCapture(pointer.id)) {
      svg.releasePointerCapture(pointer.id);
    }
    pointer = null;
    dragged = false;
    svg.classList.remove('is-dragging');
    endInteractSoon();
    setTimeout(() => (suppressClick = false), 0);
  };

  svg.addEventListener('pointerup', endPointer);
  svg.addEventListener('pointercancel', endPointer);

  svg.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      beginInteract();
      measure();
      const factor = Math.exp(event.deltaY * 0.0016);
      pendingZoom *= factor;
      pendingZoomPoint = { x: event.clientX, y: event.clientY };
      scheduleApply();
      endInteractSoon();
    },
    { passive: false }
  );

  svg.addEventListener('dblclick', (event) => {
    event.preventDefault();
    zoomAt(0.55, event.clientX, event.clientY, true);
  });

  svg.addEventListener('click', (event) => {
    if (suppressClick) return;
    const node = event.target.closest('[data-id]');
    const id = node ? node.getAttribute('data-id') : pressedId;
    pressedId = null;
    if (id && handlers.onPick) handlers.onPick(id);
  });

  const onResize = () => {
    if (svg.offsetParent === null) return;
    measure();
    // Refit so the continent still fills the new viewport shape.
    if (currentContinent) fitContinent(false);
    else applyView();
  };
  window.addEventListener('resize', onResize);

  // --- public API --------------------------------------------------------
  return {
    data,
    showContinent(continent, animate = true) {
      currentContinent = continent;
      for (const [key, layer] of layers) {
        const on = continent === 'world' || key === continent;
        // Neighbouring continents stay visible as dim context, so the map has no holes.
        layer.landGroup.classList.toggle('is-context', !on);
        layer.landGroup.style.display = '';
        for (const group of [layer.hitsGroup, layer.markerGroup, layer.markerHits]) {
          group.style.display = on ? '' : 'none';
        }
      }
      measure();
      fitContinent(continent, animate);
    },
    fitContinent(animate = true) {
      if (currentContinent) fitContinent(currentContinent, animate);
    },
    zoomBy(factor) {
      const p = centerPoint();
      zoomAt(factor, p.x, p.y, true);
    },
    setInteractive(on) {
      svg.classList.toggle('is-playing', !!on);
    },
    // level 0 = clean find (green), 0.5 = hinted (yellow), 1 = many tries (red).
    markCorrect(id, level = 0) {
      const s = shapes.get(id);
      if (!s) return;
      const rgb = foundRgb(level);
      for (const node of [s.land, s.marker]) {
        if (!node) continue;
        clearTimeout(node._missTimer);
        clearTimeout(node._tapTimer);
        node.classList.remove('is-hinted', 'is-missed', 'is-tapped');
        node.style.setProperty('--found-rgb', rgb);
        node.classList.add('is-correct');
      }
      if (hintId === id) hintId = null;
      updateHintArrow();
      const country = data.get(id);
      if (country) this.showLabel(country);
    },
    // A wrong pick glows red for a short moment, then the map is clean again.
    markWrong(id) {
      const s = shapes.get(id);
      if (!s) return;
      for (const node of [s.land, s.marker]) {
        if (!node) continue;
        node.classList.add('is-missed');
        // pulse again when the same country is clicked more than once
        node.classList.remove('is-tapped');
        void node.getBoundingClientRect();
        node.classList.add('is-tapped');
        clearTimeout(node._tapTimer);
        clearTimeout(node._missTimer);
        node._tapTimer = setTimeout(() => node.classList.remove('is-tapped'), 520);
        node._missTimer = setTimeout(() => node.classList.remove('is-missed'), 1100);
      }
    },
    hint(id) {
      const s = shapes.get(id);
      if (!s) return;
      hintId = id;
      s.land.classList.add('is-hinted');
      s.marker?.classList.add('is-hinted');
      updateHintArrow();
    },
    clearMarks() {
      for (const [, s] of shapes) {
        clearTimeout(s.land._missTimer);
        clearTimeout(s.land._tapTimer);
        if (s.marker) {
          clearTimeout(s.marker._missTimer);
          clearTimeout(s.marker._tapTimer);
        }
        s.land.classList.remove('is-correct', 'is-hinted', 'is-missed', 'is-tapped');
        s.marker?.classList.remove('is-correct', 'is-hinted', 'is-missed', 'is-tapped');
        s.land.style.removeProperty('--found-rgb');
        s.marker?.style.removeProperty('--found-rgb');
      }
      hintId = null;
      updateHintArrow();
      labels.replaceChildren();
    },
    showLabel(country) {
      const geo = country._geo;
      if (!geo) return;
      const node = el('text', {
        class: 'label',
        x: num(geo.marker ? geo.marker.x : country.label[0]),
        y: num(geo.marker ? geo.marker.y : mercY(country.label[1])),
        'text-anchor': 'middle',
      });
      node.textContent = handlers.getName ? handlers.getName(country) : country.name;
      styleLabel(node);
      labels.appendChild(node);
      node.classList.add('is-on');
      // The name shows for a short moment, then fades out.
      clearTimeout(node._hideTimer);
      node._hideTimer = setTimeout(() => node.classList.remove('is-on'), 1500);
      if (labels.childNodes.length > 8) labels.firstChild.remove();
    },
    thumb(continent) {
      const box = CONTINENT_VIEWS[continent];
      if (!box) return null;
      const [lonMin, latMin, lonMax, latMax] = box;
      const yMin = mercY(latMax);
      const yMax = mercY(latMin);
      const ns = NS;
      const node = document.createElementNS(ns, 'svg');
      node.setAttribute('viewBox', `${lonMin} ${yMin} ${lonMax - lonMin} ${yMax - yMin}`);
      node.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      node.setAttribute('aria-hidden', 'true');
      for (const country of grouped.get(continent) || []) {
        node.appendChild(el('path', { d: country._geo.d }));
      }
      return node;
    },
  };
}
