// 운동 카탈로그: 정적 기본값. 사용자 선호(prefs)나 세션 조정은 여기에 쓰지 않는다.
// v9 DB 를 옮기면서 바꾼 점: 어깨 프레스 주동근 shoulder → front_delt, Core 3슬롯 구성, 기록 호환용 aliases.

export const PARTS = ['push', 'pull', 'lower', 'core'];
// 전신(full): 한 세션에 하체, 밀기, 당기기의 핵심 운동을 한 종목씩 한다(정책 25절, 2026-11-30 사용자 결정).
// 운동 부위가 아니라 세션 종류라서 PARTS 에 넣지 않는다. 운동 기록(performance)은 운동마다 원래 부위로 남는다.
export const FULL_PARTS = ['lower', 'push', 'pull'];
export const SESSION_PARTS = [...PARTS, 'full'];
export const PART_LABEL = { push: 'Push', pull: 'Pull', lower: 'Lower', core: 'Core', full: '전신' };

export const LOAD_MODES = [
  // plates: 원판식 머신(레그프레스 등). 양쪽 원판을 더한 값이고 기구 자체 무게는 넣지 않는다(공중량은 알 수 없음).
  ['total', '총중량'], ['per_side', '한쪽당'], ['plates', '원판 합계'], ['per_dumbbell', '덤벨 1개당'],
  ['machine', '머신 표시값'], ['bodyweight', '체중'], ['assist', '보조중량'],
];

export const EQUIPMENT = {
  bench_rack: '벤치/랙', dumbbell_bench: '덤벨+벤치', chest_press: '체스트프레스 머신', smith: '스미스 머신',
  barbell: '바벨', shoulder_press: '숄더프레스 머신', dumbbell: '덤벨', cable: '케이블', pullup: '풀업바',
  lat_pulldown: '랫풀다운', cable_row: '케이블 로우', chest_supported_row: '가슴 패드 T바',
  iso_row: '아이소레터럴 로우 머신', rack: '스쿼트 랙', leg_curl: '레그컬', leg_extension: '레그 익스텐션', leg_press: '레그프레스',
  abduction: '어브덕션과 어덕션 머신', calf_machine: '카프 머신', ez_bar: '이지바', ankle_strap: '케이블 발목 스트랩', none: '장비 불필요',
};
// 있는지 확인하기 전까지는 없는 것으로 보는 장비. 설정에서 켜야 그 운동이 추천된다.
const EQUIPMENT_OFF_BY_DEFAULT = ['ankle_strap'];
export const hasEquipment = (equipment, k) => (EQUIPMENT_OFF_BY_DEFAULT.includes(k) ? equipment?.[k] === true : equipment?.[k] !== false);

// 사용자 헬스장의 실제 무게 눈금 (10/22와 10/23 메모). 눈금이 고르지 않은 기구만 적는다.
// 덤벨은 20kg까지 2kg 단위이고 그 뒤로 26, 30, 35, 40 이 있다. 덤벨 1개당 운동은 모두 이 눈금을 쓴다.
// 힙 어브덕션 머신(벌리기와 모으기 겸용)의 스택 표시값은 25 뒤로 7~8kg 간격이다.
export const LADDERS = {
  dumbbell: [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 26, 30, 35, 40],
  abduction: [5, 10, 15, 20, 25, 32, 40, 47, 55, 62, 70, 78, 85, 92, 100],
};

export const MUSCLE_LABEL = {
  chest: '가슴', back: '광배/등', upper_back: '상부등', front_delt: '전면어깨', side_delt: '측면어깨',
  rear_delt: '후면어깨', triceps: '삼두', biceps: '이두', quads: '대퇴사두', hamstring: '햄스트링',
  glute: '둔근', calf: '종아리', adductor: '내전근',
  core: '복근', // 12/18 운동 설명 줄에 '주로 core'가 영어로 나왔다. 운동 탭(library.js)과 같은 이름
};
// 햄스트링은 8에서 6으로(2026-12-26, 정책 7절): 하체가 주 1회이고 힌지를 피해 직접 운동이 레그컬뿐이다.
export const MUSCLE_BUDGET = {
  chest: 10, back: 12, upper_back: 8, front_delt: 6, side_delt: 8, rear_delt: 6, triceps: 6, biceps: 6,
  quads: 10, hamstring: 6, glute: 8,
};
export const PART_MUSCLES = {
  push: ['chest', 'front_delt', 'side_delt', 'triceps'],
  pull: ['back', 'upper_back', 'rear_delt', 'biceps'],
  lower: ['quads', 'hamstring', 'glute'],
};

// 오늘 강조 부위 (시작 전 미리보기 칩). 고르면 그 근육 운동이 앞으로 오고 세트와 보조 종목이 그쪽으로 몰린다.
// 정책 15절 (RP 특화, Fitbod 타깃 근육): 나머지는 줄이되 빼지 않는다.
export const EMPHASIS = {
  push: [{ id: 'chest', label: '가슴', muscles: ['chest'] }, { id: 'shoulder', label: '어깨', muscles: ['front_delt', 'side_delt'] }, { id: 'triceps', label: '삼두', muscles: ['triceps'] }],
  pull: [{ id: 'lats', label: '광배', muscles: ['back'] }, { id: 'upper_back', label: '상부 등', muscles: ['upper_back'] }, { id: 'rear_delt', label: '후면 어깨', muscles: ['rear_delt'] }, { id: 'biceps', label: '이두', muscles: ['biceps'] }],
  lower: [{ id: 'quads', label: '앞 허벅지', muscles: ['quads'] }, { id: 'hamstring', label: '뒤 허벅지', muscles: ['hamstring'] }, { id: 'glute', label: '엉덩이', muscles: ['glute'] }],
};
// 한 주에 같은 부위를 두 번 할 때 번갈아 강조할 짝 (정책 15절). 시간이 나는 주에 가슴 날과 어깨 날을 나누는 대신.
export const EMPHASIS_ALTERNATE = { push: ['chest', 'shoulder'] };
export function emphasisMuscles(part, id) {
  return (EMPHASIS[part] || []).find((x) => x.id === id)?.muscles || [];
}
// 강조한 날 반대쪽을 얼마나 남길지 (정책 15절, 2026-11-30).
// skip: 늘 빼는 자리. 가슴 프레스가 앞 어깨를 이미 쓰므로 가슴 날에는 어깨 프레스를 뺀다(RP: 가슴을 누르면 앞 어깨 유지 세트는 0까지 내려간다).
// keep: 유지로 2세트 남기는 자리. check 근육이 이번 주(최근 7일)에 유지 세트를 이미 받았으면 이 자리도 빼고 그날은 강조한 쪽만 한다.
export const EMPHASIS_REST = {
  push: {
    chest: { other: 'shoulder', skip: ['vertical_push'], keep: ['lateral_delt'], check: ['side_delt'] },
    shoulder: { other: 'chest', skip: [], keep: ['horizontal_push', 'secondary_chest_press', 'chest_isolation', 'chest_finisher'], check: ['chest'] },
  },
};

