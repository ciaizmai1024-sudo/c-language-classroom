// CodeWorld 原创像素宠物：所有造型都是代码里画出来的方块，不用外部素材、不引用任何第三方形象。
// 三种宠物刻意用不同的几何构造区分：
//   火狸 huoli —— 上窄下宽的火焰三角 + 尖耳 + 右上飘的火焰尾
//   苔球 tanko —— 近圆形的矮胖球 + 头顶嫩芽（阶段越高叶子越多）+ 短粗脚
//   雷叽 leki —— 菱形折面身体 + 单根呆毛电火花 + 折线闪电尾 + 细长高腿
// 三个阶段通过尺寸、部件数量与装饰不同（阶段名由服务端 game.mjs 提供）。
// 姿势（egg/idle/walk/eat/sleep/happy/sad/train/evolve）只改偏移、腿相位、眼睛嘴形与附加物，
// 所以同一种宠物在不同状态下像素集合不同，测试可以直接验证。

export const POSES = Object.freeze([
  'egg',
  'idle',
  'walk',
  'eat',
  'sleep',
  'happy',
  'sad',
  'train',
  'evolve',
]);

/** 场景逻辑网格：所有绘制都在这个网格里按「格」为单位进行，渲染时乘 cell 放大。 */
export const SCENE = Object.freeze({ w: 48, h: 32, ground: 25 });

export const SPECIES_ART = Object.freeze({
  huoli: {
    legs: 'biped',
    stance: 2,
    palette: {
      D: '#7a2f16',
      B: '#d2622f',
      L: '#f3b072',
      A: '#ffd05c',
      W: '#fff6ea',
      P: '#2b1408',
      F: '#5c2a17',
    },
    maps: [
      [
        '...D....D....',
        '..DBD..DBD...',
        '..DBBD.DBBDO.',
        '..DBBBBBOBD..',
        '..DBoWOBmD..A',
        '...DBBBBD..DA..',
        '..DLBBBBLD.DA..',
        '..DLBBBBLDDDA..',
        '..DLLLLLLDD....',
      ],
      [
        '..D......D.....',
        '.DBD....DBD....',
        '.DBBD..DBBD....',
        '.DBBBD.DBBBO...',
        '.DBBBBBDWBBO...',
        '.DBoWWWWmBD..A.',
        '..DLLLLLLBD.DA.',
        '.DLLBBBBBBLDDDA',
        '.DLBBBBBBBLD.DA',
        '.DLBBBBBBBLDDDA',
        '.DLLLLLLLLDD...',
      ],
      [
        '..D........D.....',
        '.DBBD....DBBD....',
        '.DBBBD..DBBBD....',
        '.DBBBBD.DBBBBO...',
        '.DBBBBBBDWBBO..A.',
        '.DBoWWWWWmBD.DDA.',
        '..DLLLLLLLBD.DDA.',
        '.DLLBBBBBBBLDDDA.',
        '.DLBBBBBBBBBLDDA.',
        '.DLBBBBBBBBBLDDA.',
        '.DLBBsBBBsBLDDA..',
        '.DLLLLLLLLLLD....',
      ],
    ],
  },
  tanko: {
    legs: 'stump',
    stance: 3,
    palette: {
      D: '#255231',
      B: '#4f9a5c',
      L: '#9ed6a1',
      A: '#d9e26b',
      W: '#f3fff2',
      P: '#14301a',
      F: '#2c5c39',
    },
    maps: [
      [
        '....A....',
        '...DAD...',
        '...........',
        '..DDBBDD...',
        '.DBBBBBD...',
        '.DBWBWBDD..',
        '.DBBBDmBD..',
        '..DBBBBD...',
        '..DLLLLD...',
      ],
      [
        '....A..A....',
        '...DAD.DAD...',
        '...........',
        '...DDBBDD...',
        '..DBBBBBD...',
        '.DBBBBBBBD..',
        '.DBWBWBBBD..',
        '.DBBBBDmBD..',
        '.DBBBBBBBD..',
        '..DLLLLLLD..',
      ],
      [
        '..A..A..A....',
        '.DAD.DAD.DAD..',
        '............',
        '...DDBBBDD...',
        '..DBBBBBBD...',
        '.DBBBBBBBBD..',
        'DBBWBWBBBBBD.',
        'DBBBBDmBBBBDA.',
        'DBsBBBBBBsBDA.',
        '.DBBBBBBBBD.A..',
        '..DLLLLLLLD....',
      ],
    ],
  },
  leki: {
    legs: 'stilts',
    stance: 2,
    palette: {
      D: '#243f6b',
      B: '#4f7fd1',
      L: '#a9cdf3',
      A: '#f2d64b',
      W: '#f7fbff',
      P: '#101d33',
      F: '#22406e',
    },
    maps: [
      [
        '.....A.....A',
        '....DAD....A',
        '...DBBBBD..AA',
        '..DBBBBBBD..A',
        '..DBoWOBBDAAA',
        '..DBBBBmBD...',
        '...DBBBBD....',
        '..DBBBBBBD...',
        '..DLLLLLLD...',
      ],
      [
        '......A.....AA',
        '.....DAD....AA',
        '....DBBBBD..AA',
        '...DBBBBBBD.A.',
        '..DBsBBBsBD.AA',
        '..DBoWWWBD.AAA',
        '..DBBBBmBD.A.',
        '...DBBBBBD...',
        '..DBBBBBBBD..',
        '..DLLLLLLLD..',
      ],
      [
        '......A......AAA',
        '.....DAD.....AA.',
        '....DBBBBBD..AA.',
        '...DBBBBBBBD.AA.',
        '..DBsBBBBsBD.AA.',
        '..DBoWWWWWBDAAA.',
        '..DBBBBBBmBD.A..',
        '...DBBBBBD....',
        '..DBsBBBBsBD..',
        '..DBBBBBBBBD..',
        '..DLLLLLLLLD..',
      ],
    ],
  },
});

