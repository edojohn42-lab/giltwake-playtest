// GILTWAKE — render3d.mjs
// One job: the picture, at full sail. A real 3D sea in Three.js with
// real-time shadows and a custom water surface (analytic wave normals,
// sun glint, crest foam, fresnel) laid over a standard material so the
// light and shadow stay honest; low-poly ships with rigging, jibs,
// spankers, stern galleries and billowing canvas; island ports; shot on
// true arcs; foam wakes; lingering broadside smoke; monsoon rain. All
// of it driven by the pure game state, none of it feeding back.

import { WORLD, PORTS, ISLES, SEA_LORDS, SHIP_CLASSES, clamp, lerp, seaIndexAt } from './world.mjs';

const T = window.THREE;

export function waveHeight(x, z, t) {
  return Math.sin(x * 0.021 + t * 1.1) * 0.7
    + Math.sin(z * 0.033 - t * 0.8) * 0.55
    + Math.sin((x + z) * 0.012 + t * 0.5) * 0.8;
}

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new T.CanvasTexture(c);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  return tex;
}

// The chart drawn faintly under the water: graticule and roses.
const chartTexture = () => canvasTexture(512, 512, (g, w, h) => {
  g.fillStyle = '#175263'; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(240,230,190,0.16)'; g.lineWidth = 1;
  for (let i = 0; i <= 8; i++) {
    g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, h); g.stroke();
    g.beginPath(); g.moveTo(0, i * 64); g.lineTo(w, i * 64); g.stroke();
  }
  g.strokeStyle = 'rgba(240,230,190,0.22)';
  for (const [cx, cy] of [[128, 128], [384, 384]]) {
    g.beginPath(); g.arc(cx, cy, 44, 0, 7); g.stroke();
    for (let a = 0; a < 8; a++) {
      g.beginPath(); g.moveTo(cx, cy);
      g.lineTo(cx + Math.cos(a * Math.PI / 4) * 44, cy + Math.sin(a * Math.PI / 4) * 44); g.stroke();
    }
  }
});

const softDisc = () => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  return new T.CanvasTexture(c);
};

function sailTexture(band, emblem) {
  return canvasTexture(128, 128, (g, w, h) => {
    g.fillStyle = '#f2e7c8'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(120,100,60,0.35)';
    for (let y = 16; y < h; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.strokeStyle = 'rgba(120,100,60,0.22)';
    for (let x = 16; x < w; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    // Patches, sewn on where the canvas has been shot through before.
    g.fillStyle = 'rgba(168,146,102,0.6)';
    g.fillRect(18, 28, 27, 21); g.fillRect(80, 64, 23, 18);
    g.strokeStyle = 'rgba(90,75,50,0.65)'; g.lineWidth = 1.4;
    g.strokeRect(18, 28, 27, 21); g.strokeRect(80, 64, 23, 18);
    g.lineWidth = 1;
    g.fillStyle = band; g.fillRect(0, h - 26, w, 26);
    if (emblem) {
      g.fillStyle = emblem;
      g.beginPath(); g.arc(w / 2, 44, 17, 0, 7); g.fill();
      g.fillStyle = '#f2e7c8';
      g.beginPath(); g.arc(w / 2, 44, 8, 0, 7); g.fill();
    }
  });
}

// Planked wood for the hull: seams, butt joints and nail heads, so a
// broadside at pistol range still has something to read.
function woodTexture(base, seam) {
  return canvasTexture(128, 128, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) {
      g.fillStyle = seam; g.fillRect(0, y, w, 2);
      g.fillStyle = 'rgba(255,230,180,0.10)'; g.fillRect(0, y + 2, w, 2);
      for (let x = 10; x < w; x += 34) {
        g.fillStyle = 'rgba(20,12,6,0.55)';
        g.fillRect(x + (y % 32 ? 9 : 0), y + 7, 2.4, 2.4);
      }
    }
  });
}

const FACTION_SAILS = {
  player: () => sailTexture('#8e2323', '#d9a441'),
  merchant: () => sailTexture('#2c5d8a', null),
  raider: () => sailTexture('#26221f', null),
  captain: () => sailTexture('#5b2350', '#c8c2b4'),
  lord: () => sailTexture('#17171c', '#d9a441'),
  letter: () => sailTexture('#7a4a16', null),
};

function shadowed(mesh, cast = true, receive = true) {
  mesh.castShadow = cast; mesh.receiveShadow = receive;
  return mesh;
}

