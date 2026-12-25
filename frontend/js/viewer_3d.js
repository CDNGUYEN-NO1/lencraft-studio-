/**
 * Interactive Three.js 3D Yarn & Hidden Seam Studio Viewer for LenCraft Studio.
 *
 * Features:
 * - Chart-driven stitch placement: lays out each working round (`stitch_count`) on real
 *   anatomical profiles (sphere, ellipsoid, tapered cow/pear, cylinder, cone, frustum, dome,
 *   flat patches, curved C-handles, sculpted dragon wings, curved horns/trunks/tails).
 * - Realistic 3D Yarn mode (`3D Yarn`) using Three.js InstancedMesh with interlocking crochet/knit
 *   stitch loops, procedural twisted-ply bump & fiber maps, dark recessed core backing,
 *   light/sheen studio controls, and Spiral vs Joined round modes.
 * - Hidden 3D Seams & No-Sew Bridges (`Đường khâu ẩn 3D`): color-coded X-ray + surface threads
 *   with stitch anchor pins linking connected parts (neck joins, crocheted-in limbs, ears, tails,
 *   handles), remaining clearly visible even on finished amigurumi and spotlighting on click.
 * - Stitch-Graph Wireframe mode (`Lưới mũi`), Smooth Solid mode (`Khối mượt`), live row highlight,
 *   direct 3D per-stitch Paint brush (`Tô màu mũi`), and 3D Transform controls (`Dịch/Xoay/Tỉ lệ`).
 * - Graceful 2D Canvas fallback when WebGL is unavailable.
 */

// ============================================================================
// 1. SHARED COLOR, ROLE & ANATOMICAL PLACEMENT HELPERS
// ============================================================================

