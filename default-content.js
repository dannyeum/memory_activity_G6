// 우리 반, 마지막 한 페이지 — 기본 활동 소재
// 행사·사건·선택지는 '예시'입니다. 교사 화면의 [문항 편집]에서 우리 반 실제 경험으로 바꿔 주세요.
//
// 활동 종류(type)
//   poll  : 투표 (연습 투표, 추억 투표)
//   talk  : 짝 대화 카드 묶음 (투표 없음, 교실에서 직접 이야기)
//   quiz  : 단서 보고 맞히기 (answer = 정답 선택지 번호, 0부터)
//   order : 사건 순서 맞추기 (events = 올바른 순서)
//   cheer : 졸업 응원 한 문장 (교사가 승인한 문장만 공개)

const SHARED_FOLLOWUPS = [
  '그 순간이 떠오르게 하는 장면이나 말이 있어?',
  '친구들의 응답을 보고 새롭게 알게 된 점은?'
];

module.exports = [
  {
    id: 'warmup', type: 'poll', stage: '입장과 연습 투표', minutes: 5,
    question: '지금 내 기분은?',
    options: ['😄 신나요', '🙂 좋아요', '😌 차분해요', '🥲 조금 아쉬워요', '😴 졸려요'],
    followUps: ['오늘 아침 기분을 날씨로 표현하면?'],
    example: false
  },
  {
    id: 'talk', type: 'talk', stage: '짝 대화', minutes: 8,
    question: '대화 카드를 뽑고 30초 동안 생각한 뒤 짝과 이야기해요.',
    cards: [
      '올해 처음 해 보고 뿌듯했던 일은 무엇이야?',
      '같은 반이 되고 나서 친구에 대해 새롭게 알게 된 점은?',
      '친구가 해 준 말이나 행동 중 고마웠던 순간은 언제야?',
      '쉬는 시간에 친구와 해 보고 싶은 놀이는 뭐야?',
      '3월의 나에게 한마디 해 준다면?',
      '올해 우리 반에서 가장 많이 들은 말은 뭐였을까?',
      '올해 새로 좋아하게 된 것(과목, 놀이, 음식 등)이 있어?',
      '어려웠지만 끝까지 해낸 일은 무엇이야?',
      '우리 반 교실에서 가장 좋아하는 자리나 장소는 어디야?',
      '친구를 웃게 만들었던 나의 순간이 있다면?',
      '중학교에 가서 꼭 해 보고 싶은 일은 뭐야?',
      '10년 뒤 우리 반이 다시 만난다면 무엇을 하고 싶어?'
    ],
    followUps: ['짝의 이야기 중 가장 기억에 남는 것을 반 친구들에게 소개해 줄 수 있어?'],
    example: false
  },
  {
    id: 'poll-laugh', type: 'poll', stage: '추억 투표와 이야기', minutes: 2,
    question: '우리 반이 가장 함께 웃었던 순간은 언제였어?',
    options: ['체육대회 날', '현장체험학습 가는 길', '학급 놀이 시간', '점심시간 수다', '다른 순간'],
    followUps: SHARED_FOLLOWUPS, example: true
  },
  {
    id: 'poll-word', type: 'poll', stage: '추억 투표와 이야기', minutes: 2,
    question: '우리 반의 한 해를 단어 하나로 표현한다면?',
    options: ['웃음', '성장', '우정', '도전', '시끌벅적', '다른 단어'],
    followUps: ['그 단어를 고른 이유가 된 장면이 있어?', '친구들의 응답을 보고 새롭게 알게 된 점은?'],
    example: false
  },
  {
    id: 'poll-again', type: 'poll', stage: '추억 투표와 이야기', minutes: 2,
    question: '졸업 전에 우리 반과 한 번 더 해 보고 싶은 활동은?',
    options: ['피구·체육 놀이', '영화 함께 보기', '보드게임 대회', '교실 파티', '다른 활동'],
    followUps: ['그 활동을 하면 어떤 장면이 가장 기대돼?', '친구들의 응답을 보고 새롭게 알게 된 점은?'],
    example: true
  },
  {
    id: 'poll-growth', type: 'poll', stage: '추억 투표와 이야기', minutes: 2,
    question: '올해 내가 가장 많이 자랐다고 느끼는 부분은?',
    options: ['공부 습관', '친구 관계', '발표·자신감', '운동·체력', '취미·특기', '다른 부분'],
    followUps: ['그렇게 느끼게 된 순간이 있어?', '친구들의 응답을 보고 새롭게 알게 된 점은?'],
    example: false
  },
  {
    id: 'poll-class', type: 'poll', stage: '추억 투표와 이야기', minutes: 2,
    question: '올해 가장 기억에 남는 수업은?',
    options: ['과학 실험', '미술 작품 만들기', '체육 시간', '모둠 프로젝트', '다른 수업'],
    followUps: SHARED_FOLLOWUPS, example: true
  },
  {
    id: 'poll-thanks', type: 'poll', stage: '추억 투표와 이야기', minutes: 2,
    question: '친구에게 가장 고마웠던 순간은 어떤 때였어?',
    options: ['모르는 것을 알려 줬을 때', '힘들 때 위로해 줬을 때', '같이 놀자고 해 줬을 때', '실수를 웃으며 넘겨 줬을 때', '다른 순간'],
    followUps: ['그때 하지 못한 고맙다는 말을 지금 전한다면?', '친구들의 응답을 보고 새롭게 알게 된 점은?'],
    example: false
  },
  {
    id: 'quiz-sports', type: 'quiz', stage: '추억 퀴즈', minutes: 2,
    question: '단서를 보고 어떤 행사였는지 맞혀 봐!',
    clues: ['운동장', '청팀과 백팀', '마지막 이어달리기'],
    options: ['체육대회', '현장체험학습', '학예회', '과학의 날'],
    answer: 0, followUps: ['그날 가장 크게 응원했던 순간은?'], example: true
  },
  {
    id: 'quiz-trip', type: 'quiz', stage: '추억 퀴즈', minutes: 2,
    question: '단서를 보고 어떤 행사였는지 맞혀 봐!',
    clues: ['아침 일찍 버스', '도시락', '단체 사진'],
    options: ['학예회', '현장체험학습', '체육대회', '독서 골든벨'],
    answer: 1, followUps: ['버스 안에서 무슨 이야기를 했었지?'], example: true
  },
  {
    id: 'quiz-stage', type: 'quiz', stage: '추억 퀴즈', minutes: 2,
    question: '단서를 보고 어떤 행사였는지 맞혀 봐!',
    clues: ['무대', '몇 주 동안의 연습', '커다란 박수'],
    options: ['과학의 날', '체육대회', '학예회', '현장체험학습'],
    answer: 2, followUps: ['연습하면서 가장 힘들었거나 웃겼던 일은?'], example: true
  },
  {
    id: 'quiz-science', type: 'quiz', stage: '추억 퀴즈', minutes: 2,
    question: '단서를 보고 어떤 행사였는지 맞혀 봐!',
    clues: ['페트병', '물과 공기 펌프', '하늘로 슝!'],
    options: ['독서 골든벨', '과학의 날 물로켓', '체육대회', '학예회'],
    answer: 1, followUps: ['우리 모둠 작품은 얼마나 날아갔더라?'], example: true
  },
  {
    id: 'order-year', type: 'order', stage: '추억 퀴즈', minutes: 2,
    question: '우리 반의 일 년을 일어난 순서대로 배열해 봐!',
    events: ['3월 첫 만남과 자기소개', '5월 체육대회', '9월 현장체험학습', '12월 학예회'],
    followUps: ['가장 헷갈렸던 사건은 무엇이었어?'], example: true
  },
  {
    id: 'cheer', type: 'cheer', stage: '졸업 응원', minutes: 5,
    question: '중학교에 가는 우리 반 친구들에게 전하고 싶은 말을 한 문장으로 나눠요.',
    followUps: ['짝에게 먼저 말해 보고, 원하는 사람은 반 전체에게 말해 볼까요?'],
    example: false
  }
];