export function buildShipMesh(ship) {
  const def = SHIP_CLASSES[ship.cls];
  const len = 20 + def.guns * 0.85, wid = 7.5 + def.guns * 0.09, hgt = 5.2;
  const grp = new T.Group();
  const wood = new T.MeshStandardMaterial({
    map: woodTexture(ship.kind === 'lord' ? '#4a3826' : '#8a5a30', 'rgba(30,18,8,0.4)'),
    color: ship.kind === 'lord' ? 0x9a8d80 : 0xffffff, roughness: 0.78, flatShading: true, side: T.DoubleSide,
  });
  const dark = new T.MeshStandardMaterial({ color: 0x2e2118, roughness: 0.85, flatShading: true });
  const gold = new T.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.35, metalness: 0.6, flatShading: true });
  // The hull, lofted from true sections where v8 shipped a slab box
  // and a four-sided cone: a counter stern under a flat transom,
  // bilges that round under amidships, a stem that curves up and
  // rakes toward the bowsprit, and a sheer line climbing toward both
  // ends, with the bulwark carried up and returned inside to a cap
  // rail. The planking follows the sections, so she reads as a boat
  // from every quarter.
  const D = hgt - 1.2; // the working deck amidships; the crew stand on it
  const B = wid / 2;
  const stations = [
    // z, half-beam as a fraction of B, keel y, sheer (deck-edge) y
    [-len / 2, 0.84, 1.7, D + 1.15],
    [-len / 2 + len * 0.08, 0.97, 0.2, D + 0.72],
    [-len / 2 + len * 0.2, 1.0, -0.9, D + 0.3],
    [-len * 0.2, 1.0, -1.2, D],
    [0, 1.0, -1.2, D],
    [len * 0.2, 1.0, -1.2, D],
    [len / 2 - len * 0.18, 0.97, -1.05, D + 0.22],
    [len / 2 - len * 0.08, 0.86, -0.55, D + 0.55],
    [len / 2 + len * 0.02, 0.62, 0.5, D + 0.95],
    [len / 2 + len * 0.09, 0.34, 1.9, D + 1.25],
    [len / 2 + len * 0.14, 0.05, 3.1, D + 1.42],
  ].map(([z, bf, keel, sheer]) => ({ z, b: bf * B, keel, sheer }));
  // One section as [x, y] pairs: from the port inner bulwark, over
  // the cap rail, down the topsides, under the keel and up the
  // starboard side to its own inner bulwark.
  const sectionPts = (st) => {
    const r = st.sheer - st.keel;
    return [
      [-0.9, st.sheer + 0.02], [-1.02, st.sheer + 0.62], [-0.97, st.sheer],
      [-1.0, st.keel + r * 0.55], [-0.86, st.keel + r * 0.3], [-0.52, st.keel + r * 0.05],
      [0, st.keel],
      [0.52, st.keel + r * 0.05], [0.86, st.keel + r * 0.3], [1.0, st.keel + r * 0.55],
      [0.97, st.sheer], [1.02, st.sheer + 0.62], [0.9, st.sheer + 0.02],
    ].map(([f, y]) => [f * st.b, y]);
  };
  // The hull's half-beam at a given height on a station, read off
  // the section profile — the wale band below rides on this.
  const halfWidthAt = (st, y) => {
    const r = st.sheer - st.keel;
    const prof = [[st.keel + r * 0.05, 0.52], [st.keel + r * 0.3, 0.86],
      [st.keel + r * 0.55, 1.0], [st.sheer, 0.97]];
    if (y <= prof[0][0]) return prof[0][1] * st.b;
    for (let i = 1; i < prof.length; i++) {
      if (y <= prof[i][0]) {
        const f = (y - prof[i - 1][0]) / (prof[i][0] - prof[i - 1][0]);
        return (prof[i - 1][1] + (prof[i][1] - prof[i - 1][1]) * f) * st.b;
      }
    }
    return 0.97 * st.b;
  };
  // A lofted surface through rows of [x, y, z] points.
  function loftGeometry(rows, uOf, vOf, flip = false) {
    const pos = [], uv = [], idx = [];
    const n = rows[0].length;
    rows.forEach((row, ri) => {
      row.forEach((p, pi) => {
        pos.push(p[0], p[1], p[2]);
        uv.push(uOf(p, ri, pi), vOf(p, ri, pi));
      });
    });
    for (let ri = 0; ri < rows.length - 1; ri++) {
      for (let pi = 0; pi < n - 1; pi++) {
        const a = ri * n + pi, b = a + 1, c = a + n, d = c + 1;
        if (flip) idx.push(a, c, b, b, c, d);
        else idx.push(a, b, c, b, d, c);
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('uv', new T.BufferAttribute(new Float32Array(uv), 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  const hullRows = stations.map((st) => sectionPts(st).map(([x, y]) => [x, y, st.z]));
  const hull = shadowed(new T.Mesh(
    loftGeometry(hullRows, (p) => (p[2] + len / 2) / 7, (p, ri, pi) => pi / 12 * 1.6), wood));
  grp.add(hull);
  // The deck, laid along the sheer between the inner bulwarks.
  const deckRows = stations.map((st) => [
    [-0.9 * st.b, st.sheer + 0.02, st.z], [0.9 * st.b, st.sheer + 0.02, st.z],
  ]);
  const deck = shadowed(new T.Mesh(
    loftGeometry(deckRows, (p) => (p[2] + len / 2) / 7, (p, ri, pi) => pi * 0.8, true), wood));
  grp.add(deck);
  // The transom: a flat panel closing the counter stern, its
  // outline the first section itself.
  const trPts = sectionPts(stations[0]).slice(1, 12);
  const trShape = new T.Shape();
  trShape.moveTo(trPts[0][0], trPts[0][1]);
  for (let i = 1; i < trPts.length; i++) trShape.lineTo(trPts[i][0], trPts[i][1]);
  trShape.closePath();
  const transom = shadowed(new T.Mesh(new T.ShapeGeometry(trShape), dark));
  transom.rotation.y = Math.PI;
  transom.position.z = -len / 2 - 0.03;
  grp.add(transom);
  // A sterncastle set forward of the transom, so the gallery row
  // below is read on the flat stern and not buried in the block.
  const stern = shadowed(new T.Mesh(new T.BoxGeometry(wid * 0.92, hgt * 0.78, len * 0.18), dark));
  stern.position.set(0, hgt * 0.85, -len / 2 + len * 0.13);
  grp.add(stern);
  // The gallery: a lit row of windows across the transom, divided
  // by mullions over a gilded sill.
  const gallery = new T.Mesh(new T.PlaneGeometry(wid * 0.72, 1.25),
    new T.MeshStandardMaterial({ color: 0xffca7a, emissive: 0xa86a1c, emissiveIntensity: 0.7 }));
  gallery.position.set(0, D + 0.55, -len / 2 - 0.1);
  gallery.rotation.y = Math.PI;
  grp.add(gallery);
  for (const fx of [-0.24, 0, 0.24]) {
    const mull = new T.Mesh(new T.BoxGeometry(0.16, 1.25, 0.07), dark);
    mull.position.set(fx * wid, D + 0.55, -len / 2 - 0.13);
    grp.add(mull);
  }
  const sill = new T.Mesh(new T.BoxGeometry(wid * 0.78, 0.16, 0.1), gold);
  sill.position.set(0, D - 0.14, -len / 2 - 0.1);
  grp.add(sill);
  const fore = shadowed(new T.Mesh(new T.BoxGeometry(wid * 0.8, hgt * 0.42, len * 0.16), wood));
  fore.position.set(0, hgt * 0.8, len / 2 - len * 0.05);
  grp.add(fore);
  // A gilded figurehead reaching over the bow wave, bent to the
  // new raked stem.
  const figure = new T.Mesh(new T.ConeGeometry(0.85, 4.6, 6), gold);
  figure.rotation.x = Math.PI / 2.6;
  figure.position.set(0, hgt * 0.66, len / 2 + len * 0.17);
  grp.add(figure);
  // Cathead beams at the bow, angled out over the water.
  for (let s = -1; s <= 1; s += 2) {
    const cat = shadowed(new T.Mesh(new T.BoxGeometry(2.8, 0.42, 0.5), dark));
    cat.position.set(s * wid * 0.34, hgt + 0.75, len / 2 - len * 0.05);
    cat.rotation.z = -s * 0.38;
    grp.add(cat);
  }
  // The wale band, lofted along the topsides at strake height
  // where v8 wrapped a slab box around the hull.
  const waleMat = new T.MeshStandardMaterial({
    color: ship.kind === 'player' ? 0xd9a441 : 0x3a3f45, roughness: 0.5, side: T.DoubleSide,
  });
  for (let s = -1; s <= 1; s += 2) {
    const rows = stations.slice(0, 10).map((st) => [
      [s * (halfWidthAt(st, hgt - 1.35) + 0.07), hgt - 1.35, st.z],
      [s * (halfWidthAt(st, hgt - 2.1) + 0.07), hgt - 2.1, st.z],
    ]);
    const wale = new T.Mesh(loftGeometry(rows, (p) => (p[2] + len / 2) / 7, (p, ri, pi) => pi * 0.2), waleMat);
    grp.add(wale);
  }
  // Deck cargo: barrels and crates amidships, a ship's boat astern.
  const barrelGeo = new T.CylinderGeometry(0.95, 0.95, 1.9, 7);
  for (let i = 0; i < 3; i++) {
    const b = shadowed(new T.Mesh(barrelGeo, dark));
    b.position.set(-wid * 0.22 + i * 1.9, hgt + 0.15, -len * 0.08 + (i % 2) * 2.2);
    grp.add(b);
  }
  const crate = shadowed(new T.Mesh(new T.BoxGeometry(2.6, 2.2, 2.6), wood));
  crate.position.set(wid * 0.2, hgt + 0.3, len * 0.12);
  grp.add(crate);
  const boat = shadowed(new T.Mesh(new T.BoxGeometry(2.6, 1.1, 7.5), dark));
  boat.position.set(0, hgt + 0.9, -len * 0.3);
  grp.add(boat);
  // A deck grating forward of the mainmast, slats over a dark well.
  const grat = shadowed(new T.Mesh(new T.BoxGeometry(3.6, 0.16, 2.8), dark));
  grat.position.set(0, hgt - 1.05, len * 0.24);
  grp.add(grat);
  for (let i = 0; i < 5; i++) {
    const slat = new T.Mesh(new T.BoxGeometry(3.6, 0.07, 0.3), wood);
    slat.position.set(0, hgt - 0.94, len * 0.24 - 1.1 + i * 0.55);
    grp.add(slat);
  }
  // The ship's wheel on its pedestal, aft.
  const wheel = shadowed(new T.Mesh(new T.TorusGeometry(1.15, 0.17, 6, 12), dark));
  wheel.position.set(0, hgt + 0.7, -len * 0.34);
  grp.add(wheel);
  const wheelPost = shadowed(new T.Mesh(new T.BoxGeometry(0.5, 1.6, 0.5), dark));
  wheelPost.position.set(0, hgt - 0.2, -len * 0.34);
  grp.add(wheelPost);
  // The capstan amidships, a binnacle before the wheel, and the stern
  // lanterns lit against the dusk.
  const capstan = shadowed(new T.Mesh(new T.CylinderGeometry(1.15, 1.4, 1.9, 8), dark));
  capstan.position.set(0, hgt + 0.1, len * 0.02);
  grp.add(capstan);
  const capstanTop = new T.Mesh(new T.CylinderGeometry(1.35, 1.35, 0.3, 8), gold);
  capstanTop.position.set(0, hgt + 1.1, len * 0.02);
  grp.add(capstanTop);
  const binnacle = shadowed(new T.Mesh(new T.BoxGeometry(0.9, 1.5, 0.9), dark));
  binnacle.position.set(0, hgt + 0.1, -len * 0.34 + 2.6);
  grp.add(binnacle);
  // Three stern lanterns across the transom cap — one at each
  // quarter and a taller one at the centre, as a flagship wears them.
  const lantern = (x, topY) => {
    const post = new T.Mesh(new T.CylinderGeometry(0.13, 0.13, topY - (D + 1.55), 5), dark);
    post.position.set(x, (topY + D + 1.55) / 2, -len / 2 - 0.18);
    grp.add(post);
    const globe = new T.Mesh(new T.SphereGeometry(0.52, 7, 6),
      new T.MeshStandardMaterial({ color: 0xffca7a, emissive: 0xa86a1c, emissiveIntensity: 0.9 }));
    globe.position.set(x, topY, -len / 2 - 0.18);
    grp.add(globe);
  };
  lantern(-wid * 0.32, D + 2.6);
  lantern(wid * 0.32, D + 2.6);
  lantern(0, D + 3.0);
  // A railing across the poop's after edge, posts and a top rail.
  const poopZ = -len / 2 + len * 0.045;
  const poopTop = hgt * 0.85 + hgt * 0.39;
  const railTop = shadowed(new T.Mesh(new T.BoxGeometry(wid * 0.78, 0.15, 0.15), dark));
  railTop.position.set(0, poopTop + 0.88, poopZ);
  grp.add(railTop);
  for (const fx of [-0.36, -0.12, 0.12, 0.36]) {
    const post = new T.Mesh(new T.BoxGeometry(0.14, 0.88, 0.14), dark);
    post.position.set(fx * wid, poopTop + 0.44, poopZ);
    grp.add(post);
  }
  // Crew on deck: coats by faction, hands at the guns and the braces,
  // the captain alone on the sterncastle.
  const coatCols = { player: 0x274b73, merchant: 0x5d6e46, raider: 0x4a3a30, captain: 0x5b2350, lord: 0x17171c, letter: 0x7a4a16 };
  const skin = new T.MeshStandardMaterial({ color: 0xd9a37a, roughness: 0.8, flatShading: true });
  const crew = [];
  const crewFigure = (coat, x, y, z, ry) => {
    const f = new T.Group();
    const body = shadowed(new T.Mesh(new T.CylinderGeometry(0.55, 0.78, 2.2, 6),
      new T.MeshStandardMaterial({ color: coat, roughness: 0.9, flatShading: true })));
    body.position.y = 1.1; f.add(body);
    const head = shadowed(new T.Mesh(new T.SphereGeometry(0.52, 7, 6), skin));
    head.position.y = 2.62; f.add(head);
    const hat = new T.Mesh(new T.CylinderGeometry(0.64, 0.64, 0.2, 7), dark);
    hat.position.y = 3.05; f.add(hat);
    f.position.set(x, y, z); f.rotation.y = ry;
    f.userData.y = y;
    grp.add(f);
    crew.push(f);
  };
  const deckY = hgt - 1.2;
  const coat = coatCols[ship.kind] ?? 0x4a3a30;
  crewFigure(coat, -wid * 0.26, deckY, -len * 0.16, 1.4);
  crewFigure(coat, wid * 0.26, deckY, -len * 0.02, -1.4);
  crewFigure(coat, -wid * 0.2, deckY, len * 0.14, 1.2);
  crewFigure(coat, wid * 0.18, deckY, len * 0.3, -1.1);
  if (ship.kind === 'player' || ship.kind === 'lord' || ship.kind === 'captain') {
    crewFigure(0xa8232a, -wid * 0.22, hgt * 1.24, -len / 2 + len * 0.1, Math.PI); // the captain, aft at the taffrail, clear of the spanker's swing
    crewFigure(coat, 0.4, deckY, -len * 0.34 + 1.8, Math.PI);          // the helmsman
    crewFigure(coat, -wid * 0.1, hgt * 1.01, len / 2 - len * 0.05, 0); // the lookout, on the forecastle
  }
  // Cannon snouts along both broadsides.
  const gunGeo = new T.CylinderGeometry(0.32, 0.38, 2.6, 6);
  gunGeo.rotateZ(Math.PI / 2);
  const perSide = Math.min(12, Math.max(2, Math.round(def.guns / 2)));
  for (let s = -1; s <= 1; s += 2) {
    for (let i = 0; i < perSide; i++) {
      const gun = new T.Mesh(gunGeo, dark);
      gun.position.set(s * (wid / 2 + 0.7), hgt - 1.5, -len * 0.36 + (i / Math.max(1, perSide - 1)) * len * 0.72);
      grp.add(gun);
    }
  }
  // Masts, yards and bulged sails that breathe with the wind.
  const sails = [];
  const tex = FACTION_SAILS[ship.kind] ? FACTION_SAILS[ship.kind]() : FACTION_SAILS.raider();
  const spar = new T.MeshStandardMaterial({ color: 0x4a341e, roughness: 0.85, flatShading: true });
  const mastZs = def.masts === 1 ? [0.5] : def.masts === 2 ? [-4.5, 4.5] : [-8.5, 0, 8];
  const mh = 21 + def.guns * 0.22;
  for (const mz of mastZs) {
    const mast = shadowed(new T.Mesh(new T.CylinderGeometry(0.42, 0.55, mh, 6), spar));
    mast.position.set(0, hgt + mh / 2 - 1, mz);
    grp.add(mast);
    for (let yi = 0; yi < 2; yi++) {
      const sw = 10.5 - yi * 2.2, sh = 6.4 - yi * 1.1;
      const yard = shadowed(new T.Mesh(new T.CylinderGeometry(0.22, 0.22, sw + 1.6, 5), spar));
      yard.rotation.z = Math.PI / 2;
      yard.position.set(0, hgt + mh - 3.4 - yi * 6.4, mz);
      grp.add(yard);
      const geo = new T.PlaneGeometry(sw, sh, 6, 4);
      const pos = geo.attributes.position;
      for (let vi = 0; vi < pos.count; vi++) {
        const u = pos.getX(vi) / sw + 0.5, v = pos.getY(vi) / sh + 0.5;
        pos.setZ(vi, Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * 1.7);
      }
      // Hang the canvas FROM its yard: with the geometry's origin at
      // the head, the renderer's sail-set scaling furls the sail up to
      // the yard instead of shrinking it around its own centre and
      // leaving it floating between the spars (the v7 glitch).
      geo.translate(0, -sh / 2, 0);
      geo.computeVertexNormals();
      const sail = shadowed(new T.Mesh(geo, new T.MeshStandardMaterial({ map: tex, side: T.DoubleSide, roughness: 0.95, flatShading: true })));
      sail.position.set(0, hgt + mh - 3.4 - yi * 6.4 - 0.3, mz + 0.35);
      grp.add(sail);
      sails.push({ mesh: sail, base: pos.array.slice(), phase: mz * 0.7 + yi * 1.3 });
    }
  }
  // Bowsprit, a jib, and a spanker aft — the fore-and-aft canvas.
  const bowsprit = new T.Mesh(new T.CylinderGeometry(0.26, 0.34, len * 0.5, 5), spar);
  bowsprit.rotation.x = Math.PI / 2.5;
  bowsprit.position.set(0, hgt + 2.6, len / 2 + len * 0.18);
  grp.add(bowsprit);
  const sailMat = new T.MeshStandardMaterial({ map: tex, side: T.DoubleSide, roughness: 0.95, flatShading: true });
  // A spar laid between two points, for the gaff and the boom.
  const sparBetween = (a, b, r) => {
    const va = new T.Vector3(a[0], a[1], a[2]);
    const vb = new T.Vector3(b[0], b[1], b[2]);
    const dir = vb.clone().sub(va);
    const m = shadowed(new T.Mesh(new T.CylinderGeometry(r, r * 1.15, dir.length(), 5), spar));
    m.position.copy(va).addScaledVector(dir, 0.5);
    m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize());
    grp.add(m);
    return m;
  };
  // The jib, bent to the forestay: where v8 flew one flat triangle
  // that read as a board, the cloth is now a five-by-five grid over
  // the same three corners, bellied to leeward with a roached leech,
  // so the light breaks across it from ahead, astern and the side.
  const jibA = [0, hgt + 3.4, len / 2 + len * 0.38];
  const jibB = [0, hgt + mh - 4.5, mastZs[mastZs.length - 1] + 0.3];
  const jibC = [0, hgt + 1.2, len / 2 - 1];
  const jibRows = [];
  const JR = 5, JS = 5;
  for (let r = 0; r <= JR; r++) {
    const fr = r / JR;
    const luff = jibA.map((a, i) => a + (jibB[i] - a) * fr);
    const leech = jibC.map((c, i) => c + (jibB[i] - c) * fr);
    const row = [];
    for (let s = 0; s <= JS; s++) {
      const fs = s / JS;
      const p = luff.map((l, i) => l + (leech[i] - l) * fs);
      const belly = Math.sin(Math.PI * fs) * Math.sin(Math.PI * (0.12 + 0.76 * fr)) * (1 - fr * 0.85) * 1.15;
      row.push([p[0] + belly, p[1], p[2]]);
    }
    jibRows.push(row);
  }
  const jib = shadowed(new T.Mesh(
    loftGeometry(jibRows, (p, ri, pi) => pi / JS, (p, ri, pi) => ri / JR), sailMat));
  grp.add(jib);
  sails.push({ mesh: jib, base: null, phase: 9, noFurl: true });
  // The spanker aft: a true gaff sail where v8 bent on one flat
  // triangle that sloped like a ramp into the sea. Four corners —
  // throat and peak along the gaff, tack and clew along the boom —
  // two real spars to hang it from, and a six-by-four grid of cloth
  // bellied off the mast, so from the chase camera astern she reads
  // as a sail on its spars, not a board.
  const aftZ = mastZs[0];
  const spThroat = [0, hgt + mh * 0.8, aftZ - 0.35];
  const spPeak = [0, hgt + mh * 0.96, aftZ - (len / 2 + aftZ) * 0.52];
  const spClew = [0, hgt + 2.1, -len / 2 + 0.4];
  const spTack = [0, hgt + 2.0, aftZ - 0.45];
  sparBetween(spThroat, spPeak, 0.2);                        // the gaff
  sparBetween(spTack, [0, hgt + 2.15, -len / 2 - 0.5], 0.24); // the boom, out over the stern
  const spRows = [];
  const SR = 4, SS = 6;
  for (let r = 0; r <= SR; r++) {
    const fr = r / SR;
    const row = [];
    for (let s = 0; s <= SS; s++) {
      const fs = s / SS;
      const top = spThroat.map((a, i) => a + (spPeak[i] - a) * fs);
      const bot = spTack.map((a, i) => a + (spClew[i] - a) * fs);
      const p = top.map((t, i) => t + (bot[i] - t) * fr);
      const belly = Math.sin(Math.PI * fs) * Math.sin(Math.PI * fr) * 0.95;
      row.push([p[0] + belly, p[1], p[2]]);
    }
    spRows.push(row);
  }
  const spanker = shadowed(new T.Mesh(
    loftGeometry(spRows, (p, ri, pi) => pi / SS * 1.2, (p, ri, pi) => 1 - ri / SR), sailMat));
  grp.add(spanker);
  sails.push({ mesh: spanker, base: null, phase: 11, noFurl: true });
  // Rigging: stays and shrouds in taut dark lines, with ratlines
  // rove across the shrouds for the topmen.
  const rig = [];
  const topY = hgt + mh - 1.2;
  for (const mz of mastZs) {
    rig.push(0, topY, mz, 0, hgt + 3.2, len / 2 + len * 0.36);       // forestay
    rig.push(0, topY, mz, 0, hgt + 2.2, -len / 2 - 1);               // backstay
    for (let s = -1; s <= 1; s += 2) {
      rig.push(0, topY - 1.5, mz, s * (wid / 2 + 0.4), hgt - 0.4, mz + 1.6); // shrouds
      rig.push(0, topY - 1.5, mz, s * (wid / 2 + 0.4), hgt - 0.4, mz - 1.6);
      for (const f of [0.32, 0.52, 0.72]) { // ratlines between the pair
        const rx = s * (wid / 2 + 0.4) * f;
        const ry = (topY - 1.5) * (1 - f) + (hgt - 0.4) * f;
        rig.push(rx, ry, mz + 1.6 * f, rx, ry, mz - 1.6 * f);
      }
    }
  }
  // The spanker's peak halyard, from the aft masthead to the
  // gaff's tip, and its sheet, worked from the clew to the cap.
  rig.push(0, topY, aftZ, spPeak[0], spPeak[1], spPeak[2]);
  rig.push(spClew[0], spClew[1], spClew[2], 0, D + 1.7, -len / 2 - 0.1);
  const rigGeo = new T.BufferGeometry();
  rigGeo.setAttribute('position', new T.BufferAttribute(new Float32Array(rig), 3));
  const rigging = new T.LineSegments(rigGeo, new T.LineBasicMaterial({ color: 0x14100c, transparent: true, opacity: 0.8 }));
  grp.add(rigging);
  // Channels where the shrouds land, with deadeyes seized along
  // them — the black ledges a broadside view reads first.
  for (const mz of mastZs) {
    for (let s = -1; s <= 1; s += 2) {
      const chan = shadowed(new T.Mesh(new T.BoxGeometry(1.5, 0.22, 4.6), dark));
      chan.position.set(s * (wid / 2 + 0.35), hgt - 0.15, mz);
      grp.add(chan);
      for (const dz of [-1.6, 0, 1.6]) {
        const eye = new T.Mesh(new T.BoxGeometry(0.36, 0.52, 0.36), dark);
        eye.position.set(s * (wid / 2 + 0.6), hgt - 0.72, mz + dz);
        grp.add(eye);
      }
    }
  }
  // Ensign at the main masthead, and a white flag when she has struck.
  const flagGeo = new T.PlaneGeometry(3.6, 2.2, 5, 1);
  const flag = new T.Mesh(flagGeo, new T.MeshLambertMaterial({
    color: ship.kind === 'player' ? 0xa8232a : ship.kind === 'lord' ? 0x17171c : 0x24425e, side: T.DoubleSide,
  }));
  const topMast = mastZs[Math.floor(mastZs.length / 2)];
  flag.position.set(1.8, hgt + mh - 0.6, topMast);
  grp.add(flag);
  const white = new T.Mesh(new T.PlaneGeometry(3, 2),
    new T.MeshLambertMaterial({ color: 0xf4f1e6, side: T.DoubleSide }));
  white.position.copy(flag.position); white.visible = false;
  grp.add(white);
  grp.userData = { sails, flag, white, crew, coat, len, wid, hgt };
  return grp;
}

// Palms share their geometry and bark — a hundred and fifty isles
// wear them, and the sea cannot afford a new tree per island.
const palmTrunkGeo = new T.CylinderGeometry(0.5, 0.8, 7, 5);
const palmTrunkMat = new T.MeshStandardMaterial({ color: 0x6e4a26, roughness: 0.9 });
const palmFrondGeo = new T.ConeGeometry(4.4, 1.8, 6);
const palmFrondMat = new T.MeshStandardMaterial({ color: 0x3f7031, roughness: 0.9, flatShading: true });
function palm(x, y, z, s) {
  const grp = new T.Group();
  const trunk = new T.Mesh(palmTrunkGeo, palmTrunkMat);
  trunk.scale.setScalar(s);
  trunk.position.y = 3.4 * s; trunk.rotation.z = 0.14;
  grp.add(trunk);
  const fronds = new T.Mesh(palmFrondGeo, palmFrondMat);
  fronds.scale.setScalar(s);
  fronds.position.set(0.9 * s, 7.2 * s, 0);
  grp.add(fronds);
  grp.position.set(x, y, z);
  return grp;
}

function buildIsland(port, idx) {
  const grp = new T.Group();
  const beach = shadowed(new T.Mesh(new T.CylinderGeometry(132, 158, 10, 9),
    new T.MeshStandardMaterial({ color: 0xd6bd8d, roughness: 1, flatShading: true })), false, true);
  beach.position.y = 1;
  grp.add(beach);
  const green = shadowed(new T.Mesh(new T.CylinderGeometry(98, 120, 16, 9),
    new T.MeshStandardMaterial({ color: 0x4d7a3d, roughness: 1, flatShading: true })), true, true);
  green.position.y = 4;
  grp.add(green);
  const roofCols = [0x9c3a2a, 0x7a4a8e, 0x2c5d8a, 0xb07a2a];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + idx * 1.3;
    const hx = Math.cos(a) * (34 + (i % 3) * 14), hz = Math.sin(a) * (34 + (i % 2) * 16);
    const hh = 7 + (i % 3) * 2.4;
    const house = shadowed(new T.Mesh(new T.BoxGeometry(13, hh, 11),
      new T.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.9, flatShading: true })));
    house.position.set(hx, 10 + hh / 2, hz);
    house.rotation.y = a * 0.4;
    grp.add(house);
    const roof = shadowed(new T.Mesh(new T.ConeGeometry(10.5, 5.5, 4),
      new T.MeshStandardMaterial({ color: roofCols[i % 4], roughness: 0.9, flatShading: true })));
    roof.position.set(hx, 10 + hh + 2.6, hz); roof.rotation.y = Math.PI / 4 + a * 0.4;
    grp.add(roof);
  }
  grp.add(palm(58, 9, -38, 1.25));
  grp.add(palm(-64, 9, 20, 1.05));
  grp.add(palm(16, 9, 66, 0.9));
  // Plantation fields in patched greens and golds.
  const fieldCols = [0x86a03c, 0xc2a83e, 0x6d8f34, 0xa8893a];
  for (let i = 0; i < 4; i++) {
    const field = new T.Mesh(new T.BoxGeometry(26, 1.2, 17),
      new T.MeshStandardMaterial({ color: fieldCols[i], roughness: 1, flatShading: true }));
    const a = idx * 0.9 + i * 1.7;
    field.position.set(Math.cos(a) * 62, 11.6, Math.sin(a) * 62);
    field.rotation.y = a * 0.6;
    grp.add(field);
  }
  // Cargo waiting on the dock, and the harbour ensign.
  for (let i = 0; i < 3; i++) {
    const c = shadowed(new T.Mesh(new T.BoxGeometry(4.4, 3.6, 4.4),
      new T.MeshStandardMaterial({ color: 0x8a6134, roughness: 0.95, flatShading: true })));
    c.position.set(-3.4 + i * 3.4, 6.4, 112 + i * 13);
    grp.add(c);
  }
  // A warehouse row along the dock, barrels waiting for a bottom,
  // and a second stand of palms over the anchorage.
  const warehouse = shadowed(new T.Mesh(new T.BoxGeometry(30, 10, 13),
    new T.MeshStandardMaterial({ color: 0xd9c9a3, roughness: 0.95, flatShading: true })));
  warehouse.position.set(-34, 12, 104);
  grp.add(warehouse);
  const whRoof = shadowed(new T.Mesh(new T.ConeGeometry(21, 6, 4),
    new T.MeshStandardMaterial({ color: 0x7a4a2a, roughness: 0.95, flatShading: true })));
  whRoof.position.set(-34, 20, 104); whRoof.rotation.y = Math.PI / 4; whRoof.scale.set(1.15, 1, 0.55);
  grp.add(whRoof);
  const dockBarrelGeo = new T.CylinderGeometry(1.8, 1.8, 3.6, 7);
  for (let i = 0; i < 4; i++) {
    const b = shadowed(new T.Mesh(dockBarrelGeo,
      new T.MeshStandardMaterial({ color: 0x6e4a26, roughness: 0.95, flatShading: true })));
    b.position.set(6.5, 6.2, 96 + i * 11);
    grp.add(b);
  }
  grp.add(palm(-88, 9, 62, 1.15));
  grp.add(palm(92, 9, 54, 0.95));
  const pole = new T.Mesh(new T.CylinderGeometry(0.35, 0.45, 17, 5),
    new T.MeshStandardMaterial({ color: 0x4a341e, roughness: 0.9 }));
  pole.position.set(14, 17, 96);
  grp.add(pole);
  const ensign = new T.Mesh(new T.PlaneGeometry(6.4, 3.6),
    new T.MeshLambertMaterial({ color: 0xa8232a, side: T.DoubleSide }));
  ensign.position.set(17.2, 23.4, 96);
  grp.add(ensign);
  if (idx % 3 === 0) {
    const tower = shadowed(new T.Mesh(new T.CylinderGeometry(4.5, 6, 30, 8),
      new T.MeshStandardMaterial({ color: 0xf0ead6, roughness: 0.8 })));
    tower.position.set(84, 22, 30);
    grp.add(tower);
    const lamp = new T.Mesh(new T.SphereGeometry(3.2, 8, 6),
      new T.MeshBasicMaterial({ color: 0xffd777 }));
    lamp.position.set(84, 39, 30);
    grp.add(lamp);
  }
  const dock = shadowed(new T.Mesh(new T.BoxGeometry(10, 2.5, 74),
    new T.MeshStandardMaterial({ color: 0x5d4126, roughness: 0.95 })));
  dock.position.set(0, 3.4, 128);
  grp.add(dock);
  grp.position.set(port.x, 0, port.z);
  return grp;
}