function hexToRgb(hex) {
  const clean = String(hex || "#C85A32").replace("#", "");
  if (clean.length !== 6) return [200, 90, 50];
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

function shadeColor(rgb, factor, highlight = false) {
  const boost = highlight ? 22 : 0;
  const r = Math.max(16, Math.min(255, Math.round(rgb[0] * factor + boost)));
  const g = Math.max(16, Math.min(255, Math.round(rgb[1] * factor + boost)));
  const b = Math.max(16, Math.min(255, Math.round(rgb[2] * factor + boost)));
  return `rgb(${r},${g},${b})`;
}

function inferRole3D(part) {
  const id = (part.id || "").toLowerCase();
  if (id === "soil") return "soil";
  if (id === "pot") return "pot";
  const n = (part.name || "").toLowerCase();
  if (n.includes("lót tai") || n.includes("trong tai")) return "inner_ear";
  if (n.includes("cánh hoa") || n.includes("nhụy")) return "cap";
  if (n.includes("cánh") || n.includes("wing")) return "wing";
  if (n.includes("vây") || n.includes("fin")) return "fin";
  if (n.includes("râu") || n.includes("sừng") || n.includes("ăng ten") || n.includes("anten") || n.includes("horn")) return "horn";
  if (n.includes("mõm") || n.includes("mũi") || n.includes("mỏ") || n.includes("snout")) return "snout";
  if (n.includes("vòi") || n.includes("trunk")) return "trunk";
  if (n.includes("mảng bụng") || n.includes("bụng") || n.includes("yếm") || n.includes("belly")) return "belly";
  if (n.includes("mắt") || n.includes("eye")) return "eye";
  if (n.includes("poke") || n.includes("bóng") || n.includes("cầm") || n.includes("trái tim")) return "held_item";
  if (part.role && part.role !== "part" && part.role !== "accent") return part.role;
  if (n.includes("tai")) return "ear";
  if (n.includes("đầu")) return "head";
  if (n.includes("vương miện") || n.includes("quả bông") || n.includes("pom") || n.includes("chóp") || n.includes("mào")) return "crown";
  if (n.includes("mũ nấm") || n.includes("nắp") || n.includes("bông hoa") || n.includes("kem")) return "cap";
  if (n.includes("mũ")) return "crown";
  if (n.includes("cuống") || n.includes("cành") || n.includes("thân nấm")) return "stem";
  if (n.includes("lá")) return "leaf";
  if (n.includes("đuôi") || n.includes("tail")) return "tail";
  if (n.includes("nơ") || n.includes("khăn") || n.includes("vòng cổ") || n.includes("cà vạt") || n.includes("cổ")) return "bow";
  if (n.includes("tay") || n.includes("nhánh")) return "arm";
  if (n.includes("chân")) return "leg";
  if (n.includes("quai") || n.includes("dây đeo")) return "handle";
  if (n.includes("lớp đất") || (n.includes("đất") && !n.includes("chậu đất"))) return "soil";
  if (n.includes("chậu")) return "pot";
  if (n.includes("ruột")) return "flesh";
  if (n.includes("hạt")) return "pit";
  if (n.includes("thân") || n.includes("vỏ") || n.includes("cốc") || n.includes("ly") || n.includes("bình") || n.includes("túi")) return "body";
  return part.role || "part";
}

function inferCurve3D(part, role) {
  if (part.curve && part.curve !== "none") return part.curve;
  if (role === "horn") return "s_up";
  if (role === "tail") return "tail_up";
  if (role === "trunk") return "trunk";
  return "none";
}

function inferDetailStyle3D(part, role) {
  if (part.detail_style && part.detail_style !== "none") return part.detail_style;
  const n = (part.name || "").toLowerCase();
  if (/poke\s*ball|pokeball/.test(n)) return "pokeball";
  if (role === "belly" && /sọc|vằn|stripe/.test(n)) return "striped";
  if (/đốm bò|bò sữa/.test(n)) return "cow_spots";
  return "none";
}

function partDims3D(part, role = "") {
  const userScale = Math.max(0.4, Math.min(2.2, Number(part.user_scale_3d || 1)));
  const scale = 0.36 * userScale;
  const w = Math.max(1.0, Number(part.dimensions_cm?.width || part.width_cm || 6)) * scale;
  const h = Math.max(0.8, Number(part.dimensions_cm?.height || part.height_cm || 6)) * scale;
  const rawDepth = part.dimensions_cm?.depth ?? part.depth_cm;
  let d;
  if (rawDepth != null) {
    d = Math.max(0.28, Number(rawDepth)) * scale;
  } else if (role === "wing" || role === "fin" || role === "leaf" || part.shape === "flat_rect") {
    d = Math.max(0.22, w * 0.22);
  } else if (role === "belly") {
    d = Math.min(h, Math.max(0.28, w * 0.35));
  } else {
    d = w;
  }
  return { w, h, d, rx: w / 2, ry: h / 2, rz: d / 2 };
}

function transformPoint(vx, vy, vz, offset, rotX, rotY, rotZ) {
  if (rotX !== 0) {
    const cy = vy * Math.cos(rotX) - vz * Math.sin(rotX);
    const cz = vy * Math.sin(rotX) + vz * Math.cos(rotX);
    vy = cy;
    vz = cz;
  }
  if (rotY !== 0) {
    const cx = vx * Math.cos(rotY) + vz * Math.sin(rotY);
    const cz = -vx * Math.sin(rotY) + vz * Math.cos(rotY);
    vx = cx;
    vz = cz;
  }
  if (rotZ !== 0) {
    const cx = vx * Math.cos(rotZ) - vy * Math.sin(rotZ);
    const cy = vx * Math.sin(rotZ) + vy * Math.cos(rotZ);
    vx = cx;
    vy = cy;
  }
  return [vx + offset[0], vy + offset[1], vz + offset[2]];
}

function transformPointYUp(vx, vyCanvas, vz, offset, rotX, rotY, rotZ) {
  let x = vx;
  let y = -vyCanvas;
  let z = vz;
  if (rotX !== 0) {
    const ny = y * Math.cos(rotX) - z * Math.sin(rotX);
    const nz = y * Math.sin(rotX) + z * Math.cos(rotX);
    y = ny;
    z = nz;
  }
  if (rotY !== 0) {
    const nx = x * Math.cos(rotY) + z * Math.sin(rotY);
    const nz = -x * Math.sin(rotY) + z * Math.cos(rotY);
    x = nx;
    z = nz;
  }
  if (rotZ !== 0) {
    const nx = x * Math.cos(rotZ) - y * Math.sin(rotZ);
    const ny = x * Math.sin(rotZ) + y * Math.cos(rotZ);
    x = nx;
    y = ny;
  }
  return [x + offset[0], -y + offset[1], z + offset[2]];
}

function applyCurveDeform(vx, vyCanvas, vz, t, curve, h, sideSign) {
  if (curve === "s_up") {
    const xBend = sideSign * 0.24 * h * Math.sin(t * Math.PI * 0.92);
    const zBend = -0.18 * h * Math.sin(t * Math.PI) + 0.28 * h * Math.pow(t, 2.2);
    return [vx + xBend, vyCanvas, vz + zBend];
  }
  if (curve === "tail_up") {
    return [vx, vyCanvas - 0.34 * h * Math.pow(t, 1.75), vz];
  }
  if (curve === "trunk") {
    if (t > 0.4) {
      return [vx, vyCanvas, vz - 0.35 * h * Math.pow(t - 0.4, 1.6)];
    }
    return [vx, vyCanvas, vz];
  }
  if (curve === "hug") {
    return [vx - sideSign * 0.16 * h * Math.pow(t, 1.5), vyCanvas, vz + 0.2 * h * Math.pow(t, 1.4)];
  }
  return [vx, vyCanvas, vz];
}

// ============================================================================
// 2. UNIFIED PARAMETRIC SURFACE SAMPLER & MESH BUILDERS
// ============================================================================

function createPartSampler(part, role, offset, rotX = 0, rotY = 0, rotZ = 0, extra = {}) {
  const yUpMode = Boolean(extra.yUpMode);
  const sideSign = extra.sideSign || 1;
  const xform = yUpMode ? transformPointYUp : transformPoint;
  const dims = partDims3D(part, role);
  const { w, h, d, rx: rxBase, ry: ryHalf, rz: rzBase } = dims;
  const shape = part.shape || "sphere";
  const curve = extra.curve || inferCurve3D(part, role);
  const detailStyle = extra.detailStyle || inferDetailStyle3D(part, role);

  if (role === "handle") {
    const tubeR = Math.max(0.18, Math.min(0.32, rxBase * 0.72));
    const arcR = Math.max(0.65, (extra.bodyHeight || h * 1.45) * 0.34);
    return {
      kind: "handle",
      rowOrderReverse: false,
      dims,
      detailStyle,
      samplePoint(u, phi, inset = 0) {
        const theta = -Math.PI * 0.48 + u * Math.PI * 0.96;
        const cx = Math.cos(theta) * arcR;
        const cy = Math.sin(theta) * arcR;
        const nx = Math.cos(theta);
        const ny = Math.sin(theta);
        const tr = Math.max(0.03, tubeR - inset);
        const vx = cx + nx * Math.cos(phi) * tr;
        const vy = cy + ny * Math.cos(phi) * tr;
        const vz = Math.sin(phi) * tr;
        return { pos: xform(vx, vy, vz, offset, rotX, rotY, rotZ), center: offset };
      },
    };
  }

  if (role === "wing" || role === "fin") {
    const halfT = Math.max(0.08, Math.min(d * 0.5, 0.22));
    return {
      kind: "wing",
      rowOrderReverse: false,
      dims,
      detailStyle,
      samplePoint(u, phi, inset = 0) {
        const spanX = (u - 0.32) * w * 1.05 * sideSign;
        const tipTaper = u > 0.85 ? Math.cos(((u - 0.85) / 0.15) * (Math.PI / 2)) : 1.0;
        const rootPinch = u <= 0.001 ? 0.0 : u < 0.08 ? u / 0.08 : 1.0;
        const topY = -(0.12 + 0.44 * Math.sin(u * Math.PI * 0.72)) * h * tipTaper;
        const scallop = Math.abs(Math.sin(u * Math.PI * 2.0)) * 0.12 * h;
        const botY = (0.38 - 0.28 * u - scallop) * h * tipTaper;
        const midY = (topY + botY) * 0.5;
        const halfChord = Math.max(0.015, Math.abs(botY - topY) * 0.5 * rootPinch - inset);
        const localThick = Math.max(0.01, halfT * Math.sin(Math.max(0.01, 1 - u * 0.88) * (Math.PI / 2)) * rootPinch - inset * 0.6);
        const camberZ = -Math.sin(u * Math.PI * 0.85) * Math.min(w, h) * 0.16;
        const vx = spanX;
        const vy = midY - Math.cos(phi) * halfChord;
        const vz = camberZ + Math.sin(phi) * localThick;
        return { pos: xform(vx, vy, vz, offset, rotX, rotY, rotZ), center: offset };
      },
    };
  }

  const isOpenTop = Boolean(part.open_top || (shape === "cylinder" && role === "body") || (shape === "frustum" && role === "pot"));
  const isHollowVessel = (shape === "cylinder" || shape === "frustum") && isOpenTop && role !== "crown" && role !== "bow" && !extra.solidBody;
  const isUprightPatch =
    shape === "flat_disc" &&
    (role === "belly" || role === "snout" || (yUpMode && d <= Math.min(w, h) * 0.65 && Math.abs(part.rot_deg?.[0] || 0) < 40));
  const rowOrderReverse = shape === "cone" || shape === "ear_triangle" || shape === "dome";

  return {
    kind: "revolution",
    shape,
    isHollowVessel,
    isUprightPatch,
    rowOrderReverse,
    dims,
    detailStyle,
    samplePoint(t, phi, inset = 0) {
      let r = rxBase;
      let rzScale = rzBase / Math.max(0.01, rxBase);
      let y = (0.5 - t) * h;
      let crownWave = 0;

      if (isHollowVessel) {
        const topR = shape === "frustum" ? rxBase * 1.22 : rxBase;
        const botR = shape === "frustum" ? rxBase * 0.84 : rxBase;
        if (t < 0.28) {
          // Flat bottom disc expanding radially
          const bf = t / 0.28;
          r = botR * Math.max(0.06, bf);
          y = ryHalf;
        } else {
          // Wall ascending upward to rim
          const wf = (t - 0.28) / 0.72;
          r = botR + (topR - botR) * wf;
          y = ryHalf - h * wf;
        }
        r = Math.max(0.04, r - inset);
      } else if (isUprightPatch) {
        // Concentric front-facing oval disc (snout/belly): t=0 center (+Z) -> t=1 outer rim (z~0)
        const a = Math.min(Math.PI * 0.54, Math.max(0.1, t * Math.PI * 0.54));
        const radScale = Math.sin(a);
        const bulgeZ = Math.max(0.16, rzBase - inset * 0.4) * Math.cos(a);
        let vx = Math.cos(phi) * Math.max(0.05, (rxBase - inset) * radScale);
        let vy = Math.sin(phi) * Math.max(0.05, (ryHalf - inset) * radScale);
        let vz = bulgeZ;
        if (curve !== "none") [vx, vy, vz] = applyCurveDeform(vx, vy, vz, t, curve, h, sideSign);
        return { pos: xform(vx, vy, vz, offset, rotX, rotY, rotZ), center: offset };
      } else if (shape === "sphere") {
        r = Math.max(0.04, (rxBase - inset) * Math.sin(Math.PI * t));
        y = (ryHalf - inset) * Math.cos(Math.PI * t);
      } else if (shape === "ellipsoid") {
        const taper = Number(part.top_taper || 1.0);
        r = Math.max(0.04, (rxBase - inset) * Math.sin(Math.PI * t) * (1 - (1 - taper) * Math.pow(t, 1.3)));
        y = (ryHalf - inset) * Math.cos(Math.PI * t);
      } else if (shape === "flat_disc") {
        const discThick = Math.min(h, Math.max(0.24, rxBase * 0.36));
        r = Math.max(0.04, (rxBase - inset) * Math.sin(Math.PI * t));
        y = Math.max(0.04, discThick * 0.5 - inset * 0.4) * Math.cos(Math.PI * t);
        rzScale = extra.yStretch || (part.dimensions_cm?.depth ? rzBase / Math.max(0.01, rxBase) : 1.0);
      } else if (shape === "tube_handle") {
        const capFrac = 0.22;
        if (t < capFrac) r = rxBase * Math.sin((Math.PI / 2) * (t / capFrac));
        else if (t > 1 - capFrac) r = rxBase * Math.sin((Math.PI / 2) * ((1 - t) / capFrac));
        else r = rxBase;
        r = Math.max(0.04, r - inset);
        y = (0.5 - t) * Math.max(0.1, h - inset * 1.4);
      } else if (shape === "cone" || shape === "ear_triangle") {
        if (t < 0.08) {
          r = rxBase * Math.max(0.15, t / 0.08);
          y = ryHalf;
        } else if (t > 0.9) {
          const u = (1 - t) / 0.1;
          r = rxBase * 0.26 * Math.max(0.25, Math.sin((Math.PI / 2) * u));
          y = -ryHalf + (0.1 - (1 - t)) * 0.35;
        } else {
          const u = (t - 0.08) / 0.82;
          r = rxBase * (1 - u * 0.74);
          y = ryHalf - h * t;
        }
        r = Math.max(0.04, r - inset * 0.85);
      } else if (shape === "cylinder") {
        if (role === "bow") {
          r = Math.max(0.04, rxBase - inset);
          y = (0.5 - t) * h;
        } else {
          const cap = 0.1;
          if (t < cap) {
            r = rxBase * Math.max(0.12, Math.sin((Math.PI / 2) * (t / cap)));
            y = ryHalf;
          } else if (t > 1 - cap) {
            r = rxBase * Math.max(0.12, Math.sin((Math.PI / 2) * ((1 - t) / cap)));
            y = -ryHalf;
          } else {
            r = rxBase;
            y = (0.5 - t) * h;
          }
          r = Math.max(0.04, r - inset);
        }
      } else if (shape === "frustum") {
        const topR = rxBase * 1.18;
        const botR = rxBase * 0.84;
        r = Math.max(0.04, botR + (topR - botR) * t - inset);
        y = (0.5 - t) * h;
        if (role === "crown" && t > 0.75) crownWave = (t - 0.75) * 4;
      } else if (shape === "dome") {
        r = Math.max(0.04, (rxBase - inset) * Math.sin((Math.PI / 2) * (1 - t * 0.96)));
        y = ryHalf - (h - inset) * Math.sin((Math.PI / 2) * t);
      } else if (shape === "flat_rect") {
        r = Math.max(0.05, rxBase - inset);
        rzScale = Math.max(0.24, Math.min(0.45, rzBase / Math.max(0.01, rxBase)));
        y = (0.5 - t) * h;
      }

      let vx = Math.cos(phi) * r;
      let vy = y - (crownWave > 0 ? Math.abs(Math.sin(phi * 2.5)) * 0.22 * crownWave : 0);
      let vz = Math.sin(phi) * r * rzScale;
      if (curve !== "none") {
        [vx, vy, vz] = applyCurveDeform(vx, vy, vz, t, curve, h, sideSign);
      }
      return { pos: xform(vx, vy, vz, offset, rotX, rotY, rotZ), center: offset };
    },
  };
}

function buildCurvedHandleMesh(part, offset, bodyHeight = 3.2, rotX = 0, rotY = 0, rotZ = 0, yUpMode = false) {
  const { h, rx } = partDims3D(part, "handle");
  const tubeR = Math.max(0.18, Math.min(0.32, rx * 0.72));
  const arcR = Math.max(0.65, (bodyHeight || h * 1.45) * 0.34);
  const arcSteps = 14;
  const slices = 14;
  const xform = yUpMode ? transformPointYUp : transformPoint;
  const rings = [];

  for (let i = 0; i <= arcSteps; i++) {
    const u = i / arcSteps;
    const theta = -Math.PI * 0.48 + u * Math.PI * 0.96;
    const cx = Math.cos(theta) * arcR;
    const cy = Math.sin(theta) * arcR;
    const nx = Math.cos(theta);
    const ny = Math.sin(theta);

    const ring = [];
    for (let j = 0; j < slices; j++) {
      const phi = (j / slices) * Math.PI * 2;
      const vx = cx + nx * Math.cos(phi) * tubeR;
      const vy = cy + ny * Math.cos(phi) * tubeR;
      const vz = Math.sin(phi) * tubeR;
      ring.push(xform(vx, vy, vz, offset, rotX, rotY, rotZ));
    }
    rings.push(ring);
  }

  const quads = [];
  for (let i = 0; i < arcSteps; i++) {
    for (let j = 0; j < slices; j++) {
      const jNext = (j + 1) % slices;
      quads.push([rings[i][j], rings[i][jNext], rings[i + 1][jNext], rings[i + 1][j], i, false, null]);
    }
  }
  return quads;
}

function buildWingMesh(part, role, offset, rotX, rotY, rotZ, yUpMode, sideSign = 1) {
  const { w, h, d } = partDims3D(part, role);
  const uSteps = 12;
  const slices = 14;
  const halfT = Math.max(0.08, Math.min(d * 0.5, 0.22));
  const xform = yUpMode ? transformPointYUp : transformPoint;
  const rings = [];

  for (let i = 0; i <= uSteps; i++) {
    const u = i / uSteps;
    const spanX = (u - 0.32) * w * 1.05 * sideSign;
    const tipTaper = u > 0.85 ? Math.cos(((u - 0.85) / 0.15) * (Math.PI / 2)) : 1.0;
    const rootPinch = u === 0 ? 0.0 : u < 0.08 ? u / 0.08 : 1.0;
    const topY = -(0.12 + 0.44 * Math.sin(u * Math.PI * 0.72)) * h * tipTaper;
    const scallop = Math.abs(Math.sin(u * Math.PI * 2.0)) * 0.12 * h;
    const botY = (0.38 - 0.28 * u - scallop) * h * tipTaper;
    const midY = (topY + botY) * 0.5;
    const halfChord = Math.max(0.01, Math.abs(botY - topY) * 0.5 * rootPinch);
    const localThick = halfT * Math.sin(Math.max(0.01, 1 - u * 0.88) * (Math.PI / 2)) * rootPinch;
    const camberZ = -Math.sin(u * Math.PI * 0.85) * Math.min(w, h) * 0.16;

    const ring = [];
    for (let j = 0; j < slices; j++) {
      const phi = (j / slices) * Math.PI * 2;
      const vx = spanX;
      const vy = midY - Math.cos(phi) * halfChord;
      const vz = camberZ + Math.sin(phi) * Math.max(0.005, localThick);
      ring.push(xform(vx, vy, vz, offset, rotX, rotY, rotZ));
    }
    rings.push(ring);
  }

  const quads = [];
  for (let i = 0; i < uSteps; i++) {
    for (let j = 0; j < slices; j++) {
      const jNext = (j + 1) % slices;
      if (sideSign >= 0) {
        quads.push([rings[i][j], rings[i + 1][j], rings[i + 1][jNext], rings[i][jNext], i, false, null]);
      } else {
        quads.push([rings[i][j], rings[i][jNext], rings[i + 1][jNext], rings[i + 1][j], i, false, null]);
      }
    }
  }
  return quads;
}

function isInCowSpot(t, phi, partKey = "") {
  const hashSeed = String(partKey || "").split("").reduce((a, c) => a * 31 + c.charCodeAt(0), 7);
  const shift = ((Math.abs(hashSeed) % 10) / 10) * 0.6;
  const spots = [
    { t: 0.64, phi: 0.85 + shift, rt: 0.17, rp: 0.62 },
    { t: 0.36, phi: 2.35 + shift, rt: 0.18, rp: 0.66 },
    { t: 0.54, phi: 4.15 + shift, rt: 0.19, rp: 0.68 },
    { t: 0.72, phi: 5.25 + shift, rt: 0.14, rp: 0.52 },
  ];
  for (const sp of spots) {
    let dPhi = Math.abs(phi - (sp.phi % (Math.PI * 2)));
    if (dPhi > Math.PI) dPhi = Math.PI * 2 - dPhi;
    const dt = (t - sp.t) / sp.rt;
    const dp = dPhi / sp.rp;
    if (dt * dt + dp * dp <= 1.0) return true;
  }
  return false;
}

function resolveStitchPatternRgb(part, detailStyle, t, phi, rowIndex, totalRows) {
  if (detailStyle === "pokeball") {
    let dFront = Math.abs(phi - Math.PI / 2);
    if (dFront > Math.PI) dFront = Math.PI * 2 - dFront;
    const isFrontCenter = dFront < 0.36;
    if (t >= 0.43 && t <= 0.57) return isFrontCenter ? [250, 249, 246] : [36, 35, 39];
    if (t > 0.57) return [220, 56, 44];
    return [248, 245, 238];
  }
  if (detailStyle === "cow_spots") {
    if (isInCowSpot(t, phi, part.id || part.name)) {
      return hexToRgb(part.secondary_color_hex || "#23252C");
    }
    return hexToRgb(part.color_hex || "#F6F3EB");
  }
  if (detailStyle === "striped") {
    const resolvedRole = inferRole3D(part);
    if (resolvedRole === "belly" && part.shape === "flat_disc") {
      const yFrac = (Math.sin(phi) * t + 1.0) * 0.5;
      if (yFrac > 0.14 && yFrac < 0.88 && Math.abs(((yFrac * 5.2) % 1) - 0.5) < 0.15) {
        return hexToRgb(part.secondary_color_hex || "#4A3322");
      }
      return hexToRgb(part.color_hex || "#E3B13A");
    }
    const r = part.rows?.[rowIndex];
    if (r?.color_hex) return hexToRgb(r.color_hex);
    if (rowIndex >= 2 && rowIndex <= totalRows - 3 && rowIndex % 3 === 1) {
      return hexToRgb(part.secondary_color_hex || "#4A3322");
    }
  }
  const r = part.rows?.[rowIndex];
  return hexToRgb(r?.color_hex || part.color_hex);
}

function buildPartMesh(part, role, offset, rotX = 0, rotY = 0, rotZ = 0, extra = {}) {
  const yUpMode = Boolean(extra.yUpMode);
  const sideSign = extra.sideSign || 1;
  const xform = yUpMode ? transformPointYUp : transformPoint;
  const inset = Number(extra.inset || 0);

  if (role === "handle") {
    return buildCurvedHandleMesh(part, offset, extra.bodyHeight || (yUpMode ? 0 : 3.2), rotX, rotY, rotZ, yUpMode);
  }
  if (role === "wing" || role === "fin") {
    return buildWingMesh(part, role, offset, rotX, rotY, rotZ, yUpMode, sideSign);
  }

  const shape = part.shape || "sphere";
  const curve = extra.curve || inferCurve3D(part, role);
  const detailStyle = extra.detailStyle || inferDetailStyle3D(part, role);
  const { w, h, d, rx: rxBaseRaw, ry: ryHalfRaw, rz: rzBaseRaw } = partDims3D(part, role);
  const rxBase = Math.max(0.05, rxBaseRaw - inset);
  const ryHalf = Math.max(0.05, ryHalfRaw - inset);
  const rzBase = Math.max(0.05, rzBaseRaw - inset);
  const slices = 28;
  const isOpenTop = Boolean(part.open_top || (shape === "cylinder" && role === "body") || (shape === "frustum" && role === "pot"));

  if ((shape === "cylinder" || shape === "frustum") && isOpenTop && role !== "crown" && role !== "bow" && !extra.solidBody) {
    const topR = shape === "frustum" ? rxBase * 1.22 : rxBase;
    const botR = shape === "frustum" ? rxBase * 0.84 : rxBase;
    const wallThick = Math.max(0.14, rxBase * 0.14);

    const profilePts = [[0, ryHalf, false]];
    const wallSteps = 8;
    for (let i = 0; i <= wallSteps; i++) {
      const t = i / wallSteps;
      profilePts.push([botR + (topR - botR) * t, ryHalf - h * t, false]);
    }
    profilePts.push([topR - wallThick * 0.45, -ryHalf - 0.05, false]);
    profilePts.push([topR - wallThick, -ryHalf + 0.05, true]);
    profilePts.push([Math.max(0.25, botR - wallThick), ryHalf - 0.22, true]);
    profilePts.push([0, ryHalf - 0.22, true]);

    const rings = profilePts.map(([r, y]) => {
      const ring = [];
      for (let j = 0; j < slices; j++) {
        const phi = (j / slices) * Math.PI * 2;
        ring.push(xform(Math.cos(phi) * r, y, Math.sin(phi) * r, offset, rotX, rotY, rotZ));
      }
      return ring;
    });

    const quads = [];
    for (let i = 0; i < rings.length - 1; i++) {
      const isInner = profilePts[i][2] || profilePts[i + 1][2];
      for (let j = 0; j < slices; j++) {
        const jNext = (j + 1) % slices;
        quads.push([rings[i][j], rings[i][jNext], rings[i + 1][jNext], rings[i + 1][j], i, isInner, null]);
      }
    }
    return quads;
  }

  const isUprightPatch =
    shape === "flat_disc" &&
    (role === "belly" || role === "snout" || (yUpMode && d <= Math.min(w, h) * 0.65 && Math.abs(part.rot_deg?.[0] || 0) < 40));

  const stacks = shape === "flat_disc" && !isUprightPatch ? 8 : 14;
  const rings = [];
  for (let i = 0; i <= stacks; i++) {
    const t = i / stacks;
    let r = rxBase;
    let rzScale = rzBase / Math.max(0.01, rxBase);
    let y = (0.5 - t) * h;
    let crownWave = 0;

    if (isUprightPatch) {
      r = rxBase * Math.sin(Math.PI * t);
      y = ryHalf * Math.cos(Math.PI * t);
      rzScale = Math.max(0.14, rzBase) / Math.max(0.01, rxBase);
    } else if (shape === "sphere") {
      r = rxBase * Math.sin(Math.PI * t);
      y = ryHalf * Math.cos(Math.PI * t);
    } else if (shape === "ellipsoid") {
      const taper = Number(part.top_taper || 1.0);
      r = rxBase * Math.sin(Math.PI * t) * (1 - (1 - taper) * Math.pow(t, 1.3));
      y = ryHalf * Math.cos(Math.PI * t);
    } else if (shape === "flat_disc") {
      const discThick = Math.min(h, Math.max(0.24, rxBase * 0.36));
      r = rxBase * Math.sin(Math.PI * t);
      y = (discThick / 2) * Math.cos(Math.PI * t);
      rzScale = extra.yStretch || (part.dimensions_cm?.depth ? rzBase / Math.max(0.01, rxBase) : 1.0);
    } else if (shape === "tube_handle") {
      const capFrac = 0.22;
      if (t < capFrac) r = rxBase * Math.sin((Math.PI / 2) * (t / capFrac));
      else if (t > 1 - capFrac) r = rxBase * Math.sin((Math.PI / 2) * ((1 - t) / capFrac));
      else r = rxBase;
      y = (0.5 - t) * h;
    } else if (shape === "cone" || shape === "ear_triangle") {
      if (t === 0) { r = 0; y = ryHalf; }
      else if (t < 0.1) { r = rxBase * (t / 0.1); y = ryHalf; }
      else if (t > 0.9) {
        const u = (1 - t) / 0.1;
        r = rxBase * 0.26 * Math.sin((Math.PI / 2) * u);
        y = -ryHalf + (0.1 - (1 - t)) * 0.35;
      } else {
        const u = (t - 0.1) / 0.8;
        r = rxBase * (1 - u * 0.74);
        y = ryHalf - h * t;
      }
    } else if (shape === "cylinder") {
      if (role === "bow") {
        r = rxBase;
        y = (0.5 - t) * h;
      } else {
        if (t === 0) { r = 0; y = ryHalf; }
        else if (t === 1) { r = 0; y = -ryHalf; }
        else { r = rxBase; y = (0.5 - t) * h; }
      }
    } else if (shape === "frustum") {
      const topR = rxBase * 1.18;
      const botR = rxBase * 0.84;
      if (t === 0) { r = 0; y = ryHalf; }
      else if (t === 1) { r = 0; y = -ryHalf; }
      else {
        r = botR + (topR - botR) * t;
        y = (0.5 - t) * h;
        if (role === "crown" && t > 0.75) crownWave = (t - 0.75) * 4;
      }
    } else if (shape === "dome") {
      if (t === 0) { r = 0; y = ryHalf; }
      else {
        r = rxBase * Math.sin((Math.PI / 2) * (1 - t * 0.99));
        y = ryHalf - h * Math.sin((Math.PI / 2) * t);
      }
    } else if (shape === "flat_rect") {
      r = rxBase;
      rzScale = Math.max(0.24, Math.min(0.45, rzBase / Math.max(0.01, rxBase)));
      y = (0.5 - t) * h;
    }

    const ring = [];
    for (let j = 0; j < slices; j++) {
      const phi = (j / slices) * Math.PI * 2;
      let vx = Math.cos(phi) * r;
      let vy = y - (crownWave > 0 ? Math.abs(Math.sin(phi * 2.5)) * 0.22 * crownWave : 0);
      let vz = Math.sin(phi) * r * rzScale;

      if (isUprightPatch) {
        const a = Math.min(Math.PI * 0.54, Math.max(0.02, t * Math.PI * 0.54));
        const radScale = Math.sin(Math.min(Math.PI * 0.5, a));
        vx = Math.cos(phi) * Math.max(0.02, rxBase * radScale);
        vy = Math.sin(phi) * Math.max(0.02, ryHalf * radScale);
        vz = Math.max(0.05, rzBase - inset * 0.45) * Math.cos(a);
      }

      if (curve !== "none") {
        [vx, vy, vz] = applyCurveDeform(vx, vy, vz, t, curve, h, sideSign);
      }
      ring.push(xform(vx, vy, vz, offset, rotX, rotY, rotZ));
    }
    rings.push(ring);
  }

  const quads = [];
  for (let i = 0; i < stacks; i++) {
    const tMid = (i + 0.5) / stacks;
    for (let j = 0; j < slices; j++) {
      const jNext = (j + 1) % slices;
      const phiMid = ((j + 0.5) / slices) * Math.PI * 2;
      let customRgb = null;
      if (detailStyle === "pokeball" || detailStyle === "cow_spots") {
        customRgb = resolveStitchPatternRgb(part, detailStyle, tMid, phiMid, i, stacks);
      } else if (detailStyle === "striped") {
        if (role === "belly" && shape === "flat_disc") {
          customRgb = resolveStitchPatternRgb(part, detailStyle, tMid, phiMid, i, stacks);
        } else if (i >= 2 && i <= stacks - 3 && i % 3 === 1) {
          customRgb = part.secondary_color_hex ? hexToRgb(part.secondary_color_hex) : [74, 51, 34];
        }
      }
      quads.push([rings[i][j], rings[i][jNext], rings[i + 1][jNext], rings[i + 1][j], i, false, customRgb]);
    }
  }
  return quads;
}

// ============================================================================
// 3. ANATOMICAL & AI SPATIAL PLACEMENT RESOLVER
// ============================================================================

function inferAttachPos(part) {
  if (part.attach_pos) return part.attach_pos;
  const note = (part.attach_note || "").toLowerCase();
  if (note.includes("đỉnh") || note.includes("trên")) return "top";
  if (note.includes("dưới") || note.includes("đáy")) return "bottom";
  if (note.includes("sau") || note.includes("lưng")) return "back";
  if (note.includes("cổ")) return "neck";
  if (note.includes("hai bên") || note.includes("đối xứng")) return "left_right";
  if (note.includes("bên hông") || note.includes("quai")) return "side_right";
  return "front";
}

function pickDirectionalSide(part, role, roleCounts) {
  const n = (part.name || "").toLowerCase();
  const c = roleCounts[role] || 0;
  roleCounts[role] = c + 1;
  if (n.includes("phải") || /\bright\b/.test(n)) return 1;
  if (n.includes("trái") || /\bleft\b/.test(n)) return -1;
  return c % 2 === 0 ? -1 : 1;
}

function hasValidAIPos3D(parts) {
  if (!parts || parts.length < 2) return false;
  let validCount = 0;
  let nonZeroCount = 0;
  let maxCoord = 0;
  let maxDim = 2;
  for (const p of parts) {
    maxDim = Math.max(maxDim, Number(p.dimensions_cm?.width || p.width_cm || 6), Number(p.dimensions_cm?.height || p.height_cm || 6));
    if (Array.isArray(p.pos_3d) && p.pos_3d.length === 3 && p.pos_3d.every((v) => Number.isFinite(Number(v)))) {
      validCount += 1;
      const absMax = Math.max(...p.pos_3d.map((v) => Math.abs(Number(v))));
      maxCoord = Math.max(maxCoord, absMax);
      if (absMax > 0.15) nonZeroCount += 1;
    }
  }
  return validCount >= Math.max(2, Math.floor(parts.length * 0.6)) && nonZeroCount >= 1 && maxCoord <= Math.max(28, maxDim * 3.8);
}

function defaultPairOffsetX(role, dim, headDim, bodyDim) {
  if (role === "wing" || role === "fin") return bodyDim.rx * 0.72 + dim.rx * 0.65;
  if (role === "horn") return headDim.rx * 0.45;
  if (role === "ear" || role === "inner_ear") return headDim.rx + dim.rx * 0.35;
  if (role === "leg") return bodyDim.rx * 0.56;
  return bodyDim.rx * 0.8 + dim.rx * 0.35;
}

function degToRad(d) {
  return (Number(d || 0) * Math.PI) / 180;
}

function applyUserDeltaToInstance(inst, scale = 0.36) {
  const p = inst.part;
  if (Array.isArray(p.v3d_delta_cm) && p.v3d_delta_cm.length === 3) {
    const signX = inst.sideSign < 0 && p.mirror_x !== false && Number(p.quantity || 1) === 2 ? -1 : 1;
    inst.off = [
      inst.off[0] + Number(p.v3d_delta_cm[0] || 0) * scale * signX,
      inst.off[1] - Number(p.v3d_delta_cm[1] || 0) * scale,
      inst.off[2] + Number(p.v3d_delta_cm[2] || 0) * scale,
    ];
  }
  if (Array.isArray(p.v3d_rot_delta) && p.v3d_rot_delta.length === 3) {
    const signX = inst.sideSign < 0 && p.mirror_x !== false && Number(p.quantity || 1) === 2 ? -1 : 1;
    inst.rx += degToRad(p.v3d_rot_delta[0] || 0);
    inst.ry += degToRad(p.v3d_rot_delta[1] || 0) * signX;
    inst.rz += degToRad(p.v3d_rot_delta[2] || 0) * signX;
  }
  return inst;
}

function rotatedHalfExtents3D(part, role, rx, ry, rz) {
  const { rx: hx, ry: hy, rz: hz } = partDims3D(part, role);
  // Compute approximate world axis half-extents of rotated part
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);
  const ex = Math.abs(cy * cz) * hx + Math.abs(cy * sz) * hy + Math.abs(sy) * hz;
  const ey = Math.abs(sx * sy * cz + cx * sz) * hx + Math.abs(cx * cz - sx * sy * sz) * hy + Math.abs(sx * cy) * hz;
  const ez = Math.abs(sx * sz - cx * sy * cz) * hx + Math.abs(cx * sy * sz + sx * cz) * hy + Math.abs(cx * cy) * hz;
  return { x: Math.max(0.18, ex), y: Math.max(0.18, ey), z: Math.max(0.14, ez) };
}

function findParentInstanceForSeating(inst, instances, bodyInst, headInst) {
  const p = inst.part;
  if (p.attach_to) {
    const byId = instances.filter((cand) => cand !== inst && cand.part.id === p.attach_to);
    if (byId.length === 1) return byId[0];
    if (byId.length > 1) {
      return byId.slice().sort((a, b) => {
        const da = (inst.off[0] - a.off[0]) ** 2 + (inst.off[1] - a.off[1]) ** 2 + (inst.off[2] - a.off[2]) ** 2;
        const db = (inst.off[0] - b.off[0]) ** 2 + (inst.off[1] - b.off[1]) ** 2 + (inst.off[2] - b.off[2]) ** 2;
        return da - db;
      })[0];
    }
  }
  if (inst.role === "inner_ear") {
    const ears = instances.filter((cand) => cand.role === "ear");
    if (ears.length) {
      return ears.slice().sort((a, b) => (inst.off[0] - a.off[0]) ** 2 - (inst.off[0] - b.off[0]) ** 2)[0];
    }
  }
  if (["ear", "horn", "trunk", "snout", "crown", "eye"].includes(inst.role) && headInst && headInst !== inst) {
    return headInst;
  }
  if (inst.role === "soil") return instances.find((cand) => cand.role === "pot") || bodyInst;
  if (inst.role === "cap") return instances.find((cand) => cand.role === "stem") || bodyInst;
  return bodyInst;
}

