'use strict';

// =====================================================
// 증강 손바닥치기 - AI 상대 싱글 로그라이크
// 조작: → 밀치기 / ← 피하기 / Space(홀드) 정신집중
// =====================================================

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
// 게임 내부 좌표계는 960x540 고정. 실제 캔버스는 창 전체 크기로 맞추고 비율 유지해 확대.
const W = 960;
const H = 540;
const GROUND = 440;
const FONT = '"Malgun Gothic", "Apple SD Gothic Neo", sans-serif';

// ---------- 화면(뷰포트) ----------
const view = { dpr: 1, scale: 1, ox: 0, oy: 0 };
function resize() {
  const dpr = window.devicePixelRatio || 1;
  const cw = window.innerWidth, ch = window.innerHeight;
  canvas.width = Math.round(cw * dpr);
  canvas.height = Math.round(ch * dpr);
  view.dpr = dpr;
  view.scale = Math.min(cw / W, ch / H);
  view.ox = (cw - W * view.scale) / 2;
  view.oy = (ch - H * view.scale) / 2;
}
window.addEventListener('resize', resize);
resize();

// 게임 좌표 기준으로 실제 화면에 보이는 영역 (가로/세로 여백 포함)
function visibleRect() {
  return {
    x: -view.ox / view.scale,
    y: -view.oy / view.scale,
    w: W + 2 * view.ox / view.scale,
    h: H + 2 * view.oy / view.scale,
  };
}

function toggleFullscreen() {
  try {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => {});
  } catch (e) { /* 지원 안 하는 환경 무시 */ }
}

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
  whiffStagger: 0.2,      // 헛밀었을 때 잠깐 휘청
  whiffMindPenalty: 10,   // 밀었는데 상대가 피하면 내 집중력 감소
  focusVulnMult: 2.0,     // 정신집중 중 밀리면 피해 배율
  dodgeWindow: 0.3,       // 피하기 판정 시간
  dodgeCooldown: 0.8,
  staggerTime: 0.25,      // 밀렸을 때 행동 불가 시간
  aiFeintChance: 0.3,     // 상대가 밀치는 척('!' 예고)만 하고 회피할 확률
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
  introTime: 2.2,
  introZoom: 2.4,         // 시작 시 얼굴 클로즈업 배율
  introHold: 0.35,        // 인트로 중 줌 유지 비율 (이후 줌아웃)
  hitStop: 0.07,          // 피격 시 잠깐 멈춤 (타격감)
  focusHitShake: 1.5,     // 정신집중 중 피격 시 흔들림 배율 (화면/캐릭터)
  clashWindow: 0.3,       // 서로의 밀치기가 이 시간 차이 안에 맞으면 '맞부딪힘'
  clashMind: 10,          // 맞부딪힘 시 양쪽 집중력 회복량
  superFocusBonus: 25,    // [초집중!] 추가 집중력 최대량 (맞부딪힘으로만 채워짐)
  superFocusAtkMult: 1.6, // [초집중!] 집중력이 꽉 차 있을 때 공격력 배율
  sleepwalkSpdBonus: 0.8, // [몽유병] 급성피로 동안 공격속도 증가량 (1개당 +80%, 중복 획득 시 누적)
  crisisMisses: 3,        // [위기의식] 발동에 필요한 연속 빗나감 횟수 (상대가 피함)
  crisisAtkMult: 1.5,     // [위기의식] 발동 중 공격력 배율 (적중하면 해제)
  madnessLifesteal: 0.1,  // [광기] 공격 적중 시 준 피해의 이 비율만큼 균형 회복
  exhaustRecover: 0.5,    // [급성피로] 해제에 필요한 집중력 비율 (총량의 50%)
  dodgeCounterTime: 1.0,  // 회피 성공 후 이 시간 안에 밀치기 시작하면 반격
  fastCounterTime: 0.5,   // [반격의 달인] 회피 후 이 시간 안에 반격하면
  fastCounterMult: 1.4,   //   피해 배율
  roundEndTime: 1.6,
};

const HIT_ANIM_TIME = 0.35;  // 피격 모션(캐릭터 흔들림/밀려남) 시간

// 플레이어 기본 스탯
const PLAYER_BASE = {
  atk: 12,          // 공격력 (밀치기 피해)
  atkSpeed: 1.0,    // 공격속도 (쿨타임 = 1 / atkSpeed 초)
  decay: 3.0,       // [급성피로] 상태일 때 균형 감소 (초당). 평소에는 균형이 줄지 않음
  hitTaken: 1.0,    // 밀렸을 때 받는 피해 배율
  focusRegen: 18,   // 정신집중 회복량 (초당)
  windup: 0.28,     // 밀치기 준비 동작 시간
  counterMult: 1.2, // 회피 성공 후 1초 안에 밀치기 시 피해 배율 (반격)
  fastCounter: false, // 반격의 달인 보유 여부 (0.5초 안 반격 시 1.4배)
  focusBuff: false, // 집중 각성 보유 여부
  mindBonus: 0,     // 추가 집중력 최대량 (초집중!)
  sleepwalk: 0,     // 몽유병 보유 개수 (급성피로 동안 공격속도 대폭 증가, 중복 가능)
  crisis: false,    // 위기의식: 밀치기 3번 빗나가면 다음 적중까지 공격력 증가
  madness: false,   // 광기: 정신집중으로 균형 회복 불가, 대신 적중 시 피해의 10% 회복
  staggerMult: 1,   // 밀린 뒤 행동 불가(자세 회복) 시간 배율 (오뚜기로 감소)
};