// One of the hundred and fifty charted isles: a green rock and its
// palms, built from shared stone so the whole archipelago stays cheap.
const isleRockGeo = new T.ConeGeometry(1, 0.52, 7);
const isleSandGeo = new T.CylinderGeometry(1, 1.12, 0.1, 9);
const isleSandMat = new T.MeshStandardMaterial({ color: 0xd6bd8d, roughness: 1, flatShading: true });
const isleHouseGeo = new T.BoxGeometry(8, 5.5, 7);
const isleHouseMat = new T.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.95, flatShading: true });
const isleRoofGeo = new T.ConeGeometry(6.4, 3.6, 4);
const isleRoofMats = [0x9c3a2a, 0x7a4a8e, 0x2c5d8a, 0xb07a2a].map((c) =>
  new T.MeshStandardMaterial({ color: c, roughness: 0.95, flatShading: true }));
function buildIsle(isle, idx) {
  const grp = new T.Group();
  // No two of the hundred and fifty wear quite the same green.
  const rockMat = new T.MeshStandardMaterial({ color: 0x5d7a48, roughness: 1, flatShading: true });
  rockMat.color.offsetHSL(((idx * 37) % 9 - 4) * 0.006, 0, ((idx * 53) % 9 - 4) * 0.012);
  const sand = new T.Mesh(isleSandGeo, isleSandMat);
  sand.scale.set(isle.r * 1.25, isle.r, isle.r * 1.25);
  sand.position.y = isle.r * 0.02;
  sand.receiveShadow = true;
  grp.add(sand);
  const rock = new T.Mesh(isleRockGeo, rockMat);
  rock.scale.set(isle.r, isle.r, isle.r);
  rock.position.y = isle.r * 0.17;
  rock.receiveShadow = true;
  rock.rotation.y = (idx * 1.7) % Math.PI;
  grp.add(rock);
  // A shoulder of rock beside the peak, so she is not a bare cone:
  // a second, lower summit with its own palm, and a rocky point.
  const shoulder = new T.Mesh(isleRockGeo, rockMat);
  shoulder.scale.set(isle.r * 0.58, isle.r * 0.62, isle.r * 0.58);
  shoulder.position.set(isle.r * 0.34, isle.r * 0.13, -isle.r * 0.26);
  shoulder.rotation.y = (idx * 2.3) % Math.PI;
  shoulder.receiveShadow = true;
  grp.add(shoulder);
  grp.add(palm(-isle.r * 0.24, isle.r * 0.34, isle.r * 0.1, 1.5));
  grp.add(palm(isle.r * 0.34, isle.r * 0.36, -isle.r * 0.26, 1.1));
  if (isle.r > 58) grp.add(palm(isle.r * 0.3, isle.r * 0.32, -isle.r * 0.22, 1.05));
  if (isle.r > 84) grp.add(palm(isle.r * 0.02, isle.r * 0.36, isle.r * 0.34, 0.85));
  // The bigger isles are lived on: a fisher's house or two above the beach.
  if (isle.r > 64) {
    const n = isle.r > 84 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const a = idx * 1.9 + i * 2.4;
      const hx = Math.cos(a) * isle.r * 0.42, hz = Math.sin(a) * isle.r * 0.42;
      const house = new T.Mesh(isleHouseGeo, isleHouseMat);
      house.position.set(hx, isle.r * 0.3, hz);
      house.rotation.y = a * 0.5;
      grp.add(house);
      const roof = new T.Mesh(isleRoofGeo, isleRoofMats[(idx + i) % 4]);
      roof.position.set(hx, isle.r * 0.3 + 4.4, hz);
      roof.rotation.y = Math.PI / 4 + a * 0.5;
      grp.add(roof);
    }
  }
  grp.position.set(isle.x, 0, isle.z);
  return grp;
}

