/**
 * Client-side Pattern Engine, Canvas 2D Object Analyzer & Gemini Vision adapter
 * Used when running LenCraft Studio as a single standalone HTML file (file:// or static host).
 */

function gcd(a, b) {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function formatCrochetToken(token, notation) {
  const mapping = {
    us: { MR: "MR", ch: "ch", sc: "sc", hdc: "hdc", dc: "dc", inc: "inc", dec: "dec", "sl st": "sl st", BLO: "BLO", FLO: "FLO" },
    uk: { MR: "MR", ch: "ch", sc: "dc", hdc: "htr", dc: "tr", inc: "inc", dec: "dec", "sl st": "sl st", BLO: "BLO", FLO: "FLO" },
    vi: { MR: "VTMT", ch: "bính", sc: "X", hdc: "T", dc: "F", inc: "V", dec: "A", "sl st": "sl", BLO: "BLO", FLO: "FLO" },
  };
  return (mapping[notation] || mapping.us)[token] || token;
}

function distributeChangesCrochet(currSts, targetSts, notation, blo = false, stagger = false) {
  const scLbl = formatCrochetToken("sc", notation);
  const incLbl = formatCrochetToken("inc", notation);
  const decLbl = formatCrochetToken("dec", notation);
  const bloTag = blo ? `[${formatCrochetToken("BLO", notation)}] ` : "";

  const delta = targetSts - currSts;
  if (delta === 0) {
    return {
      instr: `${bloTag}${currSts} ${scLbl}`,
      newSts: currSts,
      used: blo ? ["BLO", "sc"] : ["sc"],
      vg: [{ seq: [{ op: "sc", count: currSts }], repeat: 1, blo }],
    };
  }

  if (delta > 0) {
    const actualInc = Math.min(delta, currSts);
    const plainSc = currSts - actualInc;
    const newTotal = currSts + actualInc;
    const used = ["sc", "inc"].concat(blo ? ["BLO"] : []);

    if (plainSc === 0) {
      return {
        instr: `${bloTag}${actualInc} ${incLbl}`,
        newSts: newTotal,
        used,
        vg: [{ seq: [{ op: "inc", count: 1 }], repeat: actualInc, blo }],
      };
    }

    const g = gcd(actualInc, plainSc);
    if (g > 1 && actualInc / g === 1) {
      const nBetween = plainSc / g;
      if (stagger && !blo && nBetween >= 2 && nBetween % 2 === 0 && g >= 2) {
        const half = nBetween / 2;
        return {
          instr: `${half} ${scLbl}, ${incLbl}, (${nBetween} ${scLbl}, ${incLbl}) × ${g - 1}, ${half} ${scLbl}`,
          newSts: newTotal,
          used,
          vg: [
            { seq: [{ op: "sc", count: half }, { op: "inc", count: 1 }], repeat: 1, blo: false },
            { seq: [{ op: "sc", count: nBetween }, { op: "inc", count: 1 }], repeat: g - 1, blo: false },
            { seq: [{ op: "sc", count: half }], repeat: 1, blo: false },
          ],
        };
      }
      return {
        instr: `${bloTag}(${nBetween} ${scLbl}, ${incLbl}) × ${g}`,
        newSts: newTotal,
        used,
        vg: [{ seq: [{ op: "sc", count: nBetween }, { op: "inc", count: 1 }], repeat: g, blo }],
      };
    }

    const base = Math.floor(plainSc / actualInc);
    const rem = plainSc % actualInc;
    const parts = [];
    const vg = [];
    if (rem > 0) {
      parts.push(`(${base + 1} ${scLbl}, ${incLbl}) × ${rem}`);
      vg.push({ seq: [{ op: "sc", count: base + 1 }, { op: "inc", count: 1 }], repeat: rem, blo });
    }
    if (actualInc - rem > 0) {
      if (base === 0) {
        parts.push(`${actualInc - rem} ${incLbl}`);
        vg.push({ seq: [{ op: "inc", count: 1 }], repeat: actualInc - rem, blo });
      } else {
        parts.push(`(${base} ${scLbl}, ${incLbl}) × ${actualInc - rem}`);
        vg.push({ seq: [{ op: "sc", count: base }, { op: "inc", count: 1 }], repeat: actualInc - rem, blo });
      }
    }
    return { instr: bloTag + parts.join(", "), newSts: newTotal, used, vg };
  }

  const maxDec = Math.floor(currSts / 2);
  const actualDec = Math.min(Math.abs(delta), maxDec);
  if (actualDec === 0) {
    return {
      instr: `${bloTag}${currSts} ${scLbl}`,
      newSts: currSts,
      used: ["sc"],
      vg: [{ seq: [{ op: "sc", count: currSts }], repeat: 1, blo }],
    };
  }

  const plainSc = currSts - 2 * actualDec;
  const newTotal = currSts - actualDec;
  const used = ["sc", "dec"].concat(blo ? ["BLO"] : []);

  if (plainSc === 0) {
    return {
      instr: `${bloTag}${actualDec} ${decLbl}`,
      newSts: newTotal,
      used,
      vg: [{ seq: [{ op: "dec", count: 1 }], repeat: actualDec, blo }],
    };
  }

  const g = gcd(actualDec, plainSc);
  if (g > 1 && actualDec / g === 1) {
    const nBetween = plainSc / g;
    if (stagger && !blo && nBetween >= 2 && nBetween % 2 === 0 && g >= 2) {
      const half = nBetween / 2;
      return {
        instr: `${half} ${scLbl}, ${decLbl}, (${nBetween} ${scLbl}, ${decLbl}) × ${g - 1}, ${half} ${scLbl}`,
        newSts: newTotal,
        used,
        vg: [
          { seq: [{ op: "sc", count: half }, { op: "dec", count: 1 }], repeat: 1, blo: false },
          { seq: [{ op: "sc", count: nBetween }, { op: "dec", count: 1 }], repeat: g - 1, blo: false },
          { seq: [{ op: "sc", count: half }], repeat: 1, blo: false },
        ],
      };
    }
    return {
      instr: `${bloTag}(${nBetween} ${scLbl}, ${decLbl}) × ${g}`,
      newSts: newTotal,
      used,
      vg: [{ seq: [{ op: "sc", count: nBetween }, { op: "dec", count: 1 }], repeat: g, blo }],
    };
  }

  const base = Math.floor(plainSc / actualDec);
  const rem = plainSc % actualDec;
  const parts = [];
  const vg = [];
  if (rem > 0) {
    parts.push(`(${base + 1} ${scLbl}, ${decLbl}) × ${rem}`);
    vg.push({ seq: [{ op: "sc", count: base + 1 }, { op: "dec", count: 1 }], repeat: rem, blo });
  }
  if (actualDec - rem > 0) {
    if (base === 0) {
      parts.push(`${actualDec - rem} ${decLbl}`);
      vg.push({ seq: [{ op: "dec", count: 1 }], repeat: actualDec - rem, blo });
    } else {
      parts.push(`(${base} ${scLbl}, ${decLbl}) × ${actualDec - rem}`);
      vg.push({ seq: [{ op: "sc", count: base }, { op: "dec", count: 1 }], repeat: actualDec - rem, blo });
    }
  }
  return { instr: bloTag + parts.join(", "), newSts: newTotal, used, vg };
}

function distributeChangesKnitting(currSts, targetSts, purlRidge = false) {
  if (purlRidge && currSts === targetSts) {
    return {
      instr: `${currSts} P (tạo đường gân gập góc)`,
      newSts: currSts,
      used: ["P"],
      vg: [{ seq: [{ op: "P", count: currSts }], repeat: 1 }],
    };
  }
  const delta = targetSts - currSts;
  if (delta === 0) {
    return {
      instr: `${currSts} K`,
      newSts: currSts,
      used: ["K"],
      vg: [{ seq: [{ op: "K", count: currSts }], repeat: 1 }],
    };
  }
  if (delta > 0) {
    const actualInc = Math.min(delta, currSts);
    const plainK = currSts - actualInc;
    const newTotal = currSts + actualInc;
    if (plainK === 0) {
      return { instr: `${actualInc} kfb`, newSts: newTotal, used: ["kfb"], vg: [{ seq: [{ op: "kfb", count: 1 }], repeat: actualInc }] };
    }
    const g = gcd(actualInc, plainK);
    if (g > 1 && actualInc / g === 1) {
      const nK = plainK / g;
      return {
        instr: `(${nK} K, kfb) × ${g}`,
        newSts: newTotal,
        used: ["K", "kfb"],
        vg: [{ seq: [{ op: "K", count: nK }, { op: "kfb", count: 1 }], repeat: g }],
      };
    }
    const base = Math.floor(plainK / actualInc);
    const rem = plainK % actualInc;
    const parts = [];
    const vg = [];
    if (rem > 0) {
      parts.push(`(${base + 1} K, kfb) × ${rem}`);
      vg.push({ seq: [{ op: "K", count: base + 1 }, { op: "kfb", count: 1 }], repeat: rem });
    }
    if (actualInc - rem > 0) {
      if (base > 0) {
        parts.push(`(${base} K, kfb) × ${actualInc - rem}`);
        vg.push({ seq: [{ op: "K", count: base }, { op: "kfb", count: 1 }], repeat: actualInc - rem });
      } else {
        parts.push(`${actualInc - rem} kfb`);
        vg.push({ seq: [{ op: "kfb", count: 1 }], repeat: actualInc - rem });
      }
    }
    return { instr: parts.join(", "), newSts: newTotal, used: ["K", "kfb"], vg };
  }

  const actualDec = Math.min(Math.abs(delta), Math.floor(currSts / 2));
  if (actualDec === 0) {
    return { instr: `${currSts} K`, newSts: currSts, used: ["K"], vg: [{ seq: [{ op: "K", count: currSts }], repeat: 1 }] };
  }
  const plainK = currSts - 2 * actualDec;
  const newTotal = currSts - actualDec;
  if (plainK === 0) {
    return { instr: `${actualDec} k2tog`, newSts: newTotal, used: ["k2tog"], vg: [{ seq: [{ op: "k2tog", count: 1 }], repeat: actualDec }] };
  }
  const g = gcd(actualDec, plainK);
  if (g > 1 && actualDec / g === 1) {
    const nK = plainK / g;
    return {
      instr: `(${nK} K, k2tog) × ${g}`,
      newSts: newTotal,
      used: ["K", "k2tog"],
      vg: [{ seq: [{ op: "K", count: nK }, { op: "k2tog", count: 1 }], repeat: g }],
    };
  }
  const base = Math.floor(plainK / actualDec);
  const rem = plainK % actualDec;
  const parts = [];
  const vg = [];
  if (rem > 0) {
    parts.push(`(${base + 1} K, k2tog) × ${rem}`);
    vg.push({ seq: [{ op: "K", count: base + 1 }, { op: "k2tog", count: 1 }], repeat: rem });
  }
  if (actualDec - rem > 0) {
    if (base > 0) {
      parts.push(`(${base} K, k2tog) × ${actualDec - rem}`);
      vg.push({ seq: [{ op: "K", count: base }, { op: "k2tog", count: 1 }], repeat: actualDec - rem });
    } else {
      parts.push(`${actualDec - rem} k2tog`);
      vg.push({ seq: [{ op: "k2tog", count: 1 }], repeat: actualDec - rem });
    }
  }
  return { instr: parts.join(", "), newSts: newTotal, used: ["K", "k2tog"], vg };
}

function radiusProfile(shape, widthCm, heightCm, topWidthCm, nRows, topTaper = 1.0) {
  const rMax = Math.max(0.8, widthCm / 2.0);
  const rTop = Math.max(0.6, (topWidthCm != null ? topWidthCm : widthCm) / 2.0);
  const profile = [];

  if (shape === "sphere") {
    for (let i = 1; i <= nRows; i++) {
      const t = i / (nRows + 1);
      profile.push([Math.max(0.45, rMax * Math.sin(Math.PI * t)), false]);
    }
    return profile;
  }
  if (shape === "ellipsoid") {
    for (let i = 1; i <= nRows; i++) {
      const t = i / (nRows + 1);
      const r = rMax * Math.sin(Math.PI * t) * (1.0 - (1.0 - topTaper) * Math.pow(t, 1.35));
      profile.push([Math.max(0.45, r), false]);
    }
    return profile;
  }
  if (shape === "dome") {
    const expandRows = Math.max(3, Math.round(nRows * 0.45));
    for (let i = 1; i <= nRows; i++) {
      const r = i <= expandRows ? rMax * Math.sin((Math.PI / 2) * (i / expandRows)) : rMax;
      profile.push([Math.max(0.45, r), false]);
    }
    return profile;
  }
  if (shape === "cylinder" || shape === "frustum") {
    let baseRows = Math.max(2, Math.round(rMax / Math.max(0.35, widthCm / Math.max(4, nRows))));
    baseRows = Math.min(baseRows, Math.max(2, Math.floor(nRows / 3)));
    const wallRows = Math.max(3, nRows - baseRows);
    for (let i = 1; i <= baseRows; i++) {
      profile.push([Math.max(0.45, rMax * (i / baseRows)), false]);
    }
    for (let j = 1; j <= wallRows; j++) {
      const frac = j / wallRows;
      const r = shape === "cylinder" ? rMax : rMax + (rTop - rMax) * frac;
      profile.push([Math.max(0.5, r), j === 1]);
    }
    return profile;
  }
  if (shape === "cone" || shape === "ear_triangle") {
    for (let i = 1; i <= nRows; i++) {
      profile.push([0.45 + (rMax - 0.45) * (i / nRows), false]);
    }
    return profile;
  }
  if (shape === "flat_disc") {
    const discRows = Math.max(4, Math.min(14, Math.round(rMax / 0.28)));
    for (let i = 1; i <= discRows; i++) {
      profile.push([Math.max(0.45, rMax * (i / discRows)), false]);
    }
    return profile;
  }
  if (shape === "tube_handle") {
    for (let i = 0; i < nRows; i++) {
      profile.push([Math.max(0.42, rMax), false]);
    }
    return profile;
  }
  for (let i = 1; i <= nRows; i++) {
    profile.push([Math.max(0.45, rMax * Math.sin(Math.PI * (i / (nRows + 1)))), false]);
  }
  return profile;
}

function snapToSymmetry(sts, sym = 6, minSts = 6) {
  if (sts <= minSts) return minSts;
  return Math.max(minSts, Math.round(sts / sym) * sym);
}

function generatePartPatternJS(part, craft = "crochet", yarnId = "milk_cotton_50g", notation = "us") {
  const data = window.__LENCRAFT_DATA__;
  const yarn = data.yarn_map[yarnId] || data.yarn_profiles[0];
  const stW = 10.0 / yarn.sts_per_10cm;
  const rowH = 10.0 / yarn.rows_per_10cm;

  const shape = part.shape || "sphere";
  const name = part.name || "Thân chính";
  const colorName = part.color_name || "Màu chủ đạo";
  const colorHex = part.color_hex || "#E07A5F";
  const widthCm = Math.max(1.5, Number(part.width_cm || 8.0));
  const heightCm = Math.max(1.5, Number(part.height_cm || 8.0));
  const topWidthCm = part.top_width_cm != null ? Math.max(1.2, Number(part.top_width_cm)) : null;
  const topTaper = Number(part.top_taper || 1.0);
  const quantity = Math.max(1, parseInt(part.quantity || 1, 10));
  const openTop = part.open_top != null ? Boolean(part.open_top) : ["cylinder", "frustum", "dome", "tube_handle", "ear_triangle"].includes(shape);
  const stuffing = part.stuffing != null ? Boolean(part.stuffing) : ["sphere", "ellipsoid", "cone", "ear_triangle"].includes(shape);

  const rowsOut = [];
  let totalStitches = 0;

  if (shape === "flat_rect") {
    const nSts = Math.max(4, Math.round(widthCm / stW));
    const nRows = Math.max(3, Math.round(heightCm / rowH));
    if (craft === "crochet") {
      const chLbl = formatCrochetToken("ch", notation);
      const scLbl = formatCrochetToken("sc", notation);
      rowsOut.push({
        row: 0,
        label: "Bắt đầu",
        instruction: `${nSts + 1} ${chLbl} (bỏ 1 bính tính từ kim)`,
        stitch_count: nSts,
        stitches: ["ch"],
        visual_groups: [{ seq: [{ op: "ch", count: nSts }], repeat: 1 }],
        note: "Dây bính nền giữ đều tay.",
      });
      for (let r = 1; r <= nRows; r++) {
        rowsOut.push({
          row: r,
          label: `Hàng ${r}`,
          instruction: `${nSts} ${scLbl}, 1 ${chLbl} quay đầu`,
          stitch_count: nSts,
          stitches: ["sc", "ch"],
          visual_groups: [{ seq: [{ op: "sc", count: nSts }, { op: "ch", count: 1 }], repeat: 1 }],
          note: r < nRows ? "Lật mặt sau để móc tiếp." : "Cắt sợi, chừa đuôi khâu.",
        });
        totalStitches += nSts;
      }
    } else {
      rowsOut.push({
        row: 0,
        label: "Bắt mũi",
        instruction: `CO ${nSts} mũi lên que đan`,
        stitch_count: nSts,
        stitches: ["CO"],
        visual_groups: [{ seq: [{ op: "CO", count: nSts }], repeat: 1 }],
        note: "Bắt mũi kiểu đuôi dài.",
      });
      for (let r = 1; r <= nRows; r++) {
        const isOdd = r % 2 === 1;
        const st = isOdd ? "K" : "P";
        rowsOut.push({
          row: r,
          label: `Hàng ${r}`,
          instruction: `${nSts} ${st} (${isOdd ? "mặt phải" : "mặt trái"})`,
          stitch_count: nSts,
          stitches: [st],
          visual_groups: [{ seq: [{ op: st, count: nSts }], repeat: 1 }],
          note: r === nRows ? "Chiết mũi (BO) ở hàng cuối." : "",
        });
        totalStitches += nSts;
      }
    }
  } else {
    const nRows = Math.max(4, Math.round(heightCm / rowH));
    const profile = radiusProfile(shape, widthCm, heightCm, topWidthCm, nRows, topTaper);
    const maxR = Math.max(...profile.map((x) => x[0]));
    const maxSts = Math.max(6, Math.round((2 * Math.PI * maxR) / stW));

    let sym = 6;
    let startSts = 6;
    if (shape === "ear_triangle" || maxSts <= 14) {
      sym = 4;
      startSts = 4;
    } else if (shape === "tube_handle") {
      sym = 6;
      startSts = Math.max(6, Math.min(12, snapToSymmetry(maxSts, 2, 6)));
    }

    let currSts = startSts;
    if (craft === "crochet") {
      rowsOut.push({
        row: 1,
        label: "R1",
        instruction: `${formatCrochetToken("MR", notation)} ${startSts} ${formatCrochetToken("sc", notation)}`,
        stitch_count: startSts,
        stitches: ["MR", "sc"],
        visual_groups: [{ seq: [{ op: "MR", count: 1 }, { op: "sc", count: startSts }], repeat: 1 }],
        note: "Siết khít tâm vòng tròn ma thuật và gắn kim đánh dấu đầu hàng.",
      });
    } else {
      rowsOut.push({
        row: 1,
        label: "R1",
        instruction: `CO ${startSts} mũi, chia đều lên 3-4 que 2 đầu (đan vòng)`,
        stitch_count: startSts,
        stitches: ["CO"],
        visual_groups: [{ seq: [{ op: "CO", count: startSts }], repeat: 1 }],
        note: "Nối vòng cẩn thận tránh xoắn mũi.",
      });
    }
    totalStitches += startSts;

    let rowIdx = 2;
    let didStaggerTip = false;
    const useStaggerShape = craft === "crochet" && ["sphere", "ellipsoid", "dome", "flat_disc"].includes(shape);
    for (let idx = 1; idx < profile.length; idx++) {
      const [targetR, isBend] = profile[idx];
      const rawTarget = Math.round((2 * Math.PI * targetR) / stW);
      let targetSts = shape === "tube_handle" ? startSts : snapToSymmetry(rawTarget, sym, startSts);

      if (targetSts > currSts) {
        targetSts = Math.min(targetSts, currSts * 2);
        const maxStep = widthCm <= 13.0 || shape === "sphere" ? sym : sym * 2;
        if (["sphere", "ellipsoid", "dome"].includes(shape) && targetSts - currSts > maxStep && currSts >= sym * 2) {
          targetSts = currSts + sym;
        }
      } else if (targetSts < currSts) {
        targetSts = Math.max(targetSts, currSts - Math.floor(currSts / 2), startSts);
        if (["sphere", "ellipsoid"].includes(shape) && currSts - targetSts > sym && currSts > sym * 2) {
          targetSts = currSts - sym;
        }
      }
      if (isBend) targetSts = currSts;

      const res =
        craft === "crochet"
          ? distributeChangesCrochet(currSts, targetSts, notation, isBend, useStaggerShape)
          : distributeChangesKnitting(currSts, targetSts, isBend);

      let note = "";
      if (isBend) note = "Tạo đường gập góc 90° chuyển từ đáy lên thành.";
      else if (stuffing && idx === Math.floor(profile.length * 0.72) && res.newSts < currSts) {
        note = "Bắt đầu nhồi bông gòn dần vào bên trong (nhồi chắc tay nhưng không hở mũi).";
      } else if (useStaggerShape && !didStaggerTip && res.vg.length === 3) {
        note = "Tản mũi lệch hàng (Staggered) giúp khối tròn mịn, không bị lộ gờ 6 cạnh.";
        didStaggerTip = true;
      }

      rowsOut.push({
        row: rowIdx,
        label: `R${rowIdx}`,
        instruction: res.instr,
        stitch_count: res.newSts,
        stitches: res.used,
        visual_groups: res.vg,
        note,
      });
      currSts = res.newSts;
      totalStitches += res.newSts;
      rowIdx++;
    }

    if (!openTop && (shape === "sphere" || shape === "ellipsoid") && currSts > 6) {
      while (currSts > 6) {
        const nextTarget = currSts <= 12 ? 6 : Math.max(6, currSts - Math.min(sym, Math.floor(currSts / 2)));
        const res =
          craft === "crochet"
            ? distributeChangesCrochet(currSts, nextTarget, notation, false, true)
            : distributeChangesKnitting(currSts, nextTarget);
        rowsOut.push({
          row: rowIdx,
          label: `R${rowIdx}`,
          instruction: res.instr,
          stitch_count: res.newSts,
          stitches: res.used,
          visual_groups: res.vg,
          note: res.newSts <= 12 ? "Nhồi thêm bông gòn đầy trước khi khâu đóng kín." : "",
        });
        currSts = res.newSts;
        totalStitches += res.newSts;
        rowIdx++;
      }
    }

    if (craft === "crochet") {
      const slLbl = formatCrochetToken("sl st", notation);
      let finishInstr = `${slLbl} kết vòng, cắt sợi chừa đuôi dài 20cm để khâu ráp`;
      if (!openTop && (shape === "sphere" || shape === "ellipsoid")) {
        finishInstr = `${slLbl}, cắt sợi chừa 15cm, dùng kim khâu luồn qua cạnh trước 6 mũi cuối và rút khít`;
      } else if (shape === "flat_disc") {
        finishInstr = `${slLbl} vào chân kế tiếp, cắt sợi và giấu đuôi len`;
      }
      rowsOut.push({
        row: rowIdx,
        label: "Hoàn tất",
        instruction: finishInstr,
        stitch_count: currSts,
        stitches: ["sl st"],
        visual_groups: [{ seq: [{ op: "sl st", count: 1 }], repeat: 1 }],
        note: "Gắn đánh dấu hoặc giấu sợi gọn gàng.",
      });
    } else {
      const finishInstr =
        !openTop && (shape === "sphere" || shape === "ellipsoid")
          ? "Cắt len chừa 15cm, luồn kim qua tất cả mũi còn lại và rút khít"
          : "BO (chiết hết mũi), chừa đuôi len 20cm để khâu ráp";
      rowsOut.push({
        row: rowIdx,
        label: "Hoàn tất",
        instruction: finishInstr,
        stitch_count: currSts,
        stitches: ["BO"],
        visual_groups: [{ seq: [{ op: "BO", count: 1 }], repeat: 1 }],
        note: "",
      });
    }
  }

function applyRowColorPatternJS(rowsOut, part, craft) {
  const detailStyle = String(part.detail_style || "none").toLowerCase();
  const primaryName = part.color_name || "Màu chính";
  const primaryHex = part.color_hex || "#E07A5F";
  const ccId = craft === "knitting" ? "knit_color_change" : "color_change";

  if ((detailStyle !== "striped" && detailStyle !== "pokeball" && detailStyle !== "two_tone" && detailStyle !== "cow_spots") || rowsOut.length < 5) {
    for (const r of rowsOut) {
      r.color_name = primaryName;
      r.color_hex = primaryHex;
      r.color_change = false;
    }
    return;
  }

  const workIndices = rowsOut.map((r, i) => (r.label !== "Hoàn tất" ? i : -1)).filter((i) => i >= 0);
  const n = workIndices.length;

  if (detailStyle === "two_tone") {
    const secName = part.secondary_color_name || "Màu phối";
    const secHex = part.secondary_color_hex || "#23252C";
    const tipRows = Math.min(3, Math.max(2, Math.floor(n / 3)));
    let prevHex = null;
    workIndices.forEach((rowIdxPos, k) => {
      const cname = k < tipRows ? secName : primaryName;
      const chex = k < tipRows ? secHex : primaryHex;
      const r = rowsOut[rowIdxPos];
      r.color_name = cname;
      r.color_hex = chex;
      if (prevHex !== null && chex !== prevHex) {
        r.color_change = true;
        if (!r.stitches.includes(ccId)) r.stitches.push(ccId);
        r.note = `🎨 Đổi sang len màu ${cname} sau phần chỏm/móng đầu (bấm '🎨 Đổi màu' để xem hướng dẫn). ${r.note || ""}`.trim();
      } else {
        r.color_change = false;
      }
      prevHex = chex;
    });
    const lastR = rowsOut[rowsOut.length - 1];
    if (lastR?.label === "Hoàn tất") {
      lastR.color_name = primaryName;
      lastR.color_hex = primaryHex;
      lastR.color_change = false;
    }
    return;
  }

  if (detailStyle === "cow_spots") {
    const secName = part.secondary_color_name || "Đen đốm bò";
    const midA = Math.max(2, Math.round(n * 0.30));
    const midB = Math.min(n - 2, Math.round(n * 0.68));
    workIndices.forEach((rowIdxPos, k) => {
      const r = rowsOut[rowIdxPos];
      r.color_name = primaryName;
      r.color_hex = primaryHex;
      const isSpotBand = k === midA || k === midA + 1 || k === midB;
      r.color_change = isSpotBand;
      if (isSpotBand) {
        if (!r.stitches.includes(ccId)) r.stitches.push(ccId);
        r.note = `🐄 Đổi màu Tapestry chèn 3–5 mũi ${secName} tạo đốm bò sữa (hoặc dùng cọ 🎨 Tô màu mũi 3D để đánh dấu vị trí đốm). ${r.note || ""}`.trim();
      }
    });
    const lastR = rowsOut[rowsOut.length - 1];
    if (lastR?.label === "Hoàn tất") {
      lastR.color_name = primaryName;
      lastR.color_hex = primaryHex;
      lastR.color_change = false;
    }
    return;
  }

  if (detailStyle === "pokeball") {
    let prevHex = null;
    workIndices.forEach((rowIdxPos, k) => {
      const frac = k / Math.max(1, n - 1);
      let cname = "Trắng kem";
      let chex = "#F7F5F0";
      if (frac < 0.42) { cname = "Đỏ"; chex = "#DC382C"; }
      else if (frac <= 0.58) { cname = "Đen than"; chex = "#242327"; }
      const r = rowsOut[rowIdxPos];
      r.color_name = cname;
      r.color_hex = chex;
      if (prevHex !== null && chex !== prevHex) {
        r.color_change = true;
        if (!r.stitches.includes(ccId)) r.stitches.push(ccId);
        r.note = `🎨 Chuyển sang len màu ${cname} ở nhịp rút sợi cuối của hàng trước. ${r.note || ""}`.trim();
      } else {
        r.color_change = false;
      }
      prevHex = chex;
    });
    const lastR = rowsOut[rowsOut.length - 1];
    if (lastR?.label === "Hoàn tất") {
      lastR.color_name = "Trắng kem";
      lastR.color_hex = "#F7F5F0";
      lastR.color_change = false;
    }
    return;
  }

  const isYellowTone = ["#F4D35E", "#F5A623", "#EEC672"].includes(primaryHex.toUpperCase());
  const secName = part.secondary_color_name || (isYellowTone ? "Nâu socola" : "Trắng kem");
  const secHex = part.secondary_color_hex || (isYellowTone ? "#4A3322" : "#F5F0E6");
  const startPad = n >= 10 ? 3 : 2;
  const endPad = n >= 8 ? n - 2 : n - 1;
  let prevHex = null;

  workIndices.forEach((rowIdxPos, k) => {
    const useSec = k >= startPad && k < endPad && Math.floor((k - startPad) / 2) % 2 === 0;
    const cname = useSec ? secName : primaryName;
    const chex = useSec ? secHex : primaryHex;
    const r = rowsOut[rowIdxPos];
    r.color_name = cname;
    r.color_hex = chex;
    if (prevHex !== null && chex !== prevHex) {
      r.color_change = true;
      if (!r.stitches.includes(ccId)) r.stitches.push(ccId);
      r.note = `🎨 Đổi sang len màu ${cname} ở bước kéo len cuối hàng trước (bấm '🎨 Đổi màu' xem video hướng dẫn). ${r.note || ""}`.trim();
    } else {
      r.color_change = false;
    }
    prevHex = chex;
  });
  const lastR = rowsOut[rowsOut.length - 1];
  if (lastR?.label === "Hoàn tất") {
    lastR.color_name = primaryName;
    lastR.color_hex = primaryHex;
    lastR.color_change = false;
  }
}

  applyRowColorPatternJS(rowsOut, part, craft);

  const cmPerSt = craft === "crochet" ? yarn.yarn_cm_per_sc : yarn.yarn_cm_per_knit;
  const yarnMeters = Math.round(((totalStitches * quantity * cmPerSt) / 100.0) * 10) / 10;
  const yarnGrams = Math.max(1.0, Math.round(((yarnMeters / yarn.meters_per_100g) * 100.0) * 10) / 10);

  const depthCm = part.depth_cm != null ? Math.max(0.5, Number(part.depth_cm)) : null;
  const dimsCm = { width: Math.round(widthCm * 10) / 10, height: Math.round(heightCm * 10) / 10 };
  if (depthCm != null) dimsCm.depth = Math.round(depthCm * 10) / 10;

  const colorShares = {};
  for (const r of rowsOut) {
    if (r.label === "Hoàn tất") continue;
    const ck = `${r.color_name || colorName}|${r.color_hex || colorHex}`;
    if (!colorShares[ck]) colorShares[ck] = { color_name: r.color_name || colorName, color_hex: r.color_hex || colorHex, count: 0 };
    colorShares[ck].count += Number(r.stitch_count || 0);
  }
  if (String(part.detail_style || "").toLowerCase() === "cow_spots" && part.secondary_color_hex) {
    const priKey = `${colorName}|${colorHex}`;
    const secKey = `${part.secondary_color_name || "Đen đốm bò"}|${part.secondary_color_hex}`;
    const priCnt = colorShares[priKey]?.count || 0;
    if (priCnt >= 10) {
      const spotCnt = Math.max(4, Math.round(priCnt * 0.22));
      colorShares[priKey].count = priCnt - spotCnt;
      if (!colorShares[secKey]) colorShares[secKey] = { color_name: part.secondary_color_name || "Đen đốm bò", color_hex: part.secondary_color_hex, count: 0 };
      colorShares[secKey].count += spotCnt;
    }
  }
  const shareSum = Math.max(1, Object.values(colorShares).reduce((a, b) => a + b.count, 0));
  const colorBreakdown = Object.values(colorShares).map((s) => ({
    color_name: s.color_name,
    color_hex: s.color_hex,
    grams: Math.round(Math.max(0.5, yarnGrams * (s.count / shareSum)) * 10) / 10,
    meters: Math.round(Math.max(0.5, yarnMeters * (s.count / shareSum)) * 10) / 10,
  }));

  return {
    id: part.id || name.toLowerCase().replace(/\s+/g, "_"),
    name,
    role: part.role || "",
    attach_pos: part.attach_pos || "",
    shape,
    quantity,
    color_name: colorName,
    color_hex: colorHex,
    secondary_color_name: part.secondary_color_name || null,
    secondary_color_hex: part.secondary_color_hex || null,
    color_breakdown: colorBreakdown,
    top_width_cm: topWidthCm != null ? Math.round(topWidthCm * 10) / 10 : null,
    top_taper: Math.round(topTaper * 100) / 100,
    open_top: openTop,
    dimensions_cm: dimsCm,
    stuffing,
    attach_to: part.attach_to || null,
    attach_note: part.attach_note || "",
    join_method: part.join_method || "",
    pos_3d: part.pos_3d || null,
    rot_deg: part.rot_deg || null,
    mirror_x: part.mirror_x ?? null,
    radial_radius: part.radial_radius ?? null,
    face_blush: Boolean(part.face_blush),
    curve: part.curve || "none",
    detail_style: part.detail_style || "none",
    rows: rowsOut,
    total_stitches_per_unit: totalStitches,
    total_stitches: totalStitches * quantity,
    yarn_meters: yarnMeters,
    yarn_grams: yarnGrams,
  };
}

function inferPartRoleJS(part) {
  const role = String(part.role || "").trim().toLowerCase();
  const known = new Set([
    "body", "head", "snout", "belly", "ear", "inner_ear", "horn", "wing", "fin",
    "eye", "trunk", "arm", "leg", "tail", "held_item", "bow", "crown", "cap",
    "stem", "leaf", "handle", "pot", "soil", "flesh", "pit", "accent", "tentacle", "petal",
  ]);
  if (known.has(role)) return role;
  const text = `${part.id || ""} ${part.name || ""}`.toLowerCase();
  if (text.includes("inner") || text.includes("lót tai")) return "inner_ear";
  if (text.includes("head") || text.includes("đầu")) return "head";
  if (text.includes("body") || text.includes("thân") || text.includes("torso")) return "body";
  if (text.includes("wing") || text.includes("cánh")) return "wing";
  if (text.includes("fin") || text.includes("vây")) return "fin";
  if (text.includes("ear") || text.includes("tai")) return "ear";
  if (text.includes("arm") || text.includes("tay") || text.includes("sleeve")) return "arm";
  if (text.includes("tentacle") || text.includes("xúc tu")) return "tentacle";
  if (text.includes("leg") || text.includes("chân") || text.includes("foot")) return "leg";
  if (text.includes("tail") || text.includes("đuôi")) return "tail";
  if (text.includes("horn") || text.includes("sừng") || text.includes("râu")) return "horn";
  if (text.includes("eye") || text.includes("mắt")) return "eye";
  if (text.includes("snout") || text.includes("muzzle") || text.includes("mõm")) return "snout";
  if (text.includes("belly") || text.includes("bụng")) return "belly";
  return role || "part";
}

function recomputePartStatsJS(part, craft, yarn) {
  const workRows = part.rows.filter((r) => r.label !== "Hoàn tất");
  const unitStitches = workRows.reduce((acc, r) => acc + Number(r.stitch_count || 0), 0);
  const qty = Math.max(1, Number(part.quantity || 1));
  const cmPerSt = craft === "crochet" ? yarn.yarn_cm_per_sc : yarn.yarn_cm_per_knit;
  const yarnMeters = Math.round(((unitStitches * qty * cmPerSt) / 100.0) * 10) / 10;
  const yarnGrams = Math.max(1.0, Math.round(((yarnMeters / yarn.meters_per_100g) * 100.0) * 10) / 10);

  const colorShares = {};
  for (const r of workRows) {
    const cn = r.color_name || part.color_name;
    const ch = r.color_hex || part.color_hex;
    const ck = `${cn}|${ch}`;
    if (!colorShares[ck]) colorShares[ck] = { cn, ch, cnt: 0 };
    colorShares[ck].cnt += Number(r.stitch_count || 0);
  }
  if (String(part.detail_style || "").toLowerCase() === "cow_spots" && part.secondary_color_hex) {
    const priKey = `${part.color_name}|${part.color_hex}`;
    const secKey = `${part.secondary_color_name || "Đen đốm bò"}|${part.secondary_color_hex}`;
    const priCnt = colorShares[priKey]?.cnt || 0;
    if (priCnt >= 10) {
      const spotCnt = Math.max(4, Math.round(priCnt * 0.22));
      colorShares[priKey].cnt = priCnt - spotCnt;
      if (!colorShares[secKey]) colorShares[secKey] = { cn: part.secondary_color_name || "Đen đốm bò", ch: part.secondary_color_hex, cnt: 0 };
      colorShares[secKey].cnt += spotCnt;
    }
  }
  const shareSum = Math.max(1, Object.values(colorShares).reduce((a, b) => a + b.cnt, 0));
  part.total_stitches_per_unit = unitStitches;
  part.total_stitches = unitStitches * qty;
  part.yarn_meters = yarnMeters;
  part.yarn_grams = yarnGrams;
  part.color_breakdown = Object.values(colorShares).map((x) => ({
    color_name: x.cn,
    color_hex: x.ch,
    grams: Math.max(0.5, Math.round(yarnGrams * (x.cnt / shareSum) * 10) / 10),
    meters: Math.max(0.5, Math.round(yarnMeters * (x.cnt / shareSum) * 10) / 10),
  }));
}

function makeCrochetInRowPartitionJS(targetRow, partName, flatK, quantity, notation) {
  if (targetRow.label === "R1" || targetRow.label === "Hoàn tất") return false;
  if (!Array.isArray(targetRow.stitches) || targetRow.stitches.length !== 1 || targetRow.stitches[0] !== "sc") return false;
  const totalSts = Number(targetRow.stitch_count || 0);
  if (totalSts < flatK * quantity + 4 || flatK < 2) return false;

  const scLbl = formatCrochetToken("sc", notation);
  const seqItems = [];
  const textParts = [];
  if (quantity === 2) {
    const free = totalSts - 2 * flatK;
    let front = Math.floor(free / 2);
    if (front % 2 === 1 && front > 2) front -= 1;
    front = Math.max(2, front);
    const backTot = free - front;
    const b1 = Math.floor(backTot / 2);
    const b2 = backTot - b1;
    if (b1 > 0) { textParts.push(`${b1} ${scLbl}`); seqItems.push({ op: "sc", count: b1 }); }
    textParts.push(`[Móc kẹp ${partName} (Trái): ${flatK} ${scLbl}]`);
    seqItems.push({ op: "no_sew_join", count: flatK });
    if (front > 0) { textParts.push(`${front} ${scLbl}`); seqItems.push({ op: "sc", count: front }); }
    textParts.push(`[Móc kẹp ${partName} (Phải): ${flatK} ${scLbl}]`);
    seqItems.push({ op: "no_sew_join", count: flatK });
    if (b2 > 0) { textParts.push(`${b2} ${scLbl}`); seqItems.push({ op: "sc", count: b2 }); }
  } else {
    const b1 = Math.floor((totalSts - flatK) / 2);
    const b2 = totalSts - flatK - b1;
    if (b1 > 0) { textParts.push(`${b1} ${scLbl}`); seqItems.push({ op: "sc", count: b1 }); }
    textParts.push(`[Móc kẹp ${partName}: ${flatK} ${scLbl}]`);
    seqItems.push({ op: "no_sew_join", count: flatK });
    if (b2 > 0) { textParts.push(`${b2} ${scLbl}`); seqItems.push({ op: "sc", count: b2 }); }
  }

  targetRow.instruction = textParts.join(", ");
  targetRow.stitches = ["sc", "no_sew_join"];
  targetRow.visual_groups = [{ seq: seqItems, repeat: 1, blo: false }];
  targetRow.no_sew_join = true;
  targetRow.join_guide_id = "no_sew_join";
  const extraNote = `🧶 Móc kẹp liền ${partName} KHÔNG KHÂU tại hàng này (${flatK} mũi xuyên 2 lớp/bên; tổng vòng giữ đúng ${totalSts} mũi).`;
  targetRow.note = `${extraNote} ${targetRow.note || ""}`.trim();
  return true;
}

function applyCraftsmanshipAndNoSewJS(generatedParts, analysis, craft, yarn, notation, assemblyMode) {
  const extraSteps = [];
  const roles = generatedParts.map(inferPartRoleJS);
  const partById = Object.fromEntries(generatedParts.map((p) => [p.id, p]));
  const bodyIdx = roles.indexOf("body");
  const headIdx = roles.indexOf("head");
  const bodyPart = bodyIdx >= 0 ? generatedParts[bodyIdx] : null;
  const headPart = headIdx >= 0 ? generatedParts[headIdx] : null;

  const scLbl = formatCrochetToken("sc", notation);
  const slLbl = formatCrochetToken("sl st", notation);

  if (
    assemblyMode === "no_sew" &&
    bodyPart && headPart && bodyPart !== headPart &&
    bodyPart.quantity === 1 && headPart.quantity === 1 &&
    !bodyPart.open_top && !headPart.open_top &&
    ["sphere", "ellipsoid", "dome"].includes(bodyPart.shape) &&
    ["sphere", "ellipsoid", "dome"].includes(headPart.shape) &&
    String(headPart.join_method || "no_sew_neck") !== "sew"
  ) {
    const bodyWork = bodyPart.rows.filter((r) => r.label !== "Hoàn tất");
    const headWork = headPart.rows.filter((r) => r.label !== "Hoàn tất");
    if (bodyWork.length >= 5 && headWork.length >= 5) {
      const bodyMax = Math.max(...bodyWork.map((r) => r.stitch_count));
      const headMax = Math.max(...headWork.map((r) => r.stitch_count));
      const preferredNeck = bodyMax >= 36 && headMax >= 30 ? 18 : 12;
      if (craft === "crochet" || craft === "knitting") {
        let peakIdx = 0;
        bodyWork.forEach((r, idx) => { if (r.stitch_count > bodyWork[peakIdx].stitch_count) peakIdx = idx; });
        let stopIdx = null;
        for (let i = peakIdx; i < bodyWork.length; i++) {
          if (bodyWork[i].stitch_count <= preferredNeck && bodyWork[i].stitch_count >= 12) { stopIdx = i; break; }
        }
        if (stopIdx === null) {
          for (let i = bodyWork.length - 1; i >= peakIdx; i--) {
            if (bodyWork[i].stitch_count >= 12) { stopIdx = i; break; }
          }
        }
        if (stopIdx !== null) {
          const neckSts = Number(bodyWork[stopIdx].stitch_count);
          const guideId = craft === "crochet" ? "neck_continue" : "knit_seamless";
          const bodyEnd = { ...bodyPart.rows[bodyPart.rows.length - 1] };
          if (craft === "crochet") {
            bodyEnd.instruction = `DỪNG ở vòng cổ ${neckSts} ${scLbl}, KHÔNG giảm 6 mũi đóng chóp và KHÔNG cắt sợi — nhồi bông chắc phần Thân rồi móc tiếp thẳng lên Hàng R1 của ${headPart.name}`;
            bodyEnd.stitches = ["sl st", guideId];
            bodyEnd.visual_groups = [{ seq: [{ op: "neck_continue", count: 1 }], repeat: 1 }];
            bodyEnd.note = "🧶 Nối cổ liền mạch (Continuous Neck): giúp đầu thú đứng vững, không bị lắc cổ.";
          } else {
            bodyEnd.instruction = `GIỮ NGUYÊN ${neckSts} mũi cổ trên sợi len chờ / kim vòng (KHÔNG chiết hết), nhồi bông chắc phần Thân rồi đan nối thẳng lên Hàng R1 của ${headPart.name}`;
            bodyEnd.stitches = [guideId];
            bodyEnd.visual_groups = [{ seq: [{ op: "knit_seamless", count: 1 }], repeat: 1 }];
            bodyEnd.note = "🥢 Đan nối cổ liền mạch bằng kim vòng / DPN — không đường may cổ.";
          }
          bodyEnd.stitch_count = neckSts;
          bodyEnd.no_sew_join = true;
          bodyEnd.join_guide_id = guideId;
          bodyPart.rows = bodyWork.slice(0, stopIdx + 1).concat([bodyEnd]);
          bodyPart.no_sew_neck = true;
          recomputePartStatsJS(bodyPart, craft, yarn);

          let headPeakIdx = 0;
          headWork.forEach((r, idx) => { if (r.stitch_count > headWork[headPeakIdx].stitch_count) headPeakIdx = idx; });
          let nextIdx = null;
          for (let i = 0; i <= headPeakIdx; i++) {
            if (headWork[i].stitch_count > neckSts) { nextIdx = i; break; }
          }
          if (nextIdx !== null) {
            const firstTarget = Math.min(neckSts * 2, Number(headWork[nextIdx].stitch_count));
            const fr = craft === "crochet"
              ? distributeChangesCrochet(neckSts, firstTarget, notation, false, true)
              : distributeChangesKnitting(neckSts, firstTarget);
            const prefix = craft === "crochet"
              ? `[Móc tiếp trực tiếp từ ${neckSts} mũi cổ Thân]`
              : `[Đan nối trực tiếp từ ${neckSts} mũi chờ cổ Thân]`;
            const headFinish = { ...headPart.rows[headPart.rows.length - 1] };
            const baseR1Color = headWork[nextIdx];
            const r1Head = {
              row: 1,
              label: "R1",
              instruction: `${prefix} ${fr.instr}`,
              stitch_count: fr.newSts,
              stitches: Array.from(new Set([guideId, ...fr.used])),
              visual_groups: fr.vg,
              color_name: baseR1Color.color_name || headPart.color_name,
              color_hex: baseR1Color.color_hex || headPart.color_hex,
              color_change: false,
              no_sew_join: true,
              join_guide_id: guideId,
              note: "🧶 Đánh dấu ghim ở mũi đầu tiên và nhồi thêm bông tại cổ trước khi lên phần đầu.",
            };
            const tailRows = headWork.slice(nextIdx + 1).map((r) => ({ ...r }));
            if (tailRows.length && fr.newSts !== Number(headWork[nextIdx].stitch_count)) {
              const t0 = tailRows[0];
              const tr = craft === "crochet"
                ? distributeChangesCrochet(fr.newSts, Number(t0.stitch_count), notation, false, true)
                : distributeChangesKnitting(fr.newSts, Number(t0.stitch_count));
              t0.instruction = tr.instr;
              t0.stitch_count = tr.newSts;
              t0.stitches = tr.used;
              t0.visual_groups = tr.vg;
            }
            const newHeadWork = [r1Head, ...tailRows];
            newHeadWork.forEach((ro, idx) => { ro.row = idx + 1; ro.label = `R${idx + 1}`; });
            headFinish.row = newHeadWork.length + 1;
            headPart.rows = newHeadWork.concat([headFinish]);
            recomputePartStatsJS(headPart, craft, yarn);
            headPart.attach_note = craft === "crochet"
              ? `🧶 MÓC NỐI CỔ LIỀN KHÔNG KHÂU: Không móc riêng MR! Giữ nguyên ${neckSts} mũi cổ của ${bodyPart.name} rồi tăng mũi nối tiếp thẳng lên Hàng R1 của ${headPart.name}.`
              : `🥢 ĐAN NỐI CỔ KHÔNG ĐƯỜNG MAY (Magic Loop / DPN): Xỏ ${neckSts} mũi chờ ở cổ ${bodyPart.name} lên kim vòng/2 đầu và đan nối thẳng lên Hàng R1 của ${headPart.name}.`;
            extraSteps.push({
              step: "Nối cổ liền mạch",
              title: `Nối liền ${bodyPart.name} → ${headPart.name} (${craft === "crochet" ? "Không khâu" : "Không đường may"})`,
              detail: `Giữ nguyên ${neckSts} mũi mở trên đỉnh ${bodyPart.name} (không khép chóp, không cắt len), nhồi bông chắc trụ cổ rồi ${craft === "crochet" ? "móc" : "đan"} nối thẳng lên ${headPart.name}.`,
              tutorial_id: guideId,
            });
          }
        }
      }
    }
  }

  const usedRowsByParent = {};
  if (craft === "crochet" && assemblyMode === "no_sew") {
    generatedParts.forEach((p) => {
      const qty = Number(p.quantity || 1);
      if (qty < 3) return;
      const parent = partById[p.attach_to || ""] || bodyPart || headPart;
      if (!parent || parent === p) return;
      const parentWork = parent.rows.filter((r) => r.label !== "R1" && r.label !== "Hoàn tất");
      if (!parentWork.length) return;
      let cand = [...parentWork].reverse().find((r) => r.stitch_count >= qty * 2 && r.stitch_count % qty === 0 && r.stitch_count / qty <= 4);
      if (!cand) cand = parentWork.find((r) => r.stitch_count >= qty * 2 && (r.stitch_count % qty === 0 || (r.stitches.length === 1 && r.stitches[0] === "sc")));
      if (cand) {
        const rc = Number(cand.stitch_count);
        const kEach = Math.max(2, Math.min(4, Math.floor(rc / qty)));
        if (!usedRowsByParent[parent.id]) usedRowsByParent[parent.id] = new Set();
        usedRowsByParent[parent.id].add(cand.row);
        const pEnd = p.rows[p.rows.length - 1];
        pEnd.instruction = `Với ${qty - 1} chiếc đầu: ${slLbl}, cắt sợi giấu vào ruột. Ở chiếc thứ ${qty}: KHÔNG cắt sợi — xếp đủ ${qty} chiếc thành vòng nối đáy ${parent.name}`;
        pEnd.stitches = ["sl st", "no_sew_join"];
        pEnd.no_sew_join = true;
        pEnd.join_guide_id = "no_sew_join";
        const qtyLabel = String(p.name).trim().startsWith(`${qty} `) ? p.name : `${qty} ${p.name}`;
        if (rc === qty * kEach) {
          cand.instruction = `🧶 NỐI LIỀN ${qtyLabel} (Không khâu): Đặt ${qty} chiếc sát cạnh thành vòng, móc ${kEach} ${scLbl} xuyên mép từng chiếc × ${qty} (${rc} mũi nối khít)`;
          cand.visual_groups = [{ seq: [{ op: "no_sew_join", count: kEach }], repeat: qty, blo: false }];
        } else {
          const remGap = rc - qty * kEach;
          const gapEach = Math.floor(remGap / qty);
          const leftover = remGap % qty;
          cand.instruction = `🧶 NỐI LIỀN ${qtyLabel} (Không khâu): (${kEach} ${scLbl} xuyên mép ${p.name}, ${gapEach} ${scLbl}) × ${qty}${leftover ? `, +${leftover} ${scLbl}` : ""} [${rc} mũi]`;
        }
        cand.stitches = Array.from(new Set([...(cand.stitches || []), "no_sew_join"]));
        cand.no_sew_join = true;
        cand.join_guide_id = "no_sew_join";
        cand.note = `🧶 Gắn trọn vẹn ${qtyLabel} không cần khâu ráp. Nhét kín các kẽ hở nhẹ bằng đuôi sợi trước khi nhồi bông.`;
        p.attach_note = `🧶 NỐI ĐÁY KHÔNG KHÂU: Xếp ${qtyLabel} thành vòng tròn và móc kẹp trực tiếp vào ${cand.label} của ${parent.name}.`;
      }
    });

    const crochetInRoles = new Set(["arm", "wing", "fin", "ear", "tail", "leg", "horn", "trunk"]);
    const innerEars = generatedParts.filter((p, idx) => roles[idx] === "inner_ear");
    const outerEars = generatedParts.filter((p, idx) => roles[idx] === "ear");
    if (innerEars.length && outerEars.length) {
      const ie = innerEars[0];
      const oe = outerEars[0];
      const ieEnd = ie.rows[ie.rows.length - 1];
      ieEnd.instruction = `Kết vòng ${slLbl}, cắt gọn đuôi sợi (KHÔNG để sợi khâu — đặt áp vào mặt trước ${oe.name} ở hàng cuối)`;
      ieEnd.stitches = ["sl st", "no_sew_join"];
      ieEnd.no_sew_join = true;
      ieEnd.join_guide_id = "no_sew_join";
      ie.attach_note = `🧶 MÓC GHÉP 2 LỚP KHÔNG KHÂU: Đặt áp vào mặt trước ${oe.name} ở hàng cuối của vành tai để móc viền khóa chặt.`;
      const oeWork = oe.rows.filter((r) => r.label !== "Hoàn tất");
      if (oeWork.length) {
        const lastOe = oeWork[oeWork.length - 1];
        lastOe.instruction = `[Đặt ${ie.name} lên mặt trong rồi móc viền xuyên CẢ 2 LỚP]: ${lastOe.instruction}`;
        lastOe.stitches = Array.from(new Set([...(lastOe.stitches || []), "no_sew_join"]));
        lastOe.no_sew_join = true;
        lastOe.join_guide_id = "no_sew_join";
      }
    }

    generatedParts.forEach((p, idx) => {
      const role = roles[idx];
      const qty = Number(p.quantity || 1);
      if (qty !== 1 && qty !== 2) return;
      const explicitJoin = String(p.join_method || "").toLowerCase();
      if (["sew", "no_sew_radial", "no_sew_surface", "no_sew_neck"].includes(explicitJoin)) return;
      const is3dSnout = role === "snout" && !["flat_disc", "flat_rect"].includes(p.shape);
      if (!crochetInRoles.has(role) && !is3dSnout && explicitJoin !== "no_sew_crochet_in") return;
      if (p.shape === "flat_rect" || (p.shape === "flat_disc" && !["ear", "wing", "fin"].includes(role))) return;

      const parent = partById[p.attach_to || ""] || (["ear", "horn", "trunk", "snout"].includes(role) && headPart ? headPart : bodyPart || headPart);
      if (!parent || parent === p) return;
      const parentWork = parent.rows.filter((r) => r.label !== "R1" && r.label !== "Hoàn tất");
      const pWork = p.rows.filter((r) => r.label !== "Hoàn tất");
      if (parentWork.length < 4 || !pWork.length) return;

      const lastLimbSts = Number(pWork[pWork.length - 1].stitch_count);
      let flatK = p.shape === "flat_disc" ? Math.max(3, Math.min(5, Math.floor(lastLimbSts / 5))) : Math.max(2, Math.min(5, Math.floor(lastLimbSts / 2)));
      if (!usedRowsByParent[parent.id]) usedRowsByParent[parent.id] = new Set();
      const usedSet = usedRowsByParent[parent.id];
      const targetFrac = ["ear", "horn"].includes(role) && parent === headPart ? 0.68 : ["trunk", "snout"].includes(role) ? 0.46 : ["leg", "tail"].includes(role) ? 0.3 : 0.62;
      const idealIdx = Math.round(targetFrac * (parentWork.length - 1));

      const plainCands = parentWork
        .map((r, rIdx) => ({ r, rIdx }))
        .filter(({ r }) => r.stitches.length === 1 && r.stitches[0] === "sc" && !usedSet.has(r.row) && r.stitch_count >= qty * 2 + 4);

      let targetRow = null;
      if (plainCands.length) {
        plainCands.sort((a, b) => Math.abs(a.rIdx - idealIdx) - Math.abs(b.rIdx - idealIdx));
        targetRow = plainCands[0].r;
      } else {
        const wideCands = parentWork.map((r, rIdx) => ({ r, rIdx })).filter(({ r }) => r.stitch_count >= qty * 2 + 4);
        if (wideCands.length) {
          wideCands.sort((a, b) => Math.abs(a.rIdx - idealIdx) - Math.abs(b.rIdx - idealIdx));
          const anchorR = wideCands[0].r;
          const stsCnt = Number(anchorR.stitch_count);
          const insRow = {
            row: anchorR.row + 1,
            label: "R?",
            instruction: `${stsCnt} ${scLbl}`,
            stitch_count: stsCnt,
            stitches: ["sc"],
            visual_groups: [{ seq: [{ op: "sc", count: stsCnt }], repeat: 1, blo: false }],
            color_name: anchorR.color_name || parent.color_name,
            color_hex: anchorR.color_hex || parent.color_hex,
            color_change: false,
            note: "",
          };
          const rawPos = parent.rows.indexOf(anchorR) + 1;
          parent.rows.splice(rawPos, 0, insRow);
          parent.rows.slice(0, -1).forEach((ro, ri) => { ro.row = ri + 1; ro.label = `R${ri + 1}`; });
          parent.rows[parent.rows.length - 1].row = parent.rows.length;
          recomputePartStatsJS(parent, craft, yarn);
          targetRow = insRow;
        }
      }
      if (!targetRow) return;

      flatK = Math.min(flatK, Math.max(2, Math.floor((Number(targetRow.stitch_count) - 4) / qty)));
      if (flatK < 2) return;
      if (makeCrochetInRowPartitionJS(targetRow, p.name, flatK, qty, notation)) {
        usedSet.add(targetRow.row);
        const pEnd = p.rows[p.rows.length - 1];
        pEnd.instruction = p.shape === "flat_disc"
          ? `Gập 2 mép đáy thẳng hàng & móc ${flatK} ${scLbl} khóa mép nối (chừa 8cm giấu sợi, KHÔNG cần khâu)`
          : `Gập dẹt miệng thành 2 lớp, móc ${flatK} ${scLbl} xuyên QUA CẢ 2 MÉP để khóa phẳng (chừa 8-10cm giấu sợi, KHÔNG cần khâu)`;
        pEnd.stitches = ["sl st", "no_sew_join"];
        pEnd.no_sew_join = true;
        pEnd.join_guide_id = "no_sew_join";
        pEnd.note = "🧶 Chỉ nhồi bông nhẹ ~2/3 dưới (bỏ rỗng 1/3 miệng) để chi tiết rủ tự nhiên khi móc kẹp vào thân/đầu.";
        p.attach_note = `🧶 ĐÃ MÓC KẸP TRỰC TIẾP TRONG CHART ${parent.name} (${targetRow.label}): Không khâu rời!`;
        p.no_sew_target = `${parent.name} · ${targetRow.label}`;
      }
    });

    const crownParent = headPart || bodyPart || generatedParts[0];
    generatedParts.forEach((p, idx) => {
      const role = roles[idx];
      if (p.rows.length && p.rows[p.rows.length - 1].no_sew_join) return;
      if (p === bodyPart || p === headPart) return;
      const pWork = p.rows.filter((r) => r.label !== "Hoàn tất");
      if (!pWork.length) return;
      const parent = partById[p.attach_to || ""] || crownParent;

      if (["crown", "leaf"].includes(role) && parent !== p) {
        const topSts = parent.rows.length >= 2 ? Number(parent.rows[parent.rows.length - 2].stitch_count) : 6;
        if (role === "crown" && (parent === headPart || parent === bodyPart) && !parent.no_sew_neck) {
          const pEndPar = parent.rows[parent.rows.length - 1];
          pEndPar.instruction = `DỪNG ở ${topSts} mũi chóp đỉnh (không giấu sợi vội) — đổi sang màu ${p.color_name} móc nối thẳng lên ${p.name}`;
          pEndPar.stitches = ["sl st", "no_sew_join"];
          pEndPar.no_sew_join = true;
          pEndPar.join_guide_id = "no_sew_join";
        }
        const r1 = pWork[0];
        const r1Cnt = Number(r1.stitch_count || 6);
        r1.instruction = `[Móc nối trực tiếp trên ${topSts} mũi chóp ${parent.name}] ${r1Cnt} ${scLbl}`;
        r1.stitches = ["no_sew_join", "sc"];
        r1.visual_groups = [{ seq: [{ op: "no_sew_join", count: r1Cnt }], repeat: 1, blo: false }];
        r1.no_sew_join = true;
        r1.join_guide_id = "no_sew_join";
        const pEnd = p.rows[p.rows.length - 1];
        pEnd.instruction = `${slLbl} khóa lại vào gốc đỉnh ${parent.name}, cắt sợi & giấu đuôi vào trong (KHÔNG cần khâu)`;
        pEnd.stitches = ["sl st", "no_sew_join"];
        pEnd.no_sew_join = true;
        pEnd.join_guide_id = "no_sew_join";
        p.attach_note = `🧶 MÓC NỐI TRỰC TIẾP TRÊN CHÓP ${parent.name}: Không khâu rời!`;
        p.no_sew_target = `Chóp ${parent.name}`;
      } else if (role === "handle" && parent !== p) {
        const parentWork = parent.rows.filter((r) => r.label !== "R1" && r.label !== "Hoàn tất");
        const rTop = parentWork.length >= 3 ? parentWork[parentWork.length - 2].label : "trên";
        const rBot = parentWork.length ? parentWork[Math.min(parentWork.length - 1, Math.max(1, Math.floor(parentWork.length / 3)))].label : "dưới";
        const chLbl = formatCrochetToken("ch", notation);
        const r1 = pWork[0];
        const r1Cnt = Number(r1.stitch_count || 8);
        r1.instruction = `[Nối len trực tiếp vào sườn ${parent.name} (${rTop})] ${r1Cnt} ${chLbl} / ${scLbl} tạo quai`;
        r1.stitches = ["no_sew_join", "ch", "sc"];
        r1.visual_groups = [{ seq: [{ op: "no_sew_join", count: Math.min(6, r1Cnt) }], repeat: 1, blo: false }];
        r1.no_sew_join = true;
        r1.join_guide_id = "no_sew_join";
        const pEnd = p.rows[p.rows.length - 1];
        pEnd.instruction = `Móc 3 ${slLbl}/${scLbl} khóa đầu quai vào sườn ${parent.name} (${rBot}), giấu đuôi sợi (KHÔNG khâu rời)`;
        pEnd.stitches = ["sl st", "no_sew_join"];
        pEnd.no_sew_join = true;
        pEnd.join_guide_id = "no_sew_join";
        p.attach_note = `🧶 MÓC QUAI NỐI LIỀN 2 ĐẦU trực tiếp tại sườn ${parent.name} (${rTop} → ${rBot}).`;
        p.no_sew_target = `Sườn ${parent.name} (${rTop}→${rBot})`;
      } else if (["soil", "stem", "flesh", "belly", "snout", "accent", "bow"].includes(role) && parent !== p) {
        const r1 = pWork[0];
        const r1Cnt = Number(r1.stitch_count || 6);
        const pEnd = p.rows[p.rows.length - 1];
        if (role === "soil" || role === "stem") {
          const spot = role === "soil" ? "vòng BLO miệng" : "vòng tâm";
          r1.instruction = `[Bắt mũi trực tiếp từ ${spot} ${parent.name}] ${r1Cnt} ${scLbl}`;
          r1.stitches = ["no_sew_join", "sc"];
          r1.visual_groups = [{ seq: [{ op: "no_sew_join", count: r1Cnt }], repeat: 1, blo: false }];
          pEnd.instruction = `${slLbl} nối tiếp sang phần kế tiếp hoặc rút tâm giấu sợi (KHÔNG khâu rời)`;
          p.attach_note = `🧶 MÓC LIỀN MẠCH TỪ ${parent.name}: Bắt trực tiếp từ ${spot}, không may rời.`;
        } else if (role === "flesh") {
          pEnd.instruction = `Úp mặt trái áp vào ${parent.name}, móc 1 vòng ${scLbl} viền mép xuyên QUA CẢ 2 MẶT (Join-As-You-Go) — KHÔNG khâu!`;
          p.attach_note = `🧶 VIỀN GHÉP MẶT KHÔNG KHÂU (Join-As-You-Go) trực tiếp cùng ${parent.name}.`;
        } else {
          pEnd.instruction = `Áp mặt chính diện của ${parent.name}, dùng mũi trượt ${slLbl} viền sát chân mép (Surface Crochet) cố định liền mặt — KHÔNG cần kim khâu`;
          p.attach_note = `🧶 MÓC VIỀN CỐ ĐỊNH TRỰC TIẾP (Surface Slip-Stitch) lên mặt trước ${parent.name}.`;
        }
        r1.no_sew_join = true;
        r1.join_guide_id = "no_sew_join";
        r1.stitches = Array.from(new Set(["no_sew_join", ...(r1.stitches || []).filter((s) => s !== "MR")]));
        pEnd.stitches = ["sl st", "no_sew_join"];
        pEnd.no_sew_join = true;
        pEnd.join_guide_id = "no_sew_join";
        p.no_sew_target = parent.name;
      }
    });
  } else if (craft === "knitting" && assemblyMode === "no_sew") {
    generatedParts.forEach((p, idx) => {
      if (["arm", "leg", "ear", "handle", "sleeve"].includes(roles[idx]) && p !== bodyPart) {
        p.attach_note = `🥢 ĐAN NỐI VÒNG KHÔNG MAY (Magic Loop / DPN): Dùng kim khều mũi quanh vị trí gắn ${p.name} trên thân hoặc đan nối vòng kín để hạn chế tối đa đường khâu.`;
        if (p.rows.length) {
          p.rows[p.rows.length - 1].join_guide_id = "knit_seamless";
          p.rows[p.rows.length - 1].no_sew_join = true;
        }
      }
    });
  }

  const stageSub = {
    inner_ear: [1, 10, "Bước 1 · Móc trước để lót tai"],
    leg: [1, 20, "Bước 1 · Móc trước để kẹp vào Thân"],
    tentacle: [1, 22, "Bước 1 · Móc trước để nối vòng đáy"],
    petal: [1, 24, "Bước 1 · Móc trước để nối vòng"],
    tail: [1, 30, "Bước 1 · Móc trước để kẹp vào Thân"],
    arm: [1, 40, "Bước 1 · Móc trước để kẹp vào Thân"],
    wing: [1, 45, "Bước 1 · Móc trước để kẹp vào Thân"],
    fin: [1, 48, "Bước 1 · Móc trước để kẹp vào Thân"],
    ear: [1, 50, "Bước 1 · Móc trước để kẹp vào Đầu"],
    horn: [1, 55, "Bước 1 · Móc trước để kẹp vào Đầu"],
    trunk: [1, 60, "Bước 1 · Móc trước để kẹp mặt Đầu"],
    body: [2, 10, "Bước 2 · Trục Thân chính (nối sẵn tay/chân)"],
    pot: [2, 10, "Bước 2 · Trục chính"],
    head: [3, 10, "Bước 3 · Nối cổ Thân → Đầu liền mạch"],
    soil: [4, 15, "Bước 4 · Bắt trực tiếp vòng trong miệng Chậu"],
    stem: [4, 18, "Bước 4 · Móc vươn thẳng từ tâm Đất"],
    leaf: [4, 22, "Bước 4 · Móc nối trực tiếp trên đỉnh"],
    crown: [4, 25, "Bước 4 · Móc nối tiếp ngay trên chóp"],
  };
  generatedParts.forEach((p, origIdx) => {
    const role = roles[origIdx];
    const targetLbl = String(p.no_sew_target || "");
    const isCrochetedIn = p.rows.length && p.rows[p.rows.length - 1].join_guide_id === "no_sew_join" && targetLbl.includes("· R");
    let st, sub, badge;
    if (p === bodyPart) {
      [st, sub, badge] = [2, 10, "Bước 2 · Trục Thân (gắn sẵn chi tiết)"];
    } else if (p === headPart && bodyPart && (headPart.attach_note.startsWith("🧶 MÓC NỐI CỔ") || headPart.attach_note.startsWith("🥢 ĐAN NỐI CỔ"))) {
      [st, sub, badge] = [3, 10, "Bước 3 · Đầu nối cổ liền Thân"];
    } else if (p === headPart && !bodyPart) {
      [st, sub, badge] = [2, 10, "Bước 2 · Thân & Đầu liền khối"];
    } else if (role === "cap" && !p.attach_to) {
      [st, sub, badge] = [2, 10, "Bước 2 · Trục chính"];
    } else if (isCrochetedIn) {
      const subVal = stageSub[role] ? stageSub[role][1] : 62;
      [st, sub, badge] = [1, subVal, `Bước 1 · Móc trước để kẹp (${targetLbl})`];
    } else if (stageSub[role]) {
      [st, sub, badge] = stageSub[role];
    } else if (["snout", "belly", "flesh", "handle", "accent", "bow", "pit", "cap"].includes(role)) {
      [st, sub, badge] = [4, 28, "Bước 4 · Móc nối tiếp lên bề mặt / đỉnh"];
    } else {
      st = targetLbl ? 1 : (origIdx === 0 ? 2 : 4);
      sub = 30;
      badge = targetLbl ? "Bước 1 · Chi tiết chờ nối" : "Bước hoàn thiện";
    }
    p.practice_stage = st;
    p.practice_badge = badge;
    p._sortKey = [st, sub, origIdx];
  });

  const hasCharFace = Boolean(headPart) || generatedParts.some((p, idx) => ["eye", "snout"].includes(roles[idx]) || p.face_blush) || Boolean(analysis.face_details);
  if (hasCharFace) {
    const faceHost = headPart || bodyPart || generatedParts[0];
    const hostWork = faceHost.rows.filter((r) => r.label !== "R1" && r.label !== "Hoàn tất");
    if (hostWork.length >= 4) {
      const eyeRow = hostWork[Math.min(hostWork.length - 1, Math.max(1, Math.floor(hostWork.length * 0.68)))];
      if (!eyeRow.face_embroidery) {
        eyeRow.face_embroidery = true;
        eyeRow.stitches = Array.from(new Set([...(eyeRow.stitches || []), "face_embroidery"]));
        eyeRow.note = `👁️ NHỚ GẮN MẮT AN TOÀN & THÊU MẶT ngay trước các hàng giảm đóng chóp đầu! ${eyeRow.note || ""}`.trim();
      }
    }
    const headW = Number(faceHost.dimensions_cm.width);
    const eyeMm = headW < 5.5 ? 6 : headW < 8.5 ? 8 : headW < 12 ? 10 : 12;
    const faceTxt = String(analysis.face_details || "").trim() || `Lắp cặp mắt chốt an toàn ~${eyeMm}mm ở khoảng 60-65% chiều cao ${faceHost.name} trước khi đóng chóp (cách nhau 5-6 mũi, ấn chốt mặt trong thật khít). Thêu viền mí trắng, mũi chữ Y/T và dặm 2 vệt má hồng.`;
    extraSteps.push({
      step: "Hoàn thiện khuôn mặt",
      title: "Gắn mắt chốt & thêu biểu cảm có hồn",
      detail: faceTxt,
      tutorial_id: "face_embroidery",
    });
  }
  if (assemblyMode === "no_sew") {
    for (const p of generatedParts) {
      if (p.rows && p.rows.length) {
        const lastR = p.rows[p.rows.length - 1];
        if (String(lastR.instruction || "").includes("chừa đuôi dài 20cm để khâu ráp")) {
          lastR.instruction = lastR.instruction.replace(
            "cắt sợi chừa đuôi dài 20cm để khâu ráp",
            "cắt sợi và giấu đuôi len gọn vào mặt trong (không cần khâu ráp)"
          );
        }
      }
    }
  }
  return extraSteps;
}

function generateFullProjectJS(analysis, craft = "crochet", yarnId = "milk_cotton_50g", notation = "us", scaleFactor = 1.0, assemblyMode = "no_sew") {
  assemblyMode = String(assemblyMode || "no_sew").trim().toLowerCase() === "separate" ? "separate" : "no_sew";
  const data = window.__LENCRAFT_DATA__;
  const yarn = data.yarn_map[yarnId] || data.yarn_profiles[0];
  const rawParts = analysis.parts || [];
  const generatedParts = rawParts.map((raw, idx) => {
    const scaled = {
      ...raw,
      id: raw.id || `part_${idx + 1}`,
      width_cm: Math.round(Number(raw.width_cm || 8.0) * scaleFactor * 10) / 10,
      height_cm: Math.round(Number(raw.height_cm || 8.0) * scaleFactor * 10) / 10,
      top_width_cm: raw.top_width_cm != null ? Math.round(Number(raw.top_width_cm) * scaleFactor * 10) / 10 : null,
      depth_cm: raw.depth_cm != null ? Math.round(Number(raw.depth_cm) * scaleFactor * 10) / 10 : null,
      pos_3d: Array.isArray(raw.pos_3d) && raw.pos_3d.length === 3
        ? raw.pos_3d.map((v) => Math.round(Number(v) * scaleFactor * 100) / 100)
        : raw.pos_3d || null,
      radial_radius: raw.radial_radius != null ? Math.round(Number(raw.radial_radius) * scaleFactor * 100) / 100 : null,
    };
    return generatePartPatternJS(scaled, craft, yarnId, notation);
  });

  const craftExtraSteps = applyCraftsmanshipAndNoSewJS(generatedParts, analysis, craft, yarn, notation, assemblyMode);

  const colorTotals = {};
  let totalStitches = 0;
  let totalGrams = 0;
  let totalMeters = 0;
  const uniqueStitches = new Set();

  for (const p of generatedParts) {
    totalStitches += p.total_stitches;
    totalGrams += p.yarn_grams;
    totalMeters += p.yarn_meters;
    const breakdown = p.color_breakdown && p.color_breakdown.length
      ? p.color_breakdown
      : [{ color_name: p.color_name, color_hex: p.color_hex, grams: p.yarn_grams, meters: p.yarn_meters }];
    for (const cb of breakdown) {
      const key = `${cb.color_name}|${cb.color_hex}`;
      if (!colorTotals[key]) {
        colorTotals[key] = { color_name: cb.color_name, color_hex: cb.color_hex, grams: 0, meters: 0 };
      }
      colorTotals[key].grams = Math.round((colorTotals[key].grams + cb.grams) * 10) / 10;
      colorTotals[key].meters = Math.round((colorTotals[key].meters + cb.meters) * 10) / 10;
    }
    for (const r of p.rows) {
      for (const st of r.stitches || []) uniqueStitches.add(st);
    }
  }
  for (const es of craftExtraSteps) {
    if (es.tutorial_id) uniqueStitches.add(es.tutorial_id);
  }

  const practiceSequence = [...generatedParts]
    .sort((a, b) => (a._sortKey[0] - b._sortKey[0]) || (a._sortKey[1] - b._sortKey[1]) || (a._sortKey[2] - b._sortKey[2]))
    .map((p) => p.id);
  generatedParts.forEach((p) => delete p._sortKey);

  const assemblySteps = [];
  if (assemblyMode === "no_sew") {
    const joinedNames = generatedParts
      .filter((p) => p.no_sew_target || String(p.attach_note || "").startsWith("🧶") || String(p.attach_note || "").startsWith("🥢"))
      .map((p) => `${p.name} (${p.no_sew_target || "nối trực tiếp"})`);
    if (joinedNames.length) {
      assemblySteps.push({
        step: "Tổng kết nối liền",
        title: "✅ Toàn bộ các bộ phận chính đã gắn liền ngay trong Chart thực hành",
        detail: "Không cần khâu ráp từng mảnh: " + joinedNames.join(" · ") + ".",
        tutorial_id: craft === "crochet" ? "no_sew_join" : "knit_seamless",
      });
    }
    generatedParts.forEach((p) => {
      const r = inferPartRoleJS(p);
      if (p.attach_note && !String(p.attach_note).startsWith("🧶") && !String(p.attach_note).startsWith("🥢") && r !== "body" && r !== "pot") {
        if (!p.attach_note.includes("trung tâm") && !p.attach_note.includes("liền")) {
          assemblySteps.push({ step: "Chi tiết hoàn thiện", title: `Hoàn thiện ${p.name} (${p.quantity}×)`, detail: p.attach_note });
        }
      }
    });
  } else {
    let stepNum = 1;
    for (const p of generatedParts) {
      if (p.attach_note) {
        const stepObj = {
          step: `Bước ráp ${stepNum}`,
          title: `Gắn ${p.name} (${p.quantity}×)`,
          detail: p.attach_note,
        };
        if (p.attach_note.includes("MÓC KẸP") || p.attach_note.includes("NỐI ĐÁY")) stepObj.tutorial_id = "no_sew_join";
        else if (p.attach_note.includes("NỐI CỔ LIỀN")) stepObj.tutorial_id = "neck_continue";
        else if (p.attach_note.includes("Magic Loop") || p.attach_note.includes("khều mũi")) stepObj.tutorial_id = "knit_seamless";
        assemblySteps.push(stepObj);
        stepNum++;
      }
    }
  }
  for (const es of craftExtraSteps) {
    if (assemblyMode === "no_sew" && es.tutorial_id === "neck_continue") continue;
    if (es.tutorial_id === "neck_continue" && assemblySteps.some((a) => a.tutorial_id === "neck_continue")) continue;
    assemblySteps.push(es);
  }
  if (assemblySteps.length === 0) {
    assemblySteps.push({
      step: "Bước hoàn thiện",
      title: "Giấu sợi & tạo dáng",
      detail: "Dùng kim khâu len giấu toàn bộ đuôi sợi vào bên trong thân, nắn nhẹ để sản phẩm cân đối.",
    });
  }

  const estMinutes = Math.max(15, Math.round(totalStitches / 24.0));
  const needsStuffing = generatedParts.some((p) => p.stuffing);
  const materials = [
    { item: craft === "crochet" ? `Kim móc ${yarn.hook_mm} mm` : `Que đan vòng / 2 đầu ${yarn.needle_mm} mm`, detail: `Phù hợp ${yarn.name_vi}` },
    { item: "Kim đánh dấu mũi (Stitch marker)", detail: "1–2 cái để đánh dấu đầu vòng" },
    { item: "Kim khâu len đầu tù & kéo", detail: "Để ráp các chi tiết trang trí và giấu sợi" },
  ];
  if (needsStuffing) {
    materials.push({ item: "Bông gòn bi nhồi thú", detail: `Khoảng ${Math.max(15, Math.round(totalGrams * 0.8))}g` });
  }
  for (const extra of analysis.extra_materials || []) {
    materials.push({ item: extra, detail: "Trang trí hoàn thiện" });
  }

  return {
    project_title: analysis.object_name || "Mẫu len tùy chỉnh",
    category: analysis.category || "Amigurumi / Đồ thủ công",
    confidence: analysis.confidence || 0.9,
    analysis_mode: analysis.analysis_mode || "offline_cv",
    analysis_summary: analysis.summary_vi || "",
    craft,
    craft_vi: craft === "crochet" ? "Móc len (Crochet)" : "Đan len (Knitting)",
    assembly_mode: assemblyMode,
    assembly_mode_vi: assemblyMode === "no_sew" ? "Nối liền không khâu (No-Sew)" : "Móc/Đan rời & khâu ráp",
    notation,
    yarn: {
      id: yarn.id,
      name_vi: yarn.name_vi,
      hook_mm: yarn.hook_mm,
      needle_mm: yarn.needle_mm,
      gauge: `${Math.round(yarn.sts_per_10cm)} mũi × ${Math.round(yarn.rows_per_10cm)} hàng = 10×10 cm`,
    },
    scale_factor: scaleFactor,
    stats: {
      total_parts: generatedParts.reduce((a, p) => a + p.quantity, 0),
      total_stitches: totalStitches,
      total_grams: Math.round(totalGrams * 10) / 10,
      total_meters: Math.round(totalMeters * 10) / 10,
      estimated_minutes: estMinutes,
    },
    color_palette: Object.values(colorTotals),
    materials,
    required_stitches: Array.from(uniqueStitches).sort(),
    practice_sequence: practiceSequence,
    parts: generatedParts,
    assembly_steps: assemblySteps,
  };
}

// --- CLIENT-SIDE CANVAS CV ANALYZER (No backend required!) ---
function nearestYarnColorNameJS(r, g, b) {
  const palette = window.__LENCRAFT_DATA__.yarn_colors;
  let best = "Màu tùy chỉnh";
  let bestD = Infinity;
  for (const [name, [pr, pg, pb]] of palette) {
    const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (d < bestD) {
      bestD = d;
      best = name;
    }
  }
  return best;
}

function rgbToHexJS(r, g, b) {
  return (
    "#" +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

async function analyzeImageClientCV(dataUrl) {
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Không đọc được file ảnh."));
    el.src = dataUrl;
  });

  const maxSide = 260;
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const w = Math.max(64, Math.round(img.width * scale));
  const h = Math.max(64, Math.round(img.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;

  // Multi-zone border prototypes handle skies, house roofs, shelves & corner foliage cleanly
  const bH = Math.max(5, Math.floor(h / 14));
  const bW = Math.max(5, Math.floor(w / 14));
  const mx0 = Math.floor(w * 0.30), mx1 = Math.floor(w * 0.70);
  const my0 = Math.floor(h * 0.28), my1 = Math.floor(h * 0.72);
  const zoneBuckets = [[], [], [], [], [], []];
  const pushZone = (zIdx, p) => {
    const i = p * 4;
    zoneBuckets[zIdx].push([px[i], px[i + 1], px[i + 2]]);
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (y < bH) {
        if (x < mx0) pushZone(0, p);
        else if (x < mx1) pushZone(1, p);
        else pushZone(2, p);
      } else if (y >= h - bH && (x < bW * 2 || x >= w - bW * 2)) {
        pushZone(5, p);
      } else if (y >= my0 && y < my1) {
        if (x < bW) pushZone(3, p);
        else if (x >= w - bW) pushZone(4, p);
      }
    }
  }
  const medianRgb = (arr) => {
    if (!arr.length) return [245, 242, 236];
    const rs = arr.map((c) => c[0]).sort((a, b) => a - b);
    const gs = arr.map((c) => c[1]).sort((a, b) => a - b);
    const bs = arr.map((c) => c[2]).sort((a, b) => a - b);
    const m = Math.floor(rs.length / 2);
    return [rs[m], gs[m], bs[m]];
  };
  const zones = zoneBuckets.filter((b) => b.length > 0).map(medianRgb);

  // Measure inter-zone variance (high variance = busy outdoor/textured background)
  let zoneStd = 0;
  if (zones.length > 1) {
    const zMean = [0, 1, 2].map((ch) => zones.reduce((a, z) => a + z[ch], 0) / zones.length);
    zoneStd = Math.sqrt(
      zones.reduce((a, z) => a + ((z[0] - zMean[0]) ** 2 + (z[1] - zMean[1]) ** 2 + (z[2] - zMean[2]) ** 2) / 3, 0) / zones.length
    );
  }

  // Per-pixel minimum distance to any border zone + center-prior & saturation saliency
  const sal = new Float32Array(w * h);
  const skinMask = new Uint8Array(w * h);
  let maxSal = 1;
  let skinCount = 0;
  let fgCand = 0;

  for (let y = 0; y < h; y++) {
    const dyC = (y - h * 0.46) / (h * 0.38);
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const i = p * 4;
      const r = px[i], g = px[i + 1], b = px[i + 2];

      let minD = Infinity;
      for (const zm of zones) {
        const d = Math.hypot(r - zm[0], g - zm[1], b - zm[2]);
        if (d < minD) minD = d;
      }

      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const satNorm = maxC > 0 ? (maxC - minC) / maxC : 0;
      const dxC = (x - w * 0.50) / (w * 0.38);
      const centerPrior = Math.exp(-(dxC * dxC + dyC * dyC));
      const sVal = minD * (0.42 + 0.78 * centerPrior) * (0.85 + 0.35 * satNorm);
      sal[p] = sVal;
      if (sVal > maxSal) maxSal = sVal;

      const cr = 128 + 0.5 * r - 0.4187 * g - 0.0813 * b;
      const cb = 128 - 0.1687 * r - 0.3313 * g + 0.5 * b;
      const isWarmHue = r > g && (r - b) > 16;
      const isSkin = r > 70 && cr >= 134 && cr <= 176 && cb >= 78 && cb <= 128 && isWarmHue && satNorm >= 0.12 && satNorm <= 0.66;
      if (isSkin) skinMask[p] = 1;
    }
  }

  // Otsu threshold on saliency map
  const hist = new Uint32Array(256);
  for (let p = 0; p < w * h; p++) {
    const bin = Math.min(255, Math.floor((sal[p] / maxSal) * 255));
    hist[bin]++;
  }
  const totalPx = w * h;
  let sumAll = 0;
  for (let k = 0; k < 256; k++) sumAll += k * hist[k];
  let sumB = 0, wB = 0, varMax = -1, otsuBin = 64;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = totalPx - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const varBetween = wB * wF * (mB - mF) ** 2;
    if (varBetween > varMax) {
      varMax = varBetween;
      otsuBin = t;
    }
  }
  const thresh = Math.max(20, (otsuBin / 255) * maxSal);

  let mask = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) {
    if (sal[p] >= thresh) {
      fgCand++;
      if (skinMask[p]) skinCount++;
      else mask[p] = 1;
    }
  }
  const skinRatio = skinCount / Math.max(1, fgCand);
  if (skinRatio <= 0.05) {
    // Re-include if negligible skin overlap
    for (let p = 0; p < w * h; p++) {
      if (sal[p] >= thresh && skinMask[p]) mask[p] = 1;
    }
  }

  // Fast morphological close + open (3x3 radius 2) to smooth yarn stitch mask & break thin leaf tendrils
  const dilateOrErode = (src, dilate, rad = 2) => {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - rad), y1 = Math.min(h - 1, y + rad);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - rad), x1 = Math.min(w - 1, x + rad);
        let hit = dilate ? 0 : 1;
        outer: for (let ny = y0; ny <= y1; ny++) {
          for (let nx = x0; nx <= x1; nx++) {
            const v = src[ny * w + nx];
            if (dilate && v) { hit = 1; break outer; }
            if (!dilate && !v) { hit = 0; break outer; }
          }
        }
        out[y * w + x] = hit;
      }
    }
    return out;
  };
  mask = dilateOrErode(dilateOrErode(mask, true, 2), false, 2);
  mask = dilateOrErode(dilateOrErode(mask, false, 1), true, 1);

  // Connected components: keep central highest-scoring toy component
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  const components = [];
  const minArea = w * h * 0.03;

  for (let p = 0; p < w * h; p++) {
    if (!mask[p] || visited[p]) continue;
    let head = 0, tail = 0;
    queue[tail++] = p;
    visited[p] = 1;
    let sumX = 0, sumY = 0, area = 0;
    let cMinX = w, cMinY = h, cMaxX = 0, cMaxY = 0;
    const pixels = [];
    while (head < tail) {
      const cur = queue[head++];
      const cy = Math.floor(cur / w);
      const cx = cur - cy * w;
      pixels.push(cur);
      area++;
      sumX += cx;
      sumY += cy;
      if (cx < cMinX) cMinX = cx;
      if (cx > cMaxX) cMaxX = cx;
      if (cy < cMinY) cMinY = cy;
      if (cy > cMaxY) cMaxY = cy;
      if (cx > 0 && mask[cur - 1] && !visited[cur - 1]) { visited[cur - 1] = 1; queue[tail++] = cur - 1; }
      if (cx + 1 < w && mask[cur + 1] && !visited[cur + 1]) { visited[cur + 1] = 1; queue[tail++] = cur + 1; }
      if (cy > 0 && mask[cur - w] && !visited[cur - w]) { visited[cur - w] = 1; queue[tail++] = cur - w; }
      if (cy + 1 < h && mask[cur + w] && !visited[cur + w]) { visited[cur + w] = 1; queue[tail++] = cur + w; }
    }
    if (area >= minArea) {
      const distC = Math.hypot((sumX / area - w * 0.5) / w, (sumY / area - h * 0.46) / h);
      const score = area * Math.max(0.2, 1.35 - distC * 1.4);
      components.push({ pixels, area, score, minX: cMinX, maxX: cMaxX, minY: cMinY, maxY: cMaxY });
    }
  }

  const multiObjectDetected = components.length >= 2;
  let minX = Math.round(w * 0.2), maxX = Math.round(w * 0.8), minY = Math.round(h * 0.12), maxY = Math.round(h * 0.84);
  let fgCount = 0;

  if (components.length) {
    components.sort((a, b) => b.score - a.score);
    const best = components[0];
    mask.fill(0);
    for (const cp of best.pixels) mask[cp] = 1;
    fgCount = best.area;
    minX = best.minX; maxX = best.maxX; minY = best.minY; maxY = best.maxY;
  } else {
    mask.fill(0);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) { mask[y * w + x] = 1; fgCount++; }
    }
  }

  const bw = Math.max(1, maxX - minX + 1);
  const bh = Math.max(1, maxY - minY + 1);
  const fillRatio = fgCount / (bw * bh);
  const aspect = bh / bw;

  // Measure 20 vertical slice width ratios across bounding box
  const sliceWidths = [];
  for (let kSl = 0; kSl < 20; kSl++) {
    const r0 = minY + Math.floor((bh * kSl) / 20);
    const r1 = Math.min(maxY, Math.max(r0, minY + Math.floor((bh * (kSl + 1)) / 20) - 1));
    const ws = [];
    for (let y = r0; y <= r1; y++) {
      let lx = -1, rx = -1;
      for (let x = minX; x <= maxX; x++) {
        if (mask[y * w + x]) {
          if (lx === -1) lx = x;
          rx = x;
        }
      }
      if (lx !== -1) ws.push((rx - lx + 1) / bw);
    }
    if (ws.length) {
      ws.sort((a, b) => a - b);
      sliceWidths.push(ws[Math.floor(ws.length / 2)]);
    } else {
      sliceWidths.push(0);
    }
  }

  const bandWidthRatio = (f0, f1) => {
    const i0 = Math.max(0, Math.min(19, Math.floor(f0 * 20)));
    const i1 = Math.max(i0 + 1, Math.min(20, Math.floor(f1 * 20)));
    const vals = sliceWidths.slice(i0, i1).filter((v) => v > 0);
    if (!vals.length) return 0.5;
    vals.sort((a, b) => a - b);
    return vals[Math.floor(vals.length / 2)];
  };

  const topWR = bandWidthRatio(0.08, 0.25);
  const midWR = bandWidthRatio(0.4, 0.6);
  const botWR = bandWidthRatio(0.75, 0.92);

  // Sample eroded interior pixels so sky/foliage halo on border doesn't corrupt yarn palette
  const interiorMask = dilateOrErode(mask, false, 2);
  let interiorCount = 0;
  for (let p = 0; p < w * h; p++) if (interiorMask[p]) interiorCount++;
  const colorMask = interiorCount >= 80 ? interiorMask : mask;
  const colorCount = interiorCount >= 80 ? interiorCount : fgCount;

  const fgSamples = [];
  const step = Math.max(1, Math.floor(colorCount / 800));
  let seen = 0;
  for (let p = 0; p < w * h; p++) {
    if (colorMask[p]) {
      if (seen % step === 0) {
        const i = p * 4;
        fgSamples.push([px[i], px[i + 1], px[i + 2]]);
      }
      seen++;
    }
  }
  if (!fgSamples.length) fgSamples.push([238, 198, 114]);

  const k = Math.min(4, Math.max(1, Math.floor(fgSamples.length / 20) || 1));
  const centers = [
    fgSamples[0],
    fgSamples[Math.floor(fgSamples.length * 0.33)],
    fgSamples[Math.floor(fgSamples.length * 0.66)],
    fgSamples[fgSamples.length - 1],
  ].slice(0, k).map((c) => [...c]);
  const counts = new Array(k).fill(0);
  for (let iter = 0; iter < 10; iter++) {
    const sums = Array.from({ length: k }, () => [0, 0, 0]);
    counts.fill(0);
    for (const s of fgSamples) {
      let bi = 0, bd = Infinity;
      for (let c = 0; c < k; c++) {
        const d = (s[0] - centers[c][0]) ** 2 + (s[1] - centers[c][1]) ** 2 + (s[2] - centers[c][2]) ** 2;
        if (d < bd) { bd = d; bi = c; }
      }
      sums[bi][0] += s[0]; sums[bi][1] += s[1]; sums[bi][2] += s[2];
      counts[bi]++;
    }
    for (let c = 0; c < k; c++) {
      if (counts[c] > 0) centers[c] = [sums[c][0] / counts[c], sums[c][1] / counts[c], sums[c][2] / counts[c]];
    }
  }

  const rawColors = centers
    .map((c, idx) => ({
      rgb: c,
      color_name: nearestYarnColorNameJS(c[0], c[1], c[2]),
      color_hex: rgbToHexJS(c[0], c[1], c[2]),
      ratio: Math.round((counts[idx] / Math.max(1, fgSamples.length)) * 100) / 100,
    }))
    .sort((a, b) => b.ratio - a.ratio);

  const extractedColors = [];
  for (const col of rawColors) {
    if (col.ratio < 0.05 && extractedColors.length >= 1) continue;
    if (extractedColors.some((p) => Math.hypot(col.rgb[0] - p.rgb[0], col.rgb[1] - p.rgb[1], col.rgb[2] - p.rgb[2]) < 28)) continue;
    extractedColors.push(col);
  }
  if (!extractedColors.length) extractedColors.push(rawColors[0]);

  const primary = extractedColors[0];
  const secondary = extractedColors[1] && extractedColors[1].ratio >= 0.08 ? extractedColors[1] : null;
  const tertiary = extractedColors[2] && extractedColors[2].ratio >= 0.07 ? extractedColors[2] : null;
  const isComplexBg = zoneStd > 16 || skinRatio > 0.06;

  // Detect Amigurumi plush silhouette (neck pinch + upper head + chubby pear body)
  const upperW = Math.max(...sliceWidths.slice(2, 7), 0.4);
  const neckPool = sliceWidths.slice(6, 10).filter((v) => v > 0);
  const neckW = neckPool.length ? Math.min(...neckPool) : upperW;
  const lowerW = Math.max(...sliceWidths.slice(10, 17), 0.5);
  const hasNeckPinch = neckW < Math.min(upperW, lowerW) * 0.88 || (topWR < 0.72 * lowerW && botWR > 0.55);
  const isAmigurumiDoll = aspect >= 0.98 && aspect <= 2.15 && hasNeckPinch && (isComplexBg || fillRatio < 0.74);

  // Check bilateral top horn/ear fork anywhere inside x=[0.26..0.72] in top 18%
  const topYEnd = Math.min(maxY, minY + Math.max(3, Math.floor(bh * 0.18)));
  const cStart = minX + Math.floor(bw * 0.26);
  const cEnd = minX + Math.max(Math.floor(bw * 0.26) + 2, Math.floor(bw * 0.72));
  const bandRows = Math.max(1, topYEnd - minY + 1);
  const colCov = [];
  for (let x = minX; x <= maxX; x++) {
    let hits = 0;
    for (let y = minY; y <= topYEnd; y++) hits += mask[y * w + x];
    colCov.push(hits / bandRows);
  }
  let minMidCov = 1, minIdx = Math.floor((cStart - minX + cEnd - minX) * 0.5);
  for (let x = cStart; x < cEnd; x++) {
    const ci = x - minX;
    if (colCov[ci] < minMidCov) { minMidCov = colCov[ci]; minIdx = ci; }
  }
  let leftPeak = 0, rightPeak = 0;
  for (let i = 0; i < minIdx; i++) if (colCov[i] > leftPeak) leftPeak = colCov[i];
  for (let i = minIdx + 1; i < colCov.length; i++) if (colCov[i] > rightPeak) rightPeak = colCov[i];
  const hasTopHorns = isAmigurumiDoll && Math.min(leftPeak, rightPeak) > 0.35 && minMidCov < Math.min(leftPeak, rightPeak) * 0.45;

  const estHeightCm = Math.round(Math.max(4.0, Math.min(18.0, 9.0 * aspect)) * 10) / 10;
  const parts = [];
  let shapeLabel = "";

  if (isAmigurumiDoll) {
    shapeLabel = "Thú bông Amigurumi nhiều khối";
    const regionColor = (y0f, y1f, x0f, x1f) => {
      const ry0 = minY + Math.floor(bh * y0f), ry1 = Math.min(maxY, Math.max(ry0, minY + Math.floor(bh * y1f)));
      const rx0 = minX + Math.floor(bw * x0f), rx1 = Math.min(maxX, Math.max(rx0, minX + Math.floor(bw * x1f)));
      const rs = [], gs = [], bs = [];
      for (let y = ry0; y <= ry1; y++) {
        for (let x = rx0; x <= rx1; x++) {
          const p = y * w + x;
          if (mask[p]) {
            const i = p * 4;
            rs.push(px[i]); gs.push(px[i + 1]); bs.push(px[i + 2]);
          }
        }
      }
      if (rs.length < 8) return null;
      rs.sort((a, b) => a - b); gs.sort((a, b) => a - b); bs.sort((a, b) => a - b);
      const m = Math.floor(rs.length / 2);
      const rgb = [rs[m], gs[m], bs[m]];
      return { rgb, color_name: nearestYarnColorNameJS(rgb[0], rgb[1], rgb[2]), color_hex: rgbToHexJS(rgb[0], rgb[1], rgb[2]) };
    };

    const torsoC = regionColor(0.48, 0.84, 0.22, 0.40) || primary;
    const headC = regionColor(0.16, 0.42, 0.30, 0.70) || torsoC;
    const bellyC = regionColor(0.55, 0.86, 0.40, 0.62);
    const wingC = regionColor(0.38, 0.68, 0.74, 0.98) || regionColor(0.38, 0.68, 0.02, 0.26);
    const hornC = regionColor(0.02, 0.16, 0.22, 0.78) || secondary || torsoC;

    const bodyW = Math.round(Math.max(6.2, Math.min(9.5, 8.2 * Math.max(0.7, lowerW))) * 10) / 10;
    const bodyH = Math.round(Math.max(6.0, estHeightCm * 0.52) * 10) / 10;
    const headW = Math.round(Math.max(5.0, Math.min(8.2, bodyW * (upperW / Math.max(0.45, lowerW)) * 1.1)) * 10) / 10;
    const headH = Math.round(Math.max(4.6, estHeightCm * 0.38) * 10) / 10;
    const bodyY = Math.round(-bodyH * 0.34 * 10) / 10;
    const headY = Math.round((bodyY + bodyH * 0.45 + headH * 0.40) * 10) / 10;

    parts.push({
      id: "main_body", name: "Thân chính dáng quả lê", role: "body", shape: "ellipsoid",
      width_cm: bodyW, height_cm: bodyH, top_taper: 0.74, quantity: 1,
      pos_3d: [0, bodyY, 0], rot_deg: [0, 0, 0],
      color_name: torsoC.color_name, color_hex: torsoC.color_hex,
      open_top: false, stuffing: true, attach_note: "Khối thân dưới phình tròn thuôn nhẹ lên cổ.",
    });
    parts.push({
      id: "head_part", name: "Đầu thú bông", role: "head", join_method: "no_sew_neck", shape: "sphere",
      width_cm: headW, height_cm: headH, quantity: 1,
      pos_3d: [0, headY, 0.2], rot_deg: [0, 0, 0],
      color_name: headC.color_name, color_hex: headC.color_hex,
      open_top: false, stuffing: true, attach_to: "main_body",
      attach_note: "Móc nối tiếp vòng cổ hoặc khâu liền chắc lên đỉnh thân.",
    });

    let bellyFinal = bellyC && Math.hypot(bellyC.rgb[0] - torsoC.rgb[0], bellyC.rgb[1] - torsoC.rgb[1], bellyC.rgb[2] - torsoC.rgb[2]) > 28 ? bellyC : null;
    if (!bellyFinal && secondary) {
      const lumDiff = (secondary.rgb[0] + secondary.rgb[1] + secondary.rgb[2]) - (torsoC.rgb[0] + torsoC.rgb[1] + torsoC.rgb[2]);
      const d = Math.hypot(secondary.rgb[0] - torsoC.rgb[0], secondary.rgb[1] - torsoC.rgb[1], secondary.rgb[2] - torsoC.rgb[2]);
      if (lumDiff > 45 && d > 42) bellyFinal = secondary;
    }
    if (bellyFinal) {
      parts.push({
        id: "belly_patch", name: "Mảng bụng nổi trước", role: "belly", join_method: "sew", shape: "flat_disc",
        width_cm: Math.round(bodyW * 0.56 * 10) / 10, height_cm: Math.round(bodyH * 0.62 * 10) / 10, depth_cm: 1.2,
        quantity: 1, pos_3d: [0, Math.round((bodyY - 0.3) * 10) / 10, Math.round(bodyW * 0.48 * 10) / 10],
        rot_deg: [8, 0, 0], detail_style: "striped",
        color_name: bellyFinal.color_name, color_hex: bellyFinal.color_hex,
        secondary_color_name: "Nâu đậm", secondary_color_hex: "#4A3322",
        open_top: false, stuffing: false, attach_to: "main_body",
        attach_note: "Đặt chính diện trước bụng; thêu hoặc đổi màu sọc ngang nếu mẫu thật có sọc.",
      });
    }

    if (hasTopHorns) {
      parts.push({
        id: "top_appendages", name: "Cặp sừng / tai đỉnh đầu", role: "horn", join_method: "no_sew_crochet_in",
        shape: "cone", width_cm: 1.5, height_cm: 2.8, quantity: 2,
        pos_3d: [Math.round(headW * 0.28 * 10) / 10, Math.round((headY + headH * 0.56) * 10) / 10, 0.1],
        rot_deg: [8, 0, -22], mirror_x: true, curve: "s_up",
        color_name: hornC.color_name, color_hex: hornC.color_hex,
        open_top: true, stuffing: false, attach_to: "head_part",
        attach_note: "Móc thuôn nhọn đính đối xứng trên đỉnh đầu.",
      });
    }

    if (wingC && Math.hypot(wingC.rgb[0] - torsoC.rgb[0], wingC.rgb[1] - torsoC.rgb[1], wingC.rgb[2] - torsoC.rgb[2]) > 42) {
      parts.push({
        id: "side_wings", name: "Đôi cánh sau lưng", role: "wing", join_method: "no_sew_crochet_in",
        shape: "ear_triangle", width_cm: Math.round(bodyW * 0.62 * 10) / 10,
        height_cm: Math.round(bodyH * 0.72 * 10) / 10, depth_cm: 1.0, quantity: 2,
        pos_3d: [Math.round(bodyW * 0.54 * 10) / 10, Math.round((bodyY + bodyH * 0.12) * 10) / 10, Math.round(-bodyW * 0.42 * 10) / 10],
        rot_deg: [0, 22, 0], mirror_x: true,
        color_name: wingC.color_name, color_hex: wingC.color_hex,
        open_top: false, stuffing: false, attach_to: "main_body",
        attach_note: "Khâu hoặc móc kẹp sau vai hướng chếch sang hai bên lưng.",
      });
    }

    parts.push({
      id: "side_arms", name: "Hai tay ngắn trước", role: "arm", join_method: "no_sew_crochet_in",
      shape: "tube_handle", width_cm: 1.8, height_cm: 2.8, quantity: 2,
      pos_3d: [Math.round(bodyW * 0.46 * 10) / 10, Math.round((bodyY + bodyH * 0.16) * 10) / 10, Math.round(bodyW * 0.28 * 10) / 10],
      rot_deg: [-25, 0, 40], mirror_x: true,
      color_name: torsoC.color_name, color_hex: torsoC.color_hex,
      open_top: true, stuffing: true, attach_to: "main_body",
      attach_note: "Móc kẹp hai bên vai.",
    });
    parts.push({
      id: "bottom_legs", name: "Hai chân ngồi dưới", role: "leg", join_method: "no_sew_crochet_in",
      shape: "tube_handle", width_cm: 2.3, height_cm: 3.4, quantity: 2,
      pos_3d: [Math.round(bodyW * 0.34 * 10) / 10, Math.round((bodyY - bodyH * 0.40) * 10) / 10, Math.round(bodyW * 0.32 * 10) / 10],
      rot_deg: [-74, 0, 14], mirror_x: true,
      color_name: torsoC.color_name, color_hex: torsoC.color_hex,
      open_top: true, stuffing: true, attach_to: "main_body",
      attach_note: "Khâu dưới hông hướng ra trước giúp thú ngồi vững.",
    });
  } else if (aspect < 0.62) {
    const shape = fillRatio > 0.68 ? "dome" : "flat_disc";
    shapeLabel = "Khối vòm / đĩa tròn dẹt";
    parts.push({
      id: "main_body", name: "Phần thân chính", shape,
      width_cm: 11.0, height_cm: Math.max(3.5, Math.round(11.0 * aspect * 10) / 10),
      quantity: 1, color_name: primary.color_name, color_hex: primary.color_hex,
      open_top: shape === "dome", stuffing: false,
      attach_note: "Khối chính trích xuất từ đường bao vật thể thấp rộng.",
    });
  } else if (topWR < 0.45 * Math.max(0.2, botWR) && botWR > 0.65) {
    shapeLabel = "Khối chóp nón thuôn đỉnh";
    parts.push({
      id: "main_body", name: "Thân hình nón", shape: "cone",
      width_cm: 9.5, height_cm: estHeightCm,
      quantity: 1, color_name: primary.color_name, color_hex: primary.color_hex,
      open_top: true, stuffing: true,
      attach_note: "Móc từ đỉnh nhọn mở rộng dần xuống đáy.",
    });
  } else if (topWR > botWR * 1.18 && midWR > 0.65) {
    shapeLabel = "Khối chậu / ly loe miệng (Frustum)";
    parts.push({
      id: "main_body", name: "Thân hình thang mở miệng", shape: "frustum",
      width_cm: Math.round(8.5 * (botWR / Math.max(0.3, topWR)) * 10) / 10,
      top_width_cm: 9.5, height_cm: estHeightCm,
      quantity: 1, color_name: primary.color_name, color_hex: primary.color_hex,
      open_top: true, stuffing: false,
      attach_note: "Đáy phẳng chuyển góc BLO và tăng mũi nhẹ lên miệng.",
    });
  } else if (Math.abs(topWR - botWR) < 0.16 && fillRatio > 0.78 && aspect >= 1.05) {
    shapeLabel = "Khối trụ đứng (Cylinder)";
    parts.push({
      id: "main_body", name: "Thân trụ đứng", shape: "cylinder",
      width_cm: 8.8, height_cm: estHeightCm,
      quantity: 1, color_name: primary.color_name, color_hex: primary.color_hex,
      open_top: true, stuffing: false,
      attach_note: "Tạo đáy tròn, dùng hàng BLO dựng thành đứng.",
    });
  } else if (aspect >= 0.8 && aspect <= 1.25 && midWR >= topWR && midWR >= botWR) {
    shapeLabel = "Khối cầu tròn (Sphere)";
    parts.push({
      id: "main_body", name: "Thân khối cầu", shape: "sphere",
      width_cm: 9.0, height_cm: 8.8,
      quantity: 1, color_name: primary.color_name, color_hex: primary.color_hex,
      open_top: false, stuffing: true,
      attach_note: "Tăng giảm mũi đối xứng 6 múi để tạo hình cầu tròn đều.",
    });
  } else {
    const taper = Math.round(Math.max(0.55, Math.min(1.0, topWR / Math.max(0.35, botWR))) * 100) / 100;
    shapeLabel = "Khối bầu dục / thuôn (Ellipsoid)";
    parts.push({
      id: "main_body", name: "Thân bầu dục chính", shape: "ellipsoid",
      width_cm: 8.5, height_cm: estHeightCm, top_taper: taper,
      quantity: 1, color_name: primary.color_name, color_hex: primary.color_hex,
      open_top: false, stuffing: true,
      attach_note: "Khối chính theo tỷ lệ chiều cao/rộng đo từ ảnh chụp.",
    });
  }

  if (!isAmigurumiDoll && secondary) {
    parts.push({
      id: "accent_detail", name: "Chi tiết phối màu phụ", shape: "flat_disc",
      width_cm: Math.round(parts[0].width_cm * 0.55 * 10) / 10, height_cm: 1.0,
      quantity: 1, color_name: secondary.color_name, color_hex: secondary.color_hex,
      open_top: false, stuffing: false, attach_to: "main_body",
      attach_note: "Khâu đắp nổi lên mặt chính để tạo mảng màu thứ 2 như trong ảnh quét.",
    });
  }

  if (!isAmigurumiDoll && fillRatio < 0.66 && aspect >= 0.75) {
    const isVesselBody = parts[0].shape === "cylinder" || parts[0].shape === "frustum";
    const accColor = tertiary || secondary || primary;
    parts.push({
      id: "side_handle",
      name: isVesselBody ? "Quai cầm bên" : "Chi tiết nhô cạnh",
      role: isVesselBody ? "handle" : "arm",
      attach_pos: isVesselBody ? "side_right" : "left_right",
      shape: "tube_handle",
      width_cm: 2.2, height_cm: Math.round(estHeightCm * 0.55 * 10) / 10,
      quantity: isVesselBody ? 1 : 2,
      color_name: accColor.color_name, color_hex: accColor.color_hex,
      open_top: true, stuffing: true, attach_to: "main_body",
      attach_note: "Phát hiện phần nhô ở cạnh đường bao — khâu gắn vào bên hông thân chính.",
    });
  }

  const cleanPalette = extractedColors.map(({ rgb: _rgb, ...rest }) => rest);
  const isComplex = multiObjectDetected || skinRatio > 0.08 || fillRatio < 0.62;
  const confidence = isAmigurumiDoll ? 0.64 : isComplex ? 0.52 : 0.80;
  const complexityNote = isComplex
    ? "⚠️ Lưu ý: Chế độ Offline CV đã lọc nền, tách khung thú bông & rút trích màu cốt lõi, nhưng không nhận diện ngữ nghĩa tinh xảo bằng AI (mõm, mắt biểu cảm, sọc chính xác hoặc đồ vật cầm tay). Hãy nhập Gemini API Key trong ⚙️ Cài đặt để Gemini Vision AI bóc tách từng bộ phận chuẩn xác nhất."
    : "";

  return {
    object_name: isAmigurumiDoll ? "Thú bông ước lượng (Offline CV)" : isComplex ? `Khối ước lượng sơ bộ (${shapeLabel})` : `Quét hình khối (${shapeLabel})`,
    category: "Phân tích hình học trên trình duyệt (Standalone CV)",
    confidence,
    analysis_mode: "offline_cv",
    is_complex_scene: isComplex,
    gemini_warning: complexityNote,
    summary_vi: `Trình phân tích ảnh cục bộ đã lọc nền đa vùng (tỷ lệ H/W = ${aspect.toFixed(2)}, độ lấp đầy = ${Math.round(fillRatio * 100)}%), nhận diện ${cleanPalette.length} màu len chủ đạo và dựng ${parts.length} khối 3D.`,
    vision_metrics: {
      bbox: { x: minX, y: minY, w: bw, h: bh, img_w: w, img_h: h },
      aspect_ratio: Math.round(aspect * 100) / 100,
      fill_ratio: Math.round(fillRatio * 100) / 100,
      extracted_colors: cleanPalette,
    },
    extra_materials: [],
    parts,
  };
}