// ---------- 스테이지(상대) ----------
// dodge: 플레이어 밀치기를 피할 확률 / aggro: 공격 성향 / think: 판단 간격(초)
const STAGES = [
  { name: '동네 꼬마',   color: '#7fb069', atk: 8,  atkSpeed: 0.7,  decay: 2.4, hitTaken: 1.15, focusRegen: 12, windup: 0.6,  dodge: 0.10, aggro: 0.45, think: [0.6, 1.1] },
  { name: '체육부장',    color: '#e0a458', atk: 10, atkSpeed: 0.8,  decay: 2.6, hitTaken: 1.1,  focusRegen: 14, windup: 0.55, dodge: 0.18, aggro: 0.55, think: [0.5, 1.0] },
  { name: '씨름 유망주', color: '#c8553d', atk: 13, atkSpeed: 0.8,  decay: 2.6, hitTaken: 0.95, focusRegen: 15, windup: 0.52, dodge: 0.22, aggro: 0.6,  think: [0.45, 0.9] },
  { name: '태권도 사범', color: '#5c80bc', atk: 12, atkSpeed: 1.05, decay: 2.8, hitTaken: 1.0,  focusRegen: 16, windup: 0.46, dodge: 0.32, aggro: 0.65, think: [0.4, 0.8] },
  { name: '스모 연습생', color: '#9b5de5', atk: 18, atkSpeed: 0.7,  decay: 2.8, hitTaken: 0.8,  focusRegen: 16, windup: 0.5,  dodge: 0.2,  aggro: 0.7,  think: [0.4, 0.8] },
  { name: '무술 고수',   color: '#2a9d8f', atk: 15, atkSpeed: 1.15, decay: 3.0, hitTaken: 0.9,  focusRegen: 18, windup: 0.42, dodge: 0.42, aggro: 0.7,  think: [0.35, 0.7] },
  { name: '손바닥의 신', color: '#e63946', atk: 18, atkSpeed: 1.25, decay: 3.0, hitTaken: 0.85, focusRegen: 20, windup: 0.38, dodge: 0.5,  aggro: 0.8,  think: [0.3, 0.6] },
];

// ---------- 증강 ----------
// unique: true 인 증강은 한 번만 획득 가능
const AUGMENTS = [
  { id: 'atk',     name: '근력 단련',   desc: '공격력 +25%',                        apply: s => { s.atk *= 1.25; } },
  { id: 'spd',     name: '빠른 손',     desc: '공격속도 +20%',                      apply: s => { s.atkSpeed *= 1.2; } },
  { id: 'tumbler', name: '오뚜기', desc: '밀린 뒤 자세를 되찾는 시간 -40%', apply: s => { s.staggerMult *= 0.6; } },
  { id: 'guard',   name: '밸런스 킹', desc: '밀렸을 때 균형 감소 -15%',           apply: s => { s.hitTaken *= 0.85; } },
  { id: 'counter', name: '반격의 달인', desc: '회피 성공 후 0.5초 안에 반격 시 피해 1.4배', unique: true, apply: s => { s.fastCounter = true; } },
  { id: 'heavy',   name: '리더는 묵직해야 한다', desc: '공격속도 -45%, 공격력 +80%', unique: true, apply: s => { s.atkSpeed *= 0.55; s.atk *= 1.8; } },
  { id: 'rapid',   name: '계란으로 많이치기', desc: '공격속도 +80%, 공격력 -40%', unique: true, apply: s => { s.atkSpeed *= 1.8; s.atk *= 0.6; } },
  { id: 'zen',     name: '집중 각성',   desc: '정신집중 0.6초 이상 후 3초간 공격력·공격속도 +35%', unique: true, apply: s => { s.focusBuff = true; } },
  { id: 'superfocus', name: '초집중!', desc: '집중력 최대량 +25 (추가분은 맞부딪힘으로만 회복) 집중력이 꽉 차면 공격력 +60%', unique: true, apply: s => { s.mindBonus += RULES.superFocusBonus; } },
  { id: 'sleepwalk', name: '몽유병', desc: '급성피로 상태인 동안 공격속도 +80% (중복 획득 시 누적)', apply: s => { s.sleepwalk += 1; } },
  { id: 'crisis', name: '위기의식', desc: '밀치기가 연속 3번 빗나가면 다음 적중까지 공격력 +50%', unique: true, apply: s => { s.crisis = true; } },
  { id: 'madness', name: '광기', desc: '정신집중으로 균형을 회복할 수 없음. 대신 밀치기 적중 시 피해의 10%만큼 균형 회복', unique: true, apply: s => { s.madness = true; } },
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
  hitStop: 0,
  flash: 0,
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
    pushAnim: 0, hitAnim: 0, hitDur: HIT_ANIM_TIME, hitScale: 1,
    exhausted: false,  // [급성피로] 디버프
    tell: 0,           // 회피 예고('!') 남은 시간. 끝나면 회피
    missStreak: 0, crisisActive: false, // [위기의식] 연속 빗나감 수 / 발동 여부
    counterTimer: 0, counterReady: 0,   // counterReady: 이번 밀치기에 적용될 반격 배율 (0이면 없음)
    down: false,
  };
}