// 카프는 추천에서 뺐다(정책 19절). 운동 추가로 직접 넣을 수는 있다.
export const CORE_SLOTS = {
  push: ['horizontal_push', 'vertical_push', 'lateral_delt', 'triceps'],
  pull: ['vertical_pull', 'horizontal_pull', 'rear_delt', 'biceps'],
  lower: ['squat', 'unilateral', 'hamstring'],
  core: ['core_flexion', 'core_flexion_lower', 'core_anti_extension', 'core_lateral'],
};
export const OPTIONAL_SLOTS = {
  push: ['secondary_chest_press', 'chest_isolation', 'chest_finisher'],
  pull: ['secondary_vertical_pull', 'secondary_back', 'lat_isolation', 'biceps_secondary'],
  lower: ['secondary_squat', 'secondary_lower', 'glute_med'],
  core: ['core_rotation', 'core_anti_rotation'],
};
// 강조할 때만 여는 보조 자리 (정책 15절). 평소 구성은 그대로 둔다.
export const EMPHASIS_SLOTS = {
  lower: ['glute_max'],
};
// 시간이 남으면 같은 패턴의 두 번째 운동을 넣을 자리 (정책 8절). 자극이 오는 굽히기와 비틀기가 먼저.
export const SECOND_SLOTS = {
  core: ['core_flexion_lower', 'core_rotation', 'core_flexion', 'core_anti_extension'],
};
// 광배 고립(스트레이트 암 풀다운)은 풀업 다음, 랫풀다운 앞이다. 사용자가 랫풀다운 전에 광배를 먼저 깨우는
// 선자극으로 쓴다(10/26, 11/12, 12/1 모두 이 순서, 12/1 메모). 정책 20절.
export const SESSION_ORDER = {
  push: ['horizontal_push', 'secondary_chest_press', 'vertical_push', 'chest_isolation', 'lateral_delt', 'triceps', 'chest_finisher'],
  pull: ['vertical_pull', 'lat_isolation', 'secondary_vertical_pull', 'horizontal_pull', 'secondary_back', 'rear_delt', 'biceps', 'biceps_secondary'],
  lower: ['squat', 'secondary_squat', 'unilateral', 'hamstring', 'secondary_lower', 'glute_max', 'glute_med', 'calf'],
  core: ['core_flexion', 'core_flexion_lower', 'core_rotation', 'core_anti_extension', 'core_anti_rotation', 'core_lateral', 'stretch'],
};
// 남는 시간에 맨몸 스트레칭을 붙이는 부위 (정책 22절). 스트레칭은 세트 수, 처방 진행, 근육 볼륨에 넣지 않는다.
export const STRETCH_PARTS = ['core'];
export const isStretch = (x) => x?.role === 'stretch';
export const SLOT_COMPAT = {
  horizontal_push: ['horizontal_push', 'secondary_chest_press', 'chest_finisher'],
  secondary_chest_press: ['secondary_chest_press', 'horizontal_push'],
  vertical_push: ['vertical_push'], lateral_delt: ['lateral_delt'], triceps: ['triceps'],
  chest_isolation: ['chest_isolation'], chest_finisher: ['chest_finisher', 'horizontal_push'],
  vertical_pull: ['vertical_pull', 'secondary_vertical_pull'],
  secondary_vertical_pull: ['secondary_vertical_pull', 'vertical_pull'],
  horizontal_pull: ['horizontal_pull', 'secondary_back'], secondary_back: ['secondary_back', 'horizontal_pull'],
  lat_isolation: ['lat_isolation'],
  rear_delt: ['rear_delt'], biceps: ['biceps', 'biceps_secondary'], biceps_secondary: ['biceps_secondary', 'biceps'],
  squat: ['squat', 'secondary_squat', 'secondary_lower'], secondary_squat: ['secondary_squat', 'squat', 'secondary_lower'],
  unilateral: ['unilateral', 'secondary_lower'], hamstring: ['hamstring'],
  secondary_lower: ['secondary_lower', 'unilateral', 'secondary_squat'], glute_med: ['glute_med'], glute_max: ['glute_max', 'glute_med'], calf: ['calf'], adductor: ['adductor'],
  core_anti_extension: ['core_anti_extension'], core_anti_rotation: ['core_anti_rotation'],
  core_lateral: ['core_lateral'], core_flexion: ['core_flexion'], core_flexion_lower: ['core_flexion_lower', 'core_flexion'], core_rotation: ['core_rotation'],
  stretch: ['stretch'],
};

export const SLOT_LABEL = {
  horizontal_push: '수평 밀기', secondary_chest_press: '가슴 보조 프레스', vertical_push: '어깨 프레스', lateral_delt: '측면 어깨',
  triceps: '삼두', chest_isolation: '가슴 고립', chest_finisher: '가슴 마무리',
  vertical_pull: '수직 당기기', secondary_vertical_pull: '수직 당기기 보조', horizontal_pull: '수평 당기기', secondary_back: '등 보조', lat_isolation: '광배 고립',
  rear_delt: '후면 어깨', biceps: '이두', biceps_secondary: '이두 보조',
  squat: '스쿼트', secondary_squat: '스쿼트 보조', unilateral: '편측 하체', hamstring: '햄스트링', secondary_lower: '하체 보조',
  glute_med: '중둔근', glute_max: '둔근', calf: '종아리', adductor: '안쪽 허벅지',
  core_anti_extension: '항신전', core_anti_rotation: '항회전', core_lateral: '항측굴', core_flexion: '윗배 굽히기', core_flexion_lower: '아랫배 말아 올리기', core_rotation: '옆구리 비틀기',
  stretch: '스트레칭',
};
export const slotName = (x) => SLOT_LABEL[x] || String(x || '').replaceAll('_', ' ');