const VALID_SHAPES_JS = new Set([
  "sphere", "ellipsoid", "cylinder", "frustum", "cone", "dome",
  "flat_disc", "flat_rect", "tube_handle", "ear_triangle",
]);

const DEFAULT_GEMINI_FALLBACKS_JS = ["gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-3.7-flash", "gemini-3.5-flash"];
const GEMINI_MODEL_CACHE_JS = {};
const LAST_WORKING_MODEL_JS = {};

function modelMajorMinorJS(modelId) {
  const m = String(modelId || "").toLowerCase().match(/gemini-(\d+)(?:\.(\d+))?/);
  if (!m) return [0, 0];
  return [parseInt(m[1], 10), m[2] ? parseInt(m[2], 10) : 0];
}

function scoreGeminiModelJS(modelId) {
  const low = modelId.toLowerCase();
  const [major, minor] = modelMajorMinorJS(low);
  const isStandardFamily = low.includes("flash") || low.includes("pro") ? 1 : 0;
  let isStable = /(exp|preview|001|002)/.test(low) ? 0 : 1;
  if (low.includes("-latest")) isStable = 1;
  let tier = 0;
  if (low.includes("flash") && !low.includes("lite")) tier = 3;
  else if (low.includes("flash-lite") || low.includes("lite")) tier = 2;
  else if (low.includes("pro")) tier = 1;
  const isCleanAlias = /^gemini-\d+(?:\.\d+)?-(?:flash|pro|flash-lite)(?:-latest)?$/.test(low) ? 1 : 0;
  return [isStandardFamily, major, minor, tier, isStable, isCleanAlias];
}

