// 운동 동작 그림: RepDB 무료 등급(github.com/sergei-argutin/exercise-dataset, 2026-10-04 받음).
// 조건: 앱 안 사용, "Exercise data by RepDB (repdb.co)" 표기(설정 탭과 README), 데이터셋으로 재배포 금지.
// 우리 운동에 맞는 것만 골라 320px 로 줄여 app/img/ex/ 에 넣었다. 키는 RepDB id, 파일은 <id>-start|peak|main.webp.
// 맞는 그림이 없는 운동(한발 힙 쓰러스트: RepDB 에는 바닥 브릿지만 있다)은 근육 지도만 쓴다.

// hold: 시작과 끝 두 장이 아니라 한 장(main)인 버티기 운동
const HOLD = new Set(['plank', 'bird-dog-hold', 'side-plank', 'high-plank', 'hollow-body-hold',
  'banded-hamstring-stretch', 'wall-hamstring-stretch', 'banded-figure-4-stretch', 'kneeling-hip-flexor-stretch', 'lying-quad-stretch']);

export const EX_MEDIA = {
  bench: 'bench-press', incline_db: 'incline-db-press', chest_press: 'chest-press-machine', smith_incline: 'smith-machine-incline-bench-press',
  ohp: 'ohp', shoulder_machine: 'machine-shoulder-press', lateral: 'lateral-raise', cable_lateral: 'cable-lateral-raise',
  pushdown: 'tricep-pushdown', cable_fly: 'cable-fly', pike_pushup: 'pike-push-ups', pushup: 'push-up',
  pullup: 'pull-up', lat: 'lat-pulldown', row: 'seated-cable-row', chest_row: 'chest-supported-db-row', iso_row: 'chest-supported-machine-row', db_row: 'single-arm-db-row',
  facepull: 'face-pull', db_rear: 'dumbbell-reverse-fly', curl: 'bicep-curl', hammer: 'hammer-curl', cable_hammer: 'cable-hammer-curl', cable_curl: 'cable-curl',
  squat: 'squat', smith_squat: 'smith-machine-squat', bulgarian: 'bulgarian-split-squat', legcurl: 'seated-leg-curl',
  legpress: 'single-leg-press', leg_press: 'leg-press', leg_extension: 'leg-extension', abduction: 'hip-abduction', adduction: 'hip-adduction', bw_split_squat: 'split-squat', glute_bridge: 'glute-bridge',
  db_hip_thrust: 'dumbbell-hip-thrust', cable_kickback: 'cable-kickback', oh_cable_ext: 'cable-overhead-tricep-extension',
  calf: 'single-leg-calf-raise', deadbug: 'dead-bug', plank: 'plank', bird_dog: 'bird-dog-hold', pallof: 'cable-pallof-press',
  side_plank: 'side-plank', reverse_crunch: 'reverse-crunches', crunch: 'crunches', shoulder_tap: 'high-plank',
  cable_crunch: 'cable-crunch', leg_raise: 'lying-leg-raise', hanging_leg_raise: 'hanging-leg-raise', bicycle_crunch: 'bicycle-crunch',
  russian_twist: 'russian-twist', hollow_hold: 'hollow-body-hold',
  // 스트레칭(11/1): 그림의 밴드는 손이나 수건으로 대신한다고 안내 첫 줄에 적었다(누워서 햄스트링은 11/8 메모로 고침).
  hamstring_stretch_lying: 'banded-hamstring-stretch', hamstring_stretch_wall: 'wall-hamstring-stretch', figure4_stretch: 'banded-figure-4-stretch', hip_flexor_stretch: 'kneeling-hip-flexor-stretch',
  quad_stretch_side: 'lying-quad-stretch',
  db_oh_ext: 'seated-dumbbell-tricep-extension', skull_crusher: 'ez-bar-lying-tricep-extension', straight_arm_pd: 'straight-arm-pulldown', ez_curl: 'ez-bar-curl',
  rear_cable: 'cable-reverse-fly', db_bench: 'db-bench-press', db_shoulder_press: 'seated-db-press', incline_db_fly: 'incline-dumbbell-fly',
  incline_curl: 'incline-db-curl', db_squat: 'db-squat', smith_hip_thrust: 'smith-machine-hip-thrust', hanging_knee_raise: 'hanging-knee-raise',
  // 고블릿 박스 스쿼트(12/4): 벤치까지 앉는 깊이가 핵심이라 RepDB 의 맨몸 박스 스쿼트 그림을 쓴다. 고블릿 그림(db-goblet-squat)은
  // 엉덩이가 무릎보다 한참 아래까지 내려가 허리가 아팠던 깊이를 보여 주어 쓰지 않았다. 덤벨 드는 법은 안내 첫 줄에 적었다.
  goblet_box_squat: 'box-squat',
};

// 그립마다 다른 그림이 있으면 그것으로 (grips.js 의 그립 id)
export const GRIP_MEDIA = {
  lat: { underhand: 'reverse-grip-lat-pulldown', neutral_close: 'v-bar-lat-pulldown' },
  row: { overhand_wide: 'wide-grip-seated-cable-row' },
  pullup: { underhand: 'chin-ups', neutral: 'neutral-grip-pull-ups' },
  pushdown: { v_bar: 'v-bar-tricep-pushdown' },
};

// 반환: 그림 경로 배열(시작과 끝, 또는 한 장). 없으면 [].
export function exerciseImages(exerciseId, grip = null) {
  const id = (grip && GRIP_MEDIA[exerciseId]?.[grip]) || EX_MEDIA[exerciseId];
  if (!id) return [];
  return HOLD.has(id) ? [`img/ex/${id}-main.webp`] : [`img/ex/${id}-start.webp`, `img/ex/${id}-peak.webp`];
}

export const MEDIA_CREDIT = { text: 'Exercise data by RepDB (repdb.co)', url: 'https://repdb.co' };