/** 蛋（还未孵化）：三种颜色不同、裂纹随时间变长。 */
export const EGG_MAP = Object.freeze([
  '...DDD...',
  '..DBBBBD.',
  '.DBBBBBBD',
  'DBBsBBBsBD',
  'DBBBBBBBD',
  'DBBsBBBBD',
  'DBBBBBBBD',
  '.DBBBBBD.',
  '..DDDDD..',
]);

const TRANSPARENT = '.';

function colorFor(palette, ch) {
  if (ch === 'o' || ch === 'm') return null; // 锚点：姿势决定怎么画
  return palette[ch] ?? palette.B;
}

function mirrorRows(rows, facing) {
  if (facing >= 0) return rows;
  const width = Math.max(...rows.map((r) => r.length));
  return rows.map((r) => r.padEnd(width, TRANSPARENT).split('').reverse().join(''));
}

/** 姿势参数：整体偏移、腿相位、眼睛/嘴形、附加物列表。 */
export function poseParams(pose, frame) {
  const p = frame % 16;
  const base = {
    dx: 0,
    dy: 0,
    legs: 'stand',
    legPhase: 0,
    eyes: 'open',
    mouth: 'plain',
    extras: [],
    flash: false,
    squash: false,
  };
  switch (pose) {
    case 'egg':
      return {
        ...base,
        legs: 'none',
        dx: [0, 0, 1, 1, 0, 0, -1, -1][frame % 8],
        extras: ['crack', 'shine'],
      };
    case 'idle':
      return {
        ...base,
        dy: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0][p],
        eyes: frame % 120 > 116 ? 'blink' : 'open',
      };
    case 'walk':
      return {
        ...base,
        legs: 'walk',
        legPhase: p,
        dy: p % 4 < 2 ? 0 : -1,
        extras: ['dust'],
      };
    case 'eat':
      return {
        ...base,
        dy: p % 4 < 2 ? 1 : 0,
        legs: 'lean',
        eyes: 'open',
        mouth: p % 4 < 2 ? 'open' : 'plain',
        extras: ['bowl', 'crumb'],
      };
    case 'sleep':
      return {
        ...base,
        legs: 'lie',
        squash: true,
        dy: 1 + (p < 8 ? 0 : 1),
        eyes: 'closed',
        mouth: 'plain',
        extras: ['zzz'],
      };
    case 'happy':
      return {
        ...base,
        dy: -[0, 1, 2, 2, 1, 0, 0, 1, 2, 2, 1, 0, 0, 1, 2, 2][p],
        eyes: 'happy',
        mouth: 'open',
        extras: ['sparkle'],
      };
    case 'sad':
      return {
        ...base,
        dy: 1,
        legs: 'slump',
        eyes: 'sad',
        mouth: 'frown',
        extras: ['tear'],
      };
    case 'train':
      return {
        ...base,
        dx: 1,
        dy: p % 6 < 3 ? 1 : 0,
        legs: 'lunge',
        eyes: 'squint',
        mouth: 'open',
        extras: ['dumbbell', 'sweat'],
      };
    case 'evolve':
      return {
        ...base,
        dy: -[0, 1, 2, 3, 3, 2, 1, 0, 0, 1, 2, 3, 3, 2, 1, 0][p],
        eyes: 'happy',
        mouth: 'open',
        flash: p % 8 === 3 || p % 8 === 4,
        extras: ['aura', 'sparkle'],
      };
    default:
      return base;
  }
}