function compareScoresDesc(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (b[i] !== a[i]) return b[i] - a[i];
  }
  return 0;
}

async function discoverGeminiModelsJS(apiKey, forceRefresh = false) {
  const cleanKey = (apiKey || "").trim();
  if (!cleanKey) return DEFAULT_GEMINI_FALLBACKS_JS.map((id) => ({ id, display_name: id }));
  const cacheKey = cleanKey.slice(-12);
  const now = Date.now();
  if (!forceRefresh && GEMINI_MODEL_CACHE_JS[cacheKey] && now - GEMINI_MODEL_CACHE_JS[cacheKey].ts < 900000) {
    return GEMINI_MODEL_CACHE_JS[cacheKey].models;
  }

  const resp = await fetchWithTimeoutJS(
    `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cleanKey)}&pageSize=100`,
    {},
    15000
  );
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const data = await resp.json();
  const blocked = ["embedding", "tts", "imagen", "veo", "aqa", "audio", "robotics", "computer-use", "gemma", "bisheng", "learnlm"];
  let models = [];
  for (const item of data.models || []) {
    const raw = String(item.name || "");
    if (!raw.startsWith("models/gemini-")) continue;
    const id = raw.replace("models/", "");
    const low = id.toLowerCase();
    if (blocked.some((b) => low.includes(b))) continue;
    if (!(item.supportedGenerationMethods || []).includes("generateContent")) continue;
    models.push({ id, display_name: item.displayName || id, version: item.version || "" });
  }
  // Drop retired 1.x/2.x entries whenever modern 3.x+ models exist on the account
  const modern = models.filter((m) => modelMajorMinorJS(m.id)[0] >= 3);
  if (modern.length) models = modern;

  models.sort((a, b) => compareScoresDesc(scoreGeminiModelJS(a.id), scoreGeminiModelJS(b.id)));
  const out = models.length ? models : DEFAULT_GEMINI_FALLBACKS_JS.map((id) => ({ id, display_name: id }));
  GEMINI_MODEL_CACHE_JS[cacheKey] = { ts: now, models: out };
  return out;
}

