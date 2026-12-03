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

// ---------- 소리 (파일 없이 Web Audio로 직접 합성) ----------
// 브라우저 정책상 첫 키 입력/클릭 이후에만 소리를 낼 수 있음 → initAudio()를 입력 때 호출
const sound = {
  ctx: null, master: null, music: null, sfx: null, noise: null,
  muted: false, bgmOn: false, nextNote: 0, step: 0,
};
const BGM_BPM = 112;
function initAudio() {
  try {
    if (!sound.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ac = new AC();
      sound.ctx = ac;
      sound.master = ac.createGain();
      sound.master.gain.value = sound.muted ? 0 : 0.8;
      sound.master.connect(ac.destination);
      sound.music = ac.createGain(); sound.music.gain.value = 0.16; sound.music.connect(sound.master);
      sound.sfx = ac.createGain();   sound.sfx.gain.value = 0.55;   sound.sfx.connect(sound.master);
      // 타격음·하이햇용 흰 소음 1초
      const buf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      sound.noise = buf;
    }
    if (sound.ctx.state === 'suspended') sound.ctx.resume();
    if (!sound.bgmOn) { sound.bgmOn = true; sound.nextNote = sound.ctx.currentTime + 0.1; sound.step = 0; }
  } catch (e) { /* 소리 없이 진행 */ }
}
function toggleMute() {
  sound.muted = !sound.muted;
  if (sound.master) sound.master.gain.setTargetAtTime(sound.muted ? 0 : 0.8, sound.ctx.currentTime, 0.02);
}

// 짧은 음 하나: 파형·주파수(시작→끝)·길이·음량
function tone(type, f0, f1, dur, vol, out, t = sound.ctx.currentTime) {
  const ac = sound.ctx, o = ac.createOscillator(), g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(out);
  o.start(t); o.stop(t + dur + 0.02);
}
// 소음 한 번: 필터 종류·중심 주파수(시작→끝)·길이·음량
function noiseBurst(filterType, f0, f1, dur, vol, out, t = sound.ctx.currentTime) {
  const ac = sound.ctx, src = ac.createBufferSource(), flt = ac.createBiquadFilter(), g = ac.createGain();
  src.buffer = sound.noise;
  flt.type = filterType;
  flt.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) flt.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(flt); flt.connect(g); g.connect(out);
  src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
}
function canPlay() { return sound.ctx && sound.ctx.state === 'running'; }

// 효과음
const sfx = {
  // 밀치기 적중: 낮은 '퍽' + 짝 소리. 세게 맞을수록 크고 낮게
  hit(power = 1) {
    if (!canPlay()) return;
    const p = Math.min(1.8, Math.max(0.5, power));
    tone('sine', 150 / Math.sqrt(p), 45, 0.18 + 0.05 * p, 0.9 * Math.min(1, p), sound.sfx);
    noiseBurst('bandpass', 1800, 700, 0.09, 0.7 * Math.min(1.2, p), sound.sfx);
  },
  // 맞부딪힘: 손바닥끼리 '짝' + 짧은 금속성 울림
  clash() {
    if (!canPlay()) return;
    noiseBurst('highpass', 2500, 2500, 0.07, 0.9, sound.sfx);
    tone('triangle', 880, 860, 0.25, 0.25, sound.sfx);
    tone('triangle', 1320, 1300, 0.2, 0.15, sound.sfx);
  },
  // 헛침/피하기: 바람 가르는 '휙'
  whoosh(vol = 0.35) {
    if (!canPlay()) return;
    noiseBurst('bandpass', 500, 2200, 0.16, vol, sound.sfx);
  },
  // 쓰러짐: 묵직한 쿵
  ko() {
    if (!canPlay()) return;
    tone('sine', 110, 35, 0.6, 1, sound.sfx);
    noiseBurst('lowpass', 600, 120, 0.4, 0.6, sound.sfx);
  },
  // 메뉴 이동/선택
  tick() { if (canPlay()) tone('square', 660, 660, 0.05, 0.08, sound.sfx); },
  select() {
    if (!canPlay()) return;
    const t = sound.ctx.currentTime;
    tone('square', 523, 523, 0.08, 0.1, sound.sfx, t);
    tone('square', 784, 784, 0.12, 0.1, sound.sfx, t + 0.07);
  },
  // 라운드 승리/패배 짧은 멜로디
  win() {
    if (!canPlay()) return;
    const t = sound.ctx.currentTime;
    [523, 659, 784, 1047].forEach((f, i) => tone('square', f, f, 0.16, 0.1, sound.sfx, t + i * 0.1));
  },
  lose() {
    if (!canPlay()) return;
    const t = sound.ctx.currentTime;
    [392, 330, 262, 196].forEach((f, i) => tone('triangle', f, f, 0.22, 0.18, sound.sfx, t + i * 0.14));
  },
};

