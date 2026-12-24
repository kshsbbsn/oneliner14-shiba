// Shiba Barista Latte Art Sprint — original flat illustration, rendered by code.
// Stdlib only: own supersampling rasterizer + own PNG encoder (node:zlib).
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";

const SIZE = 1024;
const SS = 3; // supersampling factor for anti-aliasing
const W = SIZE * SS;
const buf = new Uint8Array(W * W * 3);

type Col = [number, number, number, number];
const C = (hex: string, a = 1): Col => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
  a,
];

function blend(i: number, col: Col): void {
  const a = col[3];
  if (a >= 1) {
    buf[i] = col[0]; buf[i + 1] = col[1]; buf[i + 2] = col[2];
  } else if (a > 0) {
    buf[i] = buf[i] * (1 - a) + col[0] * a;
    buf[i + 1] = buf[i + 1] * (1 - a) + col[1] * a;
    buf[i + 2] = buf[i + 2] * (1 - a) + col[2] * a;
  }
}

// Fill every supersampled pixel whose centre (in 1024-space) passes `test`.
function fill(
  x0: number, y0: number, x1: number, y1: number,
  col: Col, test: (x: number, y: number) => boolean,
): void {
  const ix0 = Math.max(0, Math.floor(x0 * SS));
  const iy0 = Math.max(0, Math.floor(y0 * SS));
  const ix1 = Math.min(W - 1, Math.ceil(x1 * SS));
  const iy1 = Math.min(W - 1, Math.ceil(y1 * SS));
  for (let iy = iy0; iy <= iy1; iy++) {
    const y = (iy + 0.5) / SS;
    let i = (iy * W + ix0) * 3;
    for (let ix = ix0; ix <= ix1; ix++, i += 3) {
      if (test((ix + 0.5) / SS, y)) blend(i, col);
    }
  }
}

const rect = (x: number, y: number, w: number, h: number, col: Col) =>
  fill(x, y, x + w, y + h, col, (px, py) => px >= x && px < x + w && py >= y && py < y + h);

function rrect(x: number, y: number, w: number, h: number, r: number, col: Col): void {
  fill(x, y, x + w, y + h, col, (px, py) => {
    const dx = Math.max(x + r - px, 0, px - (x + w - r));
    const dy = Math.max(y + r - py, 0, py - (y + h - r));
    return dx * dx + dy * dy <= r * r;
  });
}

function ellipse(cx: number, cy: number, rx: number, ry: number, col: Col, rot = 0): void {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const ext = Math.max(rx, ry) + 2;
  fill(cx - ext, cy - ext, cx + ext, cy + ext, col, (px, py) => {
    const dx = px - cx, dy = py - cy;
    const u = (dx * cos + dy * sin) / rx;
    const v = (-dx * sin + dy * cos) / ry;
    return u * u + v * v <= 1;
  });
}
const circle = (cx: number, cy: number, r: number, col: Col) => ellipse(cx, cy, r, r, col);

type Pt = [number, number];
function poly(pts: Pt[], col: Col): void {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y);
    x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  fill(x0, y0, x1, y1, col, (px, py) => {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi)
        inside = !inside;
    }
    return inside;
  });
}

// Cubic bezier sampled into a polyline of points.
function bez(p0: Pt, p1: Pt, p2: Pt, p3: Pt, n = 42): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([
      u ** 3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t ** 3 * p3[0],
      u ** 3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t ** 3 * p3[1],
    ]);
  }
  return out;
}
// Closed smooth blob through bezier segments: [start, c1, c2, end, c1, c2, end, ...]
function blob(segs: Pt[], col: Col): void {
  const pts: Pt[] = [];
  for (let i = 0; i + 3 < segs.length; i += 3)
    pts.push(...bez(segs[i], segs[i + 1], segs[i + 2], segs[i + 3]).slice(0, -1));
  poly(pts, col);
}