// 집중력 최대량 (기본 + 초집중! 추가분)
function mindCap(f) { return RULES.mindMax + (f.stats.mindBonus || 0); }
// [초집중!] 추가분까지 집중력이 꽉 찬 상태
function isSuperFocus(f) { return f.stats.mindBonus > 0 && f.mind >= mindCap(f) - 0.01; }
function effAtk(f) {
  return f.stats.atk
    * (f.buffTimer > 0 ? RULES.focusBuffMult : 1)
    * (isSuperFocus(f) ? RULES.superFocusAtkMult : 1)
    * (f.crisisActive ? RULES.crisisAtkMult : 1);
}
// [몽유병] 급성피로 상태 동안 공격속도 증가 중인지
function isSleepwalking(f) { return f.stats.sleepwalk > 0 && f.exhausted; }
function sleepwalkMult(f) { return 1 + RULES.sleepwalkSpdBonus * f.stats.sleepwalk; }
function effSpd(f) {
  return f.stats.atkSpeed
    * (f.buffTimer > 0 ? RULES.focusBuffMult : 1)
    * (isSleepwalking(f) ? sleepwalkMult(f) : 1);
}
function canAct(f) { return !f.down && f.windup <= 0 && f.stagger <= 0 && f.dodgeTimer <= 0 && !(f.tell > 0); }

// 지금 밀치기를 시작하면 적용될 반격 배율 (반격 기회가 없으면 0)
function counterMultNow(f) {
  if (f.counterTimer <= 0) return 0;
  const elapsed = RULES.dodgeCounterTime - f.counterTimer;
  if (f.stats.fastCounter && elapsed <= RULES.fastCounterTime) return RULES.fastCounterMult;
  return f.stats.counterMult;
}

function startAttack(att, def) {
  if (!canAct(att) || att.cooldown > 0) return false;
  endFocus(att, true);
  att.windup = att.stats.windup;
  att.cooldown = Math.max(att.stats.windup + 0.1, 1 / effSpd(att));
  // 회피 성공 후 제한 시간 안에 시작한 밀치기 → 반격 (피해 증가)
  att.counterReady = counterMultNow(att);
  att.counterTimer = 0;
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
  const counterMult = att.counterReady;
  const isCounter = counterMult > 0;
  att.counterReady = 0;
  if (def.down) return;

  if (def.windup > 0 && def.windup <= RULES.clashWindow) {
    // 맞부딪힘: 서로의 밀치기가 거의 동시에 맞음 → 피해 없이 양쪽 집중력 회복
    def.windup = 0;
    def.counterReady = 0;
    def.pushAnim = RULES.pushAnimTime;
    for (const f of [att, def]) {
      f.mind = Math.min(mindCap(f), f.mind + RULES.clashMind); // 추가분까지 채울 수 있는 유일한 방법
      addFloat(f, `집중력 +${RULES.clashMind}`, '#8ecae6');
      if (isSuperFocus(f)) addFloat(f, '초집중!', '#ff9f1c');
    }
    addFloat(null, '맞부딪힘!', '#bde0fe');
    game.shake = Math.max(game.shake, 10);
    game.hitStop = RULES.hitStop;
  } else if (def.dodgeTimer > 0) {
    // 회피 성공 → 공격자가 헛힘
    att.stagger = RULES.whiffStagger;
    addFloat(def, '회피!', '#8ecae6');
    att.mind = Math.max(0, att.mind - RULES.whiffMindPenalty);
    addFloat(att, `집중력 -${RULES.whiffMindPenalty}`, '#6c9bd2');
    att.hitAnim = 0.15;       // 헛힘에 살짝 휘청
    att.hitDur = HIT_ANIM_TIME;
    att.hitScale = 1;
    game.shake = Math.max(game.shake, 5);
    def.counterTimer = RULES.dodgeCounterTime; // 반격 기회
    // [위기의식] 연속 빗나감 누적 → 기준 횟수가 되면 발동
    if (att.stats.crisis && !att.crisisActive) {
      att.missStreak++;
      if (att.missStreak >= RULES.crisisMisses) {
        att.crisisActive = true;
        addFloat(att, '위기의식!', '#ff6b6b');
      }
    }
  } else {
    // 밀치기 적중
    const wasFocusing = def.focusing;
    let dmg = effAtk(att) * def.stats.hitTaken;
    if (wasFocusing) dmg *= RULES.focusVulnMult;
    if (isCounter) dmg *= counterMult;
    def.balance -= dmg;
    // [위기의식] 적중하면 해제, 빗나감 횟수 초기화 (발동 중이었다면 이번 피해에 이미 반영됨)
    att.missStreak = 0;
    att.crisisActive = false;
    // [광기] 적중 시 준 피해의 일부만큼 균형 회복
    if (att.stats.madness) {
      const heal = Math.min(RULES.maxBalance - att.balance, dmg * RULES.madnessLifesteal);
      att.balance += heal;
      if (heal > 0.05) addFloat(att, `+${heal.toFixed(1)}`, '#57cc99');
    }
    def.windup = 0;          // 준비 중이던 밀치기 취소
    def.tell = 0;            // 회피 예고도 취소
    def.counterReady = 0;
    endFocus(def, false);    // 집중 끊김 (각성 없음)
    def.stagger = RULES.staggerTime * def.stats.staggerMult; // 오뚜기: 자세 회복 빨라짐
    // 집중 중 피격은 더 오래, 더 크게 흔들림
    def.hitScale = wasFocusing ? 1.8 : 1;
    // 피격 모션도 자세 회복 시간에 맞춰 줄임 (오뚜기면 빨리 일어섬)
    def.hitDur = HIT_ANIM_TIME * (wasFocusing ? 1.4 : 1) * Math.max(0.5, def.stats.staggerMult);
    def.hitAnim = def.hitDur;
    addFloat(def, `-${Math.round(dmg)}`, isCounter ? '#ffb703' : '#ff5c5c');
    if (isCounter) addFloat(def, `반격 x${counterMult.toFixed(1)}!`, '#ffb703');
    if (wasFocusing) addFloat(def, '집중 중 피격!', '#ff5c5c');
    // 타격감: 화면 흔들림 + 히트스톱 + 플래시 (피해가 클수록 강하게)
    const shakeMult = wasFocusing ? RULES.focusHitShake : 1;
    game.shake = Math.min(26 * shakeMult, (9 + dmg * 0.7) * shakeMult);
    game.hitStop = RULES.hitStop * (wasFocusing ? 1.8 : 1);
    game.flash = (def.isPlayer ? 0.18 : 0.1) * (wasFocusing ? 1.5 : 1);
  }
}

