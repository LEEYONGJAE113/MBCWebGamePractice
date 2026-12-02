'use strict';

// =====================================================
// 증강 손바닥치기 - AI 상대 싱글 로그라이크
// 조작: → 밀치기 / ← 피하기 / Space(홀드) 정신집중
// =====================================================

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = canvas.width;
const H = canvas.height;
const GROUND = 440;
const FONT = '"Malgun Gothic", "Apple SD Gothic Neo", sans-serif';

// ---------- 이미지 (VARCO 이미지가 있으면 사용, 없으면 도형으로 대체) ----------
// 모든 캐릭터 이미지는 "오른쪽을 바라보는" 방향으로 만들면 됨. 상대는 자동 좌우반전.
const IMG_STATES = ['idle', 'windup', 'push', 'dodge', 'focus', 'hit', 'down'];
const images = {};
function loadImage(key, src) {
  const img = new Image();
  img.onload = () => { images[key] = img; };
  img.src = src;
}
loadImage('background', 'assets/images/background.png');
for (const who of ['player', 'enemy']) {
  for (const s of IMG_STATES) loadImage(`${who}_${s}`, `assets/images/${who}_${s}.png`);
}

// ---------- 규칙 / 밸런스 수치 ----------
const RULES = {
  maxBalance: 100,
  whiffPenalty: 6,        // 밀었는데 상대가 피하면 내 균형 감소
  whiffStagger: 0.2,      // 헛밀었을 때 잠깐 휘청
  focusVulnMult: 2.0,     // 정신집중 중 밀리면 피해 배율
  dodgeWindow: 0.3,       // 피하기 판정 시간
  dodgeCooldown: 0.8,
  staggerTime: 0.25,      // 밀렸을 때 행동 불가 시간
  pushAnimTime: 0.18,
  // 집중력: 정신집중에만 쓰는 별도 자원. 총량을 작게 잡아서
  // 집중으로 되찾는 균형이 자연 감소를 따라잡지 못하게 함 (판이 늘어지지 않도록)
  mindMax: 50,            // 집중력 총량 (가득 차 있으면 1.25초 집중 → 균형 약 22 회복)
  mindStart: 50,          // 스테이지 시작 시 집중력 (가득 참)
  mindDrain: 40,          // 정신집중 중 초당 집중력 소모
  mindRecover: 1.2,       // 집중 안 할 때 초당 회복 (0→50 약 42초, 균형으로 치면 초당 약 0.5)
  mindMinStart: 15,       // 정신집중 시작에 필요한 최소 집중력
  focusBuffMinTime: 0.6,  // [집중 각성] 발동에 필요한 최소 집중 시간
  focusBuffDuration: 3,
  focusBuffMult: 1.35,
  introTime: 1.4,
  roundEndTime: 1.6,
};

// 플레이어 기본 스탯
const PLAYER_BASE = {
  atk: 12,          // 공격력 (밀치기 피해)
  atkSpeed: 1.0,    // 공격속도 (쿨타임 = 1 / atkSpeed 초)
  decay: 1.5,       // 균형 자연 감소 (초당)
  hitTaken: 1.0,    // 밀렸을 때 받는 피해 배율
  focusRegen: 18,   // 정신집중 회복량 (초당)
  windup: 0.28,     // 밀치기 준비 동작 시간
  counterDmg: 0,    // 회피 성공 시 상대 추가 피해
  focusBuff: false, // 집중 각성 보유 여부
};