// measure: 'reps'(기본) 또는 'seconds'(버티기). range 는 measure 단위.
export const DB = {
  push: [
    { id: 'bench', name: '바벨 벤치프레스', role: 'horizontal_push', primary: ['chest'], secondary: ['triceps', 'front_delt'], sets: 3, range: [6, 8], rest: 180, inc: 5, start: 20, mode: 'total', priority: 100, equipment: 'bench_rack', compound: true, why: '가슴 메인 수평 프레스', cue: '견갑을 고정하고 전완이 바닥과 수직에 가깝게. 전면어깨/삼두만 강하면 그립·터치 위치를 점검.' },
    // 2026-10-27 추가: 헬스장(작은 PT 샵)에 확실히 있는 장비로 하는 운동. 기존 운동보다 순위를 낮춰 교체 후보와 강조 날 운동으로 쓰인다.
    // 덤벨 벤치와 인클라인 덤벨 플라이는 55: 지난번에 한 케이블 플라이(90/20 - 1.5 = 3.0)를 로테이션으로 밀어내지 않는 값.
    { id: 'db_bench', name: '덤벨 벤치프레스', role: 'horizontal_push', primary: ['chest'], secondary: ['triceps', 'front_delt'], sets: 3, range: [8, 10], rest: 150, inc: 2, mode: 'per_dumbbell', priority: 55, equipment: 'dumbbell_bench', compound: true, why: '바벨 벤치가 찼을 때의 수평 프레스. 양손이 따로 움직여 좌우 차이가 드러난다' },
    { id: 'incline_db', name: '덤벨 인클라인 프레스', role: 'secondary_chest_press', primary: ['chest'], secondary: ['front_delt', 'triceps'], sets: 3, range: [8, 10], rest: 150, inc: 2, mode: 'per_dumbbell', priority: 92, equipment: 'dumbbell_bench', compound: true, why: '상부가슴 보완 프레스' },
    { id: 'chest_press', name: '체스트프레스 머신', role: 'secondary_chest_press', primary: ['chest'], secondary: ['triceps'], sets: 3, range: [8, 12], rest: 120, inc: 5, mode: 'machine', priority: 90, equipment: 'chest_press', compound: true, why: '안정적으로 가슴 볼륨 확보' },
    { id: 'smith_incline', name: '스미스 인클라인 프레스', role: 'secondary_chest_press', primary: ['chest'], secondary: ['front_delt', 'triceps'], sets: 3, range: [8, 12], rest: 150, inc: 5, mode: 'per_side', priority: 84, equipment: 'smith', compound: true, why: '고정 궤도의 상부가슴 프레스' },
    { id: 'ohp', name: '바벨 오버헤드프레스', role: 'vertical_push', primary: ['front_delt'], secondary: ['side_delt', 'triceps'], sets: 3, range: [6, 10], rest: 180, inc: 5, start: 20, mode: 'total', priority: 86, equipment: 'barbell', compound: true, why: '어깨 메인 프레스' },
    { id: 'shoulder_machine', name: '머신 숄더프레스', role: 'vertical_push', primary: ['front_delt'], secondary: ['side_delt', 'triceps'], sets: 3, range: [8, 12], rest: 150, inc: 5, mode: 'machine', priority: 84, equipment: 'shoulder_press', compound: true, why: '안정적인 어깨 프레스' },
    { id: 'db_shoulder_press', name: '덤벨 숄더프레스', aliases: ['덤벨 오버헤드 프레스'], role: 'vertical_push', primary: ['front_delt'], secondary: ['side_delt', 'triceps'], sets: 3, range: [8, 12], rest: 150, inc: 2, mode: 'per_dumbbell', priority: 80, equipment: 'dumbbell_bench', compound: true, why: '등받이를 세운 벤치에 앉아 덤벨로 하는 어깨 프레스' },
    { id: 'lateral', name: '사이드 레터럴레이즈', role: 'lateral_delt', primary: ['side_delt'], secondary: [], sets: 3, range: [12, 20], rest: 75, inc: 1, mode: 'per_dumbbell', priority: 95, equipment: 'dumbbell', why: '측면삼각근 직접 볼륨' },
    { id: 'cable_lateral', name: '케이블 레터럴레이즈', role: 'lateral_delt', primary: ['side_delt'], secondary: [], sets: 3, range: [12, 20], rest: 75, inc: 5, start: 5, mode: 'machine', priority: 82, equipment: 'cable', why: '측면삼각근 지속 장력' },
    { id: 'pushdown', name: '트라이셉 푸시다운', role: 'triceps', primary: ['triceps'], secondary: [], sets: 2, range: [10, 15], rest: 75, inc: 5, start: 5, mode: 'machine', priority: 95, equipment: 'cable', why: '삼두 직접 볼륨' },
    { id: 'oh_cable_ext', name: '오버헤드 케이블 익스텐션', role: 'triceps', primary: ['triceps'], secondary: [], sets: 2, range: [10, 15], rest: 75, inc: 5, start: 5, mode: 'machine', priority: 70, equipment: 'cable', why: '팔을 머리 위로 올려 삼두 긴 갈래를 늘린 채 자극' },
    // 덤벨과 이지바 삼두 (2026-10-27): 케이블이 찼을 때의 교체 후보, 삼두 강조 날의 두 번째 운동. 오버헤드 자세가 긴 갈래를 더 키운다(Maeo 2022).
    { id: 'db_oh_ext', name: '덤벨 오버헤드 익스텐션', role: 'triceps', primary: ['triceps'], secondary: [], sets: 2, range: [10, 15], rest: 75, inc: 2, mode: 'per_dumbbell', priority: 66, equipment: 'dumbbell', why: '덤벨 하나를 두 손으로 머리 위에 들어 삼두 긴 갈래를 늘린 채 자극' },
    // 원판 끼우는 이지바, 빈 바 10kg (10/27 사용자 확인). 무게는 바와 원판을 합친 총중량, 원판 2.5kg × 양쪽 = 5kg 단위.
    { id: 'skull_crusher', name: '이지바 스컬 크러셔', aliases: ['라잉 트라이셉 익스텐션'], role: 'triceps', primary: ['triceps'], secondary: [], sets: 2, range: [8, 12], rest: 90, inc: 5, start: 10, mode: 'total', priority: 64, equipment: 'ez_bar', why: '벤치에 누워 이지바를 이마 뒤로 내렸다 펴는 삼두 운동' },
    { id: 'cable_fly', name: '케이블 플라이', role: 'chest_isolation', primary: ['chest'], secondary: [], sets: 2, range: [10, 15], rest: 90, inc: 5, start: 5, mode: 'machine', priority: 90, equipment: 'cable', why: '프레스 후 가슴 고립' },
    { id: 'incline_db_fly', name: '인클라인 덤벨 플라이', role: 'chest_isolation', primary: ['chest'], secondary: [], sets: 2, range: [10, 15], rest: 90, inc: 2, mode: 'per_dumbbell', priority: 55, equipment: 'dumbbell_bench', why: '케이블이 찼을 때의 가슴 고립. 팔을 벌려 가슴을 늘린 채 자극' },
    { id: 'pike_pushup', name: '파이크 푸쉬업', role: 'vertical_push', primary: ['front_delt'], secondary: ['triceps'], sets: 3, range: [6, 12], rest: 90, inc: 0, mode: 'bodyweight', priority: 40, equipment: 'none', compound: true, why: '집에서 하는 어깨 프레스', cue: '엉덩이를 높이 들고 머리가 손 사이로 내려가게.' },
    { id: 'pushup', name: '푸쉬업', role: 'chest_finisher', primary: ['chest'], secondary: ['triceps'], sets: 2, range: [10, 20], rest: 60, inc: 0, mode: 'bodyweight', priority: 60, equipment: 'none', why: '가벼운 마무리' },
  ],
  pull: [
    { id: 'pullup', name: '풀업', role: 'vertical_pull', primary: ['back'], secondary: ['biceps'], sets: 3, range: [6, 10], rest: 180, inc: 0, mode: 'bodyweight', priority: 100, equipment: 'pullup', compound: true, why: '수직 당기기 메인', cue: '첫 세트를 실패까지 밀지 말고 RIR 1~2를 남겨 이후 세트 붕괴를 줄이기.' },
    { id: 'lat', name: '랫풀다운', aliases: ['시티드 랫풀다운'], role: 'secondary_vertical_pull', primary: ['back'], secondary: ['biceps'], sets: 3, range: [8, 12], rest: 120, inc: 7.5, start: 5, mode: 'machine', priority: 92, equipment: 'lat_pulldown', compound: true, why: '광배 추가 볼륨' },
    // 사용자가 직접 추가했던 '암 풀 다운'(10/26)을 카탈로그로 옮겼다. 같은 이름의 직접 추가 운동과 기록은 adoptCatalog 가 이 id 로 옮긴다.
    // 자리는 따로(lat_isolation) 둔다. 랫풀다운 자리에 넣으면 보조 로테이션이 랫풀다운(복합)과 번갈아 빼 버린다.
    // 우선순위 60: 지난번에 한 랫풀다운(92/20 - 1.5 = 3.1)보다 낮아서, 60분이면 랫풀다운이 남고 75분이나 광배 강조 날에 더해진다.
    { id: 'straight_arm_pd', name: '스트레이트 암 풀다운', aliases: ['암 풀 다운', '암 풀다운'], role: 'lat_isolation', primary: ['back'], secondary: [], sets: 2, range: [10, 15], rest: 75, inc: 5, start: 5, mode: 'machine', priority: 60, equipment: 'cable', why: '팔을 편 채 케이블을 허벅지까지 끌어내려, 이두가 지치기 전에 광배만 따로 자극' },
    { id: 'row', name: '시티드 케이블 로우', role: 'horizontal_pull', primary: ['back', 'upper_back'], secondary: ['biceps'], sets: 3, range: [8, 12], rest: 120, inc: 7.5, start: 5, mode: 'machine', priority: 95, equipment: 'cable_row', compound: true, why: '수평 당기기 메인' },
    // 가슴 패드에 엎드려 기대고 발판에 서서 당기는 T바 기구(10/24 사용자 확인). 원판을 봉 끝에 꽂는다.
    { id: 'chest_row', name: '체스트 서포티드 T바 로우', aliases: ['체스트 서포티드 로우', 'T바 로우', 'T바/플레이트 로우'], role: 'horizontal_pull', primary: ['back', 'upper_back'], secondary: ['biceps'], sets: 3, range: [8, 12], rest: 120, inc: 5, mode: 'plates', priority: 93, equipment: 'chest_supported_row', compound: true, why: '가슴을 패드에 대서 허리 부담을 줄인 수평 당기기' },
    { id: 'db_row', name: '원암 덤벨 로우', role: 'horizontal_pull', primary: ['back'], secondary: ['upper_back', 'biceps', 'rear_delt'], sets: 3, range: [8, 12], rest: 90, inc: 2, mode: 'per_dumbbell', priority: 80, equipment: 'dumbbell', compound: true, unilateral: true, why: '덤벨만으로 하는 수평 당기기', cue: '허리는 중립, 팔꿈치를 골반 쪽으로 당기기.' },
    // 수직으로 앉아 가슴을 패드에 대고 양팔을 따로 당기는 원판식 머신. 무게는 한쪽 팔에 꽂은 원판(10/15 PT 메모 '한쪽당 20').
    { id: 'iso_row', name: '아이소레터럴 로우', aliases: ['체스트 어시스트 로우'], role: 'secondary_back', primary: ['back', 'upper_back'], secondary: ['biceps', 'rear_delt'], sets: 2, range: [8, 12], rest: 120, inc: 2.5, mode: 'per_side', priority: 86, equipment: 'iso_row', compound: true, why: '양팔을 따로 당겨 좌우 차이를 보는 등 보조' },
    { id: 'rear_cable', name: '케이블 리어델트 플라이', role: 'rear_delt', primary: ['rear_delt'], secondary: [], sets: 2, range: [12, 20], rest: 75, inc: 5, start: 5, mode: 'machine', priority: 92, equipment: 'cable', why: '후면삼각근 직접 볼륨' },
    { id: 'facepull', name: '페이스풀', role: 'rear_delt', primary: ['rear_delt'], secondary: ['upper_back'], sets: 2, range: [12, 20], rest: 75, inc: 5, start: 5, mode: 'machine', priority: 84, equipment: 'cable', why: '후면어깨/견갑 보완' },
    { id: 'db_rear', name: '덤벨 리버스 플라이', role: 'rear_delt', primary: ['rear_delt'], secondary: [], sets: 2, range: [12, 20], rest: 75, inc: 1, mode: 'per_dumbbell', priority: 76, equipment: 'dumbbell', why: '후면삼각근 대체' },
    { id: 'curl', name: '덤벨 바이셉 컬', role: 'biceps', primary: ['biceps'], secondary: [], sets: 2, range: [8, 12], rest: 75, inc: 2, mode: 'per_dumbbell', priority: 90, equipment: 'dumbbell', why: '이두 직접 볼륨' },
    { id: 'hammer', name: '해머컬', role: 'biceps_secondary', primary: ['biceps'], secondary: ['brachialis'], sets: 2, range: [10, 15], rest: 75, inc: 2, mode: 'per_dumbbell', priority: 78, equipment: 'dumbbell', why: '상완근/이두 보완' },
    // 사용자가 직접 추가했던 '케이블 해머컬'(11/24)을 카탈로그로 옮겼다. 같은 이름의 직접 추가 운동과 기록은 adoptCatalog 가 이 id 로 옮긴다.
    // 우선순위 70: 해머컬(78), 인클라인 덤벨 컬(74)보다 낮아 평소 구성은 그대로고, 교체 후보와 운동 추가로 고른다(정책 20절).
    { id: 'cable_hammer', name: '케이블 해머컬', aliases: ['로프 해머컬', '케이블 로프 해머컬'], role: 'biceps_secondary', primary: ['biceps'], secondary: ['brachialis'], sets: 2, range: [10, 15], rest: 75, inc: 5, start: 5, mode: 'machine', priority: 70, equipment: 'cable', why: '로프를 엄지가 위로 오게 잡고 당겨 상완근과 이두를 함께 씁니다' },
    // 12/26 에 직접 추가한 '케이블 이두 컬'도 같은 방법으로 옮겼다. 우선순위 72: 덤벨 컬(90), 이지바 컬(76)보다 낮아 평소 구성은 그대로다(정책 20절).
    { id: 'cable_curl', name: '케이블 이두 컬', aliases: ['케이블 컬', '케이블 바이셉 컬'], role: 'biceps', primary: ['biceps'], secondary: [], sets: 2, range: [8, 12], rest: 75, inc: 5, start: 5, mode: 'machine', priority: 72, equipment: 'cable', why: '팔을 편 자세에서도 케이블이 계속 당겨 이두가 쉬지 않습니다' },
    { id: 'incline_curl', name: '인클라인 덤벨 컬', role: 'biceps_secondary', primary: ['biceps'], secondary: [], sets: 2, range: [10, 15], rest: 75, inc: 2, mode: 'per_dumbbell', priority: 74, equipment: 'dumbbell_bench', why: '팔이 몸 뒤로 늘어진 자세에서 시작해 이두를 늘린 채 자극' },
    { id: 'ez_curl', name: '이지바 컬', role: 'biceps', primary: ['biceps'], secondary: [], sets: 2, range: [8, 12], rest: 75, inc: 5, start: 10, mode: 'total', priority: 76, equipment: 'ez_bar', why: '두 손으로 함께 드는 이두 운동. 굽은 바라 손목이 편하다' },
  ],
  lower: [
    // axial: 바를 등(승모근)에 얹는 운동. 평소 하체 날에는 하루 한 종목만 넣고, 허리 통증을 고른 날에는 뺀다(정책 23절, 12/4 사용자 결정).
    // 허리 통증 다섯 번(10/29~12/3) 가운데 세 번이 앞의 스쿼트를 한계까지 한 뒤 두 번째로 바를 얹은 운동에서 났다.
    { id: 'squat', name: '프리 스쿼트', role: 'squat', primary: ['quads', 'glute'], focus: ['quads'], secondary: [], sets: 3, range: [5, 8], enduranceRange: [8, 12], rest: 210, inc: 5, start: 20, mode: 'total', priority: 100, equipment: 'rack', compound: true, axial: true, why: '하체 메인 복합운동' },
    { id: 'smith_squat', name: '스미스 스쿼트', role: 'secondary_squat', primary: ['quads', 'glute'], focus: ['quads'], secondary: [], sets: 3, range: [8, 10], rest: 180, inc: 5, mode: 'per_side', priority: 95, equipment: 'smith', compound: true, axial: true, why: '안정적인 하체 추가 볼륨' },
    { id: 'db_squat', name: '덤벨 스쿼트', role: 'secondary_squat', primary: ['quads', 'glute'], focus: ['quads'], secondary: [], sets: 3, range: [10, 15], rest: 120, inc: 2, mode: 'per_dumbbell', priority: 70, equipment: 'dumbbell', compound: true, why: '덤벨 두 개를 양손에 들고 하는 스쿼트. 랙이 찼을 때나 집에서' },
    // 허리 통증을 고른 하체 날의 스쿼트(정책 23절, 12/4 사용자 결정). 덤벨 하나를 가슴 앞에 들고 벤치에 엉덩이가 닿으면 일어나서,
    // 앉는 깊이가 벤치 높이에서 멈춘다. 평소 계획에는 넣지 않고(manualOnly) 허리 날(backDay)에만 스쿼트 자리에 들어간다.
    { id: 'goblet_box_squat', name: '고블릿 박스 스쿼트', role: 'secondary_squat', primary: ['quads', 'glute'], focus: ['quads'], secondary: [], sets: 3, range: [10, 15], rest: 120, inc: 2, mode: 'per_dumbbell', priority: 60, equipment: 'dumbbell_bench', compound: true, manualOnly: true, backDay: true, why: '허리가 불편한 날의 스쿼트. 덤벨 하나를 가슴 앞에 들고 벤치까지만 앉아 깊이가 일정하다' },
    { id: 'bulgarian', name: '불가리안 스플릿 스쿼트', role: 'unilateral', primary: ['quads', 'glute'], focus: ['quads'], secondary: ['hamstring'], sets: 3, range: [8, 10], rest: 150, inc: 2, mode: 'per_dumbbell', priority: 92, equipment: 'dumbbell_bench', compound: true, unilateral: true, why: '편측 하체와 좌우 균형', cue: '왼쪽부터 시작하고 오른쪽 반복수는 왼쪽을 넘기지 않기. 상체를 과하게 숙이지 말고 척추 중립.' },
    { id: 'legcurl', name: '레그컬', role: 'hamstring', primary: ['hamstring'], secondary: [], sets: 3, range: [10, 15], rest: 90, inc: 5, mode: 'machine', priority: 95, equipment: 'leg_curl', why: '햄스트링 직접 볼륨' },
    // 허리 부담으로 건너뛰었다(11/9 메모, 9/24 뒤로 기록 없음). 지우지 않고 교체와 운동 추가로만 고른다(manualOnly).
    // 계획의 보조 자리에는 허리 부담이 없는 레그 익스텐션이 들어간다.
    { id: 'legpress', name: '싱글 레그프레스', role: 'secondary_lower', primary: ['quads', 'glute'], focus: ['quads'], secondary: [], sets: 2, range: [8, 12], rest: 120, inc: 5, mode: 'plates', priority: 88, equipment: 'leg_press', unilateral: true, manualOnly: true, why: '편측 하체 추가 볼륨', cue: '왼쪽 무릎/대퇴사두 우세와 오른쪽 둔근 우세를 관찰. 무릎 궤적·골반 회전·뒤꿈치 들림 체크.' },
    // 12/28 에 직접 추가한 '레그프레스'(두 발)를 카탈로그로 옮겼다. 무게는 사용자가 고른 대로 한쪽당이고, 한 단계 2.5kg는 양쪽 합 5kg다.
    // 싱글과 같은 이유로 계획에는 넣지 않는다(정책 23절).
    { id: 'leg_press', name: '레그프레스', role: 'secondary_lower', primary: ['quads', 'glute'], focus: ['quads'], secondary: [], sets: 2, range: [8, 12], rest: 120, inc: 2.5, mode: 'per_side', priority: 50, equipment: 'leg_press', manualOnly: true, why: '등받이에 기대 두 발로 미는 하체 추가 볼륨' },
    { id: 'leg_extension', name: '레그 익스텐션', role: 'secondary_lower', primary: ['quads'], focus: ['quads'], secondary: [], sets: 2, range: [10, 15], rest: 75, inc: 5, mode: 'machine', priority: 84, equipment: 'leg_extension', why: '앞 허벅지 고립. 무릎만 굽혔다 펴서 허리 부담이 없다' },
    { id: 'abduction', name: '힙 어브덕션 (다리 벌리기)', aliases: ['힙 어브덕션'], role: 'glute_med', primary: ['glute'], secondary: [], sets: 2, range: [12, 20], rest: 75, inc: 5, ladder: 'abduction', mode: 'machine', priority: 78, equipment: 'abduction', why: '둔근 보조' },
    // 추천 자리에는 넣지 않는다(내전근은 주간 볼륨 대상이 아니다). 운동 추가로 직접 넣는다(10/23 메모).
    { id: 'adduction', name: '힙 어덕션 (다리 모으기)', aliases: ['힙 어덕션'], role: 'adductor', primary: ['adductor'], secondary: [], sets: 2, range: [10, 15], rest: 75, inc: 5, ladder: 'abduction', mode: 'machine', priority: 60, equipment: 'abduction', why: '안쪽 허벅지. 어브덕션과 같은 머신에서 패드만 바꾼다' },
    { id: 'bw_split_squat', name: '맨몸 스플릿 스쿼트', role: 'unilateral', primary: ['quads', 'glute'], focus: ['quads'], secondary: [], sets: 3, range: [10, 15], rest: 75, inc: 0, mode: 'bodyweight', priority: 45, equipment: 'none', compound: true, unilateral: true, why: '집에서 하는 편측 하체' },
    { id: 'db_hip_thrust', name: '덤벨 힙 쓰러스트', role: 'glute_max', primary: ['glute'], secondary: ['hamstring'], sets: 3, range: [10, 15], rest: 90, inc: 2, mode: 'per_dumbbell', priority: 80, equipment: 'dumbbell_bench', why: '허벅지 앞쪽 부담 없이 둔근에 무게를 싣는 운동. 벤치 하나 자리면 된다', cue: '벤치에 날개뼈 아래쪽을 걸치고 덤벨 하나를 골반 위에 가로로 얹고 양손으로 잡기. 턱을 당긴 채 엉덩이를 조여 올리고, 허리로 들지 않기.' },
    { id: 'smith_hip_thrust', name: '스미스 힙 쓰러스트', role: 'glute_max', primary: ['glute'], secondary: ['hamstring'], sets: 3, range: [8, 12], rest: 120, inc: 5, mode: 'per_side', priority: 76, equipment: 'smith', why: '덤벨보다 무겁게 실을 수 있는 힙 쓰러스트. 스미스 바를 골반에 얹고 벤치에 등을 기댄다' },
    { id: 'sl_hip_thrust', name: '한발 힙 쓰러스트', role: 'glute_max', primary: ['glute'], secondary: ['hamstring'], sets: 2, range: [10, 15], rest: 60, inc: 0, mode: 'bodyweight', priority: 65, equipment: 'dumbbell_bench', unilateral: true, why: '무게 없이 한쪽씩 둔근에 부하. 덤벨이 너무 가벼워지면 다음 단계', cue: '벤치에 날개뼈를 걸치고 한 발만 디딘 채 엉덩이를 올리기. 골반이 한쪽으로 처지지 않게.' },
    { id: 'cable_kickback', name: '케이블 킥백', role: 'glute_max', primary: ['glute'], secondary: [], sets: 2, range: [12, 15], rest: 60, inc: 5, mode: 'machine', priority: 60, equipment: 'ankle_strap', unilateral: true, why: '한쪽씩 둔근 고립 (발목 스트랩 필요)' },
    { id: 'glute_bridge', name: '글루트 브릿지', role: 'glute_med', primary: ['glute'], secondary: ['hamstring'], sets: 2, range: [12, 20], rest: 60, inc: 0, mode: 'bodyweight', priority: 40, equipment: 'none', why: '집에서 하는 둔근 운동', cue: '허리를 꺾지 말고 엉덩이를 조여서 올리기.' },
    { id: 'calf', name: '한발 카프레이즈', role: 'calf', primary: ['calf'], secondary: [], sets: 2, range: [12, 20], rest: 60, inc: 0, mode: 'bodyweight', priority: 75, equipment: 'none', unilateral: true, why: '종아리 보완', cue: '반동 없이 천천히. 통증/잠김/불안정이 있으면 중단.' },
  ],
  core: [
    // 2026-10-04 개편 (정책 8절): 굽히는 운동(윗배와 아랫배)을 핵심으로, 버티기(항신전과 항측굴)는 그 뒤에. 동작이 있는 운동을 먼저.
    { id: 'crunch', name: '크런치', role: 'core_flexion', primary: ['core'], secondary: [], sets: 3, range: [12, 20], rest: 45, inc: 0, mode: 'bodyweight', priority: 90, equipment: 'none', why: '윗배(복직근) 직접 자극. 복직근 활성이 가장 높은 기본 동작' },
    { id: 'cable_crunch', name: '케이블 크런치', role: 'core_flexion', primary: ['core'], secondary: [], sets: 3, range: [10, 15], rest: 60, inc: 5, start: 5, mode: 'machine', priority: 95, equipment: 'cable', why: '무게를 올려 가며 진행할 수 있는 윗배 운동' },
    { id: 'reverse_crunch', name: '리버스 크런치', aliases: ['리버스 크런치 / 레그레이즈'], role: 'core_flexion_lower', primary: ['core'], secondary: [], sets: 3, range: [10, 15], rest: 45, inc: 0, mode: 'bodyweight', priority: 90, equipment: 'none', why: '아랫배: 골반을 말아 올리는 동작' },
    { id: 'leg_raise', name: '라잉 레그레이즈', role: 'core_flexion_lower', primary: ['core'], secondary: [], sets: 3, range: [10, 15], rest: 45, inc: 0, mode: 'bodyweight', priority: 80, equipment: 'none', why: '아랫배: 누워서 다리를 들어 올리기' },
    { id: 'hanging_leg_raise', name: '행잉 레그레이즈', role: 'core_flexion_lower', primary: ['core'], secondary: [], sets: 3, range: [8, 15], rest: 60, inc: 0, mode: 'bodyweight', priority: 85, equipment: 'pullup', why: '철봉에 매달려 다리를 드는 강한 아랫배 운동' },
    { id: 'hanging_knee_raise', name: '행잉 니 레이즈', role: 'core_flexion_lower', primary: ['core'], secondary: [], sets: 3, range: [10, 15], rest: 60, inc: 0, mode: 'bodyweight', priority: 78, equipment: 'pullup', why: '철봉에 매달려 무릎을 가슴 쪽으로 끌어올리는, 행잉 레그레이즈의 쉬운 단계' },
    { id: 'bicycle_crunch', name: '바이시클 크런치', role: 'core_rotation', primary: ['core'], secondary: [], sets: 2, range: [16, 30], rest: 45, inc: 0, mode: 'bodyweight', priority: 90, equipment: 'none', alternating: true, why: '옆구리(복사근): 굽히면서 비틀기. 양쪽을 합쳐 셉니다(22회 = 한쪽 11회씩)' },
    { id: 'russian_twist', name: '러시안 트위스트', role: 'core_rotation', primary: ['core'], secondary: [], sets: 2, range: [16, 30], rest: 45, inc: 0, mode: 'bodyweight', priority: 75, equipment: 'none', alternating: true, why: '옆구리 비틀기. 양쪽을 합쳐 셉니다' },
    { id: 'hollow_hold', name: '할로우 홀드', role: 'core_anti_extension', primary: ['core'], secondary: [], sets: 3, range: [15, 40], measure: 'seconds', rest: 45, inc: 0, mode: 'bodyweight', priority: 95, equipment: 'none', why: '허리를 바닥에 붙인 채 몸을 바나나처럼 버티는 강한 항신전. 쉬운 버전이 데드버그' },
    // 12/18: 버드독은 받치는 무릎이 두 번 아팠고(10/4, 12/14) 숄더 탭은 세 번 모두 남은 반복 0에 흔들림을 못 잡았다(11/29).
    // 누워서 하는 데드버그를 항회전 기본으로 옮겼다. 헬스장에서는 지난번 운동을 피하는 감점(accessoryRepeatPenalty)으로 팰로프와 번갈아 나오고,
    // 집에서는 감점을 받아도 숄더 탭과 버드독(65)보다 높아 늘 데드버그다. 항신전 자리는 할로우 홀드가 그대로 맡는다.
    { id: 'deadbug', name: '데드버그', role: 'core_anti_rotation', primary: ['core'], secondary: [], sets: 2, range: [8, 12], rest: 45, inc: 0, mode: 'bodyweight', priority: 100, equipment: 'none', why: '누워서 팔과 반대쪽 다리를 뻗으며 허리가 뜨거나 골반이 돌지 않게 버틴다. 무릎을 바닥에 대지 않는다', cue: '허벅지만 뻐근하면 무릎을 더 굽히고 범위를 줄이기.' },
    { id: 'plank', name: '플랭크', role: 'core_anti_extension', primary: ['core'], secondary: [], sets: 3, range: [20, 45], measure: 'seconds', rest: 45, inc: 0, mode: 'bodyweight', priority: 80, equipment: 'none', why: '몸통 전면 버티기' },
    { id: 'shoulder_tap', name: '플랭크 숄더 탭', role: 'core_anti_rotation', primary: ['core'], secondary: ['front_delt'], sets: 2, range: [10, 20], rest: 45, inc: 0, mode: 'bodyweight', priority: 65, equipment: 'none', alternating: true, why: '무릎을 대지 않는 항회전. 한 손을 뗄 때 몸통이 돌아가지 않게 버틴다. 양쪽을 합쳐 셉니다(18회 = 한쪽 9회씩)' },
    // kneeling: 무릎을 바닥에 대는 운동. 오늘 무릎 통증을 골랐으면 뺀다. 매트를 깔아도 무릎이 아팠다는 사용자 보고(2026-10-04, 12/14 다시)로 우선순위를 낮췄다.
    { id: 'bird_dog', name: '버드독', role: 'core_anti_rotation', primary: ['core'], secondary: [], sets: 2, range: [6, 10], rest: 45, inc: 0, mode: 'bodyweight', priority: 65, equipment: 'none', unilateral: true, kneeling: true, why: '골반 회전을 막는 항회전 (McGill 빅3)', cue: '뻗은 자세에서 2~3초 멈추기. 골반이 돌아가지 않게.' },
    { id: 'pallof', name: '팰로프 프레스', role: 'core_anti_rotation', primary: ['core'], secondary: [], sets: 2, range: [10, 12], rest: 45, inc: 5, start: 5, mode: 'machine', priority: 90, equipment: 'cable', unilateral: true, why: '케이블 당김에 버티는 항회전' },
    { id: 'side_plank', name: '사이드 플랭크', role: 'core_lateral', primary: ['core'], secondary: [], sets: 2, range: [15, 40], measure: 'seconds', rest: 45, inc: 0, mode: 'bodyweight', priority: 100, equipment: 'none', unilateral: true, why: '옆구리 항측굴 (McGill 빅3)' },
    // 2026-11-01 추가(정책 22절): 코어 날 남는 시간에 붙이는 맨몸 정적 스트레칭. PT 선생님이 햄스트링이 뻣뻣하다고 했다.
    // primary 를 비워 근육별 주간 세트에 들어가지 않게 하고, 늘리는 근육은 stretches 에 적는다(근육 지도와 운동 목록 표시용).
    // 허리 이력이 있어 서서 상체를 숙이는 자세는 넣지 않았다. 누워서 하면 허리를 바닥에 둔 채 다리만 움직인다.
    { id: 'hamstring_stretch_lying', name: '누워서 햄스트링 스트레칭', role: 'stretch', primary: [], secondary: [], stretches: ['hamstring'], sets: 3, range: [30, 60], measure: 'seconds', rest: 10, inc: 0, mode: 'bodyweight', priority: 100, equipment: 'none', unilateral: true, why: '뒤 허벅지 스트레칭. 누워서 손으로 허벅지를 받치므로 도구가 없어도 되고 허리를 숙이지 않는다' },
    { id: 'hamstring_stretch_wall', name: '벽에 다리 올려 햄스트링 스트레칭', role: 'stretch', primary: [], secondary: [], stretches: ['hamstring'], sets: 2, range: [30, 60], measure: 'seconds', rest: 10, inc: 0, mode: 'bodyweight', priority: 90, equipment: 'none', unilateral: true, why: '손을 쓰지 않고 벽이나 문틀에 다리를 기대 오래 버티는 뒤 허벅지 스트레칭' },
    { id: 'figure4_stretch', name: '누워서 4자 엉덩이 스트레칭', role: 'stretch', primary: [], secondary: [], stretches: ['glute'], sets: 2, range: [30, 60], measure: 'seconds', rest: 10, inc: 0, mode: 'bodyweight', priority: 80, equipment: 'none', unilateral: true, why: '엉덩이 깊은 근육 스트레칭. 햄스트링과 함께 골반 뒤쪽을 푼다' },
    // 11/8 메모(꿇은 무릎이 너무 아프고 당김은 별로): 무릎을 대지 않는 옆으로 누운 자세가 계획의 자리를 맡는다.
    // 무릎 꿇는 자세는 지우지 않고 교체나 운동 추가로만 고른다(manualOnly). 버드독 때도 무릎 통증 보고가 있었다(10/4).
    { id: 'quad_stretch_side', name: '옆으로 누워 허벅지 앞쪽 스트레칭', role: 'stretch', primary: [], secondary: [], stretches: ['quads'], sets: 2, range: [30, 60], measure: 'seconds', rest: 10, inc: 0, mode: 'bodyweight', priority: 70, equipment: 'none', unilateral: true, why: '허벅지 앞쪽과 골반 앞쪽 스트레칭. 무릎을 바닥에 대지 않고 옆으로 누워서 한다' },
    { id: 'hip_flexor_stretch', name: '무릎 꿇고 고관절 앞쪽 스트레칭', role: 'stretch', primary: [], secondary: [], stretches: ['quads'], sets: 2, range: [30, 60], measure: 'seconds', rest: 10, inc: 0, mode: 'bodyweight', priority: 60, equipment: 'none', unilateral: true, kneeling: true, manualOnly: true, why: '골반 앞쪽(엉덩허리근)과 허벅지 앞쪽 스트레칭' },
  ],
};

// 카탈로그에서 뺀 id → 기록을 이어받을 id. 앱의 'T바/플레이트 로우'는 사용자 헬스장에서 체스트 서포티드 T바와 같은 기구였다(10/24).
export const RETIRED_IDS = { tbar: 'chest_row' };

export const ALL_CATALOG = Object.entries(DB).flatMap(([part, xs]) => xs.map((x) => ({ ...x, part })));

export function catalogById(id) {
  return ALL_CATALOG.find((x) => x.id === id) || null;
}

// 이름(또는 과거 별칭)으로 카탈로그 운동을 찾는다. 기록 마이그레이션에서 오염된 id 를 바로잡는 데 쓴다.
export function catalogByName(name) {
  const n = String(name || '').trim();
  if (!n) return null;
  return ALL_CATALOG.find((x) => x.name === n || (x.aliases || []).includes(n)) || null;
}

// v9 이전 slot/role 이름을 현재 이름으로.
export function migrateRole(role, exerciseId) {
  if (role !== 'core') return role;
  return catalogById(exerciseId)?.role || 'core_flexion';
}
