/* ============================================================
 * v4.0.166 验收：寒冰推箱谜题重制
 * ① 28 张谜题全部可解（BFS 求解器逐题实跑）
 * ② 难度分布合理、地图互不重复
 * ③ 第一轮按序、后续洗牌轮换，连续两关不重样
 * ④ R / 点击重开只重摆当前谜题，不掉回第 1 关
 * ⑤ 前 6 个入门关、五个用户例外玩法未动
 * ============================================================ */
const puppeteer = require('/Users/wujun/nexus-hub/node_modules/puppeteer');
const path = require('path');
const fs = require('fs');

let pass = 0, fail = 0;
const fails = [];
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; fails.push(name + (extra ? ' — ' + extra : '')); console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 推箱 BFS：状态 = 玩家位置 + 箱子集合；角死格直接剪枝 */
function solve(rows) {
  const H = rows.length, W = rows[0].length;
  const walls = new Set(), targets = new Set(), boxes = new Set();
  let player = null;
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const ch = rows[r][c], k = r + ',' + c;
    if (ch === '#') walls.add(k);
    if (ch === '.' || ch === '+' || ch === '*') targets.add(k);
    if (ch === '$' || ch === '*') boxes.add(k);
    if (ch === '@' || ch === '+') player = k;
  }
  if (player === null || !boxes.size || boxes.size !== targets.size) return null;
  const free = (r, c) => r >= 0 && r < H && c >= 0 && c < W && !walls.has(r + ',' + c);
  const dead = new Set();
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const k = r + ',' + c;
    if (!free(r, c) || targets.has(k)) continue;
    const u = !free(r - 1, c), d = !free(r + 1, c), l = !free(r, c - 1), rr = !free(r, c + 1);
    if ((u || d) && (l || rr)) dead.add(k);
  }
  const bkey = arr => arr.slice().sort().join('|');
  const targetKey = bkey([...targets]);
  const start = { p: player, b: [...boxes] };
  const skey = st => st.p + '#' + bkey(st.b);
  const q = [start], prev = new Map(), psh = new Map([[skey(start), 0]]);
  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  let head = 0;
  while (head < q.length && psh.size < 200000) {
    const st = q[head++];
    const [pr, pc] = st.p.split(',').map(Number);
    for (const [dr, dc] of dirs) {
      const nr = pr + dr, nc = pc + dc;
      if (!free(nr, nc)) continue;
      const nb = new Set(st.b), nk = nr + ',' + nc;
      let pushed = false;
      if (nb.has(nk)) {
        const br = nr + dr, bc = nc + dc, bk = br + ',' + bc;
        if (!free(br, bc) || nb.has(bk) || dead.has(bk)) continue;
        nb.delete(nk); nb.add(bk); pushed = true;
      }
      const ns = { p: nk, b: [...nb] }, key = skey(ns);
      if (prev.has(key)) continue;
      prev.set(key, skey(st));
      psh.set(key, psh.get(skey(st)) + (pushed ? 1 : 0));
      if (bkey(ns.b) === targetKey) return { pushes: psh.get(key), states: psh.size };
      q.push(ns);
    }
  }
  return null;
}
function mapSig(rows) {
  let s = '';
  for (const row of rows) for (const ch of row) {
    s += (ch === '#' || ch === '.' || ch === '$' || ch === '@' || ch === '*' || ch === '+' || ch === ' ') ? ch : ' ';
  }
  return s;
}
function gridSig(g) {
  let s = '';
  for (let r = 0; r < g.h; r++) for (let c = 0; c < g.w; c++) {
    const wall = g.wall[r][c], target = g.target[r][c], box = g.box[r][c];
    if (wall) s += '#';
    else if (target && box) s += '*';
    else if (target) s += '.';
    else if (box) s += '$';
    else if (r === g.py && c === g.px) s += '@';
    else s += ' ';
  }
  return s;
}