// ---------- 스테이지(상대) ----------
// dodge: 플레이어 밀치기를 피할 확률 / aggro: 공격 성향 / think: 판단 간격(초)
const STAGES = [
  { name: '동네 꼬마',   color: '#7fb069', atk: 8,  atkSpeed: 0.7,  decay: 1.2, hitTaken: 1.15, focusRegen: 12, windup: 0.6,  dodge: 0.10, aggro: 0.45, think: [0.6, 1.1] },
  { name: '체육부장',    color: '#e0a458', atk: 10, atkSpeed: 0.8,  decay: 1.3, hitTaken: 1.1,  focusRegen: 14, windup: 0.55, dodge: 0.18, aggro: 0.55, think: [0.5, 1.0] },
  { name: '씨름 유망주', color: '#c8553d', atk: 13, atkSpeed: 0.8,  decay: 1.3, hitTaken: 0.95, focusRegen: 15, windup: 0.52, dodge: 0.22, aggro: 0.6,  think: [0.45, 0.9] },
  { name: '태권도 사범', color: '#5c80bc', atk: 12, atkSpeed: 1.05, decay: 1.4, hitTaken: 1.0,  focusRegen: 16, windup: 0.46, dodge: 0.32, aggro: 0.65, think: [0.4, 0.8] },
  { name: '스모 연습생', color: '#9b5de5', atk: 18, atkSpeed: 0.7,  decay: 1.4, hitTaken: 0.8,  focusRegen: 16, windup: 0.5,  dodge: 0.2,  aggro: 0.7,  think: [0.4, 0.8] },
  { name: '무술 고수',   color: '#2a9d8f', atk: 15, atkSpeed: 1.15, decay: 1.5, hitTaken: 0.9,  focusRegen: 18, windup: 0.42, dodge: 0.42, aggro: 0.7,  think: [0.35, 0.7] },
  { name: '손바닥의 신', color: '#e63946', atk: 18, atkSpeed: 1.25, decay: 1.5, hitTaken: 0.85, focusRegen: 20, windup: 0.38, dodge: 0.5,  aggro: 0.8,  think: [0.3, 0.6] },
];

// ---------- 증강 ----------
// unique: true 인 증강은 한 번만 획득 가능
const AUGMENTS = [
  { id: 'atk',     name: '근력 단련',   desc: '공격력 +25%',                        apply: s => { s.atk *= 1.25; } },
  { id: 'spd',     name: '빠른 손',     desc: '공격속도 +20%',                      apply: s => { s.atkSpeed *= 1.2; } },
  { id: 'decay',   name: '강인한 하체', desc: '균형 자연 감소 -30%',                apply: s => { s.decay *= 0.7; } },
  { id: 'guard',   name: '단단한 중심', desc: '밀렸을 때 균형 감소 -15%',           apply: s => { s.hitTaken *= 0.85; } },
  { id: 'counter', name: '반격의 달인', desc: '회피 성공 시 상대 균형 10 추가 감소', apply: s => { s.counterDmg += 10; } },
  { id: 'heavy',   name: '묵직한 일격', desc: '공격속도 -45%, 공격력 +80%', unique: true, apply: s => { s.atkSpeed *= 0.55; s.atk *= 1.8; } },
  { id: 'rapid',   name: '연타의 달인', desc: '공격속도 +80%, 공격력 -40%', unique: true, apply: s => { s.atkSpeed *= 1.8; s.atk *= 0.6; } },
  { id: 'zen',     name: '집중 각성',   desc: '정신집중 0.6초 이상 후 3초간 공격력·공격속도 +35%', unique: true, apply: s => { s.focusBuff = true; } },
];

// ---------- 게임 상태 ----------
const game = {
  scene: 'title',     // title / fight / augment / gameover / victory
  phase: 'intro',     // fight 내부: intro / play / end
  timer: 0,
  stage: 0,
  playerStats: null,
  augments: [],
  player: null,
  enemy: null,
  ai: null,
  winner: null,
  choices: [],
  choiceIdx: 1,
  floats: [],
  shake: 0,
  time: 0,
};

const keys = { space: false, spaceLock: false };

function rand(a, b) { return a + Math.random() * (b - a); }