/** 把 (格坐标, 颜色) 变成 fillRect 的最小绘制器；facing=-1 时整体左右翻转。 */
function makePainter(ctx, { cell, ox, oy, gridW, facing }) {
  const cells = new Map();
  const put = (x, y, color) => {
    const gx = facing < 0 ? gridW - 1 - x : x;
    ctx.fillStyle = color;
    ctx.fillRect(
      Math.round(ox + gx * cell),
      Math.round(oy + y * cell),
      Math.max(1, Math.ceil(cell)),
      Math.max(1, Math.ceil(cell)),
    );
    cells.set(`${gx},${y}`, color);
  };
  const box = (x, y, w, h, color) => {
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) put(x + c, y + r, color);
  };
  return { put, box, cells };
}

function drawEyes(P, anchors, params, palette, x0, y0) {
  const style = params.eyes;
  for (const a of anchors) {
    const x = x0 + a.col;
    const y = y0 + a.row;
    if (style === 'closed' || style === 'blink') {
      P.put(x, y + 1, palette.D);
      P.put(x + 1, y + 1, palette.D);
    } else if (style === 'happy') {
      P.put(x, y + 1, palette.D);
      P.put(x + 1, y, palette.D);
      P.put(x + 2, y + 1, palette.D);
    } else if (style === 'sad') {
      P.put(x, y, palette.W);
      P.put(x + 1, y + 1, palette.P);
      P.put(x, y - 1, palette.D);
    } else if (style === 'squint') {
      P.put(x, y, palette.D);
      P.put(x + 1, y, palette.P);
      P.put(x + 2, y, palette.D);
    } else {
      P.put(x, y, palette.W);
      P.put(x + 1, y, palette.W);
      P.put(x + 1, y, palette.P);
      P.put(x + 1, y + 1, palette.W);
    }
  }
}

function drawMouth(P, anchors, params, palette, x0, y0) {
  for (const a of anchors) {
    const x = x0 + a.col;
    const y = y0 + a.row;
    if (params.mouth === 'open') {
      P.put(x, y, palette.F);
      P.put(x + 1, y, palette.F);
      P.put(x, y + 1, palette.A);
    } else if (params.mouth === 'frown') {
      P.put(x - 1, y, palette.F);
      P.put(x, y + 1, palette.F);
      P.put(x + 1, y, palette.F);
    } else {
      P.put(x, y, palette.F);
      P.put(x + 1, y, palette.F);
    }
  }
}

function drawLegs(P, kind, params, palette, x0, y0, w, groundY) {
  if (params.legs === 'none') return;
  const c = Math.floor(x0 + w / 2);
  const y = groundY;
  if (params.legs === 'lie') {
    P.box(c - 3, y - 1, 3, 1, palette.D);
    P.box(c + 1, y - 1, 3, 1, palette.D);
    return;
  }
  if (kind === 'stump') {
    P.box(c - 3, y - 2, 2, 2, palette.D);
    P.box(c + 1, y - 2, 2, 2, palette.D);
    return;
  }
  if (kind === 'stilts') {
    const a = params.legs === 'walk' ? (params.legPhase % 8 < 4 ? -1 : 1) : 0;
    P.box(c - 3, y - 4, 1, 4, palette.D);
    P.box(c + 2, y - 4, 1, 4, palette.D);
    P.box(c - 4 + a, y - 1, 2, 1, palette.D);
    P.box(c + 2 - a, y - 1, 2, 1, palette.D);
    return;
  }
  // biped
  const swing = params.legs === 'walk' ? (params.legPhase % 8 < 4 ? 1 : -1) : 0;
  const lift = params.legs === 'lunge' ? 1 : 0;
  P.box(c - 3 + swing, y - 3 + lift, 2, 3 - lift, palette.D);
  P.box(c + 1 - swing, y - 3, 2, 3, palette.D);
}