function distSeg(px: number, py: number, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy || 1;
  let t = ((px - a[0]) * dx + (py - a[1]) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const ex = a[0] + t * dx - px, ey = a[1] + t * dy - py;
  return Math.hypot(ex, ey);
}
// Thick stroked polyline with round caps/joins.
function stroke(pts: Pt[], width: number, col: Col): void {
  const r = width / 2;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r);
    x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r);
  }
  fill(x0, y0, x1, y1, col, (px, py) => {
    for (let i = 0; i + 1 < pts.length; i++)
      if (distSeg(px, py, pts[i], pts[i + 1]) <= r) return true;
    return pts.length === 1 && Math.hypot(px - pts[0][0], py - pts[0][1]) <= r;
  });
}
const arcPts = (cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n = 40): Pt[] => {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return out;
};

// ---------------- palette ----------------
const ink = C("#3a2417");
const cream = C("#fff6e8");
const fur = C("#e8833a");       // shiba orange
const furDark = C("#c9631f");
const furLight = C("#f6a65b");
const muzzle = C("#fdf0dc");
const pink = C("#f2a0a0");
const apron = C("#2e6f6a");     // deep teal apron
const apronDark = C("#24554f");
const bow = C("#c9403d");
const wood = C("#8a5a33");
const woodDark = C("#6f4525");
const steel = C("#c9d2d8");
const steelDark = C("#93a3ad");
const coffee = C("#6b3f22");
const coffeeDark = C("#4e2c15");

// ---------------- background: warm cafe ----------------
{
  const top = C("#f7dfba"), bot = C("#eec493");
  for (let iy = 0; iy < W; iy++) {
    const t = iy / W;
    const col: Col = [
      top[0] + (bot[0] - top[0]) * t,
      top[1] + (bot[1] - top[1]) * t,
      top[2] + (bot[2] - top[2]) * t, 1,
    ];
    for (let ix = 0; ix < W; ix++) blend((iy * W + ix) * 3, col);
  }
}
// arched window behind the dog (soft sage) with frame + muntins
blob([[212, 760], [212, 300], [300, 128], [452, 128],
      [604, 128], [692, 300], [692, 760]], C("#b9d2c0"));
stroke(bez([212, 760], [212, 300], [300, 128], [452, 128]), 16, C("#7d4f2a"));
stroke(bez([452, 128], [604, 128], [692, 300], [692, 760]), 16, C("#7d4f2a"));
stroke([[452, 140], [452, 760]], 10, C("#7d4f2a", 0.75));
stroke([[224, 430], [680, 430]], 10, C("#7d4f2a", 0.55));
// soft daylight blobs in window
circle(330, 300, 90, C("#d8ecd9", 0.55));
circle(580, 250, 70, C("#d8ecd9", 0.45));
circle(520, 560, 110, C("#cfe6d2", 0.4));

// wall shelves with jars & cups (left and right, out of the spotlight)
function shelf(x: number, y: number, w: number): void {
  rrect(x, y, w, 16, 7, woodDark);
  rrect(x + 6, y + 14, w - 12, 8, C("#5d3a1e", 0.5));
}
function jar(x: number, y: number, w: number, h: number, body: Col, fillCol: Col): void {
  rrect(x, y - h, w, h, 12, body);
  rrect(x + 6, y - h + 26, w - 12, h - 34, 8, fillCol);
  rrect(x - 3, y - h - 12, w + 6, 16, 6, woodDark);
  rrect(x + 8, y - h + 8, 10, h - 30, 5, C("#ffffff", 0.35));
}
shelf(36, 330, 190);
jar(58, 330, 52, 96, C("#e8f0ee", 0.9), coffeeDark);
jar(126, 330, 46, 78, C("#e8f0ee", 0.9), C("#b07a45"));
ellipse(196, 306, 24, 18, C("#d96f4e")); // little pot plant
stroke(bez([196, 292], [180, 258], [160, 250], [150, 226]), 9, C("#4d8a52"));
stroke(bez([196, 292], [200, 256], [216, 244], [228, 220]), 9, C("#5da363"));
stroke(bez([196, 292], [192, 260], [188, 240], [190, 214]), 9, C("#4d8a52"));
shelf(798, 330, 190);
jar(826, 330, 50, 92, C("#e8f0ee", 0.9), C("#8a5a33"));
jar(892, 330, 44, 74, C("#e8f0ee", 0.9), coffeeDark);
// stacked cups on right shelf
for (let i = 0; i < 3; i++) {
  const cy = 316 - i * 30;
  poly([[952, cy - 24], [992, cy - 24], [986, cy], [958, cy]], cream);
  ellipse(972, cy - 24, 20, 6, C("#e5d3b3"));
}