// ---------- 파이터 ----------
function createFighter(stats, isPlayer, name, color, x, dir) {
  return {
    stats, isPlayer, name, color, x, dir,
    balance: RULES.maxBalance,
    windup: 0, cooldown: 0,
    dodgeTimer: 0, dodgeCd: 0,
    stagger: 0,
    focusing: false, focusTime: 0,
    mind: RULES.mindStart,
    buffTimer: 0,
    pushAnim: 0, hitAnim: 0,
    down: false,
  };
}

function effAtk(f) { return f.stats.atk * (f.buffTimer > 0 ? RULES.focusBuffMult : 1); }
function effSpd(f) { return f.stats.atkSpeed * (f.buffTimer > 0 ? RULES.focusBuffMult : 1); }
function canAct(f) { return !f.down && f.windup <= 0 && f.stagger <= 0 && f.dodgeTimer <= 0; }

function startAttack(att, def) {
  if (!canAct(att) || att.cooldown > 0) return false;
  endFocus(att, true);
  att.windup = att.stats.windup;
  att.cooldown = Math.max(att.stats.windup + 0.1, 1 / effSpd(att));
  if (att.isPlayer) aiOnPlayerAttack();
  return true;
}

function startDodge(f) {
  if (!canAct(f) || f.dodgeCd > 0) return false;
  endFocus(f, true);
  f.dodgeTimer = RULES.dodgeWindow;
  f.dodgeCd = RULES.dodgeCooldown;
  return true;
}

function startFocus(f) {
  if (!canAct(f) || f.focusing) return;
  if (f.mind < RULES.mindMinStart) return; // 집중력 부족
  f.focusing = true;
  f.focusTime = 0;
}

function endFocus(f, allowBuff) {
  if (!f.focusing) return;
  if (allowBuff && f.stats.focusBuff && f.focusTime >= RULES.focusBuffMinTime) {
    f.buffTimer = RULES.focusBuffDuration;
    addFloat(f, '각성!', '#ffd166');
  }
  f.focusing = false;
  f.focusTime = 0;
}

function resolveAttack(att, def) {
  att.pushAnim = RULES.pushAnimTime;
  if (def.down) return;

  if (def.dodgeTimer > 0) {
    // 회피 성공 → 공격자가 헛힘
    att.balance -= RULES.whiffPenalty;
    att.stagger = RULES.whiffStagger;
    addFloat(def, '회피!', '#8ecae6');
    addFloat(att, `-${RULES.whiffPenalty}`, '#ff8c8c', 30);
    if (def.stats.counterDmg > 0) {
      att.balance -= def.stats.counterDmg;
      addFloat(att, `반격 -${def.stats.counterDmg}`, '#ffb703', 60);
    }
  } else {
    // 밀치기 적중
    const wasFocusing = def.focusing;
    let dmg = effAtk(att) * def.stats.hitTaken;
    if (wasFocusing) dmg *= RULES.focusVulnMult;
    def.balance -= dmg;
    def.windup = 0;          // 준비 중이던 밀치기 취소
    endFocus(def, false);    // 집중 끊김 (각성 없음)
    def.stagger = RULES.staggerTime;
    def.hitAnim = 0.25;
    addFloat(def, `-${Math.round(dmg)}`, '#ff5c5c');
    if (wasFocusing) addFloat(def, '집중 중 피격!', '#ff5c5c', 30);
    game.shake = Math.min(14, 4 + dmg * 0.4);
  }
}