function drawExtras(P, list, params, palette, cx, cy, frame, facing) {
  for (const kind of list) {
    if (kind === 'crack') {
      const n = 1 + (Math.floor(frame / 24) % 3);
      for (let i = 0; i < n * 2; i++) {
        P.put(cx - 2 + i, cy - 3 + (i % 2), palette.D);
      }
    }
    if (kind === 'shine') P.put(cx - 4, cy - 7, palette.W);
    if (kind === 'dust') {
      P.put(cx - 7 - (frame % 3), cy, palette.L);
      P.put(cx - 9 - (frame % 3), cy - 1, palette.L);
    }
    if (kind === 'zzz') {
      const t = Math.floor(frame / 12) % 3;
      P.put(cx + 5 + t, cy - 15 - t * 2, palette.L);
      P.put(cx + 6 + t, cy - 15 - t * 2, palette.L);
      P.put(cx + 4, cy - 13, palette.B);
    }
    if (kind === 'sparkle') {
      const t = Math.floor(frame / 6) % 4;
      P.put(cx + [-8, 7, -6, 9][t], cy - 4 - [3, 6, 9, 5][t], palette.A);
      P.put(cx + [6, -9, 8, -7][t], cy - 8 - [2, 5, 8, 3][t], palette.A);
    }
    if (kind === 'tear') {
      const t = frame % 14;
      P.put(cx - 4, cy - 4 + t, palette.L);
    }
    if (kind === 'sweat') {
      P.put(cx + 6, cy - 6 + (frame % 5), palette.L);
      P.put(cx - 8, cy - 3 + (frame % 7), palette.L);
    }
    if (kind === 'bowl') {
      const dir = facing < 0 ? -1 : 1;
      P.box(cx + 5 * dir, cy - 2, 4, 2, palette.F);
      P.box(cx + 5 * dir, cy - 3, 4, 1, palette.A);
    }
    if (kind === 'crumb') {
      P.put(cx + 6, cy - 4 - (frame % 3), palette.A);
    }
    if (kind === 'dumbbell') {
      const dir = facing < 0 ? -1 : 1;
      P.box(cx + 4 * dir, cy - 6, 1, 3, palette.F);
      P.box(cx + 3 * dir, cy - 7, 1, 2, palette.D);
      P.box(cx + 6 * dir, cy - 7, 1, 2, palette.D);
    }
    if (kind === 'aura') {
      const r = 4 + (Math.floor(frame / 4) % 5);
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        P.put(Math.round(cx + Math.cos(ang) * r), Math.round(cy - 5 + Math.sin(ang) * r), palette.A);
      }
    }
  }
}

/**
 * 画一只宠物（含腿、眼睛、嘴与状态附加物）。
 * ctx 只需实现 fillRect/fillStyle，测试里用记录用的假 ctx 即可验证差异。
 * 返回 { cells: Map<\"x,y\", color>, bounds } 便于测试与调试。
 */
