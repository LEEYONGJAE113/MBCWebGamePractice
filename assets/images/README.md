# 이미지 넣는 곳

VARCO로 만든 PNG를 아래 파일명 그대로 이 폴더에 넣으면 자동으로 적용됩니다.
없는 파일은 기본 도형(막대 인간)으로 표시됩니다.

- 캐릭터는 모두 **오른쪽을 바라보는 방향**으로 제작 (상대는 자동 좌우반전)
- 배경은 투명하게(PNG 알파), 발끝이 이미지 아래쪽 끝에 닿도록
- 해당 상태 이미지가 없으면 `_idle` 이미지로 대체됨

| 파일명 | 내용 |
|---|---|
| background.png | 배경 (16:9 권장, 960x540 이상) |
| player_idle.png / enemy_idle.png | 기본 자세 |
| player_windup.png / enemy_windup.png | 밀치기 준비 (팔 당김) |
| player_push.png / enemy_push.png | 밀치기 (팔 뻗음) |
| player_dodge.png / enemy_dodge.png | 피하기 (상체 뒤로 젖힘) |
| player_focus.png / enemy_focus.png | 정신집중 |
| player_hit.png / enemy_hit.png | 밀려서 휘청 |
| player_down.png / enemy_down.png | 쓰러짐 (코드에서 회전시키므로 서 있는 이미지여도 됨) |