// 배경음: 북(킥)·박수(스네어)·하이햇 + 베이스 (Am - F - C - G 반복, 16칸 x 4마디)
const BGM_BASS = [55, 43.65, 65.41, 49];    // A1, F1, C2, G1
function scheduleBgmStep(step, t) {
  const bar = Math.floor(step / 16) % 4, s = step % 16, out = sound.music;
  if (s === 0 || s === 8 || s === 10) tone('sine', 120, 40, 0.22, 1, out, t);          // 킥
  if (s === 4 || s === 12) noiseBurst('bandpass', 1500, 900, 0.12, 0.6, out, t);       // 박수
  if (s % 2 === 0) noiseBurst('highpass', 7000, 7000, 0.03, s % 4 === 2 ? 0.35 : 0.2, out, t); // 하이햇
  if (s % 2 === 0) {                                                                     // 베이스 (8분음표)
    const root = BGM_BASS[bar] * (s === 6 || s === 14 ? 2 : 1);
    tone('triangle', root * 2, root * 2, 0.16, 0.5, out, t);
  }
  if (s === 0) tone('square', BGM_BASS[bar] * 8, BGM_BASS[bar] * 8, 0.35, 0.06, out, t); // 마디 첫 박 강조음
}
function updateMusic() {
  if (!sound.bgmOn || !canPlay()) return;
  const stepDur = 60 / BGM_BPM / 4;
  // 화면이 잠깐 멈췄다 돌아오면 밀린 음을 한꺼번에 치지 않도록 건너뜀
  if (sound.nextNote < sound.ctx.currentTime - 0.2) sound.nextNote = sound.ctx.currentTime + 0.05;
  while (sound.nextNote < sound.ctx.currentTime + 0.12) {
    scheduleBgmStep(sound.step, sound.nextNote);
    sound.nextNote += stepDur;
    sound.step = (sound.step + 1) % 64;
  }
}

// ---------- 이미지 (VARCO 이미지가 있으면 사용, 없으면 도형으로 대체) ----------
// 모든 캐릭터 이미지는 "오른쪽을 바라보는" 방향으로 만들면 됨. 상대는 자동 좌우반전.
const IMG_STATES = ['idle', 'windup', 'push', 'dodge', 'focus', 'hit', 'down', 'win'];
const images = {};
// 후보 파일명을 차례로 시도해서 처음 성공한 것을 사용 (대소문자 다른 이름도 지원)
function loadImage(key, candidates) {
  const list = Array.isArray(candidates) ? candidates : [candidates];
  const img = new Image();
  let i = 0;
  img.onload = () => { images[key] = img; };
  img.onerror = () => { if (++i < list.length) img.src = 'assets/images/' + list[i]; };
  img.src = 'assets/images/' + list[0];
}
const cap = s => s[0].toUpperCase() + s.slice(1);
loadImage('background', ['BG_Base.png', 'background.png']);
loadImage('impact', ['BG_Flash.png']);       // 타격 순간 번쩍 효과
loadImage('logo', ['Logo.webp', 'Logo.png']); // 타이틀 로고 (투명 배경)

// 캐릭터 이미지 파일 후보 (폴더 안 → 폴더 밖 순서, 대소문자 다른 이름도 지원)
//   플레이어: Player/Player_base.png  (또는 Player_base.png)
//   상대 N층: Enemy_N/Enemy_N_base.png (없으면 공용 Enemy_base.png)
// 기본 자세(idle)는 파일명 'base' 사용
function spriteFiles(folder, prefix, state) {
  const names = state === 'idle' ? ['base', 'idle'] : [state];
  return names.flatMap(n => [
    `${folder}/${prefix}_${n}.png`, `${folder}/${prefix}_${cap(n)}.png`,
    `${prefix}_${n}.png`, `${prefix}_${cap(n)}.png`,
  ]);
}
const ENEMY_COUNT = 7;   // 상대 이미지 세트 수 (STAGES 순서대로 1~7)
for (const s of IMG_STATES) {
  loadImage(`player_${s}`, spriteFiles('Player', 'Player', s));
  for (let n = 1; n <= ENEMY_COUNT; n++) {
    // 층별 세트가 없으면 공용 Enemy_*.png 로 대체
    loadImage(`enemy${n}_${s}`, [...spriteFiles(`Enemy_${n}`, `Enemy_${n}`, s), ...spriteFiles('Enemy', 'Enemy', s)]);
  }
}

// 배경 이미지에서 캐릭터가 서는 링 바닥 높이 (이미지 높이 대비 비율, BG_Base.png 기준)
const BG_FLOOR = 570 / 864;

// 캐릭터 이미지 그리기 기준
// 발 위치는 이미지마다 자동으로 계산 (투명하지 않은 픽셀 중 가장 아래 줄 = 발끝,
// 서 있는 자세는 발 부분의 가운데, 쓰러짐·승리는 몸 전체의 가운데를 기준으로 맞춤)
const SPRITE = {
  drawH: 235,                 // 화면에 그릴 이미지 높이 (920px 원본 기준 캐릭터 키 약 230)
  refSize: 920,               // 이미지 크기가 다르면 이 크기 기준으로 비율 맞춤
};
function spriteAnchor(img, pose) {
  const cacheKey = pose === 'down' || pose === 'win' ? '_anchorBox' : '_anchorFeet';
  if (img[cacheKey]) return img[cacheKey];
  let anchor = { x: img.width * 0.51, footY: img.height - 2 };   // 계산 실패 시 기본값
  try {
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    const W2 = img.width, H2 = img.height, alphaAt = (x, y) => d[(y * W2 + x) * 4 + 3];
    let minX = W2, maxX = -1, maxY = -1;
    for (let y = 0; y < H2; y += 2) for (let x = 0; x < W2; x += 2) {
      if (alphaAt(x, y) > 40) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y > maxY) maxY = y; }
    }
    if (maxY >= 0) {
      let x0 = (minX + maxX) / 2;
      if (cacheKey === '_anchorFeet') {      // 발 부분(아래 30px)의 가운데
        let sx = 0, cnt = 0;
        for (let y = Math.max(0, maxY - 30); y <= maxY; y += 2) for (let x = 0; x < W2; x += 2) {
          if (alphaAt(x, y) > 40) { sx += x; cnt++; }
        }
        if (cnt) x0 = sx / cnt;
      }
      anchor = { x: x0, footY: maxY };
    }
  } catch (e) { /* file:// 등으로 픽셀을 못 읽으면 기본값 */ }
  img[cacheKey] = anchor;
  return anchor;
}
// 해당 상태 이미지가 없을 때 대신 쓸 이미지 (기본 자세 _base 이미지가 없을 때만 밀치기 준비 자세로 대체)
const IMG_FALLBACK = { idle: ['windup', 'dodge'], win: ['idle', 'windup'] };