export function drawPet(ctx, opts) {
  const species = SPECIES_ART[opts.species] ? opts.species : 'tanko';
  const art = SPECIES_ART[species];
  const stage = Math.max(1, Math.min(3, opts.stage ?? 1));
  const pose = POSES.includes(opts.pose) ? opts.pose : 'idle';
  const frame = Math.max(0, Math.trunc(opts.frame ?? 0));
  const facing = opts.facing === -1 ? -1 : 1;
  const cell = Math.max(1, opts.cell ?? 4);
  const ox = opts.ox ?? 0;
  const oy = opts.oy ?? 0;
  const gridW = opts.gridW ?? SCENE.w;
  const palette = art.palette;
  const P = makePainter(ctx, { cell, ox, oy, gridW, facing });

  const params = poseParams(pose, frame);
  const rows = mirrorRows(pose === 'egg' ? [...EGG_MAP] : art.maps[stage - 1], facing);
  const w = rows[0].length;
  const h = rows.length;
  const x0 = Math.round((opts.x ?? 24) - w / 2) + params.dx;
  const groundY = (opts.y ?? SCENE.ground) + (params.squash ? 1 : 0);
  const y0 = groundY - h - params.dy;

  const anchors = { eyes: [], mouth: [] };
  rows.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      const ch = row[c];
      if (ch === TRANSPARENT) continue;
      if (ch === 'o') {
        anchors.eyes.push({ col: c, row: r });
        continue;
      }
      if (ch === 'm') {
        anchors.mouth.push({ col: c, row: r });
        continue;
      }
      if (params.squash && r < 1) continue;
      const col = colorFor(palette, ch);
      if (col) P.put(x0 + c, y0 + r, col);
    }
  });

  drawLegs(P, art.legs, params, palette, x0, y0, w, groundY);
  drawEyes(P, anchors.eyes, params, palette, x0, y0);
  drawMouth(P, anchors.mouth, params, palette, x0, y0);
  drawExtras(
    P,
    params.extras,
    params,
    palette,
    Math.round(x0 + w / 2),
    groundY,
    frame,
    facing,
  );

  if (params.flash) {
    for (let r = 0; r < h; r++)
      for (let c = 0; c < w; c++)
        if ((r + c) % 2 === 0) P.put(x0 + c, y0 + r, '#ffffff');
  }

  const xs = [...P.cells.keys()].map((k) => Number(k.split(',')[0]));
  const ys = [...P.cells.keys()].map((k) => Number(k.split(',')[1]));
  return {
    cells: P.cells,
    bounds: {
      x: Math.min(...xs),
      y: Math.min(...ys),
      w: Math.max(...xs) - Math.min(...xs) + 1,
      h: Math.max(...ys) - Math.min(...ys) + 1,
    },
  };
}

/** 房屋背景（纸盒窝 / 小木屋 / 大树屋）：三档用不同几何，纯代码绘制。 */
export function drawRoom(ctx, opts) {
  const house = ['nest', 'cabin', 'treehouse'].includes(opts.house) ? opts.house : 'nest';
  const cell = Math.max(1, opts.cell ?? 4);
  const ox = opts.ox ?? 0;
  const oy = opts.oy ?? 0;
  const gridW = opts.gridW ?? SCENE.w;
  const gridH = opts.gridH ?? SCENE.h;
  const P = makePainter(ctx, { cell, ox, oy, gridW, facing: 1 });
  P.box(0, 0, gridW, SCENE.ground + 1, '#e9f1f8');
  P.box(0, SCENE.ground + 1, gridW, gridH - SCENE.ground - 1, '#c9d8e6');
  for (let x = 0; x < gridW; x += 3) P.put(x, SCENE.ground + 1, '#b7c8d9');
  const wall = (x, y, c) => P.put(x, y, c);
  for (let i = 0; i < 10; i++) wall(2 + i, 4 + (i % 3), '#dfe9f2');
  if (house === 'nest') {
    // 纸盒窝的宽底盘与低矮围边，与封闭木屋/树冠轮廓明确区分。
    P.box(1, SCENE.ground - 4, 20, 4, '#c98f4a');
    P.box(4, SCENE.ground - 6, 12, 6, '#c98f4a');
    P.box(4, SCENE.ground - 7, 12, 1, '#e0aa63');
    P.box(8, SCENE.ground - 4, 4, 4, '#8f5f2c');
    P.box(15, SCENE.ground - 3, 2, 2, '#b07c3c');
  }
  if (house === 'cabin') {
    P.box(2, SCENE.ground - 10, 17, 10, '#c8a37a');
    for (let r = 0; r < 7; r++) P.box(4 + r, SCENE.ground - 12 + r, 12 - r * 2, 1, '#9d7649');
    P.box(8, SCENE.ground - 5, 4, 5, '#7d5a34');
    P.box(14, SCENE.ground - 6, 2, 2, '#eaf2f8');
  }
  if (house === 'treehouse') {
    // 树冠覆盖更大墙面区域，不仅靠少量树叶点缀区分。
    P.box(0, 1, 22, 8, '#5f9a5c');
    P.box(6, SCENE.ground - 12, 3, 12, '#8a6b45');
    for (let r = 0; r < 6; r++) P.box(2 + r, SCENE.ground - 20 + r, 12 - r, 1, '#5f9a5c');
    P.box(4, SCENE.ground - 14, 10, 5, '#c8a37a');
    P.box(8, SCENE.ground - 12, 3, 3, '#7d5a34');
    P.box(16, SCENE.ground - 16, 3, 3, '#6fae66');
  }
  return P.cells;
}