function updateFighter(f, opp, dt) {
  if (f.down) return;
  f.cooldown = Math.max(0, f.cooldown - dt);
  f.dodgeCd = Math.max(0, f.dodgeCd - dt);
  f.dodgeTimer = Math.max(0, f.dodgeTimer - dt);
  f.stagger = Math.max(0, f.stagger - dt);
  f.buffTimer = Math.max(0, f.buffTimer - dt);
  f.pushAnim = Math.max(0, f.pushAnim - dt);
  f.hitAnim = Math.max(0, f.hitAnim - dt);

  // 균형 자연 감소
  f.balance -= f.stats.decay * dt;

  // 정신집중: 집중력을 소모해 균형 회복, 집중력이 바닥나면 자동 종료
  if (f.focusing) {
    f.focusTime += dt;
    f.balance = Math.min(RULES.maxBalance, f.balance + f.stats.focusRegen * dt);
    f.mind -= RULES.mindDrain * dt;
    if (f.mind <= 0) {
      f.mind = 0;
      endFocus(f, true);
    }
  } else {
    f.mind = Math.min(RULES.mindMax, f.mind + RULES.mindRecover * dt);
  }

  // 밀치기 준비 → 판정
  if (f.windup > 0) {
    f.windup -= dt;
    if (f.windup <= 0) {
      f.windup = 0;
      resolveAttack(f, opp);
    }
  }
}

// ---------- AI ----------
function createAI(cfg) {
  return { cfg, think: rand(cfg.think[0], cfg.think[1]), dodgeAt: null, focusLeft: 0 };
}

// 플레이어가 밀치기를 시작하면 확률적으로 회피 예약
function aiOnPlayerAttack() {
  const ai = game.ai, e = game.enemy, p = game.player;
  if (!ai || e.down) return;
  if (Math.random() < ai.cfg.dodge) {
    ai.dodgeAt = Math.max(0, p.windup - rand(0.03, 0.22));
  }
}

function updateAI(dt) {
  const ai = game.ai, e = game.enemy, p = game.player;
  if (e.down || p.down) return;

  if (ai.dodgeAt !== null) {
    ai.dodgeAt -= dt;
    if (ai.dodgeAt <= 0) {
      ai.dodgeAt = null;
      startDodge(e);
    }
  }

  if (e.focusing) {
    ai.focusLeft -= dt;
    if (ai.focusLeft <= 0 || e.balance >= RULES.maxBalance - 1) endFocus(e, true);
    return;
  }

  ai.think -= dt;
  if (ai.think > 0) return;
  ai.think = rand(ai.cfg.think[0], ai.cfg.think[1]);

  // 플레이어가 집중 중이면 노림
  if (p.focusing && e.cooldown <= 0 && Math.random() < 0.85) {
    startAttack(e, p);
    return;
  }
  // 균형이 낮으면 정신집중
  if (e.balance < 45 && p.windup <= 0 && Math.random() < 0.45) {
    startFocus(e);
    if (e.focusing) ai.focusLeft = rand(0.6, 1.5);
    return;
  }
  if (e.cooldown <= 0 && Math.random() < ai.cfg.aggro) startAttack(e, p);
}

// ---------- 흐름 ----------
function startRun() {
  game.playerStats = { ...PLAYER_BASE };
  game.augments = [];
  game.stage = 0;
  startStage();
}

function startStage() {
  const cfg = STAGES[game.stage];
  game.player = createFighter(game.playerStats, true, '나', '#f4f1de', 400, 1);
  game.enemy = createFighter({
    atk: cfg.atk, atkSpeed: cfg.atkSpeed, decay: cfg.decay, hitTaken: cfg.hitTaken,
    focusRegen: cfg.focusRegen, windup: cfg.windup, counterDmg: 0, focusBuff: false,
  }, false, cfg.name, cfg.color, 560, -1);
  game.ai = createAI(cfg);
  game.scene = 'fight';
  game.phase = 'intro';
  game.timer = RULES.introTime;
  game.floats = [];
  game.winner = null;
  keys.spaceLock = true; // 이전 화면에서 누르던 스페이스 무시
}

function openAugment() {
  const pool = AUGMENTS.filter(a => !(a.unique && game.augments.includes(a.id)));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  game.choices = pool.slice(0, 3);
  game.choiceIdx = 1;
  game.scene = 'augment';
}

function pickAugment() {
  const a = game.choices[game.choiceIdx];
  a.apply(game.playerStats);
  game.augments.push(a.id);
  startStage();
}