// ---------- 규칙 / 밸런스 수치 ----------
const RULES = {
  maxBalance: 100,
  whiffStagger: 0.2,      // 헛밀었을 때 잠깐 휘청
  whiffMindPenalty: 10,   // 밀었는데 상대가 피하면 내 집중력 감소
  focusVulnMult: 2.0,     // 정신집중 중 밀리면 피해 배율
  dodgeWindow: 0.3,       // 피하기 판정 시간
  dodgeCooldown: 0.8,
  staggerTime: 0.25,      // 밀렸을 때 행동 불가 시간 (기준 피해를 받았을 때)
  staggerRefPct: 12,      // 자세 회복 시간 기준 피해 (최대 균형 대비 %). 24%면 2배, 6%면 절반
  staggerScaleMax: 2.5,   // 피해 비례 배율 상한 (아주 세게 맞아도 최대 이만큼)
  aiFeintChance: 0.3,     // 상대가 밀치는 척('!' 예고)만 하고 회피할 확률 (영리함에 따라 x0.5~x1.5)
  aiSkillDodgeBonus: 0.2, // 영리함 1일 때 추가 회피 확률
  // [경련] 피하기·정신집중 없이 밀치기만 연속으로 하면 걸리는 디버프 (플레이어·상대 공통)
  crampStreak: 4,         // 이 횟수만큼 밀치기만 이어서 하면 경련
  crampGap: 1.2,          // 밀치기 사이가 이 시간(초)보다 길면 연속이 끊김
  crampTime: 3,           // 경련 지속 시간
  crampSpdMult: 0.6,      // 경련 중 공격속도 배율 (-40%)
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
  mageWhiffMult: 2.5,     // [전직 - 마법사] 공격이 빗나갈 때 내 집중력 감소 배율 (기본 10 → 25)
  mageMindDrain: 10,      // [전직 - 마법사] 공격 적중 시 상대 집중력 감소량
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
  noStun: false,    // 계란으로 많이치기: 내 밀치기에 맞아도 상대가 휘청(행동 불가)하지 않음
  mage: false,      // 전직 - 마법사: 빗나가면 집중력 크게 감소, 맞히면 상대 집중력 감소
};

// ---------- 스테이지(상대) ----------
// dodge: 플레이어 밀치기를 피할 확률 / aggro: 공격 성향 / think: 판단 간격(초)
// skill: AI 영리함 0~1 (빈틈 노리기·반격 활용·안전한 집중·밀치는 척 등. 층이 높을수록 높음)
const STAGES = [
  { name: '손바닥 펴고 일어서', color: '#7fb069', atk: 8,  atkSpeed: 0.7,  decay: 2.4, hitTaken: 1.15, focusRegen: 12, windup: 0.6,  dodge: 0.10, aggro: 0.45, think: [0.6, 1.1], skill: 0 },
  { name: '손바닥 씨름 헤비급', color: '#e0a458', atk: 10, atkSpeed: 0.8,  decay: 2.6, hitTaken: 1.1,  focusRegen: 14, windup: 0.55, dodge: 0.18, aggro: 0.55, think: [0.5, 1.0], skill: 0.15 },
  { name: '가면의 사나이', color: '#c8553d', atk: 13, atkSpeed: 0.8,  decay: 2.6, hitTaken: 0.95, focusRegen: 15, windup: 0.52, dodge: 0.22, aggro: 0.6,  think: [0.45, 0.9], skill: 0.3 },
  { name: '말년 병장', color: '#5c80bc', atk: 12, atkSpeed: 1.05, decay: 2.8, hitTaken: 1.0,  focusRegen: 16, windup: 0.46, dodge: 0.32, aggro: 0.65, think: [0.4, 0.8], skill: 0.5 },
  { name: '챔피언 사냥꾼', color: '#9b5de5', atk: 18, atkSpeed: 0.7,  decay: 2.8, hitTaken: 0.8,  focusRegen: 16, windup: 0.5,  dodge: 0.2,  aggro: 0.7,  think: [0.4, 0.8], skill: 0.6 },
  { name: '라이벌', color: '#2a9d8f', atk: 15, atkSpeed: 1.15, decay: 3.0, hitTaken: 0.9,  focusRegen: 18, windup: 0.42, dodge: 0.42, aggro: 0.7,  think: [0.35, 0.7], skill: 0.8 },
  { name: '손바닥의 신', color: '#e63946', atk: 18, atkSpeed: 1.25, decay: 3.0, hitTaken: 0.85, focusRegen: 20, windup: 0.38, dodge: 0.5,  aggro: 0.8,  think: [0.3, 0.6], skill: 1 },
];