// hanging pendant lamps with warm glow
function lamp(x: number, drop: number): void {
  circle(x, drop + 66, 118, C("#ffd98a", 0.28));
  circle(x, drop + 66, 72, C("#ffe6ae", 0.35));
  stroke([[x, 0], [x, drop]], 7, ink);
  poly([[x - 62, drop + 62], [x + 62, drop + 62], [x + 26, drop], [x - 26, drop]], C("#37524e"));
  ellipse(x, drop + 62, 62, 13, C("#2b423e"));
  circle(x, drop + 70, 20, C("#ffedb8"));
  circle(x, drop + 70, 11, C("#fff8dd"));
}
lamp(128, 92);
lamp(896, 92);
lamp(512, 40);

// ---------------- counter ----------------
rect(0, 792, 1024, 232, wood);
rect(0, 792, 1024, 26, C("#a06a3b"));            // counter top surface
rect(0, 818, 1024, 8, woodDark);
for (let i = 0; i < 6; i++) rect(40 + i * 168, 856, 128, 132, C("#7c4f2a")); // front panels
for (let i = 0; i < 6; i++) rrect(52 + i * 168, 868, 104, 108, 8, C("#86582f"));
ellipse(512, 826, 470, 20, C("#000000", 0.10));  // soft shadow under dog/cup zone

// ---------------- Shiba body (behind counter line) ----------------
// torso
blob([[238, 802], [252, 640], [330, 566], [452, 556],
      [574, 566], [652, 640], [666, 802]], fur);
// cream chest
ellipse(452, 700, 118, 96, muzzle);
// apron over chest
blob([[330, 802], [338, 668], [392, 612], [452, 606],
      [512, 612], [566, 668], [574, 802]], apron);
stroke(bez([338, 668], [392, 612], [452, 606], [512, 612]), 7, apronDark);
stroke(bez([512, 612], [566, 668], [574, 740], [574, 802]), 7, apronDark);
stroke(bez([330, 802], [332, 740], [334, 700], [338, 668]), 7, apronDark);
// apron neck straps
stroke([[392, 618], [404, 548]], 20, apronDark);
stroke([[512, 618], [500, 548]], 20, apronDark);
// apron pocket + stitching + a spoon peeking out
rrect(404, 726, 96, 74, 12, apronDark);
rrect(412, 734, 80, 58, 9, apron);
for (let i = 0; i < 6; i++) rect(418 + i * 13, 740, 8, 4, C("#ffd98a"));
stroke([[478, 730], [492, 692]], 8, steelDark);
ellipse(496, 684, 10, 14, steel, 0.5);
// waist tie bow at side
poly([[574, 700], [626, 676], [622, 724]], apronDark);
poly([[574, 700], [620, 736], [592, 752]], apronDark);
circle(574, 702, 13, apronDark);

// left arm resting on counter (viewer left)
stroke(bez([300, 640], [238, 700], [214, 756], [222, 800]), 74, fur);
ellipse(226, 806, 52, 30, muzzle);               // left paw on counter
stroke([[206, 792], [204, 812]], 6, C("#d9b98f"));
stroke([[228, 788], [228, 812]], 6, C("#d9b98f"));
stroke([[250, 792], [252, 812]], 6, C("#d9b98f"));

