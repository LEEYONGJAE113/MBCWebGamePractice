# 이미지 넣는 곳

VARCO로 만든 PNG를 아래 파일명으로 이 폴더에 넣으면 자동으로 적용됩니다.
없는 파일은 기본 도형(막대 인간)으로 표시됩니다.

- 캐릭터는 모두 **오른쪽을 바라보는 방향**으로 제작 (상대는 자동 좌우반전)
- 배경은 투명하게(PNG 알파), **920x920**, 발끝이 이미지 아래쪽 끝에 닿도록
  (서 있는 자세는 발 위치 x ≈ 470 — 바뀌면 `game.js`의 `SPRITE.anchorX` 조정)
- 파일명은 `Player_windup.png`, `Player_Push.png`, `player_push.png` 모두 인식
- 해당 상태 이미지가 없으면 대체 이미지 사용 (기본 자세가 없으면 밀치기 준비 자세)

| 파일명 | 내용 | 현재 |
|---|---|---|
| BG_Base.png | 배경 (링 바닥 높이 = 이미지 높이의 570/864, `BG_FLOOR`) | ✅ |
| BG_Flash.png | 타격 순간 번쩍 효과 (투명 PNG) | ✅ |
| Player_idle.png | 기본 자세 | 없음 → windup 사용 |
| Player_windup.png | 밀치기 준비 (상대 회피 예고도 같은 자세) | ✅ |
| Player_Push.png | 밀치기 (팔 뻗음) | ✅ |
| Player_dodge.png | 피하기 | ✅ |
| Player_focus.png | 정신집중 | ✅ |
| Player_hit.png | 밀려서 휘청 | ✅ |
| Player_down.png | 쓰러짐 (그림 그대로 사용, 회전 안 함) | ✅ |
| Player_Win.png | 라운드 승리 | ✅ |
| Enemy_*.png | 상대 캐릭터 (위와 같은 상태 이름) | 없음 → 막대 인간 |