// ---------- 증강 ----------
// unique: true 인 증강은 한 번만 획득 가능
const AUGMENTS = [
  { id: 'atk',     name: '근력 단련',   desc: '공격력 +25%',                        apply: s => { s.atk *= 1.25; } },
  { id: 'spd',     name: '빠른 손',     desc: '공격속도 +10%',                      apply: s => { s.atkSpeed *= 1.1; } },
  { id: 'tumbler', name: '오뚜기', desc: '밀린 뒤 자세를 되찾는 시간 -40%', apply: s => { s.staggerMult *= 0.6; } },
  { id: 'guard',   name: '밸런스 킹', desc: '밀렸을 때 균형 감소 -15%',           apply: s => { s.hitTaken *= 0.85; } },
  { id: 'counter', name: '반격의 달인', desc: '회피 성공 후 0.5초 안에 반격 시 피해 1.4배', unique: true, apply: s => { s.fastCounter = true; } },
  { id: 'heavy',   name: '리더는 묵직해야 한다', desc: '공격속도 -45%, 공격력 +80%', unique: true, apply: s => { s.atkSpeed *= 0.55; s.atk *= 1.8; } },
  { id: 'rapid',   name: '계란으로 많이치기', desc: '공격속도 +80%, 공격력 -40%, 상대가 더 이상 자세가 무너지지 않음', unique: true, apply: s => { s.atkSpeed *= 1.8; s.atk *= 0.6; s.noStun = true; } },
  { id: 'zen',     name: '집중 각성',   desc: '정신집중 0.6초 이상 후 3초간 공격력·공격속도 +35%', unique: true, apply: s => { s.focusBuff = true; } },
  { id: 'superfocus', name: '초집중!', desc: '집중력 최대량 +25 (추가분은 맞부딪힘으로만 회복) 집중력이 꽉 차면 공격력 +60%', unique: true, apply: s => { s.mindBonus += RULES.superFocusBonus; } },
  { id: 'sleepwalk', name: '몽유병', desc: '급성피로 상태인 동안 공격속도 +80% (중복 획득 시 누적)', apply: s => { s.sleepwalk += 1; } },
  { id: 'crisis', name: '위기의식', desc: '밀치기가 연속 3번 빗나가면 다음 적중까지 공격력 +50%', unique: true, apply: s => { s.crisis = true; } },
  { id: 'madness', name: '광기', desc: '정신집중으로 균형을 회복할 수 없음. 대신 밀치기 적중 시 피해의 10%만큼 균형 회복', unique: true, apply: s => { s.madness = true; } },
  { id: 'mage', name: '전직 - 마법사', desc: '밀치기가 빗나가면 집중력이 크게 감소 (-25). 대신 적중 시 상대 집중력 -10', unique: true, apply: s => { s.mage = true; } },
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
  impacts: [],        // 타격 번쩍 효과 (BG_Flash.png)
  time: 0,
};

const keys = { space: false, spaceLock: false };

// 조작 설명 표시 여부 (H 키로 켜기/끄기). 게임은 항상 설명이 꺼진 상태로 시작
let showHelp = false;
function toggleHelp() { showHelp = !showHelp; }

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
    attackStreak: 0, sinceAttack: 99, crampTimer: 0,   // [경련] 연속 밀치기 수 / 마지막 밀치기 후 시간 / 남은 시간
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
    * (isSleepwalking(f) ? sleepwalkMult(f) : 1)
    * (f.crampTimer > 0 ? RULES.crampSpdMult : 1);   // [경련] 공격만 연속으로 하면 공격속도 감소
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
  // [경련] 피하기·정신집중 없이 밀치기만 이어서 하면 누적 → 기준 횟수가 되면 경련 (이번 밀치기부터 공격속도 감소)
  if (att.sinceAttack > RULES.crampGap) att.attackStreak = 0;   // 한동안 쉬었으면 초기화
  att.attackStreak++;
  att.sinceAttack = 0;
  if (att.attackStreak >= RULES.crampStreak) {
    att.attackStreak = 0;
    att.crampTimer = RULES.crampTime;
    addFloat(att, '경련!', '#ff8fab');
  }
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
  f.attackStreak = 0;          // 피하기를 섞으면 연속 공격 초기화 (경련 방지)
  if (f.isPlayer) sfx.whoosh(0.2);   // 내 피하기 동작 소리 (작게)
  f.dodgeTimer = RULES.dodgeWindow;
  f.dodgeCd = RULES.dodgeCooldown;
  return true;
}

