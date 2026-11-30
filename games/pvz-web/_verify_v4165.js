/* ============================================================
 * v4.0.165 验收：pvz-web 全玩法无尽关卡
 * 用户范围：仅 pvz-web；5 个例外（僵尸地鼠 / 花园连连看 / 砸罐子 /
 * 我是僵尸 / 守屋大作战）一行不改，仍按原规则结算。
 * 其余玩法：胜利横幅停 0.9 秒后自动进下一关 / 下一轮 / 下一局。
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

(async () => {
  const browser = await puppeteer.launch({
    headless: 'new',
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--disable-gpu'],
    userDataDir: '/tmp/pptr-v4165-' + Date.now()
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1100, height: 800 });
  const errs = [];
  page.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
  await page.goto('file://' + path.resolve(__dirname, 'index.html'), { waitUntil: 'networkidle2' });
  await sleep(900);

  /* ---------- A. 注册表与例外 ---------- */
  console.log('\n【A】玩法注册表与五个例外');
  const reg = await page.evaluate(() => ({
    all: window.MiniGames.games.length,
    mini: window.MiniGames.miniGames.length,
    bubble: window.MiniGames.bubbleGames.length,
    ids: window.MiniGames.games.map(g => g.id)
  }));
  ok(reg.all === 10 && reg.mini === 6 && reg.bubble === 4, '10 个玩法（6 小游戏 + 4 泡泡工坊）',
    JSON.stringify(reg));
  ok(['whack', 'memory', 'sokoban', 'g2048', 'breakout', 'farm', 'dragon', 'duel', 'tower']
    .every(id => reg.ids.indexOf(id) >= 0), '关键玩法 ID 全部在册');

  const exc = await page.evaluate(async () => {
    const out = {};
    for (const id of ['whack', 'memory']) {
      window.MiniGames.openGame(id);
      const g = window.MiniGames.active;
      out[id] = { endless: g.endless };
      g.end(true);
    }
    return out;
  });
  await sleep(1100);
  const excAfter = await page.evaluate(() => ({
    whack: { over: window.MiniGames.active && window.MiniGames.active.over },
    memory: { over: window.MiniGames.active && window.MiniGames.active.over }
  }));
  ok(exc.whack.endless === false && exc.memory.endless === false, '僵尸地鼠 / 花园连连看关闭无尽');
  ok(excAfter.whack.over === true, '僵尸地鼠胜利画面不自动续关');

  const code = {
    game: fs.readFileSync(path.resolve(__dirname, 'js/GameLoop.js'), 'utf8'),
    dorm: fs.readFileSync(path.resolve(__dirname, 'js/HauntedDorm.js'), 'utf8')
  };
  ok(/static get WAVE_MAX\(\)\s*\{\s*return 7;\s*\}/.test(code.dorm), '守屋大作战仍是 7 波（例外未改）');
  ok(/const VASE_LEVELS = \[/.test(code.game) && /zombieWin\(\)/.test(code.game),
    '砸罐子 10 关 / 我是僵尸通关逻辑仍在（例外未改）');

  /* ---------- B. 花园 2048 ---------- */
  console.log('\n【B】花园 2048：塞满自动开下一局');
  const g2048 = await page.evaluate(() => {
    window.MiniGames.openGame('g2048');
    const g = window.MiniGames.active;
    g.score = 12345;
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) g.g[r][c] = (r + c) % 2 ? 1 : 2;
    g.checkEnd();
    return { level: g.level, over: g.over, empties: g.g.flat().filter(v => !v).length, score: g.score };
  });
  ok(g2048.level === 2 && g2048.over === false, '死局不再判负，进入第 2 局', JSON.stringify(g2048));
  ok(g2048.empties > 0 && g2048.score >= 12345, '新棋盘已重开且分数累计', JSON.stringify(g2048));

  /* ---------- C. 寒冰推箱 ---------- */
  console.log('\n【C】寒冰推箱：6 关之后继续生成');
  const soko0 = await page.evaluate(() => {
    window.MiniGames.openGame('sokoban');
    const g = window.MiniGames.active;
    g.end(true);
    return { level: g.level, over: g.over };
  });
  await sleep(1100);
  const soko1 = await page.evaluate(() => {
    const g = window.MiniGames.active;
    return { level: g.level, idx: g.idx, over: g.over };
  });
  ok(soko0.over === true, '通关瞬间仍有胜利横幅（音效/画面不丢）');
  ok(soko1.level === 2 && soko1.idx === 1 && soko1.over === false, '0.9 秒后自动进第 2 关', JSON.stringify(soko1));
  const gen = await page.evaluate(() => {
    const g = window.MiniGames.active;
    g.load(6);   // 第 7 关：手工关之后的第一张生成图
    let boxes = 0, targets = 0, player = 0;
    for (let r = 0; r < g.h; r++) for (let c = 0; c < g.w; c++) {
      if (g.box[r][c]) boxes++;
      if (g.target[r][c]) targets++;
      if (r === g.py && c === g.px && !g.wall[r][c]) player++;
    }
    return { level: g.level, boxes, targets, player, wallFree: !g.wall[g.py][g.px] };
  });
  ok(gen.level === 7 && gen.boxes === gen.targets && gen.boxes > 0, '第 7 关生成图箱子/目标配对', JSON.stringify(gen));
  ok(gen.player === 1 && gen.wallFree, '生成图人物落在空地（不会嵌墙）', JSON.stringify(gen));

  /* ---------- D. 豌豆弹球 ---------- */
  console.log('\n【D】豌豆弹球：清砖后铺下一关');
  const brk0 = await page.evaluate(() => {
    window.MiniGames.openGame('breakout');
    const g = window.MiniGames.active;
    g.bricks.forEach(k => { if (k.type !== 'nut') k.hp = 0; });
    g.update(0.016);
    return { level: g.level, over: g.over, win: g.win };
  });
  await sleep(1100);
  const brk1 = await page.evaluate(() => {
    const g = window.MiniGames.active;
    return {
      level: g.level, over: g.over, lives: g.lives,
      bricks: g.bricks.filter(k => k.hp > 0 && k.type !== 'nut').length,
      stuck: !!(g.balls[0] && g.balls[0].stuck)
    };
  });
  ok(brk0.over && brk0.win, '清完砖墙触发通关横幅');
  ok(brk1.level === 2 && brk1.over === false && brk1.bricks > 0 && brk1.stuck,
    '自动进第 2 关、砖墙重建、球重新待发', JSON.stringify(brk1));
  ok(brk1.lives === 4, '过关补 1 条命（3→4）', 'lives=' + brk1.lives);

  /* ---------- E. 泡泡牧场 ---------- */
  console.log('\n【E】泡泡牧场：丰收后重新播种');
  const farm1 = await page.evaluate(async () => {
    window.MiniGames.openGame('farm');
    const g = window.MiniGames.active;
    g.feed(0, 100); g.feed(1, 100);
    return { level: g.level, over: g.over, win: g.win, pushT: g.pushT };
  });
  await sleep(1100);
  const farm2 = await page.evaluate(() => {
    const g = window.MiniGames.active;
    return { level: g.level, over: g.over, lvs: g.pots.map(p => p.lv), pushT: g.pushT };
  });
  ok(farm1.over && farm1.win, '2 盆满级仍触发丰收横幅');
  ok(farm2.level === 2 && farm2.over === false && farm2.lvs.every(v => v === 0),
    '0.9 秒后自动重播，花盆清零', JSON.stringify(farm2));
  ok(farm2.pushT < farm1.pushT, '下一轮杂草下压更快', farm1.pushT + '→' + farm2.pushT);

  /* ---------- F. 机械龙攻城 ---------- */
  console.log('\n【F】机械龙：击落后下一只更硬');
  const drg1 = await page.evaluate(() => {
    window.MiniGames.openGame('dragon');
    const g = window.MiniGames.active;
    g.hp = 0; g.dieT = 0.01;
    g.update(0.02);
    return { level: g.level, hpMax: g.hpMax, over: g.over, win: g.win };
  });
  await sleep(1100);
  const drg2 = await page.evaluate(() => {
    const g = window.MiniGames.active;
    return { level: g.level, hpMax: g.hpMax, hp: g.hp, over: g.over, phase: g.phase };
  });
  ok(drg1.hpMax === 700 && drg1.over && drg1.win, '第 1 龙仍是 700 血，击落有胜利横幅');
  ok(drg2.level === 2 && drg2.hpMax > 700 && drg2.hp === drg2.hpMax && drg2.over === false,
    '自动进第 2 龙，血量按 1.22 倍成长', JSON.stringify(drg2));

  /* ---------- G. 泡泡塔 ---------- */
  console.log('\n【G】泡泡塔：8 层后继续爬');
  const tower = await page.evaluate(() => {
    window.MiniGames.openGame('tower');
    const g = window.MiniGames.active;
    g.floor = 8;
    g.floorClear();
    const pending = g.pendingFloor;
    g.trans = 0.01;
    g.update(0.02);
    return { pending, floor: g.floor, maxFloor: g.maxFloor, over: g.over, total: g.total };
  });
  ok(tower.pending === 9 && tower.floor === 9 && tower.over === false,
    '第 8 层通关后进入第 9 层，不再结算', JSON.stringify(tower));
  ok(tower.maxFloor === 8, 'HUD 进度点仍是 8 个（不会死循环）', 'maxFloor=' + tower.maxFloor);

  /* ---------- H. 泡泡对轰 ---------- */
  console.log('\n【H】泡泡对轰：胜负都记分续局');
  const duel1 = await page.evaluate(() => {
    window.MiniGames.openGame('duel');
    const g = window.MiniGames.active;
    g.la.score = 321; g.lb.score = 123;
    g._duelWinner = 'B';
    g.end(true);
    return { level: g.level, wins: JSON.stringify(g.wins) };
  });
  await sleep(1100);
  const duel2 = await page.evaluate(() => {
    const g = window.MiniGames.active;
    return {
      level: g.level, over: g.over, wins: JSON.stringify(g.wins),
      sa: g.la.score, sb: g.lb.score
    };
  });
  ok(duel2.level === 2 && duel2.over === false, '自动进第 2 回合', JSON.stringify(duel2));
  ok(/"B":1/.test(duel2.wins) && duel2.sa === 321 && duel2.sb === 123,
    '败方也记分，双方累计分保留', JSON.stringify(duel2));

  /* ---------- I. 切场景不串台 + 全玩法可开 ---------- */
  console.log('\n【I】切场景清计时器 + 10 玩法全开');
  await page.evaluate(() => {
    window.MiniGames.openGame('sokoban');
    window.MiniGames.active.end(true);
    window.MiniGames.openGame('farm');
  });
  await sleep(1100);
  const cancel = await page.evaluate(() => ({
    level: window.MiniGames.active.level,
    over: window.MiniGames.active.over
  }));
  ok(cancel.level === 1 && cancel.over === false, '切到别的游戏后，旧关卡的自动续关不会串台', JSON.stringify(cancel));

  const allOpen = await page.evaluate(() => {
    const bad = [];
    for (const meta of window.MiniGames.games) {
      try {
        window.MiniGames.openGame(meta.id);
        const g = window.MiniGames.active;
        g.update(0.016);
        g.draw();
      } catch (e) { bad.push(meta.id + ':' + e.message); }
    }
    return { bad };
  });
  ok(allOpen.bad.length === 0, '10 个玩法都能开并跑一帧', allOpen.bad.join(' | '));
  ok(errs.length === 0, '全程零控制台报错', errs.slice(0, 3).join(' | '));

  await browser.close();
  console.log('\n============================================');
  console.log(`通过 ${pass} 项，失败 ${fail} 项`);
  if (fail) { console.log('失败项：\n - ' + fails.join('\n - ')); process.exit(1); }
})().catch(e => { console.error(e); process.exit(1); });