function pickDiverseCandidatesJS(ordered, preferredModel = "auto", maxCount = 6, prioritizeWorking = null) {
  const chosen = [];
  const add = (m) => {
    if (m && !chosen.includes(m) && chosen.length < maxCount) chosen.push(m);
  };
  const pref = (preferredModel || "auto").trim();
  if (pref && pref !== "auto") add(pref);
  else if (prioritizeWorking) add(prioritizeWorking);

  if (ordered.includes("gemini-3.5-flash-lite")) add("gemini-3.5-flash-lite");
  let liteAdded = chosen.includes("gemini-3.5-flash-lite") ? 1 : 0;
  for (const m of ordered) {
    const low = m.toLowerCase();
    if (low.includes("flash-lite") || low.includes("lite")) {
      if (!chosen.includes(m)) {
        add(m);
        liteAdded += 1;
      }
      if (liteAdded >= 2) break;
    }
  }

  let flashAdded = 0;
  for (const m of ordered) {
    const low = m.toLowerCase();
    if (low.includes("flash") && !low.includes("lite")) {
      if (!chosen.includes(m)) {
        add(m);
        flashAdded += 1;
      }
      if (flashAdded >= 2) break;
    }
  }

  for (const m of ordered) {
    if (m.toLowerCase().includes("pro")) {
      add(m);
      break;
    }
  }

  for (const m of ordered) add(m);
  return chosen;
}