function startFocus(f) {
  if (!canAct(f) || f.focusing) return;
  if (f.mind < RULES.mindMinStart) return; // 집중력 부족
  f.attackStreak = 0;          // 정신집중을 섞어도 연속 공격 초기화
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

// 받은 피해에 따른 자세 회복 시간 배율
// 받은 피해를 최대 균형 대비 %로 바꿔서 기준 %와 비교
function staggerDmgScale(dmg) {
  const pct = dmg / RULES.maxBalance * 100;
  return Math.min(RULES.staggerScaleMax, pct / RULES.staggerRefPct); // 하한 없음: 약한 공격은 그만큼 짧게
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
    sfx.clash();
    game.shake = Math.max(game.shake, 10);
    game.hitStop = RULES.hitStop;
    addImpact((att.x + def.x) / 2, GROUND - 130, 0.8);  // 손바닥이 맞닿은 곳
  } else if (def.dodgeTimer > 0) {
    // 회피 성공 → 공격자가 헛힘
    att.stagger = RULES.whiffStagger;
    addFloat(def, '회피!', '#8ecae6');
    sfx.whoosh(0.45);
    // [전직 - 마법사] 빗나가면 집중력이 크게 깎임
    const whiffMind = RULES.whiffMindPenalty * (att.stats.mage ? RULES.mageWhiffMult : 1);
    att.mind = Math.max(0, att.mind - whiffMind);
    addFloat(att, `집중력 -${Math.round(whiffMind)}`, '#6c9bd2');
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
    sfx.hit(dmg / 14);        // 피해가 클수록 묵직한 타격음
    // [위기의식] 적중하면 해제, 빗나감 횟수 초기화 (발동 중이었다면 이번 피해에 이미 반영됨)
    att.missStreak = 0;
    att.crisisActive = false;
    // [광기] 적중 시 준 피해의 일부만큼 균형 회복
    if (att.stats.madness) {
      const heal = Math.min(RULES.maxBalance - att.balance, dmg * RULES.madnessLifesteal);
      att.balance += heal;
      if (heal > 0.05) addFloat(att, `+${heal.toFixed(1)}`, '#57cc99');
    }
    // [전직 - 마법사] 적중 시 상대 집중력 감소 (0이 되면 상대가 급성피로)
    if (att.stats.mage && def.mind > 0) {
      const drain = Math.min(def.mind, RULES.mageMindDrain);
      def.mind -= drain;
      addFloat(def, `집중력 -${Math.round(drain)}`, '#9d7bff');
    }
    // [계란으로 많이치기] 공격자가 보유하면 상대가 휘청하지 않고(피격 모션도 아주 짧게),
    // 준비 중이던 밀치기·회피 예고도 끊기지 않음
    const noStun = att.stats.noStun;
    if (!noStun) {
      def.windup = 0;          // 준비 중이던 밀치기 취소
      def.tell = 0;            // 회피 예고도 취소
      def.counterReady = 0;
    }
    endFocus(def, false);    // 집중 끊김 (각성 없음)
    // 자세 회복 시간: 받은 피해에 비례 (기준 피해보다 세게 맞으면 길어지고, 약하면 짧아짐)
    // 오뚜기는 여기에 배율로 줄여줌
    const dmgScale = noStun ? 0 : staggerDmgScale(dmg);
    def.stagger = RULES.staggerTime * dmgScale * def.stats.staggerMult;
    // 집중 중 피격은 더 오래, 더 크게 흔들림
    def.hitScale = wasFocusing ? 1.8 : 1;
    // 피격 모션도 자세 회복 시간에 맞춰 늘이고 줄임 (오뚜기면 빨리 일어섬)
    def.hitDur = noStun ? 0.12
      : HIT_ANIM_TIME * (wasFocusing ? 1.4 : 1) * Math.max(0.5, dmgScale * def.stats.staggerMult);
    def.hitAnim = def.hitDur;
    addFloat(def, `-${Math.round(dmg)}`, isCounter ? '#ffb703' : '#ff5c5c');
    if (isCounter) addFloat(def, `반격 x${counterMult.toFixed(1)}!`, '#ffb703');
    if (wasFocusing) addFloat(def, '집중 중 피격!', '#ff5c5c');
    // 타격감: 화면 흔들림 + 히트스톱 + 플래시 (피해가 클수록 강하게)
    const shakeMult = wasFocusing ? RULES.focusHitShake : 1;
    game.shake = Math.min(26 * shakeMult, (9 + dmg * 0.7) * shakeMult);
    game.hitStop = RULES.hitStop * (wasFocusing ? 1.8 : 1);
    game.flash = (def.isPlayer ? 0.18 : 0.1) * (wasFocusing ? 1.5 : 1);
    // 맞은 쪽 몸 앞(손바닥이 닿는 곳)에 번쩍 효과, 피해가 클수록 크게
    addImpact(def.x - def.dir * 30, GROUND - 130, Math.min(1.6, 0.7 + dmg / 30));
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
  f.sinceAttack += dt;
  f.crampTimer = Math.max(0, f.crampTimer - dt);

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
  return {
    cfg, skill: cfg.skill || 0,
    think: rand(cfg.think[0], cfg.think[1]), focusLeft: 0,
    // 빈틈 대응: 빈틈을 본 뒤 반응까지 걸리는 시간 (영리할수록 빠름)
    react: -1, reactAction: null,
    seenPlayerStagger: false, seenOwnCounter: false, seenPlayerPush: false,
    retaliate: -1,     // 맞받아 밀기까지 남은 반응 시간
    punishLeft: 0,     // 맞받아 밀기를 계속 시도할 남은 시간
  };
}

// 영리함에 따라 반응 시간 (skill 0: 0.4초 ~ skill 1: 0.08초)
function aiReactTime(ai) { return 0.4 - 0.32 * ai.skill + rand(0, 0.06); }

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
  // [영리함] 집중 중에 플레이어가 밀기 시작하면 집중을 끊음 (집중 중 피격 2배를 피함)
  if (e.focusing && Math.random() < ai.skill) endFocus(e, true);
  // [영리함] 영리할수록 플레이어 밀치기를 잘 읽고 피함
  const dodgeChance = Math.min(0.85, ai.cfg.dodge + RULES.aiSkillDodgeBonus * ai.skill);
  if (Math.random() < dodgeChance) {
    startDodgeTell(e, p.windup - rand(0.03, 0.22));
  }
}