function seatInstancesOntoParents(instances, parts) {
  if (instances.length < 2) return;
  const bodyInst = instances.find((i) => i.role === "body") || instances.find((i) => i.role === "pot") || instances[0];
  const headInst = instances.find((i) => i.role === "head" && i !== bodyInst) || null;

  // Step 1: Ensure head rests snugly onto body neck seam (no air gap)
  if (headInst && bodyInst && !headInst.part.v3d_delta_cm?.some((v) => Math.abs(v) > 0.01)) {
    const bExt = rotatedHalfExtents3D(bodyInst.part, bodyInst.role, bodyInst.rx, bodyInst.ry, bodyInst.rz);
    const hExt = rotatedHalfExtents3D(headInst.part, headInst.role, headInst.rx, headInst.ry, headInst.rz);
    const dx = headInst.off[0] - bodyInst.off[0];
    const dz = headInst.off[2] - bodyInst.off[2];
    if (Math.hypot(dx, dz) < Math.max(bExt.x, hExt.x) * 0.7 && headInst.off[1] < bodyInst.off[1]) {
      const gapY = (bodyInst.off[1] - bExt.y) - (headInst.off[1] + hExt.y);
      if (gapY > -0.14 * Math.min(bExt.y, hExt.y)) {
        headInst.off[1] = bodyInst.off[1] - bExt.y - hExt.y * 0.84;
      }
    }
  }

  // Step 2: Pull floating limbs, hats, pompoms, wings, snouts & patches flush onto parent surface
  for (const inst of instances) {
    if (inst === bodyInst || inst === headInst) continue;
    const p = inst.part;
    if (Array.isArray(p.v3d_delta_cm) && p.v3d_delta_cm.some((v) => Math.abs(Number(v)) > 0.01)) continue;
    if (Array.isArray(p.pos_3d) && Number(p.radial_radius || 0) > 0.2) continue;

    const parent = findParentInstanceForSeating(inst, instances, bodyInst, headInst);
    if (!parent || parent === inst) continue;

    // Special snap: pompon or cap on curved cone hat (`s_up`)
    if ((inst.role === "crown" || inst.role === "cap") && parent.role === "crown" && inferCurve3D(parent.part, parent.role) === "s_up") {
      const ps = createPartSampler(parent.part, parent.role, parent.off, parent.rx, parent.ry, parent.rz, parent.extra || {});
      const tipPos = ps.samplePoint(0.95, 0).pos;
      const cDim = partDims3D(p, inst.role);
      inst.off = [tipPos[0], tipPos[1] - cDim.ry * 0.35, tipPos[2]];
      continue;
    }

    const pExt = rotatedHalfExtents3D(parent.part, parent.role, parent.rx, parent.ry, parent.rz);
    const cExt = rotatedHalfExtents3D(p, inst.role, inst.rx, inst.ry, inst.rz);
    const vx = inst.off[0] - parent.off[0];
    const vy = inst.off[1] - parent.off[1];
    const vz = inst.off[2] - parent.off[2];
    const dist = Math.hypot(vx, vy, vz);
    if (dist < 1e-4) continue;
    const ux = vx / dist;
    const uy = vy / dist;
    const uz = vz / dist;

    let rParentAlong;
    if ((parent.part.shape === "cylinder" || parent.part.shape === "frustum") && Math.hypot(ux, uz) > 0.25) {
      const horizDenom = Math.hypot(ux / pExt.x, uz / pExt.z);
      const rSide = horizDenom > 1e-4 ? 1 / horizDenom : pExt.x;
      const rCap = Math.abs(uy) > 1e-4 ? pExt.y / Math.abs(uy) : 1e6;
      rParentAlong = Math.min(rSide, rCap);
    } else {
      rParentAlong = 1 / Math.max(1e-4, Math.hypot(ux / pExt.x, uy / pExt.y, uz / pExt.z));
    }
    const rChildAlong = 1 / Math.max(1e-4, Math.hypot(ux / cExt.x, uy / cExt.y, uz / cExt.z));

    const isSurfacePatch =
      inst.role === "inner_ear" ||
      (p.shape === "flat_disc" && inst.role !== "ear" && inst.role !== "wing");

    if (isSurfacePatch) {
      // Include yarn stitch clearance so front patches sit cleanly on top of body/cylinder stitches
      const targetDist = rParentAlong + Math.max(0.14, Math.min(0.24, cExt.z * 0.55));
      if (dist > targetDist + 0.10) {
        inst.off = [parent.off[0] + ux * targetDist, parent.off[1] + uy * targetDist, parent.off[2] + uz * targetDist];
      } else if (dist < rParentAlong + 0.08) {
        inst.off = [parent.off[0] + ux * targetDist, parent.off[1] + uy * targetDist, parent.off[2] + uz * targetDist];
      }
      continue;
    }

    if (inst.role === "held_item") {
      const targetDist = rParentAlong + rChildAlong * 0.62;
      if (dist > targetDist + 0.08) {
        inst.off = [parent.off[0] + ux * targetDist, parent.off[1] + uy * targetDist, parent.off[2] + uz * targetDist];
      }
      continue;
    }

    // Standard protruding limbs (arm, leg, ear, horn, wing, fin, tail, trunk, crown/hat)
    const socketFrac = ["ear", "wing", "fin", "horn"].includes(inst.role) ? 0.42 : 0.54;
    const maxSeatedDist = rParentAlong + rChildAlong * (socketFrac + 0.16);
    const minVisibleDist = rParentAlong * 0.58 + rChildAlong * 0.25;
    if (dist > maxSeatedDist + 0.04) {
      const idealDist = rParentAlong + rChildAlong * socketFrac;
      inst.off = [parent.off[0] + ux * idealDist, parent.off[1] + uy * idealDist, parent.off[2] + uz * idealDist];
    } else if (dist < minVisibleDist && !["bow", "flesh", "soil", "hat", "crown"].includes(inst.role) && p.shape !== "cylinder") {
      inst.off = [parent.off[0] + ux * minVisibleDist, parent.off[1] + uy * minVisibleDist, parent.off[2] + uz * minVisibleDist];
    }
  }
}

function computeAIPlacements(parts, roles, explodedFactor = 0) {
  const scale = 0.36;
  const exp = explodedFactor * 1.4;
  const bodyIdx = Math.max(0, roles.indexOf("body"));
  const headIdx = roles.indexOf("head");
  const bodyDim = partDims3D(parts[bodyIdx], "body");
  const headDim = headIdx >= 0 ? partDims3D(parts[headIdx], "head") : { rx: 1.0, ry: 1.0, rz: 1.0 };

  const bodyPosRaw = Array.isArray(parts[bodyIdx].pos_3d) ? parts[bodyIdx].pos_3d.map(Number) : [0, 0, 0];
  const bodyOff = [bodyPosRaw[0] * scale, -bodyPosRaw[1] * scale, bodyPosRaw[2] * scale];

  const instances = [];

  parts.forEach((p, idx) => {
    const role = roles[idx];
    const dim = partDims3D(p, role);
    const qty = Math.max(1, parseInt(p.quantity || 1, 10));
    const hasPos = Array.isArray(p.pos_3d) && p.pos_3d.length === 3 && p.pos_3d.every((v) => Number.isFinite(Number(v)));

    let baseOff;
    let rx = 0, ry = 0, rz = 0;

    if (hasPos) {
      let [gx, gy, gz] = p.pos_3d.map(Number);
      const rot = Array.isArray(p.rot_deg) && p.rot_deg.length === 3 ? p.rot_deg : [0, 0, 0];
      rx = degToRad(rot[0]);
      ry = degToRad(rot[1]);
      rz = degToRad(rot[2]);

      const shouldMirror = qty === 2 && p.mirror_x !== false;
      if (shouldMirror && Math.abs(gx) < 0.35) {
        gx = defaultPairOffsetX(role, dim, headDim, bodyDim) / scale;
      }

      // Guard AI wing/pokeball orientation so flat dragon wings fan cleanly & pokeball belt faces +Z
      const detail = inferDetailStyle3D(p, role);
      if ((role === "wing" || role === "fin") && !p.v3d_rot_delta) {
        const s = gx >= 0 ? 1 : -1;
        if (Math.abs(rx) > 0.45 || Math.abs(rz) > 0.65) {
          rx = -0.08;
          ry = s * 0.36;
          rz = -s * 0.12;
        }
        if (gz > -bodyDim.rz * 0.25 / scale && bodyIdx !== idx && Math.abs(gx) < bodyDim.rx * 2.2 / scale) {
          gz = -bodyDim.rz * 0.55 / scale;
        }
      }
      if (detail === "pokeball" && !p.v3d_rot_delta && Math.abs(rx) > 0.42) {
        rx = Math.max(-0.28, Math.min(0.28, rx));
      }

      baseOff = [gx * scale, -gy * scale, gz * scale];

      const addInst = (offVec, rX, rY, rZ, sideSign) => {
        instances.push({
          part: p,
          role,
          partIndex: idx,
          sideSign,
          off: offVec,
          rx: rX,
          ry: rY,
          rz: rZ,
          extra: { yUpMode: true, sideSign, solidBody: role === "body" },
        });
      };

      const radialR = Number(p.radial_radius || 0);
      if (qty >= 3 && radialR > 0.2) {
        const ringR = radialR * scale;
        const tiltOut = Math.max(0.28, Math.abs(rx) || 0.42);
        for (let k = 0; k < qty; k++) {
          const theta = (k / qty) * Math.PI * 2 + 0.35;
          const kx = gx * scale + Math.cos(theta) * ringR;
          const kz = gz * scale + Math.sin(theta) * ringR;
          const outRotZ = -Math.cos(theta) * tiltOut;
          const outRotX = Math.sin(theta) * tiltOut;
          addInst([kx, -gy * scale, kz], outRotX, -theta, outRotZ, Math.cos(theta) >= 0 ? 1 : -1);
        }
        return;
      }

      const mainSide = gx >= 0 ? 1 : -1;
      addInst(baseOff, rx, ry, rz, mainSide);
      if (shouldMirror) {
        addInst([-baseOff[0], baseOff[1], baseOff[2]], rx, -ry, -rz, -mainSide);
      } else if (qty === 2 && p.mirror_x === false && Math.abs(gz) > 0.25) {
        addInst([baseOff[0], baseOff[1], -baseOff[2]], rx, ry, rz, mainSide);
      }
    } else {
      const pos = inferAttachPos(p);
      let off = [bodyOff[0], bodyOff[1], bodyOff[2] + bodyDim.rz + dim.rz * 0.4];
      if (pos === "top") off = [bodyOff[0], bodyOff[1] - bodyDim.ry - dim.ry * 0.5, bodyOff[2]];
      else if (pos === "bottom") off = [bodyOff[0], bodyOff[1] + bodyDim.ry + dim.ry * 0.5, bodyOff[2]];
      else if (pos === "back") off = [bodyOff[0], bodyOff[1], bodyOff[2] - bodyDim.rz - dim.rz * 0.4];
      instances.push({
        part: p,
        role,
        partIndex: idx,
        sideSign: 1,
        off,
        rx: 0,
        ry: 0,
        rz: 0,
        extra: { yUpMode: true, sideSign: 1 },
      });
    }
  });

  // First seat resting appendages flush onto parent surfaces, apply user deltas, then explode outward
  seatInstancesOntoParents(instances, parts);
  let headOff = null;
  for (const inst of instances) {
    applyUserDeltaToInstance(inst, scale);
    if (inst.partIndex !== bodyIdx && exp > 0.001) {
      const dx = inst.off[0] - bodyOff[0];
      const dy = inst.off[1] - bodyOff[1];
      const dz = inst.off[2] - bodyOff[2];
      const len = Math.hypot(dx, dy, dz) || 1;
      inst.off = [
        inst.off[0] + (dx / len) * exp,
        inst.off[1] + (dy / len) * exp,
        inst.off[2] + (dz / len) * exp,
      ];
    }
    if (inst.role === "head") headOff = inst.off;
  }

  let eyeAnchor = null;
  if (headIdx >= 0 && headOff && !roles.includes("eye")) {
    const headPart = parts[headIdx];
    const hasSnout = roles.includes("snout") || roles.includes("trunk");
    const headRx = Math.abs(degToRad(headPart.rot_deg?.[0] || 0));
    const rotatedHorizontal = headRx > 0.8 && headRx < 2.3;
    const frontR = rotatedHorizontal ? headDim.ry : headDim.rz;
    const vertR = rotatedHorizontal ? headDim.rz : headDim.ry;
    const isTaperedPear = !rotatedHorizontal && Number(headPart.top_taper || 1.0) <= 0.72;
    const yRatio = isTaperedPear ? 0.36 : hasSnout ? 0.2 : rotatedHorizontal ? 0.05 : 0.08;
    const zScale = rotatedHorizontal ? 0.86 : isTaperedPear ? 0.72 : 0.88;
    eyeAnchor = {
      x: headDim.rx * (isTaperedPear ? 0.32 : rotatedHorizontal ? 0.54 : 0.42),
      y: headOff[1] - vertR * yRatio,
      z: headOff[2] + frontR * zScale,
      blush: Boolean(headPart.face_blush),
      headPartIndex: headIdx,
    };
  }

  return { instances, eyeAnchor, noseAnchor: null };
}