// tail curl peeking at left side
stroke(arcPts(224, 700, 44, 44, Math.PI * 0.7, Math.PI * 2.3), 36, fur);
stroke(arcPts(224, 700, 44, 44, Math.PI * 1.8, Math.PI * 2.3), 32, muzzle);

// ---------------- head ----------------
// ears (behind head)
poly([[282, 330], [252, 128], [392, 226]], furDark);          // left ear
poly([[622, 330], [652, 128], [512, 226]], furDark);          // right ear
poly([[300, 300], [282, 176], [368, 240]], pink);
poly([[604, 300], [622, 176], [536, 240]], pink);
// head main + cheek fluff
ellipse(452, 402, 212, 196, fur);
poly([[262, 452], [206, 520], [286, 528]], fur);              // cheek tufts
poly([[642, 452], [698, 520], [618, 528]], fur);
poly([[300, 556], [452, 640], [604, 556], [560, 612], [452, 656], [344, 612]], fur);
// forehead lighter patch + fur strokes
ellipse(452, 300, 128, 84, furLight);
stroke(bez([376, 252], [366, 292], [368, 318], [380, 340]), 8, C("#c9631f", 0.55));
stroke(bez([528, 252], [538, 292], [536, 318], [524, 340]), 8, C("#c9631f", 0.55));
stroke(bez([452, 238], [447, 272], [447, 296], [452, 316]), 8, C("#c9631f", 0.55));
// cream muzzle / cheeks
ellipse(452, 500, 142, 104, muzzle);
ellipse(340, 470, 66, 58, muzzle);
ellipse(564, 470, 66, 58, muzzle);
// blush
ellipse(316, 492, 34, 20, pink, -0.3);
ellipse(588, 492, 34, 20, pink, 0.3);
// eyes: narrow focused slits, pupils dropped toward the cup (down-right)
ellipse(366, 428, 30, 17, ink);
ellipse(538, 428, 30, 17, ink);
ellipse(378, 434, 9, 7, C("#ffffff", 0.85));   // glints low-right
ellipse(550, 434, 9, 7, C("#ffffff", 0.85));
stroke(bez([332, 416], [356, 404], [384, 404], [402, 414]), 11, furDark); // heavy lids
stroke(bez([504, 414], [522, 404], [550, 404], [574, 416]), 11, furDark);
// brows angled down toward the middle: deep concentration
stroke(bez([324, 362], [358, 368], [390, 378], [408, 390]), 13, furDark);
stroke(bez([496, 390], [514, 378], [546, 368], [580, 362]), 13, furDark);
// nose + mouth + tongue tip of concentration
ellipse(452, 478, 34, 24, ink);
ellipse(440, 470, 11, 7, C("#6b4a38"));
stroke(bez([452, 500], [452, 522], [436, 534], [416, 530]), 8, ink);
stroke(bez([452, 500], [452, 522], [468, 534], [488, 530]), 8, ink);
// tongue poking out at the side
blob([[486, 528], [516, 520], [532, 540], [522, 574],
      [512, 600], [486, 596], [478, 562]], pink);
stroke(bez([502, 540], [504, 562], [502, 580], [498, 592]), 5, C("#d97b7b"));
// red bowtie at neck
poly([[452, 612], [384, 578], [384, 646]], bow);
poly([[452, 612], [520, 578], [520, 646]], bow);
poly([[452, 612], [384, 578], [404, 612], [384, 646]], C("#a93230"));
circle(452, 612, 19, C("#a93230"));

// ---------------- cup of latte (viewer right, on counter) ----------------
const cupX = 806, cupY = 742;
ellipse(cupX, 856, 148, 26, C("#000000", 0.16));             // shadow
ellipse(cupX, 842, 142, 30, C("#e9dcc4"));                    // saucer
ellipse(cupX, 834, 142, 30, cream);
ellipse(cupX, 834, 104, 20, C("#e5d3b3"));
// cup body
blob([[cupX - 112, cupY], [cupX - 104, cupY + 74], [cupX - 58, cupY + 100], [cupX, cupY + 102],
      [cupX + 58, cupY + 100], [cupX + 104, cupY + 74], [cupX + 112, cupY]], cream);