function updateAI(dt) {
  const ai = game.ai, e = game.enemy, p = game.player;
  if (e.down || p.down) return;

  // ----- [영리함] 맞받아 밀기 -----
  // 플레이어 밀치기가 막 끝났는데 나는 휘청하지 않은 경우(계란으로 많이치기 등) → 바로 맞받아 밀기.
  // 플레이어는 방금 민 직후라 다음 밀치기 준비 중이 아니므로 맞부딪힘이 잘 안 남.
  // (빗나간 경우는 플레이어가 휘청 → 아래 '빈틈 노리기'가 처리)
  if (p.pushAnim > 0 && !ai.seenPlayerPush) {
    ai.seenPlayerPush = true;
    if (e.stagger <= 0 && p.stagger <= 0 && Math.random() < ai.skill) {
      if (e.tell > 0) e.tell = 0;      // 이미 맞았으니 준비하던 회피는 접고 반격
      ai.retaliate = 0.04 + 0.12 * (1 - ai.skill) + rand(0, 0.03);
    }
  }
  if (p.pushAnim <= 0) ai.seenPlayerPush = false;
  if (ai.retaliate >= 0) {
    ai.retaliate -= dt;
    if (ai.retaliate < 0) ai.punishLeft = 0.25;  // 지금 못 움직이면(회피 동작 중 등) 잠깐 동안 계속 시도
  }
  if (ai.punishLeft > 0) {
    ai.punishLeft -= dt;
    if (e.cooldown <= 0 && startAttack(e, p)) ai.punishLeft = 0;
  }

  if (e.tell > 0) return; // '!' 예고 중 (곧 회피)

  if (e.focusing) {
    ai.focusLeft -= dt;
    // [영리함] 집중력을 바닥까지 쓰지 않음 (급성피로 회피)
    const tooLow = ai.skill >= 0.3 && e.mind < 6;
    if (ai.focusLeft <= 0 || tooLow || e.balance >= RULES.maxBalance - 1) endFocus(e, true);
    return;
  }

  // ----- [영리함] 빈틈 노리기: 매 프레임 확인, 반응 시간 뒤 행동 -----
  // 플레이어가 헛치거나 맞아서 휘청이는 동안 → 밀기
  if (p.stagger > 0 && !ai.seenPlayerStagger) {
    ai.seenPlayerStagger = true;
    if (Math.random() < ai.skill) { ai.react = aiReactTime(ai); ai.reactAction = 'punish'; }
  }
  if (p.stagger <= 0) ai.seenPlayerStagger = false;
  // 내가 피한 직후(반격 기회) → 반격 배율 받고 밀기
  if (e.counterTimer > 0 && !ai.seenOwnCounter) {
    ai.seenOwnCounter = true;
    if (Math.random() < ai.skill) { ai.react = aiReactTime(ai) * 0.7; ai.reactAction = 'punish'; }
  }
  if (e.counterTimer <= 0) ai.seenOwnCounter = false;
  if (ai.react >= 0) {
    ai.react -= dt;
    if (ai.react < 0) {
      if (ai.reactAction === 'punish' && e.cooldown <= 0) startAttack(e, p);
      ai.reactAction = null;
    }
  }

  ai.think -= dt;
  if (ai.think > 0) return;
  ai.think = rand(ai.cfg.think[0], ai.cfg.think[1]);

  // 플레이어가 집중 중이면 노림 (영리할수록 놓치지 않음)
  if (p.focusing && e.cooldown <= 0 && Math.random() < 0.6 + 0.4 * ai.skill) {
    startAttack(e, p);
    return;
  }
  // 균형이 낮으면 정신집중
  // [영리함] 플레이어가 곧 밀 수 있는 상태(쿨타임 거의 끝)면 집중하지 않음
  const playerReady = p.cooldown < 0.3 && !p.focusing && p.stagger <= 0;
  const focusLine = 45 + 10 * ai.skill;    // 영리할수록 미리 회복
  if (e.balance < focusLine && p.windup <= 0 && e.mind >= 20 * ai.skill &&
      !(playerReady && Math.random() < ai.skill) && Math.random() < 0.45) {
    startFocus(e);
    if (e.focusing) ai.focusLeft = rand(0.6, 1.5);
    return;
  }
  if (e.cooldown <= 0 && Math.random() < ai.cfg.aggro) {
    // 일정 확률로 밀치는 척('!' + 준비 자세)만 하고 회피 → 플레이어가 맞받아 밀면 헛침
    // [영리함] 영리할수록 밀치는 척을 자주 섞음
    const feint = RULES.aiFeintChance * (0.5 + ai.skill);
    if (e.dodgeCd <= 0 && Math.random() < feint) startDodgeTell(e, e.stats.windup);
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
    focusRegen: cfg.focusRegen, windup: cfg.windup, counterMult: 1.2, fastCounter: false, focusBuff: false, mindBonus: 0, sleepwalk: 0, crisis: false, madness: false, staggerMult: 1, noStun: false, mage: false,
  }, false, cfg.name, cfg.color, 560, -1);
  // 이 층 상대 이미지 세트 (Enemy_1 ~ Enemy_7, STAGES 순서)
  game.enemy.sprite = `enemy${Math.min(game.stage + 1, ENEMY_COUNT)}`;
  game.ai = createAI(cfg);
  game.scene = 'fight';
  game.phase = 'intro';
  game.timer = RULES.introTime;
  game.floats = [];
  game.impacts = [];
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
    sfx.ko();
    setTimeout(() => (game.winner === 'player' ? sfx.win() : sfx.lose()), 450);
  }
}