async function resolveGeminiCandidatesJS(apiKey, preferredModel = "auto", forceRefresh = false) {
  const cleanKey = (apiKey || "").trim();
  const cacheKey = cleanKey.slice(-12);
  let discovered = [];
  let discoverySucceeded = false;
  try {
    discovered = await discoverGeminiModelsJS(cleanKey, forceRefresh);
    discoverySucceeded = true;
  } catch {
    discovered = DEFAULT_GEMINI_FALLBACKS_JS.map((id) => ({ id, display_name: id }));
  }
  const ordered = [];
  const pref = (preferredModel || "auto").trim();
  if (pref && pref !== "auto") ordered.push(pref);
  else if (cacheKey && LAST_WORKING_MODEL_JS[cacheKey]) ordered.push(LAST_WORKING_MODEL_JS[cacheKey]);
  for (const d of discovered) if (!ordered.includes(d.id)) ordered.push(d.id);
  if (!discoverySucceeded) {
    for (const fb of DEFAULT_GEMINI_FALLBACKS_JS) if (!ordered.includes(fb)) ordered.push(fb);
  }
  return { ordered, discovered };
}

function coerceVec3JS(val, minV, maxV) {
  if (!Array.isArray(val) || val.length !== 3) return null;
  const out = val.map((v) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return NaN;
    return Math.round(Math.max(minV, Math.min(maxV, n)) * 100) / 100;
  });
  return out.some(Number.isNaN) ? null : out;
}