// [급성피로] 집중력을 다 쓰면 걸림 → 균형이 계속 깎임. 집중력이 50% 회복되면 해제
function updateExhaust(f) {
  if (!f.exhausted && f.mind <= 0) {
    f.exhausted = true;
    addFloat(f, '급성피로!', '#c77dff');
  } else if (f.exhausted && f.mind >= RULES.mindMax * RULES.exhaustRecover) {
    f.exhausted = false;
    addFloat(f, '회복!', '#8ecae6');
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
  f.counterTimer = Math.max(0, f.counterTimer - dt);

  // 회피당해 집중력이 0이 된 경우 등: 자연 회복 전에 먼저 급성피로 판정
  updateExhaust(f);

  // 정신집중: 집중력을 소모해 균형 회복, 집중력이 바닥나면 자동 종료
  if (f.focusing) {
    f.focusTime += dt;
    // [광기] 보유 시 정신집중으로 균형 회복 불가 (집중력 소모·각성·급성피로는 그대로)
    if (!f.stats.madness) f.balance = Math.min(RULES.maxBalance, f.balance + f.stats.focusRegen * dt);
    f.mind -= RULES.mindDrain * dt;
    if (f.mind <= 0) {
      f.mind = 0;
      endFocus(f, true);
    }
  } else {
    // 자연 회복은 기본 최대량까지만 (초집중! 추가분은 맞부딪힘으로만 회복)
    if (f.mind < RULES.mindMax) f.mind = Math.min(RULES.mindMax, f.mind + RULES.mindRecover * dt);
  }

  updateExhaust(f);
  if (f.exhausted) f.balance -= f.stats.decay * dt; // 평소에는 균형이 저절로 줄지 않음

  // 회피 예고('!') → 끝나면 회피
  if (f.tell > 0) {
    f.tell -= dt;
    if (f.tell <= 0) {
      f.tell = 0;
      startDodge(f);
    }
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
  return { cfg, think: rand(cfg.think[0], cfg.think[1]), focusLeft: 0 };
}

// 상대의 회피 예고: '!' + 밀치기 준비와 똑같은 자세를 보여준 뒤 회피
// → '!'가 뜨면 밀치기인지 회피인지 겉모습으로는 구분 불가
function startDodgeTell(f, time) {
  if (!canAct(f) || f.dodgeCd > 0) return false;
  f.tell = Math.max(0.01, time);
  return true;
}

// 플레이어가 밀치기를 시작하면 확률적으로 회피 ('!' 예고부터 띄움)
function aiOnPlayerAttack() {
  const ai = game.ai, e = game.enemy, p = game.player;
  if (!ai || e.down) return;
  if (Math.random() < ai.cfg.dodge) {
    startDodgeTell(e, p.windup - rand(0.03, 0.22));
  }
}

function updateAI(dt) {
  const ai = game.ai, e = game.enemy, p = game.player;
  if (e.down || p.down) return;
  if (e.tell > 0) return; // '!' 예고 중 (곧 회피)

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
  if (e.cooldown <= 0 && Math.random() < ai.cfg.aggro) {
    // 일정 확률로 밀치는 척('!' + 준비 자세)만 하고 회피 → 플레이어가 맞받아 밀면 헛침
    if (e.dodgeCd <= 0 && Math.random() < RULES.aiFeintChance) startDodgeTell(e, e.stats.windup);
    else startAttack(e, p);
  }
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
    focusRegen: cfg.focusRegen, windup: cfg.windup, counterMult: 1.2, fastCounter: false, focusBuff: false, mindBonus: 0, sleepwalk: 0, crisis: false, madness: false, staggerMult: 1,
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
  if (ev.key === 'f' || ev.key === 'F') { toggleFullscreen(); return; }

  switch (game.scene) {
    case 'title':
      if (ev.key === ' ') {
        if (!document.fullscreenElement) toggleFullscreen();
        startRun();
      }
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
// 떠오르는 글자: 같은 대상의 글자끼리 겹치지 않도록 빈 줄(slot)에 쌓아 올림
// f가 null이면 두 캐릭터 사이 위쪽(맞부딪힘 등 공용 메시지)
const FLOAT_BASE_Y = GROUND - 250;   // 상대 '!' 예고 표시보다 위
const FLOAT_LINE = 24;
const FLOAT_MAX_LINES = 3;           // 대상별 최대 줄 수 (넘치면 가장 오래된 글자 제거 → HUD 침범 방지)
const FLOAT_LIFE = 0.9;
function addFloat(f, text, color) {
  const owner = f ? (f.isPlayer ? 'player' : 'enemy') : 'mid';
  const x = f ? f.x + (f.isPlayer ? -25 : 25) : W / 2;      // 좌우로 벌려서 서로 안 겹치게
  const baseY = f ? FLOAT_BASE_Y : GROUND - 165;             // 공용 메시지(맞부딪힘)는 손 위, 두 얼굴 사이
  const mine = game.floats.filter(fl => fl.owner === owner);
  let used = new Set(mine.map(fl => fl.slot));
  if (used.size >= FLOAT_MAX_LINES) {
    // 줄이 꽉 찼으면 가장 오래된 글자를 지우고 그 줄을 재사용
    const oldest = mine.reduce((a, b) => (a.life < b.life ? a : b));
    game.floats = game.floats.filter(fl => fl !== oldest);
    used = new Set(game.floats.filter(fl => fl.owner === owner).map(fl => fl.slot));
  }
  let slot = 0;
  while (used.has(slot)) slot++;
  game.floats.push({ text, color, owner, slot, x, y: baseY - slot * FLOAT_LINE, life: FLOAT_LIFE });
}

function updateFloats(dt) {
  for (const fl of game.floats) { fl.life -= dt; fl.y -= 22 * dt; }
  game.floats = game.floats.filter(fl => fl.life > 0);
  game.shake = Math.max(0, game.shake - 60 * dt);
  game.flash = Math.max(0, game.flash - dt);
}

// ---------- 카메라 ----------
// 스테이지 시작 시 두 캐릭터 얼굴 사이를 확대했다가 부드럽게 줌아웃
function cameraState() {
  const center = { x: W / 2, y: H / 2 };
  if (game.scene !== 'fight' || game.phase !== 'intro') return { zoom: 1, x: center.x, y: center.y };
  const p = game.player, e = game.enemy;
  const face = { x: (p.x + e.x) / 2, y: GROUND - 160 };
  const t = 1 - game.timer / RULES.introTime;   // 0 → 1
  let k = 0;                                     // 0: 클로즈업, 1: 전체 화면
  if (t > RULES.introHold) {
    const u = Math.min(1, (t - RULES.introHold) / (1 - RULES.introHold));
    k = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; // easeInOutCubic
  }
  return {
    zoom: RULES.introZoom + (1 - RULES.introZoom) * k,
    x: face.x + (center.x - face.x) * k,
    y: face.y + (center.y - face.y) * k,
  };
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
  // 화면 여백 + 흔들림까지 덮도록 여유 있게 그림
  const r = visibleRect(), pad = 40;
  const x0 = r.x - pad, y0 = r.y - pad, w = r.w + pad * 2, h = r.h + pad * 2;
  if (images.background) {
    const img = images.background;
    const s = Math.max(w / img.width, h / img.height);
    ctx.drawImage(img, x0 + (w - img.width * s) / 2, y0 + (h - img.height * s) / 2, img.width * s, img.height * s);
    return;
  }
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2b2d42');
  g.addColorStop(1, '#3d405b');
  ctx.fillStyle = '#2b2d42';
  ctx.fillRect(x0, y0, w, h);
  ctx.fillStyle = g;
  ctx.fillRect(x0, 0, w, GROUND);
  ctx.fillStyle = '#6b4f3a';
  ctx.fillRect(x0, GROUND, w, y0 + h - GROUND);
  ctx.fillStyle = '#7d5c43';
  for (let x = Math.floor(x0 / 80) * 80; x < x0 + w; x += 80) ctx.fillRect(x, GROUND, 2, y0 + h - GROUND);
  ctx.fillStyle = '#a07855';
  ctx.fillRect(x0, GROUND, w, 4);
}

function poseOf(f) {
  if (f.down) return 'down';
  if (f.hitAnim > 0) return 'hit';
  if (f.dodgeTimer > 0) return 'dodge';
  if (f.windup > 0 || f.tell > 0) return 'windup'; // 회피 예고도 밀치기 준비와 같은 자세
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

function drawStickman(f, lean, arm, color) {
  ctx.lineCap = 'round';
  ctx.strokeStyle = color;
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
  ctx.fillStyle = color;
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

  let lean = 0, arm = 0.45, shakeX = 0, shakeY = 0, knock = 0, hitTilt = 0;
  switch (pose) {
    case 'windup': lean = -6; arm = 0.1; break;
    case 'push': lean = 16; arm = 1; break;
    case 'dodge': lean = -24; arm = 0.25; break;
    case 'hit': {
      // 피격: 크게 떨리면서 뒤로 밀려났다가 돌아옴
      const k = f.hitAnim / f.hitDur;               // 1 → 0
      const sc = f.hitScale;                        // 집중 중 피격이면 더 크게
      lean = -14 - 18 * k * sc;
      shakeX = (Math.random() - 0.5) * 22 * k * sc;
      shakeY = (Math.random() - 0.5) * 8 * k * sc;
      knock = 26 * sc * Math.sin(k * Math.PI * 0.5); // 뒤로 밀린 거리
      hitTilt = -0.18 * k * sc;
      break;
    }
    case 'focus': arm = 0.2; break;
  }
  const flashWhite = f.hitAnim > f.hitDur - 0.08 && !f.down;
  const ratio = f.balance / RULES.maxBalance;
  const wobble = f.down ? 0 : Math.sin(game.time * 7 + (f.isPlayer ? 0 : 1.7)) * (1 - ratio) * 0.14;

  // 그림자
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(f.x - f.dir * knock, GROUND + 4, 45, 9, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(f.x + shakeX - f.dir * knock, GROUND + shakeY);
  ctx.scale(f.dir, 1);
  ctx.rotate(f.down ? -1.35 : wobble + hitTilt);

  // 정신집중 오라
  if (f.focusing) {
    const pulse = 0.5 + Math.sin(game.time * 10) * 0.2;
    ctx.fillStyle = `rgba(142, 202, 230, ${0.25 * pulse + 0.1})`;
    ctx.beginPath();
    ctx.ellipse(0, -100, 70, 120, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // 초집중! 오라 (집중력 꽉 참 → 공격력 증가 중)
  if (isSuperFocus(f) && !f.down) {
    const pulse = 0.6 + Math.sin(game.time * 8) * 0.25;
    ctx.strokeStyle = `rgba(255, 159, 28, ${pulse})`;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(0, -100, 68, 120, 0, 0, Math.PI * 2);
    ctx.stroke();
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
    drawStickman(f, lean, arm, flashWhite ? '#ffffff' : f.color);
  }
  ctx.restore();

  // 상대 행동 예고 '!': 밀치기 준비 중이거나 회피 중일 때 똑같이 표시
  // (어느 쪽인지는 '!'만으로 알 수 없음 → 동작을 보고 판단해야 함)
  const showAlert = !f.isPlayer && !f.down && (f.windup > 0 || f.tell > 0 || f.dodgeTimer > 0);
  if (showAlert) {
    text('!', f.x, GROUND - 213, 40, '#ff4d4d');   // 머리 바로 위 (떠오르는 글자 줄보다 아래)
  }
  // 급성피로 표시 (땀방울만, 글자는 HUD 상태 칩에 표시)
  if (f.exhausted && !f.down) {
    ctx.fillStyle = isSleepwalking(f) ? 'rgba(199, 125, 255, 0.9)' : 'rgba(142, 202, 230, 0.9)';
    for (let i = 0; i < 2; i++) {
      const t = (game.time * 1.2 + i * 0.5) % 1;
      ctx.beginPath();
      ctx.arc(f.x + (i ? 26 : -24), GROUND - 200 + t * 30, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // 반격 기회 (머리 바로 위: 지금 밀면 적용될 배율 + 남은 시간 바)
  // 같은 자리에 '!'가 떠 있으면(상대가 아직 회피 동작 중) '!'가 끝난 뒤에 표시
  if (f.counterTimer > 0 && !f.down && !showAlert) {
    const m = counterMultNow(f);
    const color = m > f.stats.counterMult ? '#ff3b3b' : '#ffb703'; // 반격의 달인 1.4배 구간은 빨간색
    text(`반격 기회 x${m.toFixed(1)}`, f.x, GROUND - 218, 15, color);
    drawBar(f.x - 32, GROUND - 205, 64, 4, f.counterTimer / RULES.dodgeCounterTime, color);
  }
}

// ---------- 적용 중인 버프/디버프 (HUD 상태 칩) ----------
function activeStatuses(f) {
  const list = [];
  if (f.buffTimer > 0) list.push({ label: `각성 공·속 x${RULES.focusBuffMult}`, color: '#ffd166', ratio: f.buffTimer / RULES.focusBuffDuration });
  if (isSuperFocus(f)) list.push({ label: `초집중 공격력 x${RULES.superFocusAtkMult}`, color: '#ff9f1c' });
  // (반격 기회는 캐릭터 머리 위에 표시)
  if (f.stats.madness) list.push({ label: `광기 흡혈 ${Math.round(RULES.madnessLifesteal * 100)}%`, color: '#57cc99' });
  if (f.crisisActive) list.push({ label: `위기의식 공격력 x${RULES.crisisAtkMult}`, color: '#ff6b6b' });
  else if (f.stats.crisis && f.missStreak > 0) list.push({ label: `위기의식 ${f.missStreak}/${RULES.crisisMisses}`, color: '#ff9e9e', ratio: f.missStreak / RULES.crisisMisses });
  if (isSleepwalking(f)) list.push({ label: `몽유병 공속 x${sleepwalkMult(f).toFixed(1)}`, color: '#c77dff' });
  // 디버프 (빨간 테두리)
  if (f.exhausted) list.push({ label: `급성피로 균형 -${f.stats.decay.toFixed(1)}/s`, color: '#e0aaff', debuff: true,
    ratio: Math.min(1, f.mind / (RULES.mindMax * RULES.exhaustRecover)) });
  if (f.focusing) list.push({ label: `집중 중 피격 x${RULES.focusVulnMult}`, color: '#8ecae6', debuff: true });
  return list;
}

// 칩을 한 줄로 그림. fromRight면 x에서 왼쪽으로 쌓음. ratio가 있으면 아래에 남은 시간 바
function drawStatusChips(f, x, y, fromRight) {
  const pad = 6, h = 18, gap = 5;
  ctx.font = `bold 12px ${FONT}`;
  const maxW = 400;                 // 화면 가운데를 넘지 않게, 넘치면 다음 줄로
  let cx = x;
  for (const s of activeStatuses(f)) {
    const w = ctx.measureText(s.label).width + pad * 2;
    if (Math.abs((fromRight ? cx - w : cx + w) - x) > maxW && cx !== x) { cx = x; y += h + 4; }
    const left = fromRight ? cx - w : cx;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(left, y, w, h);
    ctx.strokeStyle = s.debuff ? '#ef476f' : s.color;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(left + 0.5, y + 0.5, w - 1, h - 1);
    if (s.ratio !== undefined) {
      ctx.fillStyle = s.color;
      ctx.fillRect(left + 2, y + h - 3, (w - 4) * Math.max(0, Math.min(1, s.ratio)), 2);
    }
    text(s.label, left + w / 2, y + h / 2, 12, s.color);
    cx = fromRight ? left - gap : left + w + gap;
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

// 집중력 게이지: 기본분(하늘색 등) + 초집중! 추가분(주황색). 반환값은 게이지 전체 너비
function drawMindBar(f, x, fromRight, baseColor) {
  const PX = 2.2;                                   // 집중력 1당 픽셀
  const baseW = RULES.mindMax * PX, bonusW = (f.stats.mindBonus || 0) * PX, w = baseW + bonusW;
  const left = fromRight ? x - w : x, y = 76, h = 8;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(left - 2, y - 2, w + 4, h + 4);
  ctx.fillStyle = '#444';
  ctx.fillRect(left, y, baseW, h);
  if (bonusW) {
    ctx.fillStyle = '#4a3620';                      // 추가분 빈 칸은 갈색 톤
    ctx.fillRect(fromRight ? left : left + baseW, y, bonusW, h);
  }
  // 채워진 양 (기본분 → 추가분 순서로 채움)
  const baseFill = Math.min(f.mind, RULES.mindMax) * PX;
  const bonusFill = Math.max(0, f.mind - RULES.mindMax) * PX;
  ctx.fillStyle = baseColor;
  ctx.fillRect(fromRight ? x - baseFill : x, y, baseFill, h);
  if (bonusFill > 0) {
    const full = isSuperFocus(f);
    ctx.fillStyle = full ? (Math.sin(game.time * 12) > 0 ? '#ffbf69' : '#ff9f1c') : '#ff9f1c';
    ctx.fillRect(fromRight ? x - baseW - bonusFill : x + baseW, y, bonusFill, h);
  }
  ctx.fillStyle = '#fff';
  if (bonusW) ctx.fillRect(fromRight ? x - baseW - 1 : x + baseW - 1, y - 2, 2, h + 4); // 기본/추가 경계
  if (f.exhausted) {                                // 급성피로 해제 지점(50%)
    const mx = RULES.mindMax * RULES.exhaustRecover * PX;
    ctx.fillRect(fromRight ? x - mx - 1 : x + mx - 1, y - 3, 2, h + 6);
  }
  return w;
}

function drawHUD() {
  const p = game.player, e = game.enemy;
  const pr = p.balance / RULES.maxBalance, er = e.balance / RULES.maxBalance;
  drawBar(30, 46, 370, 24, pr, balanceColor(pr), false);
  drawBar(560, 46, 370, 24, er, balanceColor(er), true);
  // 집중력 게이지 (급성피로: 보라색 / 정신집중을 시작할 수 없으면 회색)
  const mindColor = f => f.exhausted ? '#c77dff'
    : (!f.focusing && f.mind < RULES.mindMinStart) ? '#6c757d' : '#8ecae6';
  const pw = drawMindBar(p, 30, false, mindColor(p));
  const ew = drawMindBar(e, 930, true, mindColor(e));
  text(`집중력 ${Math.floor(p.mind)}/${mindCap(p)}`, 38 + pw, 80, 12, '#8ecae6', 'left', 'normal');
  text(`집중력 ${Math.floor(e.mind)}/${mindCap(e)}`, 922 - ew, 80, 12, '#8ecae6', 'right', 'normal');

  // 적용 중인 버프/디버프 (집중력 게이지 아래 한 줄)
  drawStatusChips(p, 30, 94, false);
  drawStatusChips(e, 930, 94, true);

  text(`나  ${Math.ceil(p.balance)}`, 32, 28, 18, '#fff', 'left');
  text(`${Math.ceil(e.balance)}  ${e.name}`, 928, 28, 18, '#fff', 'right');
  text(`STAGE ${game.stage + 1} / ${STAGES.length}`, W / 2, 40, 20, '#ffd166');

  drawCooldowns(p);
  drawCooldowns(e);

  // 보유 증강
  if (game.augments.length) {
    // 같은 증강을 여러 번 얻으면 "이름 x2" 로 묶어서 표시
    const counts = {};
    for (const id of game.augments) counts[id] = (counts[id] || 0) + 1;
    const names = Object.entries(counts).map(([id, n]) => AUGMENTS.find(a => a.id === id).name + (n > 1 ? ` x${n}` : ''));
    text(`증강: ${names.join(', ')}`, 20, H - 46, 13, '#ddd', 'left', 'normal');
  }
  text('→ 밀치기    ← 피하기    Space(홀드) 정신집중', W / 2, H - 18, 15, '#bbb', 'center', 'normal');
}

function drawFloats() {
  for (const fl of game.floats) {
    ctx.globalAlpha = Math.max(0, Math.min(1, fl.life * 1.5));
    text(fl.text, fl.x, fl.y, fl.owner === 'mid' ? 17 : 20, fl.color); // 얼굴 사이 공용 메시지는 조금 작게
  }
  ctx.globalAlpha = 1;
}

function dim(alpha = 0.65) {
  const r = visibleRect();
  ctx.fillStyle = `rgba(0,0,0,${alpha})`;
  ctx.fillRect(r.x, r.y, r.w, r.h);
}

function statsLine() {
  const s = game.playerStats;
  return `공격력 ${s.atk.toFixed(1)}   공격속도 ${s.atkSpeed.toFixed(2)}   급성피로 시 균형감소 ${s.decay.toFixed(2)}/s   피격배율 ${(s.hitTaken * 100).toFixed(0)}%` +
    `   자세회복 ${(RULES.staggerTime * s.staggerMult).toFixed(2)}s` +
    `   반격 x${s.counterMult.toFixed(1)}` + (s.fastCounter ? ` (0.5초 안 x${RULES.fastCounterMult.toFixed(1)})` : '');
}

function drawTitle() {
  drawBackground();
  dim(0.5);
  text('증강 손바닥치기', W / 2, 150, 64, '#ffd166');
  text('발은 고정, 손바닥으로 밀고 피해서 상대의 균형을 무너뜨려라', W / 2, 220, 20, '#eee', 'center', 'normal');
  text('→  밀치기', W / 2, 290, 20, '#f4a261');
  text('←  피하기 (상대가 헛밀면 집중력이 깎임)', W / 2, 322, 20, '#8ecae6');
  text('Space 홀드  정신집중 (집중력을 써서 균형 회복, 대신 밀리면 2배 피해)', W / 2, 354, 20, '#bde0fe');
  const blink = Math.sin(game.time * 4) > 0;
  if (blink) text('Space를 눌러 시작', W / 2, 440, 26, '#fff');
  text('F  전체화면 켜기/끄기', W / 2, 495, 15, '#999', 'center', 'normal');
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
    // 이름이 길면 카드 안에 들어가도록 글자 크기 자동 축소
    let nameSize = 24;
    ctx.font = `bold ${nameSize}px ${FONT}`;
    while (nameSize > 14 && ctx.measureText(a.name).width > cw - 24) {
      nameSize--;
      ctx.font = `bold ${nameSize}px ${FONT}`;
    }
    text(a.name, x + cw / 2, y + 60, nameSize, sel ? '#ffd166' : '#fff');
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
  // 화면 전체 클리어 후, 960x540 게임 좌표를 창 크기에 맞게 확대/중앙 정렬
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#111';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const s = view.dpr * view.scale;
  ctx.setTransform(s, 0, 0, s, view.dpr * view.ox, view.dpr * view.oy);

  if (game.scene === 'title') { drawTitle(); return; }

  const cam = cameraState();
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);
  if (game.shake > 0) ctx.translate(rand(-game.shake, game.shake), rand(-game.shake, game.shake) * 0.6);
  drawBackground();
  drawFighter(game.player);
  drawFighter(game.enemy);
  drawFloats();
  ctx.restore();

  // 피격 플래시
  if (game.flash > 0) {
    const r = visibleRect();
    ctx.fillStyle = `rgba(255,255,255,${Math.min(0.35, game.flash * 2)})`;
    ctx.fillRect(r.x, r.y, r.w, r.h);
  }

  // 클로즈업 중에는 HUD 숨김 (줌아웃되면서 나타남)
  if (cam.zoom < 1.15) drawHUD();

  if (game.scene === 'fight') {
    if (game.phase === 'intro') {
      dim(0.2);
      text(`STAGE ${game.stage + 1}`, W / 2, H / 2 - 48, 34, '#ffd166');
      text(`VS  ${game.enemy.name}`, W / 2, H / 2, 30, '#fff');
      text(game.timer > 0.5 ? '준비...' : '시작!', W / 2, H / 2 + 46, 26, '#eee');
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
  if (game.hitStop > 0) game.hitStop = Math.max(0, game.hitStop - dt); // 히트스톱: 잠깐 멈춤
  else if (game.scene === 'fight') updateFight(dt);
  if (game.scene !== 'title') updateFloats(dt);
  render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