(async () => {
  const browser = await puppeteer.launch({
    headless: 'new',
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--disable-gpu'],
    userDataDir: '/tmp/pptr-v4166-' + Date.now()
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1100, height: 800 });
  const errs = [];
  page.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
  await page.goto('file://' + path.resolve(__dirname, 'index.html'), { waitUntil: 'networkidle2' });
  await sleep(900);

  const pool = await page.evaluate(() => window.MiniGames.sokobanPool || null);
  ok(Array.isArray(pool) && pool.length === 28, '谜题库共 28 关', pool && pool.length);

  console.log('\n【A】逐题求解（BFS）');
  const stats = [];
  if (pool) for (let i = 0; i < pool.length; i++) {
    const rows = pool[i];
    const widths = new Set(rows.map(r => r.length));
    const res = solve(rows);
    stats.push({ i, pushes: res && res.pushes, moves: res && res.states, ok: !!res, widths: widths.size });
  }
  ok(stats.every(s => s.ok), '28 关全部可解', JSON.stringify(stats.filter(s => !s.ok)));
  ok(stats.every(s => s.widths === 1), '每张地图行宽一致');
  const pushes = stats.map(s => s.pushes).filter(Boolean);
  ok(Math.min(...pushes) >= 6 && Math.max(...pushes) >= 15,
    '难度从 6 步爬到 ' + Math.max(...pushes) + ' 步', JSON.stringify(pushes));
  ok(new Set(pushes).size >= 8, '推动步数分布足够分散', JSON.stringify([...new Set(pushes)]));
  const sigs = pool ? pool.map(mapSig) : [];
  ok(new Set(sigs).size === sigs.length, '28 张谜题互不重复');

  console.log('\n【B】关卡号 → 谜题映射');
  const mapped = await page.evaluate(() => {
    const out = [];
    window.MiniGames.openGame('sokoban');
    const g = window.MiniGames.active;
    for (let i = 6; i < 6 + 28 * 2; i++) {
      g.load(i);
      let s = '';
      for (let r = 0; r < g.h; r++) for (let c = 0; c < g.w; c++) {
        const wall = g.wall[r][c], target = g.target[r][c], box = g.box[r][c];
        s += wall ? '#' : target && box ? '*' : target ? '.' : box ? '$' : (r === g.py && c === g.px) ? '@' : ' ';
      }
      out.push({ level: g.level, idx: g.idx, sig: s });
    }
    return out;
  });
  const first = mapped.slice(0, 28), second = mapped.slice(28);
  ok(first.every((m, i) => m.sig === sigs[i]), '第一轮按难度顺序加载 28 关',
    JSON.stringify(first.map((m, i) => m.sig === sigs[i]).filter(v => !v)));
  ok(new Set(first.map(m => m.sig)).size === 28, '第一轮 28 关不重样');
  ok(new Set(second.map(m => m.sig)).size === 28, '第二轮 28 关也不重样');
  ok(second[0].sig !== first[27].sig, '跨轮第一关不接上一轮最后一关');
  ok(first.every(m => m.level === m.idx + 1), '关号与加载序号保持一致');

  console.log('\n【C】重开与自动续关');
  const reset = await page.evaluate(() => {
    const g = window.MiniGames.active;
    g.load(10);
    const before = g.level;
    g.reset();
    return { before, after: g.level, over: g.over, py: g.py, px: g.px };
  });
  ok(reset.before === 11 && reset.after === 11 && reset.over === false,
    '重开保持当前关号', JSON.stringify(reset));
  ok(reset.py >= 0 && reset.px >= 0, '重开后人物位置有效');

  const adv0 = await page.evaluate(() => {
    window.MiniGames.openGame('sokoban');
    const g = window.MiniGames.active;
    g.load(6);
    g.end(true);
    return { level: g.level, over: g.over };
  });
  await sleep(1100);
  const adv1 = await page.evaluate(() => {
    const g = window.MiniGames.active;
    return { level: g.level, idx: g.idx, over: g.over };
  });
  ok(adv0.over === true, '通关瞬间保留胜利横幅');
  ok(adv1.level === 8 && adv1.idx === 7 && adv1.over === false,
    '0.9 秒后自动进下一关', JSON.stringify(adv1));

  console.log('\n【D】入门关与五个例外玩法');
  const intro = await page.evaluate(() => {
    window.MiniGames.openGame('sokoban');
    const g = window.MiniGames.active;
    g.load(0);
    return { count: window.MiniGames.levelCount, w: g.w, h: g.h, steps: g.steps };
  });
  ok(intro.count === 6 && intro.w === 7 && intro.h === 5, '前 6 个入门关仍是原样', JSON.stringify(intro));
  const code = {
    game: fs.readFileSync(path.resolve(__dirname, 'js/GameLoop.js'), 'utf8'),
    dorm: fs.readFileSync(path.resolve(__dirname, 'js/HauntedDorm.js'), 'utf8')
  };
  ok(/static get WAVE_MAX\(\)\s*\{\s*return 7;\s*\}/.test(code.dorm), '守屋大作战仍 7 波');
  ok(/const VASE_LEVELS = \[/.test(code.game) && /zombieWin\(\)/.test(code.game),
    '砸罐子 / 我是僵尸逻辑未动');
  const exc = await page.evaluate(() => {
    window.MiniGames.openGame('whack');
    const a = window.MiniGames.active.endless;
    window.MiniGames.openGame('memory');
    const b = window.MiniGames.active.endless;
    return { a, b };
  });
  ok(exc.a === false && exc.b === false, '僵尸地鼠 / 花园连连看仍是非无尽例外');

  ok(errs.length === 0, '无页面脚本错误', errs.join(' | '));

  console.log('\n===== ' + pass + ' 通过 / ' + fail + ' 失败 =====');
  if (fails.length) console.log(fails.map(f => '  - ' + f).join('\n'));
  await browser.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