function repairGeminiLayoutJS(partsClean) {
  const body = partsClean.find((p) => p.role === "body") || partsClean[0];
  const head = partsClean.find((p) => p.role === "head" && p !== body) || null;
  const bodyId = body.id;
  const headId = head ? head.id : bodyId;

  for (const p of partsClean) {
    const role = p.role || "part";
    if (p !== body && !p.attach_to) {
      if (["ear", "horn", "snout", "trunk", "crown", "eye"].includes(role)) p.attach_to = headId;
      else p.attach_to = bodyId;
    }
    const pos = p.pos_3d;
    const rot = p.rot_deg;
    const detail = String(p.detail_style || "none").toLowerCase();

    if ((role === "wing" || role === "fin") && pos) {
      if (pos[2] >= 0) pos[2] = Math.round(-Math.max(2.2, body.width_cm * 0.42) * 10) / 10;
      if (!rot || Math.abs(rot[0]) > 35 || Math.abs(rot[2]) > 45) p.rot_deg = [-5, 22, -8];
    }
    if (detail === "pokeball") {
      if (rot && Math.abs(rot[0]) > 25) rot[0] = Math.max(-15, Math.min(15, rot[0]));
      if (pos && pos[2] <= 0) pos[2] = Math.round(body.width_cm * 0.56 * 10) / 10;
    }
    if (role === "belly" && pos) {
      if (pos[2] <= 0) pos[2] = Math.round(body.width_cm * 0.48 * 10) / 10;
      if (!rot) p.rot_deg = [8, 0, 0];
    }
  }
}