function computePartPlacements(parts, explodedFactor = 0) {
  const roles = parts.map(inferRole3D);

  if (hasValidAIPos3D(parts)) {
    return computeAIPlacements(parts, roles, explodedFactor);
  }

  const hasHead = roles.includes("head");
  const hasLimbs = roles.includes("arm") && roles.includes("leg");
  const isPotPlant = roles.includes("pot");
  const isVesselBody = parts[0]?.shape === "cylinder" || parts[0]?.shape === "frustum";
  const isCharacter = hasHead || (hasLimbs && !isVesselBody);
  const isMugOrVessel = !isCharacter && !isPotPlant && !roles.includes("cap") && (isVesselBody || roles.includes("handle"));
  const isAvocado = roles.includes("flesh") && roles.includes("pit");
  const isVerticalStack = !isCharacter && !isPotPlant && !isMugOrVessel && !isAvocado && (roles.includes("cap") || roles.includes("stem") || roles.includes("crown") || parts[0]?.shape === "dome");

  const instances = [];
  const exp = explodedFactor * 1.45;
  const roleCounts = {};

  const bodyIdx = Math.max(0, roles.indexOf("body"));
  const bodyDim = partDims3D(parts[bodyIdx], "body");
  let eyeAnchor = null;
  let noseAnchor = null;

  if (isCharacter) {
    const headIdx = roles.indexOf("head");
    const earIdx = roles.indexOf("ear");
    const headDim = headIdx >= 0 ? partDims3D(parts[headIdx], "head") : { rx: 1.15, ry: 1.1, rz: 1.1 };
    const earDim = earIdx >= 0 ? partDims3D(parts[earIdx], "ear") : { rx: 0.85, ry: 0.85, rz: 0.4 };
    const earShape = earIdx >= 0 ? parts[earIdx].shape : "flat_disc";
    const isTopEar = earIdx >= 0 && (earShape === "ear_triangle" || earShape === "cone" || earDim.ry > earDim.rx * 1.15);
    const hasSnout = roles.includes("snout") || roles.includes("trunk");
    const hasHeld = roles.includes("held_item");

    const bodyCy = bodyDim.ry * 0.55 + exp * 0.25;
    const headCy = bodyCy - bodyDim.ry - headDim.ry * 0.72 - exp * 0.6;

    if (!roles.includes("eye")) {
      eyeAnchor = {
        y: headCy - headDim.ry * (hasSnout ? 0.22 : 0.08),
        x: headDim.rx * 0.42,
        z: headDim.rz * 0.88,
        headPartIndex: headIdx >= 0 ? headIdx : bodyIdx,
      };
    }

    parts.forEach((p, idx) => {
      const role = roles[idx];
      const dim = partDims3D(p, role);
      const qty = Math.max(1, parseInt(p.quantity || 1, 10));
      const list = [];

      if (role === "body") {
        list.push({ off: [0, bodyCy, 0], rx: 0, ry: 0, rz: 0, sideSign: 1 });
      } else if (role === "head") {
        list.push({ off: [0, headCy, 0], rx: 0, ry: 0, rz: 0, sideSign: 1 });
      } else if (role === "snout") {
        list.push({ off: [0, headCy + headDim.ry * 0.22, headDim.rz * 0.78 + dim.rz * 0.28 + exp * 0.85], rx: 0, ry: 0, rz: 0, sideSign: 1 });
      } else if (role === "belly") {
        list.push({ off: [0, bodyCy + bodyDim.ry * 0.14, bodyDim.rz * 0.78 + exp * 0.6], rx: 0, ry: 0, rz: 0, sideSign: 1, extra: { detailStyle: "striped" } });
      } else if (role === "horn") {
        const pushPair = (s) => {
          const hx = headDim.rx * 0.46 + exp * 0.35;
          const hy = headCy - headDim.ry - dim.ry * 0.45 - exp * 0.8;
          list.push({ off: [s * hx, hy, 0.08], rx: 0.15, ry: 0, rz: s * 0.36, sideSign: s, extra: { sideSign: s, curve: "s_up" } });
        };
        if (qty > 1) { pushPair(-1); pushPair(1); }
        else pushPair(pickDirectionalSide(p, role, roleCounts));
      } else if (role === "wing" || role === "fin") {
        const pushWing = (s) => {
          const wx = bodyDim.rx * 0.78 + dim.rx * 0.6 + exp * 0.85;
          const wy = bodyCy - bodyDim.ry * 0.25 - exp * 0.2;
          const wz = -bodyDim.rz * 0.7 - exp * 0.6;
          list.push({ off: [s * wx, wy, wz], rx: -0.1, ry: s * 0.42, rz: -s * 0.12, sideSign: s, extra: { sideSign: s } });
        };
        if (qty > 1) { pushWing(-1); pushWing(1); }
        else pushWing(pickDirectionalSide(p, role, roleCounts));
      } else if (role === "ear") {
        const pushEar = (s) => {
          if (isTopEar) {
            const ex = headDim.rx * 0.54 + exp * 0.45;
            const ey = headCy - headDim.ry - dim.ry * 0.42 - exp * 0.7;
            list.push({ off: [s * ex, ey, 0], rx: 0, ry: 0, rz: s * 0.22, sideSign: s });
          } else {
            const ex = headDim.rx + dim.rx * 0.42 + exp * 0.85;
            const ey = headCy - headDim.ry * 0.05;
            list.push({ off: [s * ex, ey, -0.15], rx: Math.PI / 2, ry: s * 0.22, rz: -s * 0.1, sideSign: s });
          }
        };
        if (qty > 1) { pushEar(-1); pushEar(1); }
        else pushEar(pickDirectionalSide(p, role, roleCounts));
      } else if (role === "inner_ear") {
        const pushInEar = (s) => {
          if (isTopEar) {
            const ex = headDim.rx * 0.54 + exp * 0.5;
            const ey = headCy - headDim.ry - earDim.ry * 0.42 - exp * 0.7;
            list.push({ off: [s * ex, ey, 0.18 + exp * 0.35], rx: 0, ry: 0, rz: s * 0.22, sideSign: s });
          } else {
            const ex = headDim.rx + earDim.rx * 0.42 + exp * 1.05;
            const ey = headCy - headDim.ry * 0.05;
            const ez = 0.08 + exp * 0.45;
            list.push({ off: [s * ex, ey, ez], rx: Math.PI / 2, ry: s * 0.22, rz: -s * 0.1, sideSign: s });
          }
        };
        if (qty > 1) { pushInEar(-1); pushInEar(1); }
        else pushInEar(pickDirectionalSide(p, role, roleCounts));
      } else if (role === "trunk") {
        list.push({ off: [0, headCy + headDim.ry * 0.28, headDim.rz * 0.88 + exp * 0.9], rx: -1.75, ry: 0, rz: 0, sideSign: 1, extra: { curve: "trunk" } });
      } else if (role === "crown") {
        const cx = isTopEar ? 0 : -headDim.rx * 0.45 - exp * 0.2;
        list.push({ off: [cx, headCy - headDim.ry * 0.92 - exp * 0.9, 0.1], rx: 0, ry: 0, rz: isTopEar ? 0 : -0.35, sideSign: 1 });
      } else if (role === "arm") {
        const pushArm = (s) => {
          const ax = bodyDim.rx * 0.8 + dim.ry * (hasHeld ? 0.18 : 0.38) + exp * 0.7;
          const ay = bodyCy - bodyDim.ry * 0.22;
          const az = hasHeld ? bodyDim.rz * 0.62 : 0.18;
          const rzTilt = hasHeld ? s * 0.38 : -s * 0.78;
          const rxTilt = hasHeld ? -0.95 : 0.28;
          list.push({ off: [s * ax, ay, az], rx: rxTilt, ry: 0, rz: rzTilt, sideSign: s, extra: { sideSign: s, curve: hasHeld ? "hug" : "none" } });
        };
        if (qty > 1) { pushArm(-1); pushArm(1); }
        else pushArm(pickDirectionalSide(p, role, roleCounts));
      } else if (role === "leg") {
        const pushLeg = (s) => {
          const lx = bodyDim.rx * 0.56 + exp * 0.35;
          const ly = bodyCy + bodyDim.ry * 0.62 + exp * 0.65;
          const lz = bodyDim.rz * 0.58 + exp * 0.35;
          list.push({ off: [s * lx, ly, lz], rx: 1.25, ry: -s * 0.18, rz: -s * 0.12, sideSign: s, extra: { sideSign: s } });
        };
        if (qty > 1) { pushLeg(-1); pushLeg(1); }
        else pushLeg(pickDirectionalSide(p, role, roleCounts));
      } else if (role === "tail") {
        list.push({ off: [0, bodyCy + bodyDim.ry * 0.36, -bodyDim.rz * 0.86 - exp * 0.75], rx: -1.1, ry: 0, rz: 0, sideSign: 1, extra: { curve: "tail_up" } });
      } else if (role === "held_item") {
        list.push({ off: [0, bodyCy - bodyDim.ry * 0.14, bodyDim.rz * 0.94 + dim.rz * 0.45 + exp * 0.9], rx: 0, ry: 0, rz: 0, sideSign: 1 });
      } else if (role === "bow") {
        const neckY = (bodyCy - bodyDim.ry + headCy + headDim.ry) * 0.5;
        list.push({ off: [0, neckY, bodyDim.rz * 0.75 + exp * 0.6], rx: p.shape === "cylinder" ? 0 : Math.PI / 2, ry: 0, rz: 0, sideSign: 1 });
      } else if (qty > 1) {
        const spreadX = bodyDim.rx * 0.75 + exp * 0.6;
        list.push({ off: [-spreadX, bodyCy, bodyDim.rz * 0.65 + exp * 0.6], rx: 0, ry: 0, rz: -0.25, sideSign: -1 });
        list.push({ off: [spreadX, bodyCy, bodyDim.rz * 0.65 + exp * 0.6], rx: 0, ry: 0, rz: 0.25, sideSign: 1 });
      } else {
        list.push({ off: [0, bodyCy, bodyDim.rz * 0.9 + exp * 0.75], rx: Math.PI / 2, ry: 0, rz: 0, sideSign: 1 });
      }
      list.forEach((item) => instances.push(applyUserDeltaToInstance({ part: p, role, partIndex: idx, ...item })));
    });
  } else if (isMugOrVessel) {
    const mugCy = 0.2;
    const hasFace = roles.includes("trunk") || roles.includes("snout") || roles.includes("ear");
    if (hasFace && !roles.includes("eye")) {
      eyeAnchor = { y: mugCy - bodyDim.ry * 0.35, x: bodyDim.rx * 0.35, z: bodyDim.rz * 0.98, headPartIndex: bodyIdx };
    }

    parts.forEach((p, idx) => {
      const role = roles[idx];
      const dim = partDims3D(p, role);
      const qty = Math.max(1, parseInt(p.quantity || 1, 10));
      const list = [];

      if (idx === bodyIdx || role === "body") {
        list.push({ off: [0, mugCy, 0], rx: 0, ry: 0, rz: 0, sideSign: 1 });
      } else if (role === "handle") {
        list.push({ off: [bodyDim.rx - 0.06 + exp * 0.9, mugCy, 0], rx: 0, ry: 0, rz: 0, sideSign: 1, extra: { bodyHeight: bodyDim.h } });
      } else if (role === "ear") {
        const pushEar = (s) => {
          const ex = bodyDim.rx * 0.68 + exp * 0.4;
          const ey = mugCy - bodyDim.ry - dim.ry * 0.22 - exp * 0.7;
          list.push({ off: [s * ex, ey, 0], rx: 0, ry: 0, rz: s * 0.25, sideSign: s });
        };
        if (qty > 1) { pushEar(-1); pushEar(1); }
        else pushEar(pickDirectionalSide(p, role, roleCounts));
      } else if (role === "trunk" || role === "snout") {
        const snoutZ = bodyDim.rz * 1.03 + exp * 0.85;
        list.push({ off: [0, mugCy - bodyDim.ry * 0.02, snoutZ], rx: Math.PI / 2, ry: 0, rz: 0, sideSign: 1 });
        noseAnchor = { x: 0, y: mugCy - bodyDim.ry * 0.06, z: snoutZ + 0.16 };
      } else {
        list.push({ off: [0, mugCy, bodyDim.rz * 0.92 + exp * 0.8], rx: Math.PI / 2, ry: 0, rz: 0, sideSign: 1 });
      }
      list.forEach((item) => instances.push(applyUserDeltaToInstance({ part: p, role, partIndex: idx, ...item })));
    });
  } else if (isPotPlant) {
    const potIdx = roles.indexOf("pot");
    const potDim = partDims3D(parts[potIdx], "pot");
    const stemIdx = roles.findIndex((r) => r !== "pot" && r !== "soil" && r !== "arm" && r !== "leaf" && r !== "cap");
    const stemDim = stemIdx >= 0 ? partDims3D(parts[stemIdx]) : { rx: 0.95, ry: 1.4 };

    const potCy = potDim.ry * 0.65 + exp * 0.4;
    const soilY = potCy - potDim.ry + 0.08 - exp * 0.25;
    const stemCy = soilY - stemDim.ry * 0.82 - exp * 0.65;

    parts.forEach((p, idx) => {
      const role = roles[idx];
      const dim = partDims3D(p, role);
      const qty = Math.max(1, parseInt(p.quantity || 1, 10));
      const list = [];

      if (role === "pot") list.push({ off: [0, potCy, 0], rx: 0, ry: 0, rz: 0, sideSign: 1 });
      else if (role === "soil") list.push({ off: [0, soilY, 0], rx: 0, ry: 0, rz: 0, sideSign: 1 });
      else if (role === "cap") {
        list.push({ off: [0, stemCy - stemDim.ry - dim.ry * 0.55 - exp * 0.9, 0], rx: 0, ry: 0, rz: 0, sideSign: 1 });
      } else if (role === "arm" || role === "leaf") {
        const ax = stemDim.rx * 0.72 + dim.ry * 0.35 + exp * 0.7;
        list.push({ off: [-ax, stemCy - 0.1, 0], rx: 0, ry: 0, rz: 0.65, sideSign: -1 });
        if (qty > 1) list.push({ off: [ax, stemCy + 0.15, 0], rx: 0, ry: 0, rz: -0.65, sideSign: 1 });
      } else {
        list.push({ off: [0, stemCy, 0], rx: 0, ry: 0, rz: 0, sideSign: 1 });
      }
      list.forEach((item) => instances.push(applyUserDeltaToInstance({ part: p, role, partIndex: idx, ...item })));
    });
  } else if (isAvocado) {
    const pitIdx = roles.indexOf("pit");
    const pitDim = pitIdx >= 0 ? partDims3D(parts[pitIdx], "pit") : { rx: 0.6 };

    parts.forEach((p, idx) => {
      const role = roles[idx];
      const list = [];
      if (role === "body") list.push({ off: [0, 0, -0.1 - exp * 0.45], rx: 0, ry: 0, rz: 0, sideSign: 1 });
      else if (role === "flesh") {
        list.push({ off: [0, 0.15, bodyDim.rx * 0.56 + exp * 0.6], rx: Math.PI / 2, ry: 0, rz: 0, sideSign: 1, extra: { yStretch: 1.28 } });
      } else if (idx === pitIdx || role === "pit") {
        list.push({ off: [0, bodyDim.ry * 0.28, bodyDim.rx * 0.7 + pitDim.rx * 0.18 + exp * 1.15], rx: 0, ry: 0, rz: 0, sideSign: 1 });
      } else {
        list.push({ off: [0, 0, bodyDim.rx * 0.8 + exp], rx: 0, ry: 0, rz: 0, sideSign: 1 });
      }
      list.forEach((item) => instances.push(applyUserDeltaToInstance({ part: p, role, partIndex: idx, ...item })));
    });
  } else if (isVerticalStack) {
    const stemIdx = roles.findIndex((r) => r === "stem" || r === "body");
    const basePart = stemIdx >= 0 ? parts[stemIdx] : parts[0];
    const baseDim = partDims3D(basePart);
    const baseCy = 0.55;

    let topStackY = baseCy - baseDim.ry;
    parts.forEach((p, idx) => {
      const role = roles[idx];
      const dim = partDims3D(p, role);
      const qty = Math.max(1, parseInt(p.quantity || 1, 10));
      const list = [];

      if (idx === (stemIdx >= 0 ? stemIdx : 0)) {
        list.push({ off: [0, baseCy, 0], rx: 0, ry: 0, rz: 0, sideSign: 1 });
      } else if (role === "leaf" || role === "arm") {
        const ax = baseDim.rx * 0.8 + dim.ry * 0.35 + exp * 0.6;
        list.push({ off: [-ax, baseCy, 0], rx: 0, ry: 0, rz: 0.7, sideSign: -1 });
        if (qty > 1) list.push({ off: [ax, baseCy - 0.15, 0], rx: 0, ry: 0, rz: -0.7, sideSign: 1 });
      } else {
        const cy = topStackY - dim.ry * 0.62 - exp * 0.75;
        topStackY = cy - dim.ry * 0.7;
        list.push({ off: [0, cy, 0], rx: 0, ry: 0, rz: 0, sideSign: 1 });
      }
      list.forEach((item) => instances.push(applyUserDeltaToInstance({ part: p, role, partIndex: idx, ...item })));
    });
  } else {
    parts.forEach((p, idx) => {
      const dim = partDims3D(p, roles[idx]);
      const qty = Math.max(1, parseInt(p.quantity || 1, 10));
      const pos = inferAttachPos(p);
      const list = [];

      if (idx === 0) list.push({ off: [0, 0, 0], rx: 0, ry: 0, rz: 0, sideSign: 1 });
      else if (pos === "top") list.push({ off: [0, -bodyDim.ry - dim.ry * 0.5 - exp * 0.8, 0], rx: 0, ry: 0, rz: 0, sideSign: 1 });
      else if (pos === "bottom") list.push({ off: [0, bodyDim.ry + dim.ry * 0.5 + exp * 0.8, 0], rx: 0, ry: 0, rz: 0, sideSign: 1 });
      else if (pos === "back") list.push({ off: [0, 0, -bodyDim.rz - dim.rz * 0.4 - exp * 0.8], rx: Math.PI / 2, ry: 0, rz: 0, sideSign: 1 });
      else if (pos === "left_right" || qty >= 2) {
        const sx = bodyDim.rx + dim.ry * 0.35 + exp * 0.7;
        list.push({ off: [-sx, 0, 0], rx: 0, ry: 0, rz: 0.7, sideSign: -1 });
        if (qty >= 2) list.push({ off: [sx, 0, 0], rx: 0, ry: 0, rz: -0.7, sideSign: 1 });
      } else if (pos === "side_right") {
        list.push({ off: [bodyDim.rx + dim.rx * 0.4 + exp * 0.8, 0, 0], rx: 0, ry: 0, rz: -0.5, sideSign: 1 });
      } else {
        list.push({ off: [0, 0, bodyDim.rz * 0.98 + exp * 0.8], rx: Math.PI / 2, ry: 0, rz: 0, sideSign: 1 });
      }
      list.forEach((item) => instances.push(applyUserDeltaToInstance({ part: p, role: roles[idx], partIndex: idx, ...item })));
    });
  }

  return { instances, eyeAnchor, noseAnchor };
}

// ============================================================================
// 4. THREE.JS PROCEDURAL YARN TEXTURES & INTERLOCKING STITCH GEOMETRY
// ============================================================================

const yarnAssetCache = { bumpTex: null, mapTex: null, dotTex: null, shadowTex: null };

function getYarnTextures(THREE) {
  if (!yarnAssetCache.bumpTex) {
    // 1. Plied Yarn Diagonal Fiber Bump + Subtle Shade Map
    const cBump = document.createElement("canvas");
    cBump.width = 128;
    cBump.height = 128;
    const bx = cBump.getContext("2d");

    const cMap = document.createElement("canvas");
    cMap.width = 128;
    cMap.height = 128;
    const mx = cMap.getContext("2d");

    const imgBump = bx.createImageData(128, 128);
    const imgMap = mx.createImageData(128, 128);
    for (let y = 0; y < 128; y++) {
      for (let x = 0; x < 128; x++) {
        const u = x / 128;
        const v = y / 128;
        // 3 twisted yarn plies diagonally wrapping along strand U
        const plyPhase = (u * 4.5 + v * 1.0) * Math.PI * 2;
        const ridge = Math.pow(0.5 + 0.5 * Math.cos(plyPhase), 0.85);
        const fine = Math.sin(u * 48 + v * 16) * 0.08 + Math.cos(v * 64) * 0.05;
        const fuzz = (((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 + 1) % 1 - 0.5) * 0.12;
        const bumpVal = Math.max(0, Math.min(255, Math.round((0.08 + ridge * 0.84 + fine + fuzz) * 255)));
        const mapVal = Math.max(145, Math.min(255, Math.round((0.64 + ridge * 0.34 + fuzz * 0.32) * 255)));
        const idx = (y * 128 + x) * 4;
        imgBump.data[idx] = bumpVal;
        imgBump.data[idx + 1] = bumpVal;
        imgBump.data[idx + 2] = bumpVal;
        imgBump.data[idx + 3] = 255;

        imgMap.data[idx] = mapVal;
        imgMap.data[idx + 1] = mapVal;
        imgMap.data[idx + 2] = mapVal;
        imgMap.data[idx + 3] = 255;
      }
    }
    bx.putImageData(imgBump, 0, 0);
    mx.putImageData(imgMap, 0, 0);

    const bumpTex = new THREE.CanvasTexture(cBump);
    bumpTex.wrapS = THREE.RepeatWrapping;
    bumpTex.wrapT = THREE.RepeatWrapping;
    bumpTex.repeat.set(2.5, 1.0);

    const mapTex = new THREE.CanvasTexture(cMap);
    mapTex.wrapS = THREE.RepeatWrapping;
    mapTex.wrapT = THREE.RepeatWrapping;
    mapTex.repeat.set(2.5, 1.0);

    yarnAssetCache.bumpTex = bumpTex;
    yarnAssetCache.mapTex = mapTex;
  }

  if (!yarnAssetCache.dotTex) {
    const cDot = document.createElement("canvas");
    cDot.width = 64;
    cDot.height = 64;
    const dx = cDot.getContext("2d");
    const grad = dx.createRadialGradient(32, 32, 3, 32, 32, 30);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.55, "rgba(255,255,255,0.85)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    dx.fillStyle = grad;
    dx.fillRect(0, 0, 64, 64);
    yarnAssetCache.dotTex = new THREE.CanvasTexture(cDot);
  }

  if (!yarnAssetCache.shadowTex) {
    const cSh = document.createElement("canvas");
    cSh.width = 128;
    cSh.height = 128;
    const sx = cSh.getContext("2d");
    const g = sx.createRadialGradient(64, 64, 8, 64, 64, 60);
    g.addColorStop(0, "rgba(0,0,0,0.42)");
    g.addColorStop(0.6, "rgba(0,0,0,0.16)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    sx.fillStyle = g;
    sx.fillRect(0, 0, 128, 128);
    yarnAssetCache.shadowTex = new THREE.CanvasTexture(cSh);
  }

  return yarnAssetCache;
}

function mergeTubeGeometries(THREE, tubes) {
  let totalVerts = 0;
  let totalIdx = 0;
  for (const g of tubes) {
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint16Array(totalIdx);

  let vOffset = 0;
  let iOffset = 0;
  for (const g of tubes) {
    const p = g.attributes.position.array;
    const n = g.attributes.normal.array;
    const uv = g.attributes.uv.array;
    positions.set(p, vOffset * 3);
    normals.set(n, vOffset * 3);
    uvs.set(uv, vOffset * 2);
    if (g.index) {
      const idx = g.index.array;
      for (let k = 0; k < idx.length; k++) {
        indices[iOffset + k] = idx[k] + vOffset;
      }
      iOffset += idx.length;
    } else {
      const cnt = g.attributes.position.count;
      for (let k = 0; k < cnt; k++) indices[iOffset + k] = vOffset + k;
      iOffset += cnt;
    }
    vOffset += g.attributes.position.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  merged.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  merged.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

function createYarnStitchGeometry(THREE, craft = "crochet", lowDetail = false) {
  const radSegs = lowDetail ? 5 : 6;
  const tubSegs = lowDetail ? 6 : 8;

  if (craft === "knitting") {
    // Full plump stockinette knit V-loops interlocking tightly with neighbors
    const leftCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.02, -0.54, -0.02),
      new THREE.Vector3(-0.20, -0.14, 0.30),
      new THREE.Vector3(-0.36, 0.24, 0.26),
      new THREE.Vector3(-0.20, 0.54, -0.04),
    ]);
    const rightCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.02, -0.54, -0.02),
      new THREE.Vector3(0.20, -0.14, 0.30),
      new THREE.Vector3(0.36, 0.24, 0.26),
      new THREE.Vector3(0.20, 0.54, -0.04),
    ]);
    return mergeTubeGeometries(THREE, [
      new THREE.TubeGeometry(leftCurve, tubSegs, 0.255, radSegs, false),
      new THREE.TubeGeometry(rightCurve, tubSegs, 0.255, radSegs, false),
    ]);
  }

  // Plump "yarn-under" crossed-X amigurumi single crochet loop + thick top braid
  const leftPost = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.28, -0.52, 0.02),
    new THREE.Vector3(-0.12, -0.02, 0.32),
    new THREE.Vector3(0.16, 0.34, 0.20),
  ]);
  const rightPost = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.28, -0.52, 0.02),
    new THREE.Vector3(0.12, -0.02, 0.32),
    new THREE.Vector3(-0.16, 0.34, 0.20),
  ]);
  const crownCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.58, 0.40, 0.06),
    new THREE.Vector3(-0.20, 0.52, 0.34),
    new THREE.Vector3(0.20, 0.52, 0.34),
    new THREE.Vector3(0.58, 0.40, 0.06),
  ]);
  return mergeTubeGeometries(THREE, [
    new THREE.TubeGeometry(leftPost, tubSegs, 0.228, radSegs, false),
    new THREE.TubeGeometry(rightPost, tubSegs, 0.228, radSegs, false),
    new THREE.TubeGeometry(crownCurve, tubSegs, 0.208, radSegs, false),
  ]);
}

// ============================================================================
// 5. CHART-TO-STITCH RING LAYOUT SOLVER & HIDDEN SEAM BRIDGE ENGINE
// ============================================================================

