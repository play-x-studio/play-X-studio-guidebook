// 공개 탭과 기존 공유 주소에 쓰는 게시판 ID는 게임 탭에서만 다릅니다.
export const BOARDS = Object.freeze({
  notice: 'notice',
  free: 'free',
  ideas: 'ideas',
  training: 'training',
  games: 'showcase'
})
export const TABS = Object.freeze(Object.fromEntries(Object.entries(BOARDS).map(([k, v]) => [v, k])))
export const boardFor = (tab) => (Object.hasOwn(BOARDS, tab) ? BOARDS[tab] : tab)
export const GENRES = {
  quiz: '퀴즈',
  puzzle: '퍼즐·논리',
  board: '보드·카드',
  action: '액션·반응',
  sim: '시뮬레이션',
  story: '스토리·역할',
  escape: '방탈출·탐험',
  create: '창작·학급운영'
}
export const CATEGORIES = {
  ideas: GENRES,
  notice: { update: '업데이트', ops: '운영 안내', event: '행사·연수', check: '점검' },
  free: { question: '질문', tips: '수업 팁', share: '나눔', talk: '이야기' },
  training: { slides: '강의안', pack: '실습 자료팩', curriculum: '연수 안내', review: '후기', links: '영상/링크' }
}
export const SUBJECTS = {
  kor: '국어',
  math: '수학',
  soc: '사회',
  sci: '과학',
  eng: '영어',
  mor: '도덕',
  prac: '실과',
  info: '정보',
  mus: '음악',
  art: '미술',
  pe: '체육',
  cross: '통합교과',
  cre: '창체'
}
export const USAGES = {
  hook: '도입·동기 유발',
  drill: '개념 연습',
  eval: '복습·평가',
  group: '모둠 활동',
  board: '전자칠판 학급 전체',
  reward: '자투리·보상'
}
export const ENVIRONMENTS = { stu: '학생 기기용', scr: '교실 화면용', tch: '선생님 업무용' }
export const SCHOOL_LEVELS = { k: '유아', e: '초등', m: '중등', h: '고등', s: '특수', c: '공통' }
export const GRADES = Object.fromEntries(
  Object.entries({ k: [3, 4, 5], e: [1, 2, 3, 4, 5, 6, '*'], m: [1, 2, 3, '*'], h: [1, 2, 3, '*'] }).flatMap(
    ([school, grades]) => grades.map((n) => [school + n, SCHOOL_LEVELS[school] + (n === '*' ? ' 전학년' : n)])
  )
)
export const FACETS = { ge: GENRES, sb: SUBJECTS, us: USAGES, en: ENVIRONMENTS, gr: GRADES, sl: SCHOOL_LEVELS }
export const REJECTION_REASONS = {
  broken_link: '링크 실행 불가',
  privacy: '학생 개인정보',
  ads_payment: '광고/결제',
  copyright: '저작권 우려',
  insufficient_info: '수업 정보 부족',
  other: '기타'
}