function updateFight(dt) {
  const p = game.player, e = game.enemy;

  if (game.phase === 'intro') {
    game.timer -= dt;
    if (game.timer <= 0) game.phase = 'play';
    return;
  }

  if (game.phase === 'end') {
    p.pushAnim = Math.max(0, p.pushAnim - dt);
    e.pushAnim = Math.max(0, e.pushAnim - dt);
    game.timer -= dt;
    if (game.timer <= 0) {
      if (game.winner === 'player') {
        game.stage++;
        if (game.stage >= STAGES.length) game.scene = 'victory';
        else openAugment();
      } else {
        game.scene = 'gameover';
      }
    }
    return;
  }

  // 플레이어 정신집중 (스페이스 홀드)
  if (keys.space && !keys.spaceLock) startFocus(p);
  else if (p.focusing) endFocus(p, true);

  updateAI(dt);
  updateFighter(p, e, dt);
  updateFighter(e, p, dt);

  for (const f of [p, e]) {
    if (!f.down && f.balance <= 0) {
      f.balance = 0;
      f.down = true;
      f.windup = 0;
      f.focusing = false;
    }
  }
  if (e.down || p.down) {
    game.winner = e.down ? 'player' : 'enemy';
    game.phase = 'end';
    game.timer = RULES.roundEndTime;
  }
}

// ---------- 입력 ----------
window.addEventListener('keydown', ev => {
  if ([' ', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(ev.key)) ev.preventDefault();
  if (ev.key === ' ') keys.space = true;
  if (ev.repeat) return;

  switch (game.scene) {
    case 'title':
      if (ev.key === ' ') startRun();
      break;
    case 'fight':
      if (game.phase !== 'play') break;
      if (ev.key === 'ArrowRight') startAttack(game.player, game.enemy);
      else if (ev.key === 'ArrowLeft') startDodge(game.player);
      break;
    case 'augment':
      if (ev.key === 'ArrowLeft') game.choiceIdx = (game.choiceIdx + 2) % 3;
      else if (ev.key === 'ArrowRight') game.choiceIdx = (game.choiceIdx + 1) % 3;
      else if (ev.key === ' ') pickAugment();
      break;
    case 'gameover':
    case 'victory':
      if (ev.key === ' ') startRun();
      break;
  }
});
window.addEventListener('keyup', ev => {
  if (ev.key === ' ') {
    keys.space = false;
    keys.spaceLock = false;
  }
});
window.addEventListener('blur', () => { keys.space = false; });

// ---------- 연출 ----------
function addFloat(f, text, color, yOffset = 0) {
  game.floats.push({ text, color, x: f.x + rand(-15, 15), y: GROUND - 220 - yOffset, life: 1 });
}

function updateFloats(dt) {
  for (const fl of game.floats) { fl.life -= dt; fl.y -= 40 * dt; }
  game.floats = game.floats.filter(fl => fl.life > 0);
  game.shake = Math.max(0, game.shake - 40 * dt);
}

// ---------- 그리기 ----------
function text(str, x, y, size, color, align = 'center', weight = 'bold') {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}

function wrapText(str, x, y, maxW, lineH, size, color) {
  ctx.font = `${size}px ${FONT}`;
  const words = str.split(' ');
  let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > maxW && line) {
      text(line, x, y, size, color, 'center', 'normal');
      line = w;
      y += lineH;
    } else line = test;
  }
  if (line) text(line, x, y, size, color, 'center', 'normal');
}

function drawBackground() {
  if (images.background) {
    const img = images.background;
    const s = Math.max(W / img.width, H / img.height);
    ctx.drawImage(img, (W - img.width * s) / 2, (H - img.height * s) / 2, img.width * s, img.height * s);
    return;
  }
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2b2d42');
  g.addColorStop(1, '#3d405b');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#6b4f3a';
  ctx.fillRect(0, GROUND, W, H - GROUND);
  ctx.fillStyle = '#7d5c43';
  for (let x = 0; x < W; x += 80) ctx.fillRect(x, GROUND, 2, H - GROUND);
  ctx.fillStyle = '#a07855';
  ctx.fillRect(0, GROUND, W, 4);
}