function normalizeGeminiAnalysisJS(parsed, latencyMs, modelId, preferredModel, discoveredCount) {
  const validCurves = new Set(["none", "s_up", "tail_up", "trunk", "hug"]);
  const validDetails = new Set(["none", "pokeball", "striped", "two_tone", "cow_spots"]);
  const shapeAliases = {
    wing: "ear_triangle", fin: "ear_triangle", triangle: "ear_triangle", leaf: "ear_triangle",
    horn: "cone", tube: "tube_handle", arm: "tube_handle",
    disc: "flat_disc", oval: "flat_disc", patch: "flat_disc",
    box: "flat_rect", rect: "flat_rect",
  };

  const partsClean = (parsed.parts || []).slice(0, 16).map((p, i) => {
    const rawShape = String(p.shape || "sphere").trim().toLowerCase();
    let shape = shapeAliases[rawShape] || rawShape;
    if (!VALID_SHAPES_JS.has(shape)) shape = "ellipsoid";
    const qty = Math.max(1, Math.min(12, parseInt(p.quantity || 1, 10)));
    const depthCm = p.depth_cm != null ? Math.max(0.5, Math.min(35.0, Number(p.depth_cm))) : null;
    const pos3d = coerceVec3JS(p.pos_3d, -40, 40);
    const rotDeg = coerceVec3JS(p.rot_deg, -180, 180);
    const mirrorX = p.mirror_x != null ? Boolean(p.mirror_x) : (qty === 2 && pos3d != null);
    const rawCurve = String(p.curve || "none").trim().toLowerCase();
    const rawDetail = String(p.detail_style || "none").trim().toLowerCase();

    const roleVal = String(p.role || "part").trim().toLowerCase();
    const validJoins = new Set(["no_sew_neck", "no_sew_crochet_in", "no_sew_radial", "no_sew_surface", "sew"]);
    let rawJoin = String(p.join_method || "").trim().toLowerCase();
    if (!validJoins.has(rawJoin)) {
      if (roleVal === "head") rawJoin = "no_sew_neck";
      else if (p.radial_radius != null || (qty >= 3 && ["leg", "arm", "tentacle", "petal", "fin"].includes(roleVal))) rawJoin = "no_sew_radial";
      else if (["arm", "wing", "fin", "ear", "tail", "leg", "horn", "trunk"].includes(roleVal)) rawJoin = "no_sew_crochet_in";
      else if (["crown", "leaf", "handle", "soil", "stem", "belly", "flesh", "snout", "inner_ear"].includes(roleVal)) rawJoin = "no_sew_surface";
      else rawJoin = "sew";
    }
    const radialRadius = p.radial_radius != null ? Math.round(Math.max(0.2, Math.min(15.0, Number(p.radial_radius))) * 100) / 100 : null;

    return {
      id: String(p.id || `part_${i + 1}`),
      name: String(p.name || `Bộ phận ${i + 1}`),
      role: roleVal,
      attach_pos: String(p.attach_pos || ""),
      join_method: rawJoin,
      shape,
      width_cm: Math.max(1.0, Math.min(35.0, Number(p.width_cm || 7.0))),
      height_cm: Math.max(1.0, Math.min(40.0, Number(p.height_cm || 7.0))),
      depth_cm: depthCm,
      top_width_cm: p.top_width_cm ? Number(p.top_width_cm) : null,
      top_taper: Math.max(0.5, Math.min(1.1, Number(p.top_taper || 1.0))),
      quantity: qty,
      color_name: String(p.color_name || "Màu len chính"),
      color_hex: String(p.color_hex || "#E07A5F"),
      secondary_color_name: p.secondary_color_name ? String(p.secondary_color_name) : null,
      secondary_color_hex: p.secondary_color_hex ? String(p.secondary_color_hex) : null,
      open_top: Boolean(p.open_top != null ? p.open_top : ["cylinder", "frustum", "dome", "tube_handle", "cone"].includes(shape)),
      stuffing: Boolean(p.stuffing != null ? p.stuffing : ["sphere", "ellipsoid", "cone", "ear_triangle", "tube_handle"].includes(shape)),
      attach_to: p.attach_to || null,
      attach_note: String(p.attach_note || ""),
      pos_3d: pos3d,
      rot_deg: rotDeg,
      mirror_x: mirrorX,
      radial_radius: radialRadius,
      face_blush: Boolean(p.face_blush),
      curve: validCurves.has(rawCurve) ? rawCurve : "none",
      detail_style: validDetails.has(rawDetail) ? rawDetail : "none",
    };
  });
  if (partsClean.length === 0) throw new Error("Gemini không trả về bộ phận nào.");
  repairGeminiLayoutJS(partsClean);

  const recAssembly = ["no_sew", "separate"].includes(String(parsed.recommended_assembly || "no_sew").toLowerCase())
    ? String(parsed.recommended_assembly || "no_sew").toLowerCase()
    : "no_sew";

  return {
    object_name: String(parsed.object_name || "Sản phẩm từ ảnh quét"),
    category: String(parsed.category || "Phân tích AI Vision"),
    confidence: Math.max(0.5, Math.min(1.0, Number(parsed.confidence || 0.94))),
    analysis_mode: "gemini_vision",
    recommended_assembly: recAssembly,
    face_details: String(parsed.face_details || ""),
    ai_model: modelId,
    ai_latency_ms: latencyMs,
    ai_auto_selected: (preferredModel || "auto") === "auto",
    available_models_count: discoveredCount,
    summary_vi: String(parsed.summary_vi || "Đã phân tích vật thể bằng Gemini Vision và rã thành các khối len."),
    extra_materials: (parsed.extra_materials || []).slice(0, 6).map(String),
    parts: partsClean,
  };
}