function computeRestAndLiveStitchLayout(project, explodedVal, options = {}) {
  const parts = project.parts || [];
  const restPlacement = computePartPlacements(parts, 0);
  const livePlacement = explodedVal > 0.001 ? computePartPlacements(parts, explodedVal) : restPlacement;
  const roles = parts.map(inferRole3D);

  // Align world vertically using rest center so Y center stays stable when exploding
  let minY = Infinity;
  let maxY = -Infinity;
  let maxExtent = 2.0;
  for (const inst of restPlacement.instances) {
    const dim = partDims3D(inst.part, inst.role);
    minY = Math.min(minY, inst.off[1] - dim.ry);
    maxY = Math.max(maxY, inst.off[1] + dim.ry);
    maxExtent = Math.max(maxExtent, Math.abs(inst.off[0]) + dim.rx, Math.abs(inst.off[1]) + dim.ry, Math.abs(inst.off[2]) + dim.rz);
  }
  const centerY = Number.isFinite(minY) ? (minY + maxY) * 0.5 : 0;

  const toWorldYUp = (p) => [p[0], -(p[1] - centerY), p[2]];
  const vecSub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const vecLen = (v) => Math.hypot(v[0], v[1], v[2]);
  const vecNorm = (v) => {
    const l = vecLen(v) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const vecCross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const vecDot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  const isSpiral = options.spiral !== false;
  const isLean = options.lean !== false;

  // Compute global visual stitch cap so giant blankets remain smooth 60fps while every toy is 1:1
  const rawTotalSts = restPlacement.instances.reduce((acc, inst) => {
    const rows = (inst.part.rows || []).filter((r) => r.label !== "Hoàn tất" && (r.stitch_count || 0) > 0);
    return acc + rows.reduce((s, r) => s + Number(r.stitch_count || 6), 0);
  }, 0);
  const densityStride = rawTotalSts > 5500 ? 2 : 1;

  const stitchRecords = [];
  const wireframeRingSegments = [];
  const wireframeVerticalSegments = [];
  const instRecords = [];

  restPlacement.instances.forEach((restInst, instIdx) => {
    const liveInst = livePlacement.instances[instIdx] || restInst;
    const part = restInst.part;
    const role = restInst.role;
    const pIdx = restInst.partIndex;
    const restOff = [restInst.off[0], restInst.off[1], restInst.off[2]];
    const liveOff = [liveInst.off[0], liveInst.off[1], liveInst.off[2]];
    const liveShift = vecSub(liveOff, restOff);

    const sampler = createPartSampler(part, role, restOff, restInst.rx, restInst.ry, restInst.rz, restInst.extra || {});
    const allRows = part.rows || [];
    const workRows = allRows.filter((r) => r.label !== "Hoàn tất" && Number(r.stitch_count || 0) > 0);
    if (!workRows.length) return;

    const restCenterW = toWorldYUp(restOff);
    const liveShiftW = [liveShift[0], -liveShift[1], liveShift[2]];

    const nRows = workRows.length;
    const rowRings = [];
    const ringWorldPoints = [];

    for (let ri = 0; ri < nRows; ri++) {
      const row = workRows[ri];
      let tBase;
      let tStep;
      if (sampler.shape === "flat_disc" && !sampler.isUprightPatch) {
        // Horizontal flat discs grow radially from top center (R1) out to outer equator rim (R_last)
        tBase = nRows <= 1 ? 0.30 : 0.07 + (ri / (nRows - 1)) * 0.45;
        tStep = nRows <= 1 ? 0.04 : 0.45 / (nRows - 1);
      } else if (sampler.isUprightPatch) {
        // Upright front oval patches (snout/belly/beard) pack tightly from center rosette out to perimeter
        tBase = nRows <= 1 ? 0.45 : 0.05 + (ri / (nRows - 1)) * 0.88;
        tStep = nRows <= 1 ? 0.05 : 0.88 / (nRows - 1);
      } else {
        tBase = nRows <= 1 ? 0.5 : 0.04 + (ri / (nRows - 1)) * 0.92;
        if (sampler.rowOrderReverse) tBase = 1.0 - tBase;
        tStep = (nRows <= 1 ? 0.05 : 0.92 / (nRows - 1)) * (sampler.rowOrderReverse ? -1 : 1);
      }

      const totalStInRow = Math.max(4, Math.round(Number(row.stitch_count || 6)));
      const visualCount = densityStride > 1 ? Math.max(6, Math.round(totalStInRow / densityStride)) : totalStInRow;
      const rowRingIndices = [];
      const rowPosList = [];

      // Measure approximate circumference along ring for uniform stitch widths
      const ringSamples = [];
      let ringCirc = 0;
      const nProbe = Math.min(20, visualCount);
      for (let k = 0; k <= nProbe; k++) {
        const phi = (k / nProbe) * Math.PI * 2;
        const pW = toWorldYUp(sampler.samplePoint(tBase, phi).pos);
        ringSamples.push(pW);
        if (k > 0) ringCirc += vecLen(vecSub(pW, ringSamples[k - 1]));
      }
      const rowStepDist = Math.max(
        0.098,
        Math.min(0.32, vecLen(vecSub(toWorldYUp(sampler.samplePoint(Math.min(0.98, Math.max(0.02, tBase + tStep)), 0).pos), ringSamples[0])) || 0.16)
      );
      const stStepDist = Math.max(0.098, Math.min(0.28, ringCirc / Math.max(4, visualCount)));

      for (let si = 0; si < visualCount; si++) {
        const sFrac = si / visualCount;
        const spiralOffset = isSpiral ? (sampler.kind === "handle" || sampler.kind === "wing" ? 0 : sFrac * tStep) : 0;
        const t = Math.max(0.02, Math.min(0.98, tBase + spiralOffset));
        const phi = (sFrac + (isSpiral && ri % 2 === 1 ? 0.5 / visualCount : 0)) * Math.PI * 2;

        const pRaw = sampler.samplePoint(t, phi).pos;
        const restPosW = toWorldYUp(pRaw);
        const livePosW = [restPosW[0] + liveShiftW[0], restPosW[1] + liveShiftW[1], restPosW[2] + liveShiftW[2]];

        const epsPhi = 0.05;
        const pPhiNext = toWorldYUp(sampler.samplePoint(t, phi + epsPhi).pos);
        const epsT = sampler.rowOrderReverse ? -0.025 : 0.025;
        const tProbe = Math.max(0.01, Math.min(0.99, t + epsT));
        const pTNext = toWorldYUp(sampler.samplePoint(tProbe, phi).pos);
        const tSign = Math.abs(tProbe - t) > 0.005 ? (epsT > 0 ? 1 : -1) : 1;

        let tangent = vecNorm(vecSub(pPhiNext, restPosW));
        let upDir = vecNorm(vecSub(pTNext, restPosW));
        if (Math.abs(tProbe - t) < 0.005) {
          const tBack = Math.max(0.01, Math.min(0.99, t - epsT));
          upDir = vecNorm(vecSub(restPosW, toWorldYUp(sampler.samplePoint(tBack, phi).pos)));
        }
        let normal = vecCross(tangent, upDir);
        if (vecLen(normal) < 1e-4) {
          normal = vecNorm(vecSub(restPosW, restCenterW));
        } else {
          normal = vecNorm(normal);
        }
        // Guarantee outward facing normal from local part core
        const outFromCenter = vecSub(restPosW, restCenterW);
        if (vecDot(normal, outFromCenter) < 0 && role !== "wing" && role !== "belly") {
          normal = [-normal[0], -normal[1], -normal[2]];
        }
        // Re-orthogonalize basis (X = along round, Y = up rows, Z = outward normal)
        tangent = vecNorm(vecSub(tangent, [normal[0] * vecDot(tangent, normal), normal[1] * vecDot(tangent, normal), normal[2] * vecDot(tangent, normal)]));
        upDir = vecNorm(vecCross(normal, tangent));

        if (isLean && tSign !== 0) {
          const leanAmt = 0.14;
          const bX = upDir[0] + tangent[0] * leanAmt;
          const bY = upDir[1] + tangent[1] * leanAmt;
          const bZ = upDir[2] + tangent[2] * leanAmt;
          upDir = vecNorm([bX, bY, bZ]);
          tangent = vecNorm(vecCross(upDir, normal));
        }

        const paintKeyExact = `${instIdx}_${ri}_${si}`;
        const paintKeyRow = `${ri}_${si}`;
        const paintedHex = part.painted_stitches?.[paintKeyExact] || part.painted_stitches?.[paintKeyRow] || null;
        const baseRgb = paintedHex
          ? hexToRgb(paintedHex)
          : resolveStitchPatternRgb(part, sampler.detailStyle, t, phi, ri, nRows);

        const recIdx = stitchRecords.length;
        stitchRecords.push({
          instanceId: recIdx,
          instIdx,
          partIndex: pIdx,
          partId: part.id,
          rowIdx: ri,
          rowLabel: row.label,
          stitchIdx: si,
          tParam: t,
          phiParam: phi,
          restPos: restPosW,
          livePos: livePosW,
          liveShift: liveShiftW,
          tangent,
          upDir,
          normal,
          scale: [
            Math.max(0.095, stStepDist * 1.34),
            Math.max(0.095, rowStepDist * 1.30),
            Math.max(0.085, Math.min(stStepDist, rowStepDist) * 1.12),
          ],
          baseRgb,
          paintKey: paintKeyExact,
        });

        rowRingIndices.push(recIdx);
        rowPosList.push(livePosW);
      }

      rowRings.push({ rowIdx: ri, rowLabel: row.label, stitchIndices: rowRingIndices, stitchCount: rowRingIndices.length });
      ringWorldPoints.push(rowPosList);

      // Build Wireframe stitch-graph edges (red intra-row / spiral, blue inter-row)
      for (let k = 0; k < rowPosList.length; k++) {
        const a = rowPosList[k];
        if (k + 1 < rowPosList.length) {
          wireframeRingSegments.push(a[0], a[1], a[2], rowPosList[k + 1][0], rowPosList[k + 1][1], rowPosList[k + 1][2]);
        } else if (isSpiral && ri + 1 < nRows) {
          // Spiral bridge calculated after next ring built; store closing ring segment in non-spiral
        } else {
          wireframeRingSegments.push(a[0], a[1], a[2], rowPosList[0][0], rowPosList[0][1], rowPosList[0][2]);
        }
      }
    }

    // Add spiral wrap & inter-row blue edges across rings
    for (let ri = 0; ri < ringWorldPoints.length - 1; ri++) {
      const currRing = ringWorldPoints[ri];
      const nextRing = ringWorldPoints[ri + 1];
      if (!currRing.length || !nextRing.length) continue;
      if (isSpiral) {
        const lastP = currRing[currRing.length - 1];
        const firstNext = nextRing[0];
        wireframeRingSegments.push(lastP[0], lastP[1], lastP[2], firstNext[0], firstNext[1], firstNext[2]);
      }
      for (let si = 0; si < nextRing.length; si++) {
        const parentSi = Math.min(currRing.length - 1, Math.round((si / nextRing.length) * currRing.length));
        const pChild = nextRing[si];
        const pPar = currRing[parentSi];
        wireframeVerticalSegments.push(pChild[0], pChild[1], pChild[2], pPar[0], pPar[1], pPar[2]);
      }
    }

    instRecords.push({
      instIdx,
      partIndex: pIdx,
      part,
      role,
      sideSign: restInst.sideSign || 1,
      restInst,
      liveInst,
      sampler,
      restOff,
      liveOff,
      liveShiftW,
      restCenterW,
      rowRings,
    });
  });

  // Compute anatomical Hidden Seams & No-Sew Stitch Bridges in REST pose
  const seams = computeHiddenSeamBridges(project, instRecords, stitchRecords, roles);

  return {
    centerY,
    maxExtent,
    restPlacement,
    livePlacement,
    stitchRecords,
    instRecords,
    seams,
    wireframeRingSegments,
    wireframeVerticalSegments,
  };
}

const SEAM_PALETTE = ["#22D3EE", "#FACC15", "#F472B6", "#34D399", "#FB923C", "#A78BFA", "#38BDF8", "#FB7185"];

function computeHiddenSeamBridges(project, instRecords, stitchRecords, roles) {
  if (instRecords.length < 2) return [];
  const seams = [];
  const isNoSew = project.assembly_mode !== "separate";
  const dist3Sq = (a, b) => {
    const dx = a[0] - b[0];
    const dy = a[1] - b[1];
    const dz = a[2] - b[2];
    return dx * dx + dy * dy + dz * dz;
  };

  // Helper to resolve best parent instRecord for a child instRecord
  const byPartId = new Map();
  instRecords.forEach((ir) => {
    if (!byPartId.has(ir.part.id)) byPartId.set(ir.part.id, []);
    byPartId.get(ir.part.id).push(ir);
  });

  const bodyInst = instRecords.find((r) => r.role === "body") || instRecords.find((r) => r.role === "pot") || instRecords[0];
  const headInst = instRecords.find((r) => r.role === "head" && r.instIdx !== bodyInst.instIdx);

  const findNearestTargetInst = (childRec) => {
    const pid = childRec.part.attach_to;
    let cands = pid && byPartId.has(pid) ? byPartId.get(pid) : [];
    if (!cands.length) {
      if (childRec.role === "inner_ear") cands = instRecords.filter((r) => r.role === "ear");
      else if (["ear", "horn", "trunk", "snout", "crown", "eye"].includes(childRec.role)) {
        cands = headInst ? [headInst] : [bodyInst];
      } else if (childRec.role === "soil") {
        cands = instRecords.filter((r) => r.role === "pot");
      } else if (childRec.role === "stem") {
        cands = instRecords.filter((r) => r.role === "soil" || r.role === "pot");
      } else if (childRec.role === "cap") {
        cands = instRecords.filter((r) => r.role === "stem" || r.role === "body");
      } else {
        cands = [bodyInst];
      }
    }
    cands = cands.filter((c) => c.instIdx !== childRec.instIdx);
    if (!cands.length) cands = [bodyInst];
    if (cands.length === 1) return cands[0];
    return cands.slice().sort((a, b) => dist3Sq(childRec.restCenterW, a.restCenterW) - dist3Sq(childRec.restCenterW, b.restCenterW))[0];
  };

  const extractTargetRowFilter = (part) => {
    const txt = String(part.no_sew_target || part.attach_note || "");
    const m = txt.match(/\b(R\d+|Hàng\s*\d+)\b/i);
    return m ? m[1].toUpperCase().replace(/\s+/g, " ") : null;
  };

  const pairRingsToParent = (childRec, parentRec, childIndices, preferredRowLabel = null, targetThreads = 7) => {
    if (!childIndices.length) return null;
    const parentPool = [];
    parentRec.rowRings.forEach((rr) => {
      const isPref = preferredRowLabel && rr.rowLabel.toUpperCase() === preferredRowLabel;
      rr.stitchIndices.forEach((sIdx) => {
        parentPool.push({ sIdx, isPref });
      });
    });
    if (!parentPool.length) return null;

    // Sample evenly along child attachment ring
    const step = Math.max(1, Math.floor(childIndices.length / targetThreads));
    const chosenChild = [];
    for (let i = 0; i < childIndices.length && chosenChild.length < targetThreads; i += step) {
      chosenChild.push(childIndices[i]);
    }

    const usedDst = new Set();
    const pairs = [];
    let bestSrcRow = "";
    let bestDstRow = "";
    for (const cIdx of chosenChild) {
      const cPos = stitchRecords[cIdx].restPos;
      if (!bestSrcRow) bestSrcRow = stitchRecords[cIdx].rowLabel;
      let bestCand = null;
      let bestScore = Infinity;
      for (const item of parentPool) {
        const d2 = dist3Sq(cPos, stitchRecords[item.sIdx].restPos);
        const dupPenalty = usedDst.has(item.sIdx) ? 0.25 : 0;
        const rowBonus = item.isPref ? 0.55 : 1.0;
        const score = d2 * rowBonus + dupPenalty;
        if (score < bestScore) {
          bestScore = score;
          bestCand = item.sIdx;
        }
      }
      if (bestCand != null) {
        usedDst.add(bestCand);
        if (!bestDstRow) bestDstRow = stitchRecords[bestCand].rowLabel;
        pairs.push({ srcIdx: cIdx, dstIdx: bestCand });
      }
    }
    return pairs.length ? { pairs, srcRowLabel: bestSrcRow, dstRowLabel: bestDstRow } : null;
  };

  let colorCursor = 0;
  instRecords.forEach((childRec) => {
    if (childRec.instIdx === bodyInst.instIdx && !childRec.part.attach_to) return;
    const parentRec = findNearestTargetInst(childRec);
    if (!parentRec || parentRec.instIdx === childRec.instIdx) return;

    const childRings = childRec.rowRings;
    if (!childRings.length) return;
    const colorHex = SEAM_PALETTE[colorCursor % SEAM_PALETTE.length];
    colorCursor += 1;

    // Special case: C-handle has TWO hidden mounting sockets (top & bottom rim of cup/bag)
    if (childRec.role === "handle" && childRings.length >= 4) {
      const topRes = pairRingsToParent(childRec, parentRec, childRings[0].stitchIndices, null, 5);
      const botRes = pairRingsToParent(childRec, parentRec, childRings[childRings.length - 1].stitchIndices, null, 5);
      const allPairs = [...(topRes?.pairs || []), ...(botRes?.pairs || [])];
      if (allPairs.length) {
        seams.push({
          id: `seam_${seams.length}`,
          title: `${childRec.part.name} → ${parentRec.part.name}`,
          modeTag: isNoSew ? "No-Sew · Nối 2 đầu quai" : "Khâu 2 đầu quai",
          isNoSew,
          colorHex,
          tutorialId: project.craft === "knitting" ? "knit_seamless" : "no_sew_join",
          srcPartIndex: childRec.partIndex,
          dstPartIndex: parentRec.partIndex,
          srcRowLabel: "Đầu & Cuối",
          dstRowLabel: `${topRes?.dstRowLabel || "trên"}–${botRes?.dstRowLabel || "dưới"}`,
          pairs: allPairs,
        });
      }
      return;
    }

    // Choose child attachment ring: compare distance of R1 ring vs R_last ring vs equator rim to parent
    let attachIndices = childRings[childRings.length - 1].stitchIndices;
    if (["belly", "snout", "flesh", "inner_ear"].includes(childRec.role) || childRec.part.shape === "flat_disc") {
      // Flat patch attaches by outer rim stitches closest to parent surface
      const scored = [];
      childRings.forEach((rr) => {
        rr.stitchIndices.forEach((sIdx) => {
          let minD = Infinity;
          parentRec.rowRings.forEach((pr) => {
            pr.stitchIndices.forEach((pIdx) => {
              const d2 = dist3Sq(stitchRecords[sIdx].restPos, stitchRecords[pIdx].restPos);
              if (d2 < minD) minD = d2;
            });
          });
          scored.push({ sIdx, minD });
        });
      });
      scored.sort((a, b) => a.minD - b.minD);
      attachIndices = scored.slice(0, Math.min(10, scored.length)).map((x) => x.sIdx);
    } else if (childRings.length >= 2) {
      const ringDistToParent = (indices) => {
        let sum = 0;
        const sample = indices.slice(0, 6);
        sample.forEach((sIdx) => {
          let best = Infinity;
          parentRec.rowRings.forEach((pr) => {
            for (let k = 0; k < pr.stitchIndices.length; k += Math.max(1, Math.floor(pr.stitchIndices.length / 8))) {
              const d2 = dist3Sq(stitchRecords[sIdx].restPos, stitchRecords[pr.stitchIndices[k]].restPos);
              if (d2 < best) best = d2;
            }
          });
          sum += best;
        });
        return sum / Math.max(1, sample.length);
      };
      const firstRing = childRings[0].stitchIndices;
      const midRing = childRings[Math.floor(childRings.length / 2)].stitchIndices;
      const lastRing = childRings[childRings.length - 1].stitchIndices;
      const dFirst = ringDistToParent(firstRing);
      const dMid = ringDistToParent(midRing);
      const dLast = ringDistToParent(lastRing);
      if (dFirst <= dLast && dFirst <= dMid) attachIndices = firstRing;
      else if (dMid < dFirst && dMid < dLast && childRec.role === "bow") attachIndices = midRing;
      else attachIndices = lastRing;
    }

    const prefRow = extractTargetRowFilter(childRec.part);
    const paired = pairRingsToParent(childRec, parentRec, attachIndices, prefRow, childRec.role === "head" ? 10 : 7);
    if (paired) {
      const isNeck = childRec.role === "head" && parentRec.role === "body";
      const sideTag =
        childRec.part.quantity === 2 ? (childRec.sideSign < 0 ? " (Trái)" : " (Phải)") : "";
      let modeTag = isNoSew ? "No-Sew · Móc kẹp" : "Khâu ẩn";
      if (isNeck) modeTag = childRec.part.no_sew_neck || parentRec.part.no_sew_neck ? "No-Sew · Nối cổ liền" : "Khâu ráp cổ";
      else if (["belly", "snout", "inner_ear", "flesh"].includes(childRec.role)) modeTag = isNoSew ? "Móc viền bề mặt" : "Khâu áp bề mặt";

      const tutId = isNeck
        ? "neck_continue"
        : project.craft === "knitting"
        ? "knit_seamless"
        : "no_sew_join";

      seams.push({
        id: `seam_${seams.length}`,
        title: `${childRec.part.name}${sideTag} → ${parentRec.part.name}`,
        modeTag,
        isNoSew,
        colorHex,
        tutorialId: tutId,
        srcPartIndex: childRec.partIndex,
        dstPartIndex: parentRec.partIndex,
        srcRowLabel: paired.srcRowLabel,
        dstRowLabel: paired.dstRowLabel,
        pairs: paired.pairs,
      });
    }
  });

  return seams;
}

// ============================================================================
// 6. PERSISTENT UI STATE & MAIN MOUNT FUNCTION
// ============================================================================

let active3DCleanup = null;
const viewState3D = {
  yaw: 0.36,
  pitch: 0.14,
  distMul: 1.0,
  panX: 0,
  panY: 0,
  autoRotate: false,
  targetExploded: 0,
  exploded: 0,
  renderMode: "yarn", // "yarn" | "wireframe" | "smooth"
  showSeams: true,
  darkBg: true,
  showAxes: false,
  spiral: true,
  lean: true,
  lightLevel: 0.95,
  sheenLevel: 0.25,
  paintMode: false,
  paintColor: "#23252C",
  transformOpen: false,
  selectedSeamId: null,
  activeRowPartIndex: null,
  activeRowLabel: null,
  rebuildHook: null,
  rowHighlightHook: null,
};

export function highlightViewer3DRow(partIndex, rowLabel) {
  viewState3D.activeRowPartIndex = partIndex != null ? Number(partIndex) : null;
  viewState3D.activeRowLabel = rowLabel || null;
  if (typeof viewState3D.rowHighlightHook === "function") {
    viewState3D.rowHighlightHook(viewState3D.activeRowPartIndex, viewState3D.activeRowLabel);
  }
}

export function stopViewer3D() {
  if (active3DCleanup) {
    active3DCleanup();
    active3DCleanup = null;
  }
  viewState3D.rebuildHook = null;
  viewState3D.rowHighlightHook = null;
}

function buildInspectorTransformPanel(activePart, activePartIndex) {
  const dPos = activePart.v3d_delta_cm || [0, 0, 0];
  const dRot = activePart.v3d_rot_delta || [0, 0, 0];
  const uScale = Number(activePart.user_scale_3d || 1).toFixed(2);
  return `
    <div class="v3d-transform-panel ${viewState3D.transformOpen ? "" : "hidden"}">
      <div class="v3d-t-head">
        <label class="v3d-check-inline">
          <input type="checkbox" class="v3d-axes-check" ${viewState3D.showAxes ? "checked" : ""} />
          Hiện trục X/Y/Z
        </label>
        <div class="v3d-scale-row">
          <span>Tỉ lệ: <strong class="v3d-scale-val">${uScale}×</strong></span>
          <input type="range" class="v3d-t-scale" min="0.6" max="1.6" step="0.05" value="${uScale}" />
          <button type="button" class="btn btn-sm btn-ghost v3d-t-reset">Đặt lại</button>
        </div>
      </div>
      <div class="v3d-t-sliders">
        <label>Dịch X <span class="v3d-val">${Number(dPos[0]).toFixed(1)}</span><input type="range" data-axis="0" data-kind="pos" min="-8" max="8" step="0.2" value="${dPos[0]}" /></label>
        <label>Dịch Y <span class="v3d-val">${Number(dPos[1]).toFixed(1)}</span><input type="range" data-axis="1" data-kind="pos" min="-8" max="8" step="0.2" value="${dPos[1]}" /></label>
        <label>Dịch Z <span class="v3d-val">${Number(dPos[2]).toFixed(1)}</span><input type="range" data-axis="2" data-kind="pos" min="-8" max="8" step="0.2" value="${dPos[2]}" /></label>
        <label>Xoay X° <span class="v3d-val">${Math.round(dRot[0])}°</span><input type="range" data-axis="0" data-kind="rot" min="-180" max="180" step="5" value="${dRot[0]}" /></label>
        <label>Xoay Y° <span class="v3d-val">${Math.round(dRot[1])}°</span><input type="range" data-axis="1" data-kind="rot" min="-180" max="180" step="5" value="${dRot[1]}" /></label>
        <label>Xoay Z° <span class="v3d-val">${Math.round(dRot[2])}°</span><input type="range" data-axis="2" data-kind="rot" min="-180" max="180" step="5" value="${dRot[2]}" /></label>
      </div>
    </div>
  `;
}

export function mountViewer3D(containerEl, project, activePartIndex = 0, onSelectPart = null, options = {}) {
  if (active3DCleanup) {
    active3DCleanup();
    active3DCleanup = null;
  }
  if (!containerEl || !project?.parts?.length) return;

  if (options.activeRowLabel) {
    viewState3D.activeRowPartIndex = activePartIndex;
    viewState3D.activeRowLabel = options.activeRowLabel;
  }

  const THREE = window.THREE;
  const activePart = project.parts[activePartIndex] || project.parts[0];
  const validRows = activePart.rows.filter((r) => r.label !== "Hoàn tất");
  const minR = validRows.length ? Math.min(...validRows.map((r) => r.stitch_count || 6)) : 6;
  const maxR = validRows.length ? Math.max(...validRows.map((r) => r.stitch_count || 6)) : 6;
  const isExplodedNow = viewState3D.targetExploded > 0.5;
  const totalModelStitches = (project.parts || []).reduce(
    (s, p) => s + (p.rows || []).filter((r) => r.label !== "Hoàn tất").reduce((rs, r) => rs + Number(r.stitch_count || 0), 0) * Math.max(1, Number(p.quantity || 1)),
    0
  );

  const quickPaintColors = [
    "#23252C",
    "#F6F3EB",
    "#F4C2C7",
    "#C9332B",
    "#A5673F",
    ...project.parts.map((p) => p.color_hex).filter(Boolean),
  ].filter((v, i, a) => a.indexOf(v) === i).slice(0, 7);

  containerEl.innerHTML = `
    <div class="viewer3d-card">
      <div class="viewer3d-header">
        <div>
          <strong>🧶 Mô phỏng 3D Sợi Len &amp; Đường Khâu Ẩn (${totalModelStitches.toLocaleString("vi-VN")} mũi)</strong>
          <small>Dựng trực tiếp từng mũi ${project.craft === "knitting" ? "đan" : "móc"} — xoay 360° kiểm tra dáng và từng mối nối ẩn</small>
        </div>
        <div class="viewer3d-toolbar">
          <div class="v3d-mode-seg" role="group" aria-label="Chế độ 3D">
            <button type="button" class="v3d-seg-btn ${viewState3D.renderMode === "yarn" ? "active" : ""}" data-v3d-mode="yarn">🧶 3D Yarn</button>
            <button type="button" class="v3d-seg-btn ${viewState3D.renderMode === "wireframe" ? "active" : ""}" data-v3d-mode="wireframe">🕸️ Lưới mũi</button>
            <button type="button" class="v3d-seg-btn ${viewState3D.renderMode === "smooth" ? "active" : ""}" data-v3d-mode="smooth">🧊 Khối mượt</button>
          </div>
          <button type="button" class="btn btn-sm ${viewState3D.showSeams ? "btn-primary" : "btn-secondary"} v3d-seams" title="Hiện rõ đường khâu / mối nối ẩn xuyên qua thân mẫu">🧵 Đường khâu ẩn</button>
          <button type="button" class="btn btn-sm ${isExplodedNow ? "btn-primary" : "btn-secondary"} v3d-explode">${isExplodedNow ? "🔗 Ghép lại" : "🧩 Tách khối"}</button>
          <button type="button" class="btn btn-sm btn-secondary v3d-autorotate">${viewState3D.autoRotate ? "⏸ Dừng xoay" : "▶ Tự xoay"}</button>
          <button type="button" class="btn btn-sm btn-ghost v3d-reset">↺ Góc chuẩn</button>
        </div>
      </div>

      <div class="viewer3d-body">
        <div class="viewer3d-canvas-wrap ${viewState3D.darkBg ? "is-dark" : "is-light"} ${viewState3D.paintMode ? "is-paint" : ""}">
          <!-- Floating Studio Viewport Controls -->
          <div class="v3d-hud-top">
            <button type="button" class="v3d-hud-chip ${viewState3D.darkBg ? "active" : ""} v3d-bg-toggle">${viewState3D.darkBg ? "🌑 Dark Bg" : "☀️ Light Bg"}</button>
            <button type="button" class="v3d-hud-chip ${viewState3D.spiral ? "active" : ""} v3d-spiral-toggle">${viewState3D.spiral ? "🌀 Spiral" : "⭕ Joined"}</button>
            <button type="button" class="v3d-hud-chip ${viewState3D.lean ? "active" : ""} v3d-lean-toggle">↗ Lean: ${viewState3D.lean ? "ON" : "OFF"}</button>
            <button type="button" class="v3d-hud-chip ${viewState3D.paintMode ? "active-paint" : ""} v3d-paint-toggle" title="Chạm lên mũi 3D để tô màu đốm/họa tiết">🖌️ Paint</button>
            <input type="color" class="v3d-paint-picker" value="${viewState3D.paintColor}" title="Chọn màu cọ tô mũi 3D" />
            <label class="v3d-hud-slider">Sáng <input type="range" class="v3d-light-slider" min="0.45" max="1.8" step="0.05" value="${viewState3D.lightLevel}" /></label>
            <label class="v3d-hud-slider">Xù sợi <input type="range" class="v3d-sheen-slider" min="0" max="1" step="0.05" value="${viewState3D.sheenLevel}" /></label>
          </div>

          <div class="v3d-paint-bar ${viewState3D.paintMode ? "" : "hidden"}">
            <span>🖌️ Đang tô trực tiếp lên mũi 3D (chuột phải để xoay):</span>
            <div class="v3d-paint-swatches">
              ${quickPaintColors.map((hex) => `<button type="button" class="v3d-pswatch ${hex.toLowerCase() === viewState3D.paintColor.toLowerCase() ? "active" : ""}" data-phex="${hex}" style="background:${hex}"></button>`).join("")}
            </div>
            <button type="button" class="btn btn-sm btn-ghost v3d-paint-clear">↺ Xóa nét tô</button>
          </div>

          <div class="v3d-stage">
            <canvas class="viewer3d-canvas"></canvas>
            <div class="v3d-hud-bottom">
              <span class="viewer3d-hint">${viewState3D.paintMode ? "🖌️ Bấm/kéo trên mũi để tô màu · Chuột phải: xoay · Cuộn: zoom" : "↔ Kéo trái: Xoay 360° · Cuộn: Phóng to · Kéo phải: Di chuyển"}</span>
              <span class="v3d-active-row-pill hidden"></span>
            </div>
          </div>
        </div>

        <div class="viewer3d-inspector">
          <div class="v3d-part-pills">
            ${project.parts
              .map(
                (p, idx) => `
                <button type="button" class="v3d-pill ${idx === activePartIndex ? "active" : ""}" data-pidx="${idx}">
                  <span class="swatch" style="background:${p.color_hex}"></span>
                  #${idx + 1} ${p.name}${p.quantity > 1 ? ` ×${p.quantity}` : ""}
                </button>
              `
              )
              .join("")}
          </div>

          <div class="v3d-spec-box">
            <div class="v3d-spec-title" style="justify-content:space-between;">
              <div style="display:flex;align-items:center;gap:8px;">
                <span class="swatch" style="background:${activePart.color_hex}"></span>
                <strong>Khối #${activePartIndex + 1}: ${activePart.name}</strong>
              </div>
              <button type="button" class="btn btn-sm ${viewState3D.transformOpen ? "btn-primary" : "btn-ghost"} v3d-toggle-transform">🎛️ Chỉnh vị trí 3D</button>
            </div>
            ${buildInspectorTransformPanel(activePart, activePartIndex)}
            <div class="v3d-spec-grid">
              <div><span>Hình khối</span><strong>${activePart.shape}</strong></div>
              <div><span>Kích thước</span><strong>${activePart.dimensions_cm.width} × ${activePart.dimensions_cm.height}${activePart.dimensions_cm.depth ? ` × ${activePart.dimensions_cm.depth}` : ""} cm</strong></div>
              <div><span>Số hàng / mũi</span><strong>${activePart.rows.length} hàng (${minR}→${maxR} mũi)</strong></div>
              <div><span>Số lượng / Len</span><strong>${activePart.quantity}× · ${activePart.yarn_grams}g</strong></div>
            </div>
            <p class="v3d-spec-note">
              ${activePart.stuffing ? "☁️ Có nhồi bông gòn. " : ""}
              ${activePart.attach_note || "Bộ phận nền trung tâm."}
            </p>
          </div>

          <div class="v3d-seams-box">
            <div class="v3d-seams-head">
              <strong>🧵 Đường khâu ẩn &amp; Mối nối 3D (<span class="v3d-seams-count">0</span>)</strong>
              <small>Bấm một mối nối để soi rõ vị trí móc kẹp / khâu</small>
            </div>
            <div class="v3d-seams-list"></div>
          </div>
        </div>
      </div>
    </div>
  `;

  const canvas = containerEl.querySelector(".viewer3d-canvas");
  const canvasWrap = containerEl.querySelector(".viewer3d-canvas-wrap");
  const stageEl = containerEl.querySelector(".v3d-stage") || canvasWrap;
  const seamsBtn = containerEl.querySelector(".v3d-seams");
  const explodeBtn = containerEl.querySelector(".v3d-explode");
  const autoBtn = containerEl.querySelector(".v3d-autorotate");
  const resetBtn = containerEl.querySelector(".v3d-reset");
  const bgBtn = containerEl.querySelector(".v3d-bg-toggle");
  const spiralBtn = containerEl.querySelector(".v3d-spiral-toggle");
  const leanBtn = containerEl.querySelector(".v3d-lean-toggle");
  const paintBtn = containerEl.querySelector(".v3d-paint-toggle");
  const paintPicker = containerEl.querySelector(".v3d-paint-picker");
  const paintBar = containerEl.querySelector(".v3d-paint-bar");
  const lightSlider = containerEl.querySelector(".v3d-light-slider");
  const sheenSlider = containerEl.querySelector(".v3d-sheen-slider");
  const seamsListEl = containerEl.querySelector(".v3d-seams-list");
  const seamsCountEl = containerEl.querySelector(".v3d-seams-count");
  const rowPillEl = containerEl.querySelector(".v3d-active-row-pill");

  containerEl.querySelectorAll(".v3d-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (onSelectPart) onSelectPart(Number(btn.dataset.pidx));
    });
  });

  // Check WebGL + Three.js availability; fallback to smooth Canvas 2D renderer if unsupported
  let canUseWebGL = Boolean(THREE);
  if (canUseWebGL) {
    try {
      const testGl = canvas.getContext("webgl2") || canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
      if (!testGl) canUseWebGL = false;
    } catch {
      canUseWebGL = false;
    }
  }

  if (!canUseWebGL) {
    mountCanvasFallbackViewer({
      containerEl,
      canvas,
      seamsListEl,
      seamsCountEl,
      seamsBtn,
      explodeBtn,
      autoBtn,
      resetBtn,
      project,
      activePartIndex,
    });
    return;
  }

  // ========================================================================
  // 7. THREE.JS WEBGL STUDIO SCENE LIFECYCLE
  // ========================================================================
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1.2, 0.1, 140);

  const hemiLight = new THREE.HemisphereLight(0xfff9f2, 0x26211c, 0.42);
  const ambientLight = new THREE.AmbientLight(0xffffff, 0.22);
  const keyLight = new THREE.DirectionalLight(0xfff5e8, 1.38);
  keyLight.position.set(5.5, 8.5, 7.5);
  const rimLight = new THREE.DirectionalLight(0xdbeafe, 0.56);
  rimLight.position.set(-6.5, 4.0, -6.5);
  const fillLight = new THREE.DirectionalLight(0xffedd5, 0.24);
  fillLight.position.set(0, -5.0, 5.0);
  scene.add(hemiLight, ambientLight, keyLight, rimLight, fillLight);

  const textures = getYarnTextures(THREE);
  const groundMat = new THREE.MeshBasicMaterial({ map: textures.shadowTex, transparent: true, opacity: 0.72, depthWrite: false });
  const groundShadow = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), groundMat);
  groundShadow.rotation.x = -Math.PI / 2;
  scene.add(groundShadow);

  const worldGroup = new THREE.Group();
  const yarnGroup = new THREE.Group();
  const wireframeGroup = new THREE.Group();
  const smoothGroup = new THREE.Group();
  const coreGroup = new THREE.Group();
  const decorGroup = new THREE.Group();
  const seamGroup = new THREE.Group();
  const axesGroup = new THREE.Group();
  worldGroup.add(coreGroup, yarnGroup, wireframeGroup, smoothGroup, decorGroup, seamGroup, axesGroup);
  scene.add(worldGroup);

  const yarnMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: textures.mapTex,
    bumpMap: textures.bumpTex,
    bumpScale: 0.068,
    roughness: 0.88,
    metalness: 0.01,
    sheen: viewState3D.sheenLevel,
    sheenRoughness: 0.74,
    sheenColor: new THREE.Color(0xf5f5f5),
  });

  const coreMat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
  const smoothMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.80, metalness: 0.02 });
  const seamSurfMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.96 });
  const seamXRayMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.54, depthTest: false, depthWrite: false });
  const seamThreadGeo = new THREE.CylinderGeometry(0.024, 0.024, 1, 6);
  const seamXRayGeo = new THREE.CylinderGeometry(0.020, 0.020, 1, 6);

  let stitchInstancedMesh = null;
  let stitchGeo = null;
  let seamCylsSurface = null;
  let seamCylsXRay = null;
  let seamAnchorPoints = null;
  let seamPairList = [];
  let modelLayout = null;
  let modelBounds = { halfW: 2.2, halfH: 2.6, halfD: 2.0 };
  let baseCamDist = 11.5;
  let resizeObserver = null;
  let rafId = 0;

  const dummyObj = new THREE.Object3D();
  const tmpColor = new THREE.Color();
  const tmpMat4 = new THREE.Matrix4();
  const tmpBasisX = new THREE.Vector3();
  const tmpBasisY = new THREE.Vector3();
  const tmpBasisZ = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);
  const seamDir = new THREE.Vector3();
  const seamVecA = new THREE.Vector3();
  const seamVecB = new THREE.Vector3();
  const seamMid = new THREE.Vector3();
  const seamQuat = new THREE.Quaternion();

  function computeFittedCamDist() {
    const vFov = (camera.fov * Math.PI) / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * Math.max(0.55, camera.aspect || 1));
    const distV = modelBounds.halfH / Math.tan(vFov / 2);
    const distH = Math.hypot(modelBounds.halfW, modelBounds.halfD * 0.6) / Math.tan(hFov / 2);
    return Math.max(7.2, Math.max(distV, distH) * 1.40 + modelBounds.halfD * 0.85);
  }

  function applyThemeAndLights() {
    const bgHex = viewState3D.darkBg ? 0x13151d : 0xf4efe6;
    scene.background = new THREE.Color(bgHex);
    groundMat.opacity = viewState3D.darkBg ? 0.55 : 0.35;
    canvasWrap.classList.toggle("is-dark", viewState3D.darkBg);
    canvasWrap.classList.toggle("is-light", !viewState3D.darkBg);

    const k = viewState3D.lightLevel;
    keyLight.intensity = 1.38 * k;
    hemiLight.intensity = 0.42 * k;
    ambientLight.intensity = 0.22 * k;
    rimLight.intensity = 0.56 * k;
    fillLight.intensity = 0.24 * k;

    yarnMat.sheen = viewState3D.sheenLevel;
    yarnMat.needsUpdate = true;
  }

  function clearGroup(grp) {
    while (grp.children.length) {
      const child = grp.children.pop();
      if (child.geometry && child.geometry !== seamThreadGeo && child.geometry !== seamXRayGeo) child.geometry.dispose();
      if (
        child.material &&
        child.material !== yarnMat &&
        child.material !== coreMat &&
        child.material !== smoothMat &&
        child.material !== seamSurfMat &&
        child.material !== seamXRayMat
      ) {
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    }
  }

  function buildQuadsBufferGeometry(quads, centerY, part, fallbackHex, darkenFactor = 1.0, highlight = false) {
    const posArr = [];
    const colArr = [];
    const defRgb = hexToRgb(fallbackHex);
    const c = new THREE.Color();

    for (const [p0, p1, p2, p3, , isInner, customRgb] of quads) {
      const rgb = customRgb || defRgb;
      let fac = darkenFactor * (isInner ? 0.55 : 1.0);
      if (highlight && !isInner) fac = Math.min(1.2, fac * 1.08);
      c.setRGB(
        Math.min(1, (rgb[0] * fac) / 255),
        Math.min(1, (rgb[1] * fac) / 255),
        Math.min(1, (rgb[2] * fac) / 255)
      ).convertSRGBToLinear();

      const verts = [p0, p1, p2, p0, p2, p3];
      for (const vp of verts) {
        posArr.push(vp[0], -(vp[1] - centerY), vp[2]);
        colArr.push(c.r, c.g, c.b);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(posArr, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colArr, 3));
    geo.computeVertexNormals();
    return geo;
  }

  function refreshStitchColorsAndHighlight() {
    if (!stitchInstancedMesh || !modelLayout) return;
    const { stitchRecords } = modelLayout;
    const rLabel = viewState3D.activeRowLabel;
    const rPIdx = viewState3D.activeRowPartIndex;
    const activeSeam = viewState3D.selectedSeamId
      ? modelLayout.seams.find((s) => s.id === viewState3D.selectedSeamId)
      : null;
    const seamHighlightedStitches = new Set();
    if (activeSeam) {
      activeSeam.pairs.forEach((pr) => {
        seamHighlightedStitches.add(pr.srcIdx);
        seamHighlightedStitches.add(pr.dstIdx);
      });
    }

    for (let i = 0; i < stitchRecords.length; i++) {
      const st = stitchRecords[i];
      const isRowMatch =
        Boolean(rLabel) &&
        st.rowLabel === rLabel &&
        (rPIdx === null || rPIdx === undefined || rPIdx < 0 || st.partIndex === rPIdx);
      const isSeamEnd = seamHighlightedStitches.has(i);
      const isSelPart = st.partIndex === activePartIndex;

      if (isSeamEnd && viewState3D.showSeams) {
        tmpColor.set(activeSeam.colorHex).lerp(new THREE.Color(0xffffff), 0.35);
      } else if (isRowMatch) {
        tmpColor.setRGB(st.baseRgb[0] / 255, st.baseRgb[1] / 255, st.baseRgb[2] / 255).convertSRGBToLinear().lerp(new THREE.Color(0xfbbf24), 0.65);
      } else {
        const dim = rLabel && !isRowMatch && isSelPart ? 0.68 : 1.0;
        tmpColor.setRGB(
          Math.min(1, (st.baseRgb[0] / 255) * dim),
          Math.min(1, (st.baseRgb[1] / 255) * dim),
          Math.min(1, (st.baseRgb[2] / 255) * dim)
        ).convertSRGBToLinear();
      }
      stitchInstancedMesh.setColorAt(i, tmpColor);
    }
    if (stitchInstancedMesh.instanceColor) stitchInstancedMesh.instanceColor.needsUpdate = true;

    if (rowPillEl) {
      if (rLabel) {
        const partName = project.parts[rPIdx >= 0 ? rPIdx : activePartIndex]?.name || "";
        rowPillEl.textContent = `🎯 Đang chiếu trên 3D: ${partName ? `${partName} · ` : ""}${rLabel}`;
        rowPillEl.classList.remove("hidden");
      } else {
        rowPillEl.classList.add("hidden");
      }
    }
  }

  function updateExplodedPositionsAndSeams() {
    if (!modelLayout) return;
    const livePlacement = computePartPlacements(project.parts, viewState3D.exploded);
    const { restPlacement, centerY, stitchRecords, instRecords, seams } = modelLayout;

    // 1. Move per-instance shifts cleanly without rebuilding stitch geometry
    for (let idx = 0; idx < instRecords.length; idx++) {
      const rest = restPlacement.instances[idx];
      const live = livePlacement.instances[idx] || rest;
      instRecords[idx].liveShiftW = [live.off[0] - rest.off[0], -(live.off[1] - rest.off[1]), live.off[2] - rest.off[2]];
    }

    if (stitchInstancedMesh && stitchRecords.length) {
      for (let i = 0; i < stitchRecords.length; i++) {
        const st = stitchRecords[i];
        const sh = instRecords[st.instIdx].liveShiftW;
        st.livePos = [st.restPos[0] + sh[0], st.restPos[1] + sh[1], st.restPos[2] + sh[2]];

        tmpBasisX.set(st.tangent[0], st.tangent[1], st.tangent[2]);
        tmpBasisY.set(st.upDir[0], st.upDir[1], st.upDir[2]);
        tmpBasisZ.set(st.normal[0], st.normal[1], st.normal[2]);
        tmpMat4.makeBasis(tmpBasisX, tmpBasisY, tmpBasisZ);
        dummyObj.quaternion.setFromRotationMatrix(tmpMat4);
        dummyObj.position.set(st.livePos[0], st.livePos[1], st.livePos[2]);
        dummyObj.scale.set(st.scale[0], st.scale[1], st.scale[2]);
        dummyObj.updateMatrix();
        stitchInstancedMesh.setMatrixAt(i, dummyObj.matrix);
      }
      stitchInstancedMesh.instanceMatrix.needsUpdate = true;
    }

    // Also shift coreGroup / decorGroup / smoothGroup / wireframeGroup children tagged with instIdx
    const applyShiftToGroupChildren = (grp) => {
      grp.children.forEach((ch) => {
        if (ch.userData.instIdx != null && instRecords[ch.userData.instIdx]) {
          const sh = instRecords[ch.userData.instIdx].liveShiftW;
          ch.position.set(sh[0], sh[1], sh[2]);
        } else if (ch.userData.headShift && restPlacement.eyeAnchor && livePlacement.eyeAnchor) {
          ch.position.set(
            livePlacement.eyeAnchor.x - restPlacement.eyeAnchor.x,
            -(livePlacement.eyeAnchor.y - restPlacement.eyeAnchor.y),
            livePlacement.eyeAnchor.z - restPlacement.eyeAnchor.z
          );
        }
      });
    };
    applyShiftToGroupChildren(coreGroup);
    applyShiftToGroupChildren(smoothGroup);
    applyShiftToGroupChildren(wireframeGroup);
    applyShiftToGroupChildren(decorGroup);

    // 2. Update live volumetric 3D Hidden Seam cylinders & glowing Pin Dots
    if (seamCylsSurface && seamCylsXRay && seamAnchorPoints && seamPairList.length) {
      const ptPos = [];
      const ptCol = [];
      const sc = new THREE.Color();
      const xc = new THREE.Color();

      for (let i = 0; i < seamPairList.length; i++) {
        const { seam, pr } = seamPairList[i];
        const pA = stitchRecords[pr.srcIdx]?.livePos;
        const pB = stitchRecords[pr.dstIdx]?.livePos;
        if (!pA || !pB) continue;

        seamVecA.set(pA[0], pA[1], pA[2]);
        seamVecB.set(pB[0], pB[1], pB[2]);
        seamMid.addVectors(seamVecA, seamVecB).multiplyScalar(0.5);
        seamDir.subVectors(seamVecB, seamVecA);
        const segLen = Math.max(0.02, seamDir.length());
        seamDir.normalize();
        seamQuat.setFromUnitVectors(upVec, seamDir);

        const hasSelection = Boolean(viewState3D.selectedSeamId);
        const isSel = viewState3D.selectedSeamId === seam.id;
        const thickMul = isSel ? 1.55 : hasSelection ? 0.55 : 1.0;

        dummyObj.position.copy(seamMid);
        dummyObj.quaternion.copy(seamQuat);
        dummyObj.scale.set(thickMul, segLen, thickMul);
        dummyObj.updateMatrix();
        seamCylsSurface.setMatrixAt(i, dummyObj.matrix);
        seamCylsXRay.setMatrixAt(i, dummyObj.matrix);

        sc.set(seam.colorHex);
        if (isSel) sc.lerp(new THREE.Color(0xffffff), 0.3);
        else if (hasSelection) sc.multiplyScalar(0.28);

        xc.set(seam.colorHex);
        if (isSel) xc.lerp(new THREE.Color(0xffffff), 0.35);
        else if (hasSelection) xc.multiplyScalar(0.24);

        seamCylsSurface.setColorAt(i, sc);
        seamCylsXRay.setColorAt(i, xc);

        ptPos.push(pA[0], pA[1], pA[2], pB[0], pB[1], pB[2]);
        ptCol.push(sc.r, sc.g, sc.b, sc.r, sc.g, sc.b);
      }

      seamCylsSurface.instanceMatrix.needsUpdate = true;
      seamCylsXRay.instanceMatrix.needsUpdate = true;
      if (seamCylsSurface.instanceColor) seamCylsSurface.instanceColor.needsUpdate = true;
      if (seamCylsXRay.instanceColor) seamCylsXRay.instanceColor.needsUpdate = true;
      seamAnchorPoints.geometry.setAttribute("position", new THREE.Float32BufferAttribute(ptPos, 3));
      seamAnchorPoints.geometry.setAttribute("color", new THREE.Float32BufferAttribute(ptCol, 3));
    }

    // Update coordinate axes gizmo position around selected part
    axesGroup.visible = Boolean(viewState3D.showAxes);
    if (viewState3D.showAxes) {
      const selInst = instRecords.find((r) => r.partIndex === activePartIndex) || instRecords[0];
      if (selInst) {
        axesGroup.position.set(
          selInst.restCenterW[0] + selInst.liveShiftW[0],
          selInst.restCenterW[1] + selInst.liveShiftW[1],
          selInst.restCenterW[2] + selInst.liveShiftW[2]
        );
      }
    }
  }

  function renderSeamsInspectorList() {
    if (!seamsListEl || !modelLayout) return;
    const { seams } = modelLayout;
    if (seamsCountEl) seamsCountEl.textContent = String(seams.length);
    if (!seams.length) {
      seamsListEl.innerHTML = `<div class="v3d-seam-empty">Mẫu 1 khối liền không cần ghép nối giữa các mảnh.</div>`;
      return;
    }

    seamsListEl.innerHTML = seams
      .map((sm) => {
        const isSel = viewState3D.selectedSeamId === sm.id;
        return `
          <div class="v3d-seam-item ${isSel ? "active" : ""}" data-seam-id="${sm.id}">
            <span class="v3d-seam-dot" style="background:${sm.colorHex}"></span>
            <div class="v3d-seam-meta">
              <strong>${sm.title}</strong>
              <small>${sm.modeTag} · ${sm.srcRowLabel} ↔ ${sm.dstRowLabel} (${sm.pairs.length} mũi)</small>
            </div>
            ${options.onOpenTutorial ? `<button type="button" class="btn btn-sm btn-ghost v3d-seam-tut" data-tut="${sm.tutorialId}" title="Xem hướng dẫn thao tác">🎬</button>` : ""}
          </div>
        `;
      })
      .join("");

    seamsListEl.querySelectorAll(".v3d-seam-item").forEach((item) => {
      item.addEventListener("click", (e) => {
        const tutBtn = e.target.closest(".v3d-seam-tut");
        if (tutBtn && options.onOpenTutorial) {
          e.stopPropagation();
          options.onOpenTutorial(tutBtn.dataset.tut);
          return;
        }
        const sid = item.dataset.seamId;
        viewState3D.selectedSeamId = viewState3D.selectedSeamId === sid ? null : sid;
        if (viewState3D.selectedSeamId && !viewState3D.showSeams) {
          viewState3D.showSeams = true;
          seamsBtn.classList.add("btn-primary");
          seamsBtn.classList.remove("btn-secondary");
        }
        renderSeamsInspectorList();
        refreshStitchColorsAndHighlight();
        updateExplodedPositionsAndSeams();
      });
    });
  }

  function buildFull3DScene() {
    clearGroup(yarnGroup);
    clearGroup(coreGroup);
    clearGroup(wireframeGroup);
    clearGroup(smoothGroup);
    clearGroup(decorGroup);
    clearGroup(seamGroup);
    clearGroup(axesGroup);
    if (stitchGeo) {
      stitchGeo.dispose();
      stitchGeo = null;
    }
    stitchInstancedMesh = null;
    seamCylsSurface = null;
    seamCylsXRay = null;
    seamPairList = [];

    modelLayout = computeRestAndLiveStitchLayout(project, viewState3D.exploded, {
      spiral: viewState3D.spiral,
      lean: viewState3D.lean,
    });
    const { centerY, maxExtent, restPlacement, stitchRecords, instRecords, wireframeRingSegments, wireframeVerticalSegments, seams } =
      modelLayout;

    // Exact 3D bounding box so full assembly always fits cleanly with zero edge clipping
    let bMinX = Infinity, bMaxX = -Infinity, bMinY = Infinity, bMaxY = -Infinity, bMinZ = Infinity, bMaxZ = -Infinity;
    for (const r of stitchRecords) {
      bMinX = Math.min(bMinX, r.restPos[0]); bMaxX = Math.max(bMaxX, r.restPos[0]);
      bMinY = Math.min(bMinY, r.restPos[1]); bMaxY = Math.max(bMaxY, r.restPos[1]);
      bMinZ = Math.min(bMinZ, r.restPos[2]); bMaxZ = Math.max(bMaxZ, r.restPos[2]);
    }
    if (Number.isFinite(bMinX)) {
      modelBounds = {
        halfW: Math.max(1.2, (bMaxX - bMinX) * 0.5),
        halfH: Math.max(1.2, (bMaxY - bMinY) * 0.5),
        halfD: Math.max(1.0, (bMaxZ - bMinZ) * 0.5),
      };
    }
    baseCamDist = computeFittedCamDist();

    // Contact shadow right under the bottom-most resting vertex
    groundShadow.position.y = Number.isFinite(bMinY) ? bMinY - 0.18 : -2.2;
    const shSize = Math.max(3.6, maxExtent * 1.9);
    groundShadow.scale.set(shSize / 9, shSize / 9, 1);

    // 1. Recessed Dark Inner Yarn Core + Smooth Mode Quads
    instRecords.forEach((ir, instIdx) => {
      const shiftedOff = [ir.restInst.off[0], ir.restInst.off[1], ir.restInst.off[2]];
      const isSelected = ir.partIndex === activePartIndex;

      // Warm color-matched inner backing mesh so crevices between plump yarn loops look deep without black holes
      if (ir.role !== "handle") {
        const coreInset = ["wing", "fin"].includes(ir.role) ? 0.04 : 0.085;
        const coreQuads = buildPartMesh(
          ir.part,
          ir.role,
          shiftedOff,
          ir.restInst.rx,
          ir.restInst.ry,
          ir.restInst.rz,
          { ...(ir.restInst.extra || {}), inset: coreInset }
        );
        const baseHex = hexToRgb(ir.part.color_hex);
        const lum = (baseHex[0] + baseHex[1] + baseHex[2]) / 3;
        const coreFactor = ["wing", "fin"].includes(ir.role) || ir.part.shape === "flat_disc" ? (lum > 215 ? 0.80 : 0.68) : 0.48;
        const coreGeo = buildQuadsBufferGeometry(coreQuads, centerY, ir.part, ir.part.color_hex, coreFactor, false);
        const coreMesh = new THREE.Mesh(coreGeo, coreMat);
        coreMesh.userData.instIdx = instIdx;
        coreGroup.add(coreMesh);
      }

      const smoothQuads = buildPartMesh(ir.part, ir.role, shiftedOff, ir.restInst.rx, ir.restInst.ry, ir.restInst.rz, ir.restInst.extra || {});
      const smGeo = buildQuadsBufferGeometry(smoothQuads, centerY, ir.part, ir.part.color_hex, 1.0, isSelected);
      const smMesh = new THREE.Mesh(smGeo, smoothMat);
      smMesh.userData.instIdx = instIdx;
      smoothGroup.add(smMesh);
    });

    // 2. 3D Interlocking Yarn Stitches (Single batched InstancedMesh!)
    if (stitchRecords.length > 0) {
      const isLow = stitchRecords.length > 3200;
      stitchGeo = createYarnStitchGeometry(THREE, project.craft, isLow);
      stitchInstancedMesh = new THREE.InstancedMesh(stitchGeo, yarnMat, stitchRecords.length);
      stitchInstancedMesh.frustumCulled = false;
      stitchInstancedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      yarnGroup.add(stitchInstancedMesh);
    }

    // 3. Wireframe Stitch Graph Mode (Red rings, Blue row links)
    if (wireframeRingSegments.length) {
      const rGeo = new THREE.BufferGeometry();
      rGeo.setAttribute("position", new THREE.Float32BufferAttribute(wireframeRingSegments, 3));
      wireframeGroup.add(new THREE.LineSegments(rGeo, new THREE.LineBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.9 })));
    }
    if (wireframeVerticalSegments.length) {
      const vGeo = new THREE.BufferGeometry();
      vGeo.setAttribute("position", new THREE.Float32BufferAttribute(wireframeVerticalSegments, 3));
      wireframeGroup.add(new THREE.LineSegments(vGeo, new THREE.LineBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.85 })));
    }

    // 4. 3D Safety Eyes, Rosy Blush & Stitched Nose Details
    if (restPlacement.eyeAnchor) {
      const ea = restPlacement.eyeAnchor;
      const headInst = instRecords.find((r) => r.partIndex === ea.headPartIndex);
      const eyeGroup = new THREE.Group();
      eyeGroup.userData.headShift = !headInst;
      if (headInst) eyeGroup.userData.instIdx = headInst.instIdx;

      const eyeMat = new THREE.MeshPhysicalMaterial({ color: 0x121318, roughness: 0.14, clearcoat: 0.9, clearcoatRoughness: 0.1 });
      const shineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const blushMat = new THREE.MeshBasicMaterial({ color: 0xf07890, transparent: true, opacity: 0.72 });

      [-1, 1].forEach((side) => {
        const ey = -(ea.y - centerY);
        const eyeMesh = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 12), eyeMat);
        eyeMesh.position.set(side * ea.x, ey, ea.z);
        eyeGroup.add(eyeMesh);

        const shine = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), shineMat);
        shine.position.set(side * ea.x - 0.045, ey + 0.055, ea.z + 0.125);
        eyeGroup.add(shine);

        if (ea.blush) {
          const blush = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), blushMat);
          blush.scale.set(1.35, 0.72, 0.45);
          blush.position.set(side * ea.x * 1.18, ey - 0.24, ea.z * 0.96);
          eyeGroup.add(blush);
        }
      });
      decorGroup.add(eyeGroup);
    }

    if (restPlacement.noseAnchor) {
      const na = restPlacement.noseAnchor;
      const nose = new THREE.Mesh(
        new THREE.SphereGeometry(0.18, 12, 10),
        new THREE.MeshStandardMaterial({ color: 0x4a3326, roughness: 0.75 })
      );
      nose.scale.set(1.25, 0.9, 0.6);
      nose.position.set(na.x, -(na.y - centerY), na.z);
      decorGroup.add(nose);
    }

    // 5. Dual-Layer Volumetric 3D Hidden Seams (Surface Cylinders + X-Ray See-Through Glow + Pin Points)
    seamPairList = [];
    for (const sm of seams) {
      for (const pr of sm.pairs) {
        seamPairList.push({ seam: sm, pr });
      }
    }
    if (seamPairList.length > 0) {
      seamCylsSurface = new THREE.InstancedMesh(seamThreadGeo, seamSurfMat, seamPairList.length);
      seamCylsSurface.frustumCulled = false;
      seamCylsSurface.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

      seamCylsXRay = new THREE.InstancedMesh(seamXRayGeo, seamXRayMat, seamPairList.length);
      seamCylsXRay.frustumCulled = false;
      seamCylsXRay.renderOrder = 20;
      seamCylsXRay.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

      seamAnchorPoints = new THREE.Points(
        new THREE.BufferGeometry(),
        new THREE.PointsMaterial({
          size: 0.26,
          map: textures.dotTex,
          vertexColors: true,
          transparent: true,
          opacity: 0.96,
          depthTest: false,
          depthWrite: false,
          alphaTest: 0.05,
        })
      );
      seamAnchorPoints.renderOrder = 22;
      seamAnchorPoints.frustumCulled = false;
      seamGroup.add(seamCylsSurface, seamCylsXRay, seamAnchorPoints);
    }

    // 6. RGB X/Y/Z Coordinate Axes Gizmo around Active Part
    const axisLen = 2.4;
    const addAxisLine = (vec, color) => {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-vec[0] * axisLen, -vec[1] * axisLen, -vec[2] * axisLen),
        new THREE.Vector3(vec[0] * axisLen, vec[1] * axisLen, vec[2] * axisLen),
      ]);
      axesGroup.add(new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.72, depthTest: false })));
    };
    addAxisLine([1, 0, 0], 0xef4444); // X Red
    addAxisLine([0, 1, 0], 0x22c55e); // Y Green
    addAxisLine([0, 0, 1], 0x3b82f6); // Z Blue

    applyRenderModeVisibility();
    applyThemeAndLights();
    refreshStitchColorsAndHighlight();
    updateExplodedPositionsAndSeams();
    renderSeamsInspectorList();
  }

  function applyRenderModeVisibility() {
    const mode = viewState3D.renderMode;
    yarnGroup.visible = mode === "yarn";
    coreGroup.visible = mode === "yarn";
    wireframeGroup.visible = mode === "wireframe";
    smoothGroup.visible = mode === "smooth";
    decorGroup.visible = mode !== "wireframe";
    seamGroup.visible = Boolean(viewState3D.showSeams) && Boolean(modelLayout?.seams?.length);
    if (viewState3D.selectedSeamId && !viewState3D.showSeams) viewState3D.selectedSeamId = null;
  }

  buildFull3DScene();
  viewState3D.rebuildHook = buildFull3DScene;
  viewState3D.rowHighlightHook = refreshStitchColorsAndHighlight;

  // ========================================================================
  // 8. INTERACTIVE ORBIT CAMERA, RAYCASTER STITCH PAINT & TOOLBAR BINDINGS
  // ========================================================================
  const raycaster = new THREE.Raycaster();
  const pointerNDC = new THREE.Vector2();
  let dragMode = null; // "orbit" | "pan" | "paint"
  let lastX = 0;
  let lastY = 0;

  function updateCamera() {
    const dist = baseCamDist * viewState3D.distMul;
    const cp = Math.cos(viewState3D.pitch);
    const sp = Math.sin(viewState3D.pitch);
    const sy = Math.sin(viewState3D.yaw);
    const cy = Math.cos(viewState3D.yaw);
    camera.position.set(
      viewState3D.panX + dist * cp * sy,
      viewState3D.panY + dist * sp,
      dist * cp * cy
    );
    camera.lookAt(viewState3D.panX, viewState3D.panY, 0);
  }

  let prevStageW = 0;
  let prevStageH = 0;
  function resizeViewport() {
    const w = Math.max(280, Math.round(stageEl.clientWidth || 440));
    const h = Math.max(380, Math.round(stageEl.clientHeight || 430));
    if (w === prevStageW && h === prevStageH) return;
    prevStageW = w;
    prevStageH = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    baseCamDist = computeFittedCamDist();
    updateCamera();
    renderer.render(scene, camera);
  }
  resizeViewport();

  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(resizeViewport);
    resizeObserver.observe(stageEl);
  }

  function paintAtClientXY(clientX, clientY) {
    if (!stitchInstancedMesh || !modelLayout || !yarnGroup.visible) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNDC, camera);
    const hits = raycaster.intersectObject(stitchInstancedMesh, false);
    if (!hits.length) return;
    const instId = hits[0].instanceId;
    if (instId == null || !modelLayout.stitchRecords[instId]) return;
    const rec = modelLayout.stitchRecords[instId];
    const part = project.parts[rec.partIndex];
    if (!part) return;
    if (!part.painted_stitches) part.painted_stitches = {};
    part.painted_stitches[rec.paintKey] = viewState3D.paintColor;
    rec.baseRgb = hexToRgb(viewState3D.paintColor);
    refreshStitchColorsAndHighlight();
    if (options.onMutate3D) options.onMutate3D(rec.partIndex, "paint");
  }

  const onPointerDown = (e) => {
    if (e.button === 2 || e.shiftKey) {
      e.preventDefault();
      dragMode = "pan";
    } else if (viewState3D.paintMode && e.button === 0 && !e.altKey) {
      e.preventDefault();
      dragMode = "paint";
      if (viewState3D.renderMode !== "yarn") {
        viewState3D.renderMode = "yarn";
        syncModeButtons();
        applyRenderModeVisibility();
      }
      paintAtClientXY(e.clientX, e.clientY);
    } else {
      dragMode = "orbit";
      viewState3D.autoRotate = false;
      autoBtn.textContent = "▶ Tự xoay";
    }
    lastX = e.clientX;
    lastY = e.clientY;
  };

  const onPointerMove = (e) => {
    if (!dragMode) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;

    if (dragMode === "paint") {
      paintAtClientXY(e.clientX, e.clientY);
    } else if (dragMode === "orbit") {
      viewState3D.yaw -= dx * 0.011;
      viewState3D.pitch = Math.max(-1.35, Math.min(1.35, viewState3D.pitch + dy * 0.011));
    } else if (dragMode === "pan") {
      const factor = baseCamDist * viewState3D.distMul * 0.002;
      viewState3D.panX -= dx * factor;
      viewState3D.panY += dy * factor;
    }
  };

  const onPointerUp = () => {
    dragMode = null;
  };

  const onWheel = (e) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.09 : 0.92;
    viewState3D.distMul = Math.max(0.35, Math.min(2.4, viewState3D.distMul * factor));
  };

  const onContextMenu = (e) => e.preventDefault();

  canvas.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("contextmenu", onContextMenu);

  function syncModeButtons() {
    containerEl.querySelectorAll("[data-v3d-mode]").forEach((b) => {
      b.classList.toggle("active", b.dataset.v3dMode === viewState3D.renderMode);
    });
  }

  containerEl.querySelectorAll("[data-v3d-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      viewState3D.renderMode = btn.dataset.v3dMode;
      syncModeButtons();
      applyRenderModeVisibility();
    });
  });

  seamsBtn.addEventListener("click", () => {
    viewState3D.showSeams = !viewState3D.showSeams;
    seamsBtn.classList.toggle("btn-primary", viewState3D.showSeams);
    seamsBtn.classList.toggle("btn-secondary", !viewState3D.showSeams);
    applyRenderModeVisibility();
  });

  explodeBtn.addEventListener("click", () => {
    viewState3D.targetExploded = viewState3D.targetExploded > 0.5 ? 0 : 1;
    explodeBtn.classList.toggle("btn-primary", viewState3D.targetExploded > 0.5);
    explodeBtn.classList.toggle("btn-secondary", viewState3D.targetExploded <= 0.5);
    explodeBtn.textContent = viewState3D.targetExploded > 0.5 ? "🔗 Ghép lại" : "🧩 Tách khối";
  });

  autoBtn.addEventListener("click", () => {
    viewState3D.autoRotate = !viewState3D.autoRotate;
    autoBtn.textContent = viewState3D.autoRotate ? "⏸ Dừng xoay" : "▶ Tự xoay";
  });

  resetBtn.addEventListener("click", () => {
    viewState3D.yaw = 0.36;
    viewState3D.pitch = 0.14;
    viewState3D.distMul = 1.0;
    viewState3D.panX = 0;
    viewState3D.panY = 0;
  });

  bgBtn.addEventListener("click", () => {
    viewState3D.darkBg = !viewState3D.darkBg;
    bgBtn.textContent = viewState3D.darkBg ? "🌑 Dark Bg" : "☀️ Light Bg";
    bgBtn.classList.toggle("active", viewState3D.darkBg);
    applyThemeAndLights();
  });

  spiralBtn.addEventListener("click", () => {
    viewState3D.spiral = !viewState3D.spiral;
    spiralBtn.textContent = viewState3D.spiral ? "🌀 Spiral" : "⭕ Joined";
    spiralBtn.classList.toggle("active", viewState3D.spiral);
    buildFull3DScene();
  });

  leanBtn.addEventListener("click", () => {
    viewState3D.lean = !viewState3D.lean;
    leanBtn.textContent = `↗ Lean: ${viewState3D.lean ? "ON" : "OFF"}`;
    leanBtn.classList.toggle("active", viewState3D.lean);
    buildFull3DScene();
  });

  paintBtn.addEventListener("click", () => {
    viewState3D.paintMode = !viewState3D.paintMode;
    paintBtn.classList.toggle("active-paint", viewState3D.paintMode);
    paintBar.classList.toggle("hidden", !viewState3D.paintMode);
    canvasWrap.classList.toggle("is-paint", viewState3D.paintMode);
    containerEl.querySelector(".viewer3d-hint").textContent = viewState3D.paintMode
      ? "🖌️ Bấm/kéo trên mũi để tô màu · Chuột phải: xoay · Cuộn: zoom"
      : "↔ Kéo trái: Xoay 360° · Cuộn: Phóng to · Kéo phải: Di chuyển";
  });

  paintPicker.addEventListener("input", (e) => {
    viewState3D.paintColor = e.target.value;
    containerEl.querySelectorAll(".v3d-pswatch").forEach((s) => s.classList.toggle("active", s.dataset.phex.toLowerCase() === viewState3D.paintColor.toLowerCase()));
  });

  containerEl.querySelectorAll(".v3d-pswatch").forEach((sw) => {
    sw.addEventListener("click", () => {
      viewState3D.paintColor = sw.dataset.phex;
      paintPicker.value = viewState3D.paintColor;
      containerEl.querySelectorAll(".v3d-pswatch").forEach((s) => s.classList.toggle("active", s === sw));
    });
  });

  containerEl.querySelector(".v3d-paint-clear")?.addEventListener("click", () => {
    project.parts.forEach((p) => {
      delete p.painted_stitches;
    });
    buildFull3DScene();
    if (options.onMutate3D) options.onMutate3D(activePartIndex, "paint");
  });

  lightSlider.addEventListener("input", (e) => {
    viewState3D.lightLevel = parseFloat(e.target.value) || 1.0;
    applyThemeAndLights();
  });

  sheenSlider.addEventListener("input", (e) => {
    viewState3D.sheenLevel = parseFloat(e.target.value) || 0;
    applyThemeAndLights();
  });

  // Wire Part 3D Transform Panel
  const toggleTransBtn = containerEl.querySelector(".v3d-toggle-transform");
  const transPanel = containerEl.querySelector(".v3d-transform-panel");
  toggleTransBtn?.addEventListener("click", () => {
    viewState3D.transformOpen = !viewState3D.transformOpen;
    transPanel?.classList.toggle("hidden", !viewState3D.transformOpen);
    toggleTransBtn.classList.toggle("btn-primary", viewState3D.transformOpen);
    toggleTransBtn.classList.toggle("btn-ghost", !viewState3D.transformOpen);
  });

  containerEl.querySelector(".v3d-axes-check")?.addEventListener("change", (e) => {
    viewState3D.showAxes = e.target.checked;
    axesGroup.visible = viewState3D.showAxes;
    updateExplodedPositionsAndSeams();
  });

  containerEl.querySelector(".v3d-t-scale")?.addEventListener("input", (e) => {
    const val = parseFloat(e.target.value) || 1;
    activePart.user_scale_3d = val;
    const lbl = containerEl.querySelector(".v3d-scale-val");
    if (lbl) lbl.textContent = `${val.toFixed(2)}×`;
    buildFull3DScene();
    if (options.onMutate3D) options.onMutate3D(activePartIndex, "transform");
  });

  containerEl.querySelectorAll(".v3d-t-sliders input[type='range']").forEach((sl) => {
    sl.addEventListener("input", (e) => {
      const axis = Number(sl.dataset.axis);
      const kind = sl.dataset.kind;
      const val = parseFloat(e.target.value) || 0;
      if (kind === "pos") {
        if (!Array.isArray(activePart.v3d_delta_cm)) activePart.v3d_delta_cm = [0, 0, 0];
        activePart.v3d_delta_cm[axis] = val;
        sl.parentElement.querySelector(".v3d-val").textContent = val.toFixed(1);
      } else {
        if (!Array.isArray(activePart.v3d_rot_delta)) activePart.v3d_rot_delta = [0, 0, 0];
        activePart.v3d_rot_delta[axis] = val;
        sl.parentElement.querySelector(".v3d-val").textContent = `${Math.round(val)}°`;
      }
      buildFull3DScene();
      if (options.onMutate3D) options.onMutate3D(activePartIndex, "transform");
    });
  });

  containerEl.querySelector(".v3d-t-reset")?.addEventListener("click", () => {
    delete activePart.v3d_delta_cm;
    delete activePart.v3d_rot_delta;
    delete activePart.user_scale_3d;
    mountViewer3D(containerEl, project, activePartIndex, onSelectPart, options);
    if (options.onMutate3D) options.onMutate3D(activePartIndex, "transform");
  });

  // Animation loop
  function animate() {
    if (viewState3D.autoRotate) viewState3D.yaw += 0.008;
    const expDiff = viewState3D.targetExploded - viewState3D.exploded;
    if (Math.abs(expDiff) > 0.002) {
      viewState3D.exploded += expDiff * 0.16;
      updateExplodedPositionsAndSeams();
    } else if (Math.abs(expDiff) > 0) {
      viewState3D.exploded = viewState3D.targetExploded;
      updateExplodedPositionsAndSeams();
    }
    updateCamera();
    renderer.render(scene, camera);
    rafId = requestAnimationFrame(animate);
  }
  rafId = requestAnimationFrame(animate);

  active3DCleanup = () => {
    cancelAnimationFrame(rafId);
    if (resizeObserver) resizeObserver.disconnect();
    canvas.removeEventListener("pointerdown", onPointerDown);
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("wheel", onWheel);
    canvas.removeEventListener("contextmenu", onContextMenu);
    clearGroup(yarnGroup);
    clearGroup(coreGroup);
    clearGroup(wireframeGroup);
    clearGroup(smoothGroup);
    clearGroup(decorGroup);
    clearGroup(seamGroup);
    clearGroup(axesGroup);
    if (stitchGeo) stitchGeo.dispose();
    seamThreadGeo.dispose();
    seamXRayGeo.dispose();
    seamSurfMat.dispose();
    seamXRayMat.dispose();
    groundShadow.geometry.dispose();
    groundMat.dispose();
    yarnMat.dispose();
    coreMat.dispose();
    smoothMat.dispose();
    renderer.dispose();
  };
}