// ---------- 입력 ----------
window.addEventListener('keydown', ev => {
  if ([' ', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(ev.key)) ev.preventDefault();
  if (ev.key === ' ') keys.space = true;
  if (ev.repeat) return;
  initAudio();   // 첫 키 입력에서 소리 시작 (브라우저 자동재생 정책)
  // 한글 입력 상태에서도 동작하도록 실제 키 위치(code)로 판단 (F = ㄹ, H = ㅗ, M = ㅡ)
  if (ev.code === 'KeyF') { toggleFullscreen(); return; }
  if (ev.code === 'KeyH') { toggleHelp(); return; }
  if (ev.code === 'KeyM') { toggleMute(); return; }

  switch (game.scene) {
    case 'title':
      if (ev.key === ' ') {
        if (!document.fullscreenElement) toggleFullscreen();
        sfx.select();
        startRun();
      }
      break;
    case 'fight':
      if (game.phase !== 'play') break;
      if (ev.key === 'ArrowRight') startAttack(game.player, game.enemy);
      else if (ev.key === 'ArrowLeft') startDodge(game.player);
      break;
    case 'augment':
      if (ev.key === 'ArrowLeft') { game.choiceIdx = (game.choiceIdx + 2) % 3; sfx.tick(); }
      else if (ev.key === 'ArrowRight') { game.choiceIdx = (game.choiceIdx + 1) % 3; sfx.tick(); }
      else if (ev.key === ' ') { sfx.select(); pickAugment(); }
      break;
    case 'gameover':
    case 'victory':
      if (ev.key === ' ') { sfx.select(); startRun(); }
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
// 웹 페이지 안에 넣어서(공유 링크 등) 열면 화면을 클릭해야 키 입력이 들어오므로,
// 시작 화면에서는 클릭/터치로도 시작할 수 있게 함
canvas.addEventListener('pointerdown', () => {
  window.focus();
  initAudio();
  if (game.scene === 'title') { sfx.select(); startRun(); }
});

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
  for (const im of game.impacts) im.life -= dt;
  game.impacts = game.impacts.filter(im => im.life > 0);
}

// ---------- 타격 번쩍 효과 ----------
const IMPACT_LIFE = 0.22;
function addImpact(x, y, size) {
  game.impacts.push({ x, y, size, life: IMPACT_LIFE, rot: Math.random() * Math.PI });
}
function drawImpacts() {
  const img = images.impact;
  for (const im of game.impacts) {
    const t = 1 - im.life / IMPACT_LIFE;           // 0 → 1
    const d = 150 * im.size * (0.6 + 0.6 * t);     // 빠르게 커지면서
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 1 - t * t;                   // 사라짐
    ctx.translate(im.x, im.y);
    ctx.rotate(im.rot + t * 0.4);
    if (img) ctx.drawImage(img, -d / 2, -d / 2, d, d);
    else {                                         // 이미지가 없으면 원으로 대체
      ctx.fillStyle = 'rgba(200,220,255,0.8)';
      ctx.beginPath(); ctx.arc(0, 0, d / 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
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
// 글자 테두리 (가시성). render()에서 전투·시작 화면일 때만 켬 → 증강 선택/결과 화면은 제외
let textOutline = false;
const OUTLINE_MIN_SIZE = 14;   // 이보다 작은 글자(HUD 칩·쿨타임 라벨 등)는 테두리를 넣으면 오히려 뭉개져서 제외

// 흰색·회색처럼 밝은 무채색 글자인지 (흰 테두리를 두르면 안 보이므로 이런 글자만 어두운 테두리)
function isLightGray(color) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color);
  if (!m) return false;
  let h = m[1];
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
  return Math.max(r, g, b) - Math.min(r, g, b) < 24 && (r + g + b) / 3 > 150;
}

function text(str, x, y, size, color, align = 'center', weight = 'bold') {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if (textOutline && size >= OUTLINE_MIN_SIZE) {
    // 흰 테두리 + 바깥쪽 얇은 어두운 선 (연한 색 글자도 흰 테두리와 섞이지 않고, 밝은 배경에서도 보이게)
    // 흰/회색 글자는 흰 테두리 대신 어두운 테두리만
    const w = Math.max(2, size * 0.1);   // 흰 선 두께 (글자 크기의 10%)
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    ctx.lineWidth = w + 2;
    ctx.strokeText(str, x, y);
    if (!isLightGray(color)) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = w;
      ctx.strokeText(str, x, y);
    }
  }
  ctx.fillStyle = color;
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
    // 배경의 링 바닥(이미지 높이의 BG_FLOOR 지점)이 캐릭터 발 위치(GROUND)에 오도록 맞추고,
    // 보이는 영역을 빈틈없이 덮도록 확대 (가로는 가운데 정렬)
    const img = images.background;
    const fy = BG_FLOOR * img.height;
    const s = Math.max(
      w / img.width,
      (GROUND - y0) / fy,
      (y0 + h - GROUND) / (img.height - fy),
    );
    ctx.drawImage(img, W / 2 - img.width * s / 2, GROUND - fy * s, img.width * s, img.height * s);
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

// 상태 이미지를 찾고, 없으면 대체 이미지 → 기본 자세 순으로 사용 (모두 없으면 null → 막대 인간)
function spriteFor(prefix, pose) {
  for (const p of [pose, ...(IMG_FALLBACK[pose] || []), 'idle', ...IMG_FALLBACK.idle]) {
    const img = images[`${prefix}_${p}`];
    if (img) return img;
  }
  return null;
}

function poseOf(f) {
  if (f.down) return 'down';
  // 라운드 승리 자세
  if (game.phase === 'end' && game.winner === (f.isPlayer ? 'player' : 'enemy')) return 'win';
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
  const prefix = f.isPlayer ? 'player' : (f.sprite || 'enemy1');
  const img = spriteFor(prefix, pose);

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
  // 쓰러짐: 막대 인간은 회전시켜 눕히고, 이미지는 쓰러진 그림 그대로 사용
  ctx.rotate(f.down ? (img ? 0 : -1.35) : wobble + hitTilt);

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
    // 발 위치를 바닥(0,0)에 맞춰 그림. 자세 그림 자체가 동작을 보여주므로 기울임은 절반만
    const s = SPRITE.drawH / SPRITE.refSize * (SPRITE.refSize / img.height);
    const a = spriteAnchor(img, pose);
    const dx = -a.x * s + lean * 0.5, dy = -a.footY * s;
    const dw = img.width * s, dh = img.height * s;
    ctx.drawImage(img, dx, dy, dw, dh);
    if (flashWhite) {               // 맞는 순간 하얗게 번쩍 (같은 그림을 밝게 겹쳐 그림)
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.6;
      ctx.drawImage(img, dx, dy, dw, dh);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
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
  if (f.stats.mage) list.push({ label: `마법사 적중 시 상대 집중력 -${RULES.mageMindDrain}`, color: '#9d7bff' });
  if (f.crisisActive) list.push({ label: `위기의식 공격력 x${RULES.crisisAtkMult}`, color: '#ff6b6b' });
  // [경련] 디버프 / 연속 밀치기 경고 (2번째부터 표시, 쉬면 사라짐)
  if (f.crampTimer > 0) list.push({ label: `경련 공속 x${RULES.crampSpdMult}`, color: '#ff8fab', debuff: true, ratio: f.crampTimer / RULES.crampTime });
  else if (f.attackStreak >= 2 && f.sinceAttack <= RULES.crampGap)
    list.push({ label: `연속 밀치기 ${f.attackStreak}/${RULES.crampStreak}`, color: '#ffb4c6', ratio: 1 - f.sinceAttack / RULES.crampGap });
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
  // 밝은 배경 위에서도 HUD 글자가 잘 보이도록 위/아래에 어두운 그라데이션 띠
  const r = visibleRect();
  let g = ctx.createLinearGradient(0, r.y, 0, 135);
  g.addColorStop(0, 'rgba(0,0,0,0.7)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(r.x, r.y, r.w, 135 - r.y);
  g = ctx.createLinearGradient(0, H - 70, 0, r.y + r.h);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.75)');
  ctx.fillStyle = g;
  ctx.fillRect(r.x, H - 70, r.w, r.y + r.h - (H - 70));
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
  if (showHelp) text('→ 밀치기    ← 피하기    Space(홀드) 정신집중    H 설명 끄기    M 소리', W / 2, H - 18, 15, '#bbb', 'center', 'normal');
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
    `   자세회복 ${(RULES.staggerTime * s.staggerMult).toFixed(2)}s(피해 ${RULES.staggerRefPct}% 기준)` +
    `   반격 x${s.counterMult.toFixed(1)}` + (s.fastCounter ? ` (0.5초 안 x${RULES.fastCounterMult.toFixed(1)})` : '');
}

// 둥근 사각형 경로 (fill/stroke는 호출한 쪽에서)
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawTitle() {
  drawBackground();
  dim(0.5);
  if (images.logo) {
    // 로고: 살짝 숨 쉬듯 커졌다 작아짐
    const img = images.logo;
    const lw = 520 * (1 + Math.sin(game.time * 2) * 0.015);
    const lh = lw * img.height / img.width;
    ctx.drawImage(img, W / 2 - lw / 2, 128 - lh / 2, lw, lh);
  } else {
    text('증강 손바닥치기', W / 2, 128, 64, '#ffd166');
  }
  if (showHelp) drawHelpPanel();
  const blink = Math.sin(game.time * 4) > 0;
  if (blink) text('Space 또는 클릭으로 시작', W / 2, showHelp ? 440 : 360, 26, '#fff');
  text(`F  전체화면 켜기/끄기     H  설명 ${showHelp ? '끄기' : '켜기'}     M  소리 ${sound.muted ? '켜기' : '끄기'}`, W / 2, 495, 15, '#ffffff', 'center', 'normal');
}

// 조작 설명: 어두운 패널 위에 키 표시 + 설명 (배경이 화려해도 잘 보이게)
function drawHelpPanel() {
  const px = 110, py = 236, pw = W - 220, ph = 158;
  roundRect(px, py, pw, ph, 12);
  ctx.fillStyle = 'rgba(10, 12, 28, 0.82)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 209, 102, 0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
  const prevOutline = textOutline;
  textOutline = false;                         // 패널 안은 테두리 없이 (어두운 바탕이라 충분히 보임)
  text('발은 고정! 손바닥으로 밀고 피해서 상대의 균형을 무너뜨려라', W / 2, py + 24, 18, '#ffffff');
  ctx.fillStyle = 'rgba(255,255,255,0.15)';
  ctx.fillRect(px + 20, py + 44, pw - 40, 1);
  const rows = [
    ['→', '#f4a261', '밀치기', '상대 균형을 깎음 (밀치기만 연속 4번 하면 경련: 공격속도 감소)'],
    ['←', '#8ecae6', '피하기', '상대가 헛밀면 상대 집중력 -10, 1초 안에 밀면 반격 x1.2'],
    ['Space 홀드', '#bde0fe', '정신집중', '집중력으로 균형 회복 (대신 밀리면 2배 피해)'],
  ];
  rows.forEach(([key, color, name, desc], i) => {
    const y = py + 72 + i * 32;
    // 키 표시 상자
    const kw = 110, kx = px + 24;
    roundRect(kx, y - 13, kw, 26, 6);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    text(key, kx + kw / 2, y, 15, color);
    text(name, kx + kw + 16, y, 17, color, 'left');
    text(desc, kx + kw + 96, y, 15, '#e8e8f0', 'left', 'normal');
  });
  textOutline = prevOutline;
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
  textOutline = game.scene === 'fight' || game.scene === 'title';   // 전투 중 + 시작 화면 글자에 테두리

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
  drawImpacts();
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
// 배경음 예약은 화면 갱신과 따로 돌려서 프레임이 끊겨도 박자가 흔들리지 않게 함
setInterval(updateMusic, 25);
requestAnimationFrame(loop);