// A foam wake: a ribbon of past stern positions, fading astern.
class Wake {
  constructor(scene) {
    this.max = 42;
    this.pts = [];
    this.geo = new T.BufferGeometry();
    this.positions = new Float32Array(this.max * 2 * 3);
    this.colors = new Float32Array(this.max * 2 * 3);
    this.geo.setAttribute('position', new T.BufferAttribute(this.positions, 3));
    this.geo.setAttribute('color', new T.BufferAttribute(this.colors, 3));
    const idx = [];
    for (let i = 0; i < this.max - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.geo.setIndex(idx);
    this.mesh = new T.Mesh(this.geo, new T.MeshBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.4, depthWrite: false,
    }));
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }
  push(x, z, heading, width) {
    this.pts.unshift({ x, z, heading, width });
    if (this.pts.length > this.max) this.pts.pop();
    for (let i = 0; i < this.max; i++) {
      const p = this.pts[Math.min(i, this.pts.length - 1)] || { x, z, heading, width };
      const fade = 1 - i / this.max;
      const px = Math.cos(p.heading), pz = -Math.sin(p.heading);
      const w = p.width * (0.6 + i * 0.05);
      this.positions.set([p.x + px * w, 0.55, p.z + pz * w, p.x - px * w, 0.55, p.z - pz * w], i * 6);
      const c = 0.75 * fade + 0.08;
      this.colors.set([c * 0.8, c * 0.95, c, c * 0.8, c * 0.95, c], i * 6);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
}

// CPU particle pool for splashes, splinters and spray.
class Particles {
  constructor(scene) {
    this.max = 700;
    this.n = 0;
    this.pos = new Float32Array(this.max * 3);
    this.col = new Float32Array(this.max * 3);
    this.vel = new Float32Array(this.max * 3);
    this.life = new Float32Array(this.max);
    this.grav = new Float32Array(this.max);
    this.geo = new T.BufferGeometry();
    this.geo.setAttribute('position', new T.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new T.BufferAttribute(this.col, 3));
    this.points = new T.Points(this.geo, new T.PointsMaterial({
      size: 3.2, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false,
      map: softDisc(), alphaTest: 0.02,
    }));
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
  burst(x, y, z, count, color, speed, up, grav) {
    const c = new T.Color(color);
    for (let i = 0; i < count; i++) {
      if (this.n >= this.max) return;
      const j = this.n++;
      this.pos.set([x, y, z], j * 3);
      const a = Math.random() * Math.PI * 2, r = Math.random() * speed;
      this.vel.set([Math.cos(a) * r, up * (0.4 + Math.random() * 0.8), Math.sin(a) * r], j * 3);
      this.col.set([c.r, c.g, c.b], j * 3);
      this.life[j] = 0.5 + Math.random() * 0.7;
      this.grav[j] = grav;
    }
  }
  step(dt) {
    let alive = 0;
    for (let j = 0; j < this.n; j++) {
      this.life[j] -= dt;
      if (this.life[j] <= 0) continue;
      this.vel[j * 3 + 1] -= this.grav[j] * dt;
      this.pos[j * 3] += this.vel[j * 3] * dt;
      this.pos[j * 3 + 1] += this.vel[j * 3 + 1] * dt;
      this.pos[j * 3 + 2] += this.vel[j * 3 + 2] * dt;
      if (this.pos[j * 3 + 1] < 0.3) this.pos[j * 3 + 1] = 0.3;
      if (alive !== j) {
        this.pos.copyWithin(alive * 3, j * 3, j * 3 + 3);
        this.col.copyWithin(alive * 3, j * 3, j * 3 + 3);
        this.vel.copyWithin(alive * 3, j * 3, j * 3 + 3);
        this.life[alive] = this.life[j]; this.grav[alive] = this.grav[j];
      }
      alive++;
    }
    this.n = alive;
    this.geo.setDrawRange(0, this.n);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
}

// Broadside smoke: soft sprites that bloom, drift and thin.
class Smoke {
  constructor(scene) {
    this.pool = [];
    const tex = softDisc();
    for (let i = 0; i < 70; i++) {
      const m = new T.SpriteMaterial({ map: tex, color: 0xcfc9bd, transparent: true, opacity: 0, depthWrite: false });
      const s = new T.Sprite(m);
      s.visible = false;
      scene.add(s);
      this.pool.push({ s, life: 0, max: 1, vx: 0, vy: 0, vz: 0, grow: 10 });
    }
    this.next = 0;
  }
  puff(x, y, z, dirX, dirZ, big) {
    for (let i = 0; i < (big ? 11 : 5); i++) {
      const p = this.pool[this.next];
      this.next = (this.next + 1) % this.pool.length;
      p.life = p.max = 1.5 + Math.random() * 1.3;
      p.s.visible = true;
      p.s.position.set(x + (Math.random() - 0.5) * 16, y + Math.random() * 3, z + (Math.random() - 0.5) * 16);
      p.vx = dirX * (3 + Math.random() * 5);
      p.vz = dirZ * (3 + Math.random() * 5);
      p.vy = 1.6 + Math.random() * 1.6;
      p.grow = 9 + Math.random() * 8;
      p.s.scale.set(5, 5, 1);
    }
  }
  step(dt, windDir, windKn) {
    const wx = Math.sin(windDir + Math.PI) * windKn * 0.14, wz = Math.cos(windDir + Math.PI) * windKn * 0.14;
    for (const p of this.pool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) { p.s.visible = false; p.s.material.opacity = 0; continue; }
      const f = p.life / p.max;
      p.s.position.x += (p.vx + wx) * dt;
      p.s.position.y += p.vy * dt;
      p.s.position.z += (p.vz + wz) * dt;
      const sc = 5 + (1 - f) * p.grow * 2.4;
      p.s.scale.set(sc, sc, 1);
      p.s.material.opacity = 0.5 * Math.min(1, f * 2.4) * (f < 0.85 ? 1 : f);
    }
  }
}

// The dotted arc a broadside draws on the air: every ball in flight
// sheds a fading point of light, so a fired broadside hangs for a
// breath as a dotted trajectory before the shot lands.
class TrailDots {
  constructor(scene) {
    this.max = 300;
    this.cursor = 0;
    this.pos = new Float32Array(this.max * 3);
    this.col = new Float32Array(this.max * 3);
    this.base = new Float32Array(this.max * 3);
    this.life = new Float32Array(this.max);
    for (let i = 0; i < this.max; i++) this.pos[i * 3 + 1] = -60;
    this.geo = new T.BufferGeometry();
    this.geo.setAttribute('position', new T.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new T.BufferAttribute(this.col, 3));
    this.points = new T.Points(this.geo, new T.PointsMaterial({
      size: 2.6, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false,
      map: softDisc(), alphaTest: 0.02,
    }));
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
  drop(x, y, z, r = 1, g = 0.9, b = 0.62) {
    const j = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    this.pos.set([x, y, z], j * 3);
    this.base.set([r, g, b], j * 3);
    this.col.set([r, g, b], j * 3);
    this.life[j] = 0.85;
  }
  step(dt) {
    for (let j = 0; j < this.max; j++) {
      if (this.life[j] <= 0) continue;
      this.life[j] -= dt;
      if (this.life[j] <= 0) { this.pos[j * 3 + 1] = -60; continue; }
      const f = 0.3 + 0.7 * (this.life[j] / 0.85);
      this.col.set([this.base[j * 3] * f, this.base[j * 3 + 1] * f, this.base[j * 3 + 2] * f], j * 3);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
}

// A boarding crowd: a dozen more hands massed on a deck when the
// grapples are over — two ranks facing the enemy's side.
const crowdBodyGeo = new T.CylinderGeometry(0.55, 0.78, 2.2, 6);
const crowdHeadGeo = new T.SphereGeometry(0.52, 7, 6);
const crowdSkinMat = new T.MeshStandardMaterial({ color: 0xd9a37a, roughness: 0.8, flatShading: true });
function buildCrowd(ship) {
  const coatCols = { player: 0x274b73, merchant: 0x5d6e46, raider: 0x4a3a30, captain: 0x5b2350, lord: 0x17171c, letter: 0x7a4a16, consort: 0x274b73 };
  const mat = new T.MeshStandardMaterial({ color: coatCols[ship.kind] ?? 0x4a3a30, roughness: 0.9, flatShading: true });
  const grp = new T.Group();
  const def = SHIP_CLASSES[ship.cls];
  const len = 20 + def.guns * 0.85, wid = 7.5 + def.guns * 0.09, deckY = 5.2 - 1.2;
  for (let i = 0; i < 12; i++) {
    const f = new T.Group();
    const body = new T.Mesh(crowdBodyGeo, mat);
    body.position.y = 1.1; body.castShadow = true;
    f.add(body);
    const head = new T.Mesh(crowdHeadGeo, crowdSkinMat);
    head.position.y = 2.62;
    f.add(head);
    const rank = i % 2, file = Math.floor(i / 2);
    f.position.set((rank ? -1 : 1) * wid * 0.17, deckY, -len * 0.3 + file * len * 0.115);
    f.rotation.y = rank ? -1.2 : 1.2;
    grp.add(f);
  }
  grp.visible = false;
  return grp;
}

export class Sea3D {
  constructor(canvas) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFSoftShadowMap;
    this.renderer.outputEncoding = T.sRGBEncoding;
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.scene = new T.Scene();
    this.scene.fog = new T.Fog(0x9fc8c0, 500, 3400);
    this.camera = new T.PerspectiveCamera(55, 16 / 9, 0.5, 9000);
    this.sun = new T.DirectionalLight(0xffc37a, 1.25);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.left = -190; this.sun.shadow.camera.right = 190;
    this.sun.shadow.camera.top = 190; this.sun.shadow.camera.bottom = -190;
    this.sun.shadow.camera.near = 40; this.sun.shadow.camera.far = 1800;
    this.sun.shadow.bias = -0.0006;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
    this.fill = new T.DirectionalLight(0x9fc4d8, 0.28);
    this.fill.position.set(-400, 300, -500);
    this.scene.add(this.fill);
    this.scene.add(new T.HemisphereLight(0xffe3b3, 0x14424e, 0.62));
    // The sun's glow, riding far off in its own direction.
    this.sunSprite = new T.Sprite(new T.SpriteMaterial({
      map: softDisc(), color: 0xffdf9e, transparent: true, opacity: 0.85, fog: false, depthWrite: false,
    }));
    this.sunSprite.scale.set(1500, 1500, 1);
    this.scene.add(this.sunSprite);
    // Sky dome with a gradient shader.
    this.skyUni = {
      top: { value: new T.Color(0x5d94b5) }, horizon: { value: new T.Color(0xf6cf8e) },
    };
    const sky = new T.Mesh(new T.SphereGeometry(4200, 18, 10), new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, fog: false,
      uniforms: this.skyUni,
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 horizon; varying vec3 vP; void main(){ float h = clamp(normalize(vP).y * 1.6, 0.0, 1.0); gl_FragColor = vec4(mix(horizon, top, pow(h, 0.7)), 1.0); }',
    }));
    this.sky = sky;
    this.scene.add(sky);
    // The ocean: a standard material wearing a custom wave — displaced
    // in the vertex shader with analytic normals, foam and fresnel in
    // the fragment — so sun, shadow and fog stay the engine's own.
    this.waterUniforms = { uTime: { value: 0 }, uAmp: { value: 1 } };
    const waterMat = new T.MeshStandardMaterial({
      map: chartTexture(), color: 0x7fb0ae, roughness: 0.62, metalness: 0.0,
    });
    this.waterMat = waterMat;
    waterMat.map.repeat.set(16, 4.5);
    waterMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.waterUniforms.uTime;
      shader.uniforms.uAmp = this.waterUniforms.uAmp;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          uniform float uTime; uniform float uAmp;
          varying vec3 vWPos; varying float vCrest;
          float wheight(vec2 p){
            float t = uTime;
            return (sin(p.x*0.021+t*1.1)*0.7 + sin(p.y*0.033-t*0.8)*0.55 + sin((p.x+p.y)*0.012+t*0.5)*0.8
              + sin(p.x*0.115-t*1.7)*0.20 + sin(p.y*0.135+t*1.35)*0.16) * uAmp;
          }`)
        .replace('#include <beginnormal_vertex>', `
          vec4 twp = modelMatrix * vec4(position, 1.0);
          float we = 3.0;
          float hC = wheight(twp.xz);
          float hX = wheight(twp.xz + vec2(we, 0.0));
          float hZ = wheight(twp.xz + vec2(0.0, we));
          vec3 objectNormal = normalize(vec3(-(hX-hC)/we, 1.0, -(hZ-hC)/we));
          vCrest = hC;`)
        .replace('#include <begin_vertex>', `
          vec3 transformed = vec3(position);
          transformed.y += hC;
          vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform float uTime;
          varying vec3 vWPos; varying float vCrest;`)
        .replace('gl_FragColor = vec4( outgoingLight, diffuseColor.a );', `gl_FragColor = vec4( outgoingLight, diffuseColor.a );
          {
            vec3 viewDir = normalize(cameraPosition - vWPos);
            float fres = pow(1.0 - clamp(viewDir.y, 0.0, 1.0), 2.0);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.35, 0.52, 0.57), fres * 0.2);
            float fn = sin(vWPos.x * 0.85 + uTime * 1.5) * sin(vWPos.z * 1.05 - uTime * 1.15);
            float foam = smoothstep(1.02, 1.62, vCrest + fn * 0.28);
            // A second, finer chop so the water keeps its detail at
            // combat ranges, and a hard little glint on its edges.
            float fn2 = sin(vWPos.x * 3.3 - uTime * 2.3) * sin(vWPos.z * 2.9 + uTime * 1.8);
            foam += smoothstep(1.3, 1.85, vCrest + fn2 * 0.2) * 0.35;
            gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.93, 0.97, 0.97), clamp(foam, 0.0, 1.0) * 0.55);
            gl_FragColor.rgb += vec3(1.0, 0.9, 0.7) * pow(max(fn2, 0.0), 6.0) * 0.06;
          }`);
    };
    const oceanGeo = new T.PlaneGeometry(WORLD.width, WORLD.depth, 150, 40);
    oceanGeo.rotateX(-Math.PI / 2);
    this.ocean = new T.Mesh(oceanGeo, waterMat);
    this.ocean.receiveShadow = true;
    this.ocean.position.set(WORLD.width / 2, 0, 0);
    this.scene.add(this.ocean);
    for (let i = 0; i < PORTS.length; i++) this.scene.add(buildIsland(PORTS[i], i));
    ISLES.forEach((isle, i) => this.scene.add(buildIsle(isle, i)));
    // The chart's numbers, painted on the water itself: the column of
    // the graticule you are crossing, in pale ink a fathom down.
    {
      const texCache = new Map();
      const numTex = (txt) => {
        if (!texCache.has(txt)) {
          const c = document.createElement('canvas');
          c.width = 128; c.height = 64;
          const g = c.getContext('2d');
          g.font = 'bold 46px Georgia';
          g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillStyle = 'rgba(240,230,190,0.9)';
          g.fillText(txt, 64, 34);
          texCache.set(txt, new T.CanvasTexture(c));
        }
        return texCache.get(txt);
      };
      const numGeo = new T.PlaneGeometry(120, 60);
      for (let gx = 400; gx < WORLD.width; gx += 800) {
        for (const gz of [-650, 0, 650]) {
          const m = new T.Mesh(numGeo, new T.MeshBasicMaterial({
            map: numTex(String(Math.floor(gx / 200))), transparent: true, opacity: 0.3, depthWrite: false,
          }));
          m.rotation.x = -Math.PI / 2;
          m.rotation.z = Math.PI;
          m.position.set(gx, 0.75, gz);
          this.scene.add(m);
        }
      }
    }
    this.trail = new TrailDots(this.scene);
    this.crowds = new Map();
    // Treasure by bearings, drawn on the sea itself: two gold lines
    // laid from the landmark isles, and a pillar of light on the fix.
    this.bearingLines = [];
    for (let i = 0; i < 2; i++) {
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.BufferAttribute(new Float32Array(6), 3));
      const line = new T.Line(geo, new T.LineBasicMaterial({ color: 0xffd777, transparent: true, opacity: 0.9 }));
      line.frustumCulled = false;
      line.visible = false;
      this.scene.add(line);
      this.bearingLines.push(line);
    }
    this.fixPillar = new T.Mesh(new T.CylinderGeometry(4, 7, 120, 8, 1, true),
      new T.MeshBasicMaterial({ color: 0xffd777, transparent: true, opacity: 0.34, depthWrite: false, side: T.DoubleSide }));
    this.fixPillar.visible = false;
    this.scene.add(this.fixPillar);
    this.fixRing = new T.Mesh(new T.TorusGeometry(16, 1.6, 6, 24),
      new T.MeshBasicMaterial({ color: 0xffd777 }));
    this.fixRing.rotation.x = Math.PI / 2;
    this.fixRing.visible = false;
    this.scene.add(this.fixRing);
    // Cannonball pools, one per shot grammar — the reference reads
    // its shot at a glance, and so must ours: round shot big dark
    // iron, chain shot a chain of large gold rings, bar shot two
    // balls on a tumbling bar, grape and canister tight clusters,
    // fire pots and heated shot glowing.
    const ironMat = new T.MeshBasicMaterial({ color: 0x14161a });
    const goldMat = new T.MeshBasicMaterial({ color: 0xd9961c });
    const fireMat = new T.MeshBasicMaterial({ color: 0xff7a26 });
    const mkPool = (make, n) => {
      const pool = [];
      for (let i = 0; i < n; i++) {
        const m = make();
        m.visible = false;
        this.scene.add(m);
        pool.push(m);
      }
      return pool;
    };
    const ballGeoBig = new T.SphereGeometry(1.3, 8, 7);
    this.roundMeshes = mkPool(() => new T.Mesh(ballGeoBig, ironMat), 40);
    const ringGeo = new T.TorusGeometry(2.2, 0.62, 6, 14);
    this.chainMeshes = mkPool(() => new T.Mesh(ringGeo, goldMat), 40);
    const barBallGeo = new T.SphereGeometry(1.05, 7, 6);
    const barGeo = new T.CylinderGeometry(0.34, 0.34, 4.6, 5);
    barGeo.rotateZ(Math.PI / 2);
    this.barMeshes = mkPool(() => {
      const grp = new T.Group();
      const b1 = new T.Mesh(barBallGeo, ironMat); b1.position.x = -2.3;
      const b2 = new T.Mesh(barBallGeo, ironMat); b2.position.x = 2.3;
      grp.add(b1, b2, new T.Mesh(barGeo, ironMat));
      return grp;
    }, 24);
    const clustGeo = new T.SphereGeometry(0.78, 6, 5);
    const mkCluster = () => mkPool(() => {
      const grp = new T.Group();
      for (const [ox, oy, oz] of [[0, 0, 0], [1.1, 0.5, 0.4], [-1.0, 0.6, -0.5], [0.3, -0.8, 0.9], [-0.5, -0.4, -1.0]]) {
        const s = new T.Mesh(clustGeo, ironMat);
        s.position.set(ox, oy, oz);
        grp.add(s);
      }
      return grp;
    }, 24);
    this.grapeMeshes = mkCluster();
    this.canMeshes = mkCluster();
    const ballGeoFire = new T.SphereGeometry(1.15, 7, 6);
    this.fireMeshes = mkPool(() => new T.Mesh(ballGeoFire, fireMat), 24);
    this.shotPools = [this.roundMeshes, this.chainMeshes, this.grapeMeshes, this.fireMeshes,
      this.barMeshes, this.canMeshes, this.fireMeshes];
    // The arc's shadow on the water: a line of dark dots along the
    // trajectory's ground track, converging on the fall point.
    const dotGeo = new T.CircleGeometry(3.1, 10);
    dotGeo.rotateX(-Math.PI / 2);
    this.shadowDots = new T.InstancedMesh(dotGeo,
      new T.MeshBasicMaterial({ color: 0x0d2733, transparent: true, opacity: 0.5, depthWrite: false }), 26);
    this.shadowDots.frustumCulled = false;
    this.shadowDots.visible = false;
    this.scene.add(this.shadowDots);
    // The target marker on the water: a red pill with a white cross
    // at the fall point of the current aim, gently pulsing.
    this.targetMarker = new T.Group();
    const pill = new T.Mesh(new T.CylinderGeometry(6.4, 6.4, 0.7, 20),
      new T.MeshBasicMaterial({ color: 0xb3392e }));
    pill.scale.z = 0.62;
    this.targetMarker.add(pill);
    const crossMat = new T.MeshBasicMaterial({ color: 0xf6ecd2 });
    const c1 = new T.Mesh(new T.BoxGeometry(8.6, 0.5, 2.1), crossMat); c1.position.y = 0.55;
    const c2 = new T.Mesh(new T.BoxGeometry(2.1, 0.5, 5.4), crossMat); c2.position.y = 0.55;
    this.targetMarker.add(c1, c2);
    this.targetMarker.visible = false;
    this.scene.add(this.targetMarker);
    // Splash pool: an expanding pale-gold ring and a dark oval under
    // it wherever shot meets water, living about a second.
    this.splashes = [];
    const splashRingGeo = new T.RingGeometry(0.86, 1.18, 26);
    splashRingGeo.rotateX(-Math.PI / 2);
    const splashOvalGeo = new T.CircleGeometry(1, 20);
    splashOvalGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 24; i++) {
      const ring = new T.Mesh(splashRingGeo, new T.MeshBasicMaterial({
        color: 0xf2d492, transparent: true, opacity: 0, depthWrite: false }));
      const oval = new T.Mesh(splashOvalGeo, new T.MeshBasicMaterial({
        color: 0x0d2733, transparent: true, opacity: 0, depthWrite: false }));
      ring.visible = oval.visible = false;
      ring.position.y = 0.22; oval.position.y = 0.14;
      this.scene.add(ring); this.scene.add(oval);
      this.splashes.push({ ring, oval, age: 9 });
    }
    this.splashCursor = 0;
    // The aim arc: the cannon arc drawn ahead of the guns.
    this.arcGeo = new T.BufferGeometry();
    this.arcPos = new Float32Array(26 * 3);
    this.arcGeo.setAttribute('position', new T.BufferAttribute(this.arcPos, 3));
    this.arc = new T.Line(this.arcGeo, new T.LineDashedMaterial({ color: 0xffe9a8, dashSize: 7, gapSize: 5, transparent: true, opacity: 0.85 }));
    this.arc.frustumCulled = false;
    this.scene.add(this.arc);
    // Rain for the monsoon's teeth.
    this.rainGeo = new T.BufferGeometry();
    this.rainPos = new Float32Array(500 * 3);
    for (let i = 0; i < 500; i++) {
      this.rainPos.set([(Math.random() - 0.5) * 700, Math.random() * 190, (Math.random() - 0.5) * 700], i * 3);
    }
    this.rainGeo.setAttribute('position', new T.BufferAttribute(this.rainPos, 3));
    this.rain = new T.Points(this.rainGeo, new T.PointsMaterial({ color: 0xcfe4ea, size: 1.6, transparent: true, opacity: 0 }));
    this.rain.frustumCulled = false;
    this.scene.add(this.rain);
    this.particles = new Particles(this.scene);
    this.smoke = new Smoke(this.scene);
    this.shipMeshes = new Map();
    this.wakes = new Map();
    this.t = 0;
  }

  resize(w, h) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // Project a world point to screen pixels with the renderer's own
  // camera (one frame stale at worst — the HUD rides on it smoothly).
  // Returns null when the point is behind the camera.
  project(x, y, z) {
    const v = new T.Vector3(x, y, z).project(this.camera);
    if (v.z > 1 || v.z < -1) return null;
    return {
      x: (v.x * 0.5 + 0.5) * window.innerWidth,
      y: (-v.y * 0.5 + 0.5) * window.innerHeight,
    };
  }

  meshFor(ship) {
    let m = this.shipMeshes.get(ship.id);
    if (!m) {
      m = buildShipMesh(ship);
      this.scene.add(m);
      this.shipMeshes.set(ship.id, m);
      this.wakes.set(ship.id, new Wake(this.scene));
    }
    return m;
  }

  spawnEffect(e, game) {
    if (e.kind === 'splash') {
      this.particles.burst(e.x, 3, e.z, 16, 0xeaf6f6, 7, 13, 26);
      // The ring-and-oval splash: a pale-gold ring swelling outward
      // over a darkening oval, with the spray the particles carry —
      // about a second of life, for every shot that finds the water.
      const s = this.splashes[this.splashCursor];
      this.splashCursor = (this.splashCursor + 1) % this.splashes.length;
      s.age = 0;
      s.ring.position.set(e.x, 0.22, e.z);
      s.oval.position.set(e.x, 0.14, e.z);
      s.ring.visible = s.oval.visible = true;
    }
    if (e.kind === 'hit') {
      this.particles.burst(e.x, 6, e.z, 13, e.part === 'hull' ? 0x9a6a38 : 0xf0e6c8, 8, 9, 20);
      this.particles.burst(e.x, 5, e.z, 6, 0x5a5a5a, 4, 6, 4);
    }
    if (e.kind === 'broadside') {
      this.particles.burst(e.x, 5, e.z, 10, 0xffe9b0, 6, 3, 2);
      const p = game && game.player;
      const dirX = p ? (e.x - p.x) : 1, dirZ = p ? (e.z - p.z) : 0;
      const dl = Math.hypot(dirX, dirZ) || 1;
      this.smoke.puff(e.x, 6, e.z, dirX / dl, dirZ / dl, true);
      // The hull that fired feels it in her frame: find her mesh and
      // kick it, away from the side that spoke.
      if (game) {
        let best = null, bd = 42;
        for (const s of [game.player, ...game.enemies]) {
          const dd = Math.hypot(s.x - e.x, s.z - e.z);
          if (dd < bd) { bd = dd; best = s; }
        }
        if (best) {
          const m = this.meshFor(best);
          const rx = Math.cos(best.heading), rz = -Math.sin(best.heading);
          m.userData.recoil = 1;
          m.userData.recoilSide = Math.sign((e.x - best.x) * rx + (e.z - best.z) * rz) || 1;
        }
      }
    }
    if (e.kind === 'stormhit') this.particles.burst(e.x, 3, e.z, 18, 0xeaf6f6, 9, 12, 22);
    if (e.kind === 'sinking') this.particles.burst(e.x, 3, e.z, 30, 0xeaf6f6, 10, 10, 18);
  }

  syncShip(ship, t) {
    const m = this.meshFor(ship);
    // She rides the sea, not a plane: sample the wave at bow, stern
    // and both beams and let the hull pitch and heel on it — on top of
    // her own roll cycle, the one the gunners time by.
    const len = m.userData.len, beam = m.userData.wid;
    const sx = Math.sin(ship.heading), cz = Math.cos(ship.heading);
    const hC = waveHeight(ship.x, ship.z, t);
    const hBow = waveHeight(ship.x + sx * len * 0.4, ship.z + cz * len * 0.4, t);
    const hStern = waveHeight(ship.x - sx * len * 0.4, ship.z - cz * len * 0.4, t);
    const hPort = waveHeight(ship.x - cz * beam, ship.z + sx * beam, t);
    const hStar = waveHeight(ship.x + cz * beam, ship.z - sx * beam, t);
    const pitch = Math.atan2(hStern - hBow, len * 0.8) * 0.6 + Math.sin(t * 0.9 + ship.x * 0.01) * 0.008;
    const waveRoll = Math.atan2(hStar - hPort, beam * 2) * 0.5;
    // A broadside kicks the firing hull: a heel away from the guns
    // and a dip at the stern, decaying over a breath.
    m.userData.recoil = (m.userData.recoil || 0) * 0.9;
    const recoil = m.userData.recoil || 0;
    m.position.set(ship.x, hC * 0.5 - recoil * 0.25 - (ship.sunk ? Math.min(16, ship.sinkT * 2.2) : 0), ship.z);
    m.rotation.set(
      pitch,
      ship.heading,
      Math.sin(ship.rollPhase) * 0.10 + waveRoll + (m.userData.recoilSide || 1) * recoil * 0.05
        + (ship.sunk ? Math.min(0.7, ship.sinkT * 0.09) : 0),
    );
    // The crew are alive at their stations: a working sway, each man
    // on his own count.
    if (m.userData.crew) {
      m.userData.crew.forEach((f, i) => {
        const ph = t * 1.35 + i * 1.7 + ship.id * 2.1;
        f.rotation.z = Math.sin(ph) * 0.05;
        f.position.y = f.userData.y + Math.abs(Math.sin(ph)) * 0.07;
      });
    }
    const dmg = ship.sails / ship.sailsMax;
    for (const s of m.userData.sails) {
      if (s.noFurl) s.mesh.visible = ship.sailSet > 0.06;
      else s.mesh.scale.y = 0.12 + 0.88 * ship.sailSet;
      s.mesh.material.color.setScalar(0.45 + 0.55 * dmg);
      // Canvas breathing in the wind — and fluttering harder when
      // the wind itself shifts under her.
      if (s.base) {
        const pos = s.mesh.geometry.attributes.position;
        const amp = 0.16 + ship.sailSet * 0.3 + (this.flutter || 0);
        for (let vi = 0; vi < pos.count; vi++) {
          const bx = s.base[vi * 3];
          pos.setZ(vi, s.base[vi * 3 + 2] + Math.sin(t * 2.3 + s.phase + bx * 0.55) * amp);
        }
        pos.needsUpdate = true;
      }
    }
    m.userData.white.visible = !!ship.struck;
    const fp = m.userData.flag.geometry.attributes.position;
    for (let i = 0; i < fp.count; i++) {
      const x = fp.getX(i);
      fp.setZ(i, Math.sin(x * 1.8 + t * 7 + ship.id) * 0.32);
    }
    fp.needsUpdate = true;
    const wake = this.wakes.get(ship.id);
    if (ship.speedKn > 1.5 && !ship.sunk) {
      wake.push(ship.x - Math.sin(ship.heading) * 14, ship.z - Math.cos(ship.heading) * 14, ship.heading, 3.4);
      // Bow spray when she is driving hard.
      if (ship.speedKn > 6.5 && Math.random() < 0.4) {
        this.particles.burst(
          ship.x + Math.sin(ship.heading) * 16, 2.5, ship.z + Math.cos(ship.heading) * 16,
          3, 0xeaf6f6, 4, 6, 20);
      }
    }
    if (ship.burning > 0 && Math.random() < 0.3) {
      this.particles.burst(ship.x, 10, ship.z, 3, 0xff7a26, 2.5, 6, -2);
    }
    return m;
  }

  // The dashed arc the gunners lay on the water toward the target —
  // gold while chain shot is in the guns — with its shadow drawn on
  // the water under it: dark dots along the ground track, converging
  // on the fall point, where the red target pill rides.
  drawArc(game, target) {
    if (!target) { this.arc.visible = false; this.shadowDots.visible = false; this.targetMarker.visible = false; return; }
    const p = game.player;
    const d = Math.hypot(target.x - p.x, target.z - p.z);
    if (d > 780) { this.arc.visible = false; this.shadowDots.visible = false; this.targetMarker.visible = false; return; }
    this.arc.visible = true;
    this.arc.material.color.setHex((game.shotIdx || 0) === 1 ? 0xffd777 : 0xffe9a8);
    const flight = clamp(d / 300, 0.5, 2.4);
    const tx = target.x + Math.sin(target.heading) * target.speedKn * 2.35 * 0.55;
    const tz = target.z + Math.cos(target.heading) * target.speedKn * 2.35 * 0.55;
    const m4 = new T.Matrix4();
    for (let i = 0; i < 26; i++) {
      const f = i / 25;
      const ax = lerp(p.x, tx, f), az = lerp(p.z, tz, f);
      this.arcPos.set([
        ax,
        7 + 30 * flight * 0.5 * f - 30 * flight * flight * f * f + 2,
        az,
      ], i * 3);
      // The shadow dot: same x/z, laid on the water, growing a shade
      // as the arc nears its fall so the eye lands where she will.
      const ds = 0.7 + f * 0.7;
      m4.makeScale(ds, 1, ds);
      m4.setPosition(ax, 0.07, az);
      this.shadowDots.setMatrixAt(i, m4);
    }
    this.arcGeo.attributes.position.needsUpdate = true;
    this.arc.computeLineDistances();
    this.shadowDots.instanceMatrix.needsUpdate = true;
    this.shadowDots.visible = true;
    // The target pill at the fall point, breathing gently.
    const pulse = 1 + Math.sin(this.t * 5) * 0.07;
    this.targetMarker.scale.set(pulse, 1, pulse);
    this.targetMarker.position.set(tx, 0.35, tz);
    this.targetMarker.visible = true;
  }

  render(game, camPos, camLook) {
    this.t += 1 / 60;
    const t = this.t;
    this.waterUniforms.uTime.value = t;
    // When the wind shifts, the canvas knows: remember how hard it
    // moved, and let the sails flutter with it.
    const knNow = game.wind.kn;
    this.flutter = clamp(Math.abs(knNow - (this.lastKn ?? knNow)) * 0.5, 0, 0.3);
    this.lastKn = knNow;
    const homeSea = seaIndexAt(game.player.x);
    // CLIMBING SEAS stand taller on the Monsoon Stair; the storm
    // raises every sea it touches.
    this.waterUniforms.uAmp.value = (1 + game.stormFrac * 0.7) * (homeSea === 3 ? 1.35 : 1);
    // FOG BANKS close the world in on the Widow's Deep.
    const fogIn = homeSea === 4;
    this.scene.fog.near = lerp(this.scene.fog.near, fogIn ? 230 : 500, 0.03);
    this.scene.fog.far = lerp(this.scene.fog.far, fogIn ? 1700 : 3400, 0.03);
    // Light and sky by the bells — held in the golden band, the way
    // the Reach always looks in the paintings: warm sun, peach horizon.
    const frac = game.dayFrac;
    const sunA = frac * Math.PI * 2 - Math.PI / 2;
    const rawElev = Math.sin(sunA);
    const elev = 0.24 + 0.5 * (0.5 + 0.5 * rawElev);
    const day = clamp(elev * 1.6 + 0.35, 0.3, 1);
    const p = game.player;
    const sunDir = new T.Vector3(Math.cos(sunA), Math.max(0.16, elev), 0.42).normalize();
    this.sun.position.set(p.x + sunDir.x * 700, sunDir.y * 700, p.z + sunDir.z * 700);
    this.sun.target.position.set(p.x, 0, p.z);
    this.sun.intensity = 0.5 + day * 0.7;
    this.sky.position.set(p.x, 0, p.z);
    this.sunSprite.position.set(p.x + sunDir.x * 3600, sunDir.y * 3600 + 60, p.z + sunDir.z * 3600);
    this.sunSprite.material.opacity = 0.35 + day * 0.55;
    const dusk = clamp(1 - Math.abs(rawElev) * 2.2, 0.25, 1);
    this.skyUni.top.value.setHex(0x5d94b5).lerp(new T.Color(0x46648c), (1 - day) * 0.5).lerp(new T.Color(0x8a5570), dusk * 0.3);
    this.skyUni.horizon.value.setHex(0xf6cf8e).lerp(new T.Color(0x51607a), (1 - day) * 0.45).lerp(new T.Color(0xff9a5c), dusk * 0.5);
    if (game.stormFrac > 0.5) {
      const g = (game.stormFrac - 0.5) * 1.4;
      this.skyUni.top.value.lerp(new T.Color(0x39424c), g * 0.7);
      this.skyUni.horizon.value.lerp(new T.Color(0x6a7680), g * 0.7);
    }
    // A sea lord sails under his OWN sky: while his sails are near,
    // the heavens, the sun and the very water bend to his colours —
    // the Green Gale, the Blood Dusk, the Ember Dark and their kin.
    this.sun.color.setHex(0xffc37a);
    this.waterMat.color.setHex(0x7fb0ae);
    let lordShip = null, lordD = 1e9;
    for (const e of game.enemies) {
      if (e.kind !== 'lord' || e.sunk) continue;
      const d = Math.hypot(e.x - p.x, e.z - p.z);
      if (d < lordD) { lordD = d; lordShip = e; }
    }
    if (lordShip && lordShip.lordIdx != null && lordShip.lordIdx !== undefined) {
      const sky = SEA_LORDS[lordShip.lordIdx].sky;
      const f = clamp(1.12 - lordD / 2500, 0, 1) * 0.94;
      if (f > 0.01) {
        this.skyUni.top.value.lerp(new T.Color(sky.top), f);
        this.skyUni.horizon.value.lerp(new T.Color(sky.horizon), f);
        this.sun.color.lerp(new T.Color(sky.sun), f);
        this.waterMat.color.lerp(new T.Color(sky.water), f * 0.65);
      }
    }
    this.scene.fog.color.copy(this.skyUni.horizon.value);
    // The bearing lines and the light on the fix.
    const chart = game.charts[game.chartIdx];
    let pillarAt = null;
    for (let w = 0; w < 2; w++) {
      const line = this.bearingLines[w];
      if (chart && !chart.dug && chart.taken[w]) {
        const isle = ISLES[chart.marks[w]];
        const ex = chart.fixed ? chart.fixX : isle.x + Math.sin(chart.bearings[w]) * 1500;
        const ez = chart.fixed ? chart.fixZ : isle.z + Math.cos(chart.bearings[w]) * 1500;
        const pos = line.geometry.attributes.position;
        pos.setXYZ(0, isle.x, 3, isle.z);
        pos.setXYZ(1, ex, 3, ez);
        pos.needsUpdate = true;
        line.visible = true;
        if (chart.fixed) pillarAt = chart;
      } else line.visible = false;
    }
    if (pillarAt) {
      this.fixPillar.visible = true;
      this.fixPillar.position.set(pillarAt.fixX, 58, pillarAt.fixZ);
      this.fixRing.visible = true;
      this.fixRing.position.set(pillarAt.fixX, 2.2, pillarAt.fixZ);
    } else {
      this.fixPillar.visible = false;
      this.fixRing.visible = false;
    }
    // Ships, shot and weather.
    this.syncShip(game.player, t);
    const seen = new Set([game.player.id]);
    for (const e of game.enemies) { this.syncShip(e, t); seen.add(e.id); }
    for (const [id, m] of this.shipMeshes) {
      if (!seen.has(id)) {
        this.scene.remove(m);
        const w = this.wakes.get(id);
        if (w) this.scene.remove(w.mesh);
        this.shipMeshes.delete(id); this.wakes.delete(id);
      }
    }
    // Shot in flight, each kind in its own grammar (see the pools):
    // chain shot flies as a chain of gold rings face-on to its path
    // and tumbling, bar shot tumbles end over end, the clusters spin.
    const used = new Map();
    this.frameNo = (this.frameNo || 0) + 1;
    let ballNo = 0;
    for (const b of game.balls) {
      const pool = this.shotPools[b.shotIdx] || this.roundMeshes;
      const idx = used.get(pool) || 0;
      used.set(pool, idx + 1);
      const mesh = pool[idx];
      if (!mesh) continue;
      mesh.visible = b.t >= 0;
      const bx = b.px ?? b.x, by = b.py ?? 7, bz = b.pz ?? b.z;
      mesh.position.set(bx, by, bz);
      if (b.t >= 0) {
        if (b.shotIdx === 1) {
          // Rings face along the velocity, spinning as chain shot does.
          mesh.lookAt(bx + b.vx, by + (b.vy - 60 * b.t), bz + b.vz);
          mesh.rotateZ(this.t * 9 + ballNo * 1.7);
        } else if (b.shotIdx === 4) {
          mesh.rotation.set(this.t * 7 + ballNo, this.t * 5.3, ballNo * 2.1);
        } else if (b.shotIdx === 2 || b.shotIdx === 5) {
          mesh.rotation.set(ballNo * 1.3, this.t * 3 + ballNo, 0);
        }
        // The dotted arc hung behind the ball, in the shot's colour:
        // gold for chain, ember for fire, pale iron for the rest.
        if (this.frameNo % 2 === 0) {
          if (b.shotIdx === 1) this.trail.drop(bx, by, bz, 1, 0.8, 0.3);
          else if (b.shotIdx === 3 || b.shotIdx === 6) this.trail.drop(bx, by, bz, 1, 0.5, 0.18);
          else this.trail.drop(bx, by, bz, 0.82, 0.86, 0.88);
        }
        if (Math.random() < 0.3) {
          this.particles.burst(bx, by + 0.4, bz, 1, 0xb9bcba, 0.3, 0.2, 1);
        }
      }
      ballNo++;
    }
    for (const pool of new Set(this.shotPools)) {
      const n = used.get(pool) || 0;
      for (let j = n; j < pool.length; j++) pool[j].visible = false;
    }
    this.trail.step(1 / 60);
    // Splashes live about a second: the gold ring swells and thins,
    // the dark oval spreads slower under it and lingers a breath.
    for (const s of this.splashes) {
      if (s.age > 1.15) { s.ring.visible = s.oval.visible = false; continue; }
      s.age += 1 / 60;
      const f = clamp(s.age / 1.0, 0, 1);
      const rs = 2 + f * 15;
      s.ring.scale.set(rs, 1, rs);
      s.ring.material.opacity = 0.85 * (1 - f);
      const os = 2 + f * 9;
      s.oval.scale.set(os, 1, os);
      s.oval.material.opacity = 0.34 * (1 - f * f);
    }
    // Boarding crowds mass on the two locked decks, and thin as the
    // rounds are lost.
    const inBoard = game.mode === 'board' && game.board;
    const show = new Set(inBoard ? [game.player.id, game.board.enemy.id] : []);
    for (const [id, c] of this.crowds) c.visible = show.has(id);
    if (inBoard) {
      for (const [ship, left, of] of [[game.player, game.board.ours, game.board.oursStart], [game.board.enemy, game.board.theirs, game.board.theirsStart]]) {
        let c = this.crowds.get(ship.id);
        if (!c) { c = buildCrowd(ship); this.meshFor(ship).add(c); this.crowds.set(ship.id, c); }
        c.visible = true;
        const n = Math.max(1, Math.round(12 * (of > 0 ? left / of : 0)));
        c.children.forEach((f, i) => { f.visible = i < n; });
      }
    }
    this.particles.step(1 / 60);
    this.smoke.step(1 / 60, game.wind.dir, game.wind.kn);
    // Rain closes in with the monsoon.
    this.rain.material.opacity = clamp((game.stormFrac - 0.5) * 1.6, 0, 0.75);
    if (this.rain.material.opacity > 0) {
      this.rain.position.set(p.x, 40, p.z);
      const rp = this.rainGeo.attributes.position;
      for (let i = 0; i < rp.count; i++) {
        let y = rp.getY(i) - 3.4;
        if (y < 0) y = 190;
        rp.setY(i, y);
      }
      rp.needsUpdate = true;
    }
    this.camera.position.copy(camPos);
    this.camera.lookAt(camLook);
    this.renderer.render(this.scene, this.camera);
  }
}