const RETRYABLE_HTTP_JS = new Set([404, 429, 500, 502, 503, 504]);

function splitB64ImageJS(dataUrl) {
  if (dataUrl.startsWith("data:") && dataUrl.includes(",")) {
    const [hdr, body] = dataUrl.split(",", 2);
    return { mime: hdr.split(";")[0].replace("data:", "") || "image/jpeg", b64: body };
  }
  return { mime: "image/jpeg", b64: dataUrl };
}

async function analyzeImageGeminiJS(imageInput, apiKey, craft, preferredModel = "auto") {
  const images = (Array.isArray(imageInput) ? imageInput : [imageInput]).filter(Boolean).slice(0, 4);
  const angleNames = ["Mặt trước", "Mặt bên", "Mặt sau", "Góc trên / chi tiết"];
  const multiHint = images.length > 1
    ? `Người dùng cung cấp ${images.length} góc chụp của CÙNG 1 vật thể (${angleNames.slice(0, images.length).join(", ")}). Hãy đối chiếu cả ${images.length} góc để xác định chiều sâu 3D, chi tiết ẩn phía sau (đuôi, cánh, quai, lưng) và kích thước chính xác. `
    : "";

  const prompt = `Bạn là chuyên gia thiết kế chart móc len (Amigurumi) và dựng hình 3D từ ảnh thật. ${multiHint}Hãy quan sát kỹ ảnh: bỏ qua bàn tay, quần áo người cầm và nền phía sau; chỉ giữ vật thể len (nếu có 2 mẫu giống nhau khác màu, chọn 1 mẫu rõ nhất). BẮT BUỘC rã đầy đủ các đặc điểm nhận dạng cốt lõi đúng tỷ lệ thật: (1) Thân: nếu bụng phình dáng quả lê dùng ellipsoid top_taper=0.65..0.78 quanh [0,-2.5,0]; (2) Đầu chồng khít lên cổ (join_method:'no_sew_neck') và nếu có MÕM nhô tạo riêng khối role:'snout' ở z>đầu*0.42; (3) MẢNG BỤNG khác màu/có sọc ngang (vd Dragonite bụng kem sọc nâu) tạo riêng role:'belly' shape:'flat_disc' pos_3d:[0, thân_y-0.3, thân_width*0.48] rot_deg:[8,0,0] kèm detail_style:'striped' + secondary_color_hex; (4) SỪNG/RÂU/TAI đỉnh đầu (cone curve:'s_up' rot_deg:[8,0,-22] nếu cong); (5) CÁNH/VÂY sau lưng (ear_triangle z<-thân*0.35, rot_deg:[0,22,0] KHÔNG xoay cạnh dọc 90°); (6) ĐUÔI sau đáy (z<-thân*0.48 curve:'tail_up'); (7) Vật cầm tay như Pokeball (z>thân*0.48, rot_deg:[0,0,0], detail_style:'pokeball', tay curve:'hug' rot_deg:[-32,0,35]). Gộp bộ phận đối xứng (tai, râu/sừng, cánh, tay, chân) thành quantity:2, mirror_x:true ở bên +X. Quy ước pos_3d [x,y,z] cm quanh tâm [0,0,0]: +X phải, +Y LÊN TRÊN, +Z MẶT TRƯỚC (-Z sau lưng); rot_deg [rx,ry,rz] độ: với tube_handle tay/chân (đầu R1 ở -Y) dùng rx âm (-25..-75) và rz dương (+12..+45) để bàn chân/tay hướng ra trước và xuôi xuống. Trả về DUY NHẤT JSON hợp lệ (tối đa 16 phần) gồm object_name, category, confidence, recommended_assembly ('no_sew'|'separate'), face_details, summary_vi, extra_materials, parts (id, name, role trong [body,head,snout,belly,ear,inner_ear,horn,wing,fin,eye,trunk,arm,leg,tail,held_item,bow,crown,cap,stem,leaf,handle,pot,soil,flesh,pit,accent], attach_pos, join_method trong [no_sew_neck,no_sew_crochet_in,no_sew_radial,sew], shape trong [sphere,ellipsoid,cylinder,frustum,cone,dome,flat_disc,flat_rect,tube_handle,ear_triangle], width_cm, height_cm, depth_cm, top_width_cm, top_taper, quantity, pos_3d, rot_deg, mirror_x, curve trong [none,s_up,tail_up,trunk,hug], detail_style trong [none,pokeball,striped,two_tone,cow_spots], color_name, color_hex, secondary_color_name, secondary_color_hex, open_top, stuffing, attach_to, attach_note). Kỹ thuật: ${craft}.`;

  const partsPayload = [{ text: prompt }];
  images.forEach((im, idx) => {
    const { mime, b64 } = splitB64ImageJS(im);
    if (images.length > 1) partsPayload.push({ text: `Góc chụp ${idx + 1} (${angleNames[idx]}):` });
    partsPayload.push({ inline_data: { mime_type: mime, data: b64 } });
  });

  const { ordered, discovered } = await resolveGeminiCandidatesJS(apiKey, preferredModel);
  const cacheKey = (apiKey || "").trim().slice(-12);
  const probeList = pickDiverseCandidatesJS(ordered, preferredModel, 6, LAST_WORKING_MODEL_JS[cacheKey] || null);
  let lastError = null;

  for (const modelId of probeList) {
    const t0 = performance.now();
    let resp;
    try {
      resp = await fetchWithTimeoutJS(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${encodeURIComponent(apiKey.trim())}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: partsPayload }],
            generationConfig: { temperature: 0.2, responseMimeType: "application/json" },
          }),
        },
        90000
      );
    } catch (err) {
      lastError = new Error(`Hết thời gian chờ hoặc lỗi mạng (${modelId}): ${err.message || err}`);
      continue;
    }
    if (!resp.ok) {
      let errDetail = `HTTP ${resp.status}`;
      try {
        const errJson = await resp.json();
        if (errJson?.error?.message) errDetail += `: ${errJson.error.message}`;
      } catch {}
      lastError = new Error(`Gemini API (${modelId}) ${errDetail}`);
      if (RETRYABLE_HTTP_JS.has(resp.status)) continue;
      throw lastError;
    }
    const raw = await resp.json();
    const latencyMs = Math.round(performance.now() - t0);
    try {
      const parsed = JSON.parse(raw.candidates[0].content.parts[0].text);
      if (cacheKey) LAST_WORKING_MODEL_JS[cacheKey] = modelId;
      const norm = normalizeGeminiAnalysisJS(parsed, latencyMs, modelId, preferredModel, discovered.length);
      norm.angles_count = images.length;
      return norm;
    } catch {
      lastError = new Error(`Phản hồi từ ${modelId} không đúng JSON.`);
    }
  }
  throw lastError || new Error("Không có model Gemini nào phản hồi thành công.");
}

async function fetchWithTimeoutJS(url, options = {}, timeoutMs = 10000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function probeSingleModelJS(cleanKey, modelId, timeoutMs = 35000) {
  const t0 = performance.now();
  try {
    const resp = await fetchWithTimeoutJS(
      `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${encodeURIComponent(cleanKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: "OK" }] }],
          generationConfig: { temperature: 0 },
        }),
      },
      timeoutMs
    );
    const latencyMs = Math.round(performance.now() - t0);
    if (!resp.ok) {
      let msg = `HTTP ${resp.status}`;
      try {
        const j = await resp.json();
        if (j?.error?.message) msg += `: ${j.error.message}`;
      } catch {}
      return { model: modelId, ok: false, status: resp.status, latency_ms: latencyMs, error: msg };
    }
    await resp.json();
    return { model: modelId, ok: true, status: 200, latency_ms: latencyMs, error: "" };
  } catch (err) {
    const rawMsg = String(err?.message || err || "");
    const errText = err?.name === "AbortError"
      ? `Hết thời gian chờ (${Math.round(timeoutMs / 1000)}s)`
      : rawMsg.toLowerCase().includes("failed to fetch")
      ? "Failed to fetch (mạng/VPN/ad-blocker/CORS)"
      : rawMsg;
    return { model: modelId, ok: false, status: 0, latency_ms: Math.round(performance.now() - t0), error: errText };
  }
}

async function testGeminiKeyJS(apiKey, preferredModel = "auto") {
  const cleanKey = (apiKey || "").trim();
  if (!cleanKey) return { ok: false, error: "Chưa nhập Gemini API Key.", available_models: [], attempts: [] };
  const cacheKey = cleanKey.slice(-12);

  // Fast key check & model list discovery
  let discovered = [];
  try {
    discovered = await discoverGeminiModelsJS(cleanKey, true);
  } catch {
    discovered = DEFAULT_GEMINI_FALLBACKS_JS.map((id) => ({ id, display_name: id }));
  }

  const { ordered } = await resolveGeminiCandidatesJS(cleanKey, preferredModel, false);
  const prefClean = (preferredModel || "auto").trim();
  const probeList = prefClean && prefClean !== "auto"
    ? [prefClean]
    : pickDiverseCandidatesJS(ordered, "auto", 6, LAST_WORKING_MODEL_JS[cacheKey] || null);
  const attempts = [];

  // Probe diverse models in parallel and return the first healthy 200 OK
  return await new Promise((resolve) => {
    let settled = false;
    let remaining = probeList.length;

    probeList.forEach((modelId) => {
      probeSingleModelJS(cleanKey, modelId, 35000).then((res) => {
        attempts.push(res);
        remaining -= 1;
        if (settled) return;

        if (res.ok) {
          settled = true;
          LAST_WORKING_MODEL_JS[cacheKey] = res.model;
          resolve({
            ok: true,
            model: res.model,
            latency_ms: res.latency_ms,
            available_models: discovered.slice(0, 20),
            attempts,
          });
          return;
        }
        if ((res.status === 400 || res.status === 403) && res.error.toLowerCase().includes("api key")) {
          settled = true;
          resolve({
            ok: false,
            error: `${res.model}: ${res.error}`,
            available_models: discovered.slice(0, 20),
            attempts,
          });
          return;
        }
        if (remaining === 0) {
          settled = true;
          const summary = attempts.slice(0, 4).map((a) => `${a.model}: ${a.error}`).join(" | ");
          resolve({
            ok: false,
            error: summary || "Không model nào phản hồi OK.",
            available_models: discovered.slice(0, 20),
            attempts,
          });
        }
      });
    });
  });
}

export function installStandaloneApi() {
  const data = window.__LENCRAFT_DATA__;
  if (!data) return;

  window.__LENCRAFT_LOCAL_API__ = {
    async get(url) {
      if (url === "/api/health") return { status: "ok", has_env_gemini_key: false, standalone: true };
      if (url === "/api/options") return { yarn_profiles: data.yarn_profiles, presets: data.presets_summary, shapes: data.shapes };
      if (url.startsWith("/api/stitches")) return { stitches: data.stitches };
      throw new Error(`Unknown standalone GET ${url}`);
    },
    async post(url, body) {
      if (url === "/api/test-gemini") {
        const res = await testGeminiKeyJS(body.api_key || "", body.ai_model || "auto");
        if (!res.ok) {
          const err = new Error(res.error);
          err.data = res;
          throw err;
        }
        return res;
      }
      if (url === "/api/analyze") {
        let analysis;
        const images = (body.images_base64 || []).filter(Boolean);
        if (!images.length && body.image_base64) images.push(body.image_base64);

        if (body.preset_id) {
          const found = data.presets_full[body.preset_id];
          if (!found) throw new Error(`Preset không tồn tại: ${body.preset_id}`);
          analysis = JSON.parse(JSON.stringify(found));
        } else if (images.length) {
          if (body.prefer_gemini && body.api_key) {
            try {
              analysis = await analyzeImageGeminiJS(images, body.api_key, body.craft || "crochet", body.ai_model || "auto");
              try {
                const cv = await analyzeImageClientCV(images[0]);
                analysis.vision_metrics = cv.vision_metrics;
              } catch {}
            } catch (err) {
              analysis = await analyzeImageClientCV(images[0]);
              analysis.gemini_warning = err.message;
              analysis.angles_count = images.length;
            }
          } else {
            analysis = await analyzeImageClientCV(images[0]);
            if (images.length > 1) {
              try {
                const sideCv = await analyzeImageClientCV(images[1]);
                const sa = sideCv.vision_metrics.aspect_ratio;
                if (sa > 2.2 && analysis.parts.length) {
                  analysis.parts[0].shape = analysis.parts[0].shape === "sphere" ? "flat_disc" : "flat_rect";
                }
              } catch {}
            }
            analysis.angles_count = images.length;
          }
        } else {
          throw new Error("Cần cung cấp ảnh hoặc chọn mẫu thử.");
        }
        const project = generateFullProjectJS(analysis, body.craft || "crochet", body.yarn_id || "milk_cotton_50g", body.notation || "us", Number(body.scale_factor || 1.0), body.assembly_mode || "no_sew");
        return { analysis, project };
      }
      if (url === "/api/regenerate") {
        const project = generateFullProjectJS(body.analysis, body.craft || "crochet", body.yarn_id || "milk_cotton_50g", body.notation || "us", Number(body.scale_factor || 1.0), body.assembly_mode || "no_sew");
        return { project };
      }
      throw new Error(`Unknown standalone POST ${url}`);
    },
  };
}