stroke(arcPts(cupX + 118, cupY + 44, 40, 36, -Math.PI * 0.45, Math.PI * 0.55), 17, cream); // handle
stroke(arcPts(cupX + 118, cupY + 44, 40, 36, -Math.PI * 0.45, Math.PI * 0.55), 6, C("#e0cda6"));
// coffee surface
ellipse(cupX, cupY, 112, 30, coffeeDark);
ellipse(cupX, cupY - 2, 104, 26, coffee);
// latte-art rosetta: cream leaves + heart, readable from above
for (let i = 0; i < 5; i++) {
  const t = i / 4;
  const ly = cupY + 14 - t * 26;
  const spread = 12 + Math.sin(t * Math.PI) * 34;
  ellipse(cupX - spread, ly, 20 - t * 6, 7, cream, -0.5);
  ellipse(cupX + spread, ly, 20 - t * 6, 7, cream, 0.5);
}
stroke([[cupX, cupY + 18], [cupX, cupY - 16]], 7, cream);    // rosetta stem
circle(cupX - 11, cupY - 16, 11, cream);                       // heart top
circle(cupX + 11, cupY - 16, 11, cream);
poly([[cupX - 20, cupY - 12], [cupX + 20, cupY - 12], [cupX, cupY + 8]], cream);

// steam curls
for (const [sx, ph] of [[756, 0], [806, 1.4], [854, 2.6]] as [number, number][]) {
  const pts: Pt[] = [];
  for (let i = 0; i <= 30; i++) {
    const t = i / 30;
    pts.push([sx + Math.sin(t * 5.2 + ph) * 16 * t, cupY - 34 - t * 128]);
  }
  stroke(pts, 11, C("#ffffff", 0.55));
}

// ---------------- pouring arm + steel milk pitcher ----------------
// right arm reaching out (drawn over torso, under pitcher)
stroke(bez([596, 628], [640, 612], [664, 592], [678, 570]), 72, fur);
// pitcher body, tilted so the spout tips toward the cup
poly([[668, 512], [792, 470], [824, 556], [806, 646], [700, 652], [660, 580]], steel);
poly([[668, 512], [792, 470], [806, 520], [684, 560]], C("#e2e9ee")); // bright rim band
ellipse(730, 492, 66, 20, C("#8fa0ab"), -0.32);                // pitcher mouth
ellipse(730, 490, 56, 15, cream, -0.32);                       // milk inside
poly([[792, 470], [848, 512], [824, 556]], steel);             // spout
poly([[792, 470], [848, 512], [812, 528]], C("#e2e9ee"));
stroke(arcPts(664, 566, 42, 52, Math.PI * 0.55, Math.PI * 1.65), 15, steelDark); // handle
stroke(bez([706, 560], [700, 600], [704, 626], [716, 644]), 12, C("#ffffff", 0.5)); // shine
// paw toes wrapped over the handle
ellipse(664, 566, 32, 30, muzzle);
stroke([[648, 546], [644, 570]], 6, C("#d9b98f"));
stroke([[668, 542], [666, 568]], 6, C("#d9b98f"));
stroke([[686, 550], [686, 574]], 6, C("#d9b98f"));
// milk stream from spout tip into the cup centre
stroke(bez([840, 520], [836, 590], [820, 664], [806, cupY - 8]), 13, cream);
stroke(bez([840, 520], [836, 590], [820, 664], [806, cupY - 8]), 5, C("#ffffff"));
circle(cupX, cupY - 6, 12, cream);                             // splash where it lands