function poseOf(f) {
  if (f.down) return 'down';
  if (f.hitAnim > 0) return 'hit';
  if (f.dodgeTimer > 0) return 'dodge';
  if (f.windup > 0) return 'windup';
  if (f.pushAnim > 0) return 'push';
  if (f.focusing) return 'focus';
  return 'idle';
}

function line(x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function drawStickman(f, lean, arm) {
  ctx.lineCap = 'round';
  ctx.strokeStyle = f.color;
  ctx.lineWidth = 11;
  const hipX = lean * 0.35, hipY = -75;
  const shX = lean, shY = -140;
  line(-16, 0, hipX, hipY);
  line(16, 0, hipX, hipY);
  line(hipX, hipY, shX, shY);

  // 팔 (뒤쪽 팔 먼저)
  const handX = shX + 28 + 48 * arm, handY = -128;
  ctx.lineWidth = 8;
  ctx.globalAlpha = 0.7;
  line(shX, shY + 6, handX - 4, handY + 12);
  ctx.globalAlpha = 1;
  line(shX, shY + 6, handX, handY);

  // 손바닥
  ctx.fillStyle = '#ffd6a5';
  ctx.fillRect(handX - 3, handY - 14, 10, 26);

  // 머리
  ctx.fillStyle = f.color;
  ctx.beginPath();
  ctx.arc(shX, -165, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#222';
  ctx.beginPath();
  ctx.arc(shX + 10, -170, 3.5, 0, Math.PI * 2);
  ctx.fill();
}

function drawFighter(f) {
  const pose = poseOf(f);
  const prefix = f.isPlayer ? 'player' : 'enemy';
  const img = images[`${prefix}_${pose}`] || images[`${prefix}_idle`];

  let lean = 0, arm = 0.45, shakeX = 0;
  switch (pose) {
    case 'windup': lean = -6; arm = 0.1; break;
    case 'push': lean = 16; arm = 1; break;
    case 'dodge': lean = -24; arm = 0.25; break;
    case 'hit': lean = -14; shakeX = (Math.random() - 0.5) * 6; break;
    case 'focus': arm = 0.2; break;
  }
  const ratio = f.balance / RULES.maxBalance;
  const wobble = f.down ? 0 : Math.sin(game.time * 7 + (f.isPlayer ? 0 : 1.7)) * (1 - ratio) * 0.14;

  // 그림자
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(f.x, GROUND + 4, 45, 9, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(f.x + shakeX, GROUND);
  ctx.scale(f.dir, 1);
  ctx.rotate(f.down ? -1.35 : wobble);

  // 정신집중 오라
  if (f.focusing) {
    const pulse = 0.5 + Math.sin(game.time * 10) * 0.2;
    ctx.fillStyle = `rgba(142, 202, 230, ${0.25 * pulse + 0.1})`;
    ctx.beginPath();
    ctx.ellipse(0, -100, 70, 120, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // 각성 오라
  if (f.buffTimer > 0) {
    ctx.strokeStyle = 'rgba(255, 209, 102, 0.8)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, -100, 62, 112, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (img) {
    const h = 230, w = img.width * h / img.height;
    ctx.drawImage(img, -w / 2 + lean, -h, w, h);
  } else {
    drawStickman(f, lean, arm);
  }
  ctx.restore();

  // 상대 밀치기 예고 표시
  if (!f.isPlayer && f.windup > 0) {
    text('!', f.x, GROUND - 225, 44, '#ff4d4d');
  }
}

function drawBar(x, y, w, h, ratio, color, fromRight) {
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
  ctx.fillStyle = '#444';
  ctx.fillRect(x, y, w, h);
  const fw = w * Math.max(0, Math.min(1, ratio));
  ctx.fillStyle = color;
  ctx.fillRect(fromRight ? x + w - fw : x, y, fw, h);
}

function balanceColor(r) {
  if (r > 0.5) return '#57cc99';
  if (r > 0.25) return '#ffd166';
  return '#ef476f';
}

function drawCooldowns(f) {
  const x = f.x - 40, y = GROUND + 22;
  const atkMax = Math.max(f.stats.windup + 0.1, 1 / effSpd(f));
  drawBar(x, y, 80, 6, 1 - f.cooldown / atkMax, '#f4a261');
  drawBar(x, y + 11, 80, 6, 1 - f.dodgeCd / RULES.dodgeCooldown, '#8ecae6');
  if (f.isPlayer) {
    text('밀치기', x - 6, y + 3, 11, '#f4a261', 'right', 'normal');
    text('피하기', x - 6, y + 14, 11, '#8ecae6', 'right', 'normal');
  }
}

function drawHUD() {
  const p = game.player, e = game.enemy;
  const pr = p.balance / RULES.maxBalance, er = e.balance / RULES.maxBalance;
  drawBar(30, 46, 370, 24, pr, balanceColor(pr), false);
  drawBar(560, 46, 370, 24, er, balanceColor(er), true);
  // 집중력 게이지 (정신집중을 시작할 수 없으면 회색)
  const mindColor = f => (!f.focusing && f.mind < RULES.mindMinStart) ? '#6c757d' : '#8ecae6';
  const mw = RULES.mindMax * 2.2; // 총량이 작으면 게이지도 짧게
  drawBar(30, 76, mw, 8, p.mind / RULES.mindMax, mindColor(p), false);
  drawBar(930 - mw, 76, mw, 8, e.mind / RULES.mindMax, mindColor(e), true);
  text('집중력', 38 + mw, 80, 12, '#8ecae6', 'left', 'normal');
  text('집중력', 922 - mw, 80, 12, '#8ecae6', 'right', 'normal');

  text(`나  ${Math.ceil(p.balance)}`, 32, 28, 18, '#fff', 'left');
  text(`${Math.ceil(e.balance)}  ${e.name}`, 928, 28, 18, '#fff', 'right');
  text(`STAGE ${game.stage + 1} / ${STAGES.length}`, W / 2, 40, 20, '#ffd166');
  if (p.buffTimer > 0) text(`각성 ${p.buffTimer.toFixed(1)}s`, 32, 102, 15, '#ffd166', 'left');

  drawCooldowns(p);
  drawCooldowns(e);

  // 보유 증강
  if (game.augments.length) {
    const names = game.augments.map(id => AUGMENTS.find(a => a.id === id).name);
    text(`증강: ${names.join(', ')}`, 20, H - 46, 13, '#ddd', 'left', 'normal');
  }
  text('→ 밀치기    ← 피하기    Space(홀드) 정신집중', W / 2, H - 18, 15, '#bbb', 'center', 'normal');
}

function drawFloats() {
  for (const fl of game.floats) {
    ctx.globalAlpha = Math.max(0, Math.min(1, fl.life * 1.5));
    text(fl.text, fl.x, fl.y, 22, fl.color);
  }
  ctx.globalAlpha = 1;
}

function dim(alpha = 0.65) {
  ctx.fillStyle = `rgba(0,0,0,${alpha})`;
  ctx.fillRect(0, 0, W, H);
}

function statsLine() {
  const s = game.playerStats;
  return `공격력 ${s.atk.toFixed(1)}   공격속도 ${s.atkSpeed.toFixed(2)}   균형감소 ${s.decay.toFixed(2)}/s   피격배율 ${(s.hitTaken * 100).toFixed(0)}%` +
    (s.counterDmg ? `   반격 ${s.counterDmg}` : '');
}

function drawTitle() {
  drawBackground();
  dim(0.5);
  text('증강 손바닥치기', W / 2, 150, 64, '#ffd166');
  text('발은 고정, 손바닥으로 밀고 피해서 상대의 균형을 무너뜨려라', W / 2, 220, 20, '#eee', 'center', 'normal');
  text('→  밀치기', W / 2, 290, 20, '#f4a261');
  text('←  피하기 (상대가 헛밀면 균형이 깎임)', W / 2, 322, 20, '#8ecae6');
  text('Space 홀드  정신집중 (집중력을 써서 균형 회복, 대신 밀리면 2배 피해)', W / 2, 354, 20, '#bde0fe');
  const blink = Math.sin(game.time * 4) > 0;
  if (blink) text('Space를 눌러 시작', W / 2, 440, 26, '#fff');
}

function drawAugment() {
  dim(0.75);
  text(`STAGE ${game.stage} 클리어!  증강을 선택하세요`, W / 2, 80, 30, '#ffd166');
  const cw = 250, ch = 210, gap = 30;
  const startX = W / 2 - (cw * 3 + gap * 2) / 2;
  game.choices.forEach((a, i) => {
    const x = startX + i * (cw + gap), y = 150;
    const sel = i === game.choiceIdx;
    ctx.fillStyle = sel ? '#3a3f5c' : '#25283b';
    ctx.fillRect(x, y, cw, ch);
    ctx.strokeStyle = sel ? '#ffd166' : '#555';
    ctx.lineWidth = sel ? 4 : 2;
    ctx.strokeRect(x, y, cw, ch);
    if (a.unique) text('특수', x + cw - 30, y + 20, 13, '#e76f51');
    text(a.name, x + cw / 2, y + 60, 24, sel ? '#ffd166' : '#fff');
    wrapText(a.desc, x + cw / 2, y + 115, cw - 30, 24, 16, '#ddd');
  });
  text(statsLine(), W / 2, 410, 15, '#bbb', 'center', 'normal');
  text('← / → 선택    Space 결정', W / 2, 460, 20, '#fff');
}

function drawEndScreen(title, color, sub) {
  dim(0.7);
  text(title, W / 2, 190, 52, color);
  text(sub, W / 2, 260, 22, '#eee', 'center', 'normal');
  text(statsLine(), W / 2, 310, 15, '#bbb', 'center', 'normal');
  if (Math.sin(game.time * 4) > 0) text('Space를 눌러 다시 시작', W / 2, 400, 24, '#fff');
}

function render() {
  if (game.scene === 'title') { drawTitle(); return; }

  ctx.save();
  if (game.shake > 0) ctx.translate(rand(-game.shake, game.shake) * 0.5, rand(-game.shake, game.shake) * 0.5);
  drawBackground();
  drawFighter(game.player);
  drawFighter(game.enemy);
  drawFloats();
  ctx.restore();
  drawHUD();

  if (game.scene === 'fight') {
    if (game.phase === 'intro') {
      dim(0.35);
      text(`STAGE ${game.stage + 1}`, W / 2, 200, 40, '#ffd166');
      text(`VS  ${game.enemy.name}`, W / 2, 255, 34, '#fff');
      text(game.timer > 0.5 ? '준비...' : '시작!', W / 2, 320, 28, '#eee');
    } else if (game.phase === 'end') {
      text(game.winner === 'player' ? '승리!' : '쓰러졌다...', W / 2, 200, 56,
        game.winner === 'player' ? '#ffd166' : '#ef476f');
    }
  } else if (game.scene === 'augment') {
    drawAugment();
  } else if (game.scene === 'gameover') {
    drawEndScreen('패배', '#ef476f', `STAGE ${game.stage + 1} - ${STAGES[game.stage].name}에게 밀려났다`);
  } else if (game.scene === 'victory') {
    drawEndScreen('완전 승리!', '#ffd166', '손바닥의 신마저 쓰러뜨렸다!');
  }
}

// ---------- 메인 루프 ----------
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  game.time += dt;
  if (game.scene === 'fight') updateFight(dt);
  if (game.scene !== 'title') updateFloats(dt);
  render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