// ============================================================================
// 9. GRACEFUL CANVAS 2D FALLBACK (WHEN WEBGL UNAVAILABLE)
// ============================================================================

function mountCanvasFallbackViewer({ containerEl, canvas, seamsListEl, seamsCountEl, seamsBtn, explodeBtn, autoBtn, resetBtn, project, activePartIndex }) {
  if (seamsCountEl) seamsCountEl.textContent = "0";
  if (seamsListEl) seamsListEl.innerHTML = `<div class="v3d-seam-empty">Đang dùng chế độ dự phòng 2D Canvas.</div>`;

  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  let rafId = 0;

  explodeBtn.addEventListener("click", () => {
    viewState3D.targetExploded = viewState3D.targetExploded > 0.5 ? 0 : 1;
    explodeBtn.classList.toggle("btn-primary", viewState3D.targetExploded > 0.5);
    explodeBtn.textContent = viewState3D.targetExploded > 0.5 ? "🔗 Ghép lại" : "🧩 Tách khối";
  });
  autoBtn.addEventListener("click", () => {
    viewState3D.autoRotate = !viewState3D.autoRotate;
    autoBtn.textContent = viewState3D.autoRotate ? "⏸ Dừng xoay" : "▶ Tự xoay";
  });
  resetBtn.addEventListener("click", () => {
    viewState3D.yaw = 0.42;
    viewState3D.pitch = -0.14;
  });
  seamsBtn.addEventListener("click", () => {
    viewState3D.showSeams = !viewState3D.showSeams;
    seamsBtn.classList.toggle("btn-primary", viewState3D.showSeams);
  });

  const onDown = (e) => {
    dragging = true;
    viewState3D.autoRotate = false;
    lastX = e.clientX;
    lastY = e.clientY;
  };
  const onMove = (e) => {
    if (!dragging) return;
    viewState3D.yaw += (e.clientX - lastX) * 0.012;
    viewState3D.pitch = Math.max(-1.15, Math.min(1.15, viewState3D.pitch + (e.clientY - lastY) * 0.012));
    lastX = e.clientX;
    lastY = e.clientY;
  };
  const onUp = () => { dragging = false; };
  canvas.addEventListener("mousedown", onDown);
  window.addEventListener("mousemove", onMove);
  window.addEventListener("mouseup", onUp);

  function rotatePoint(p, cy, sy, cp, sp) {
    const x1 = p[0] * cy - p[2] * sy;
    const z1 = p[0] * sy + p[2] * cy;
    const y2 = p[1] * cp - z1 * sp;
    const z2 = p[1] * sp + z1 * cp;
    return [x1, y2, z2];
  }

  function render() {
    const dpr = window.devicePixelRatio || 1;
    const cssW = Math.max(260, canvas.parentElement.clientWidth || 380);
    const cssH = Math.max(320, canvas.parentElement.clientHeight || 340);
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = viewState3D.darkBg ? "#13151d" : "#F5EFE4";
    ctx.fillRect(0, 0, cssW, cssH);

    if (viewState3D.autoRotate) viewState3D.yaw += 0.007;
    viewState3D.exploded += (viewState3D.targetExploded - viewState3D.exploded) * 0.14;
    const cy = Math.cos(viewState3D.yaw), sy = Math.sin(viewState3D.yaw);
    const cp = Math.cos(viewState3D.pitch), sp = Math.sin(viewState3D.pitch);

    const { instances } = computePartPlacements(project.parts, viewState3D.exploded);
    let minY = Infinity, maxY = -Infinity, maxExtent = 2.0;
    for (const inst of instances) {
      const dim = partDims3D(inst.part, inst.role);
      minY = Math.min(minY, inst.off[1] - dim.ry);
      maxY = Math.max(maxY, inst.off[1] + dim.ry);
      maxExtent = Math.max(maxExtent, Math.abs(inst.off[0]) + dim.rx, Math.abs(inst.off[1]) + dim.ry, Math.abs(inst.off[2]) + dim.rz);
    }
    const centerY = Number.isFinite(minY) ? (minY + maxY) * 0.5 : 0;
    const fov = Math.min(cssW, cssH) * 1.25;
    const camDist = Math.max(7.6, maxExtent * 2.75);
    const faces = [];

    for (const inst of instances) {
      const rgb = hexToRgb(inst.part.color_hex);
      const shiftedOff = [inst.off[0], inst.off[1] - centerY, inst.off[2]];
      const quads = buildPartMesh(inst.part, inst.role, shiftedOff, inst.rx, inst.ry, inst.rz, inst.extra || {});
      for (const [p0, p1, p2, p3, , isInner, customRgb] of quads) {
        const r0 = rotatePoint(p0, cy, sy, cp, sp);
        const r1 = rotatePoint(p1, cy, sy, cp, sp);
        const r2 = rotatePoint(p2, cy, sy, cp, sp);
        const r3 = rotatePoint(p3, cy, sy, cp, sp);
        const ux = r1[0] - r0[0], uy = r1[1] - r0[1], uz = r1[2] - r0[2];
        const vx = r3[0] - r0[0], vy = r3[1] - r0[1], vz = r3[2] - r0[2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        if (nz < -0.18 * nLen) continue;
        const shade = Math.min(1.12, 0.58 + Math.max(0, (-0.38 * nx - 0.68 * ny + 0.65 * nz) / nLen) * 0.5);
        const proj = [r0, r1, r2, r3].map((rp) => {
          const s = fov / Math.max(1.5, camDist - rp[2]);
          return [cssW / 2 + rp[0] * s, cssH / 2 + rp[1] * s];
        });
        faces.push({ proj, z: (r0[2] + r1[2] + r2[2] + r3[2]) * 0.25, color: shadeColor(customRgb || rgb, isInner ? shade * 0.6 : shade, inst.partIndex === activePartIndex && !isInner) });
      }
    }
    faces.sort((a, b) => a.z - b.z);
    for (const f of faces) {
      ctx.beginPath();
      ctx.moveTo(f.proj[0][0], f.proj[0][1]);
      ctx.lineTo(f.proj[1][0], f.proj[1][1]);
      ctx.lineTo(f.proj[2][0], f.proj[2][1]);
      ctx.lineTo(f.proj[3][0], f.proj[3][1]);
      ctx.closePath();
      ctx.fillStyle = f.color;
      ctx.fill();
    }
    rafId = requestAnimationFrame(render);
  }
  rafId = requestAnimationFrame(render);
  active3DCleanup = () => {
    cancelAnimationFrame(rafId);
    canvas.removeEventListener("mousedown", onDown);
    window.removeEventListener("mousemove", onMove);
    window.removeEventListener("mouseup", onUp);
  };
}