// ---------------- counter props ----------------
// croissant on a plate (left)
ellipse(120, 852, 104, 22, C("#000000", 0.14));
ellipse(120, 840, 100, 24, cream);
ellipse(120, 834, 100, 24, C("#f3e7cf"));
for (let i = 0; i < 5; i++) {
  const a = Math.PI * (0.12 + i * 0.19);
  ellipse(120 + Math.cos(a) * 52, 826 - Math.sin(a) * 16, 30 - Math.abs(i - 2) * 5, 20, C("#d99a4e"), a - Math.PI / 2);
}
stroke(arcPts(120, 838, 62, 26, Math.PI * 1.1, Math.PI * 1.9), 7, C("#b97a35"));
// scattered coffee beans
const beans: [number, number, number][] = [
  [640, 862, 0.4], [688, 884, -0.7], [612, 900, 1.1], [936, 884, 0.2],
  [974, 856, -0.5], [352, 884, 0.8], [404, 906, -0.3], [560, 878, 0.5],
];
for (const [bx, by, rot] of beans) {
  ellipse(bx, by, 17, 12, coffeeDark, rot);
  const dx = Math.cos(rot) * 13, dy = Math.sin(rot) * 13;
  stroke(bez([bx - dx, by - dy], [bx - dy * 0.4, by + dx * 0.4], [bx + dy * 0.4, by - dx * 0.4], [bx + dx, by + dy]), 4, C("#2e1a0c"));
}
// small potted plant right edge
poly([[946, 792], [1006, 792], [994, 852], [958, 852]], C("#c96f4a"));
rrect(940, 776, 72, 22, 8, C("#b55f3c"));
stroke(bez([976, 778], [958, 736], [936, 724], [922, 694]), 10, C("#4d8a52"));
stroke(bez([976, 778], [982, 732], [996, 714], [1008, 686]), 10, C("#5da363"));
stroke(bez([976, 778], [974, 738], [970, 712], [976, 684]), 10, C("#4d8a52"));
ellipse(920, 690, 16, 10, C("#5da363"), -0.7);
ellipse(1010, 682, 16, 10, C("#4d8a52"), 0.7);
ellipse(976, 678, 12, 18, C("#6cb573"));

// warm vignette
for (let iy = 0; iy < W; iy += 2) {
  for (let ix = 0; ix < W; ix += 2) {
    const dx = ix / W - 0.5, dy = iy / W - 0.46;
    const d = Math.hypot(dx, dy);
    if (d > 0.52) {
      const a = Math.min(0.22, (d - 0.52) * 0.55);
      for (let oy = 0; oy < 2; oy++)
        for (let ox = 0; ox < 2; ox++)
          blend(((iy + oy) * W + ix + ox) * 3, C("#5a3418", a));
    }
  }
}

// ---------------- downsample + PNG encode ----------------
const raw = Buffer.alloc(SIZE * (1 + SIZE * 3));
for (let y = 0; y < SIZE; y++) {
  const row = y * (1 + SIZE * 3);
  raw[row] = 0; // filter: none
  for (let x = 0; x < SIZE; x++) {
    let r = 0, g = 0, b = 0;
    for (let oy = 0; oy < SS; oy++)
      for (let ox = 0; ox < SS; ox++) {
        const i = ((y * SS + oy) * W + x * SS + ox) * 3;
        r += buf[i]; g += buf[i + 1]; b += buf[i + 2];
      }
    const o = row + 1 + x * 3, n = SS * SS;
    raw[o] = Math.round(r / n); raw[o + 1] = Math.round(g / n); raw[o + 2] = Math.round(b / n);
  }
}

const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0); ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; ihdr[9] = 2; // 8-bit truecolor
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

let out = "./entry.png";
try {
  mkdirSync("/output", { recursive: true });
  writeFileSync("/output/entry.png", png);
  out = "/output/entry.png";
} catch {
  writeFileSync("./entry.png", png);
}
console.log(`wrote ${out} (${png.length} bytes, ${SIZE}x${SIZE})`);
