// ENG2112 uses the Supabase project it shares with ENG3510. The key below is the
// publishable key: it is meant to be public and grants nothing without a signed-in account.
export const config = {
  courseCode: 'ENG2112',
  prefix: 'eng2112',
  title: { ko: 'ENG2112 AI와 언어학', en: 'ENG2112 Linguistics with AI' },
  supabaseUrl: 'https://ybotwermtuxtohbwyznm.supabase.co',
  supabaseKey: 'sb_publishable_8V3inV4FTvVSaVSczcsXaw_VQzG6c9P',
  // Same key as the team-building classroom, so a student signed in there is signed in here.
  authStorageKey: 'eng2112-2026-fall-auth',
  readRpc: 'eng2112_pr_read',
  actionRpc: 'eng2112_pr_action',
  teamBuildingUrl: 'https://haicolab.sogang.ac.kr/courses/eng2112/2026-fall/team-building/',
  scale: {
    ko: ['매우 미흡', '미흡', '보통', '우수', '매우 우수'],
    en: ['Very weak', 'Weak', 'Adequate', 'Good', 'Excellent'],
  },
  criteria: [
    {
      ko: { name: '문제', q: '팀이 제안한 문제가 분명한가? 왜 다룰 만한 문제인지 설득력 있게 설명했는가?' },
      en: { name: 'Problem', q: "Is the team's proposed problem clear? Did they explain convincingly why it is worth working on?" },
    },
    {
      ko: { name: 'AI 활용', q: '문제를 풀기 위해 AI를 어떻게 사용했는가? AI와의 대화로 무엇을 만들고 어떤 판단을 내렸는가? 결과물이 실제로 작동하는가?' },
      en: { name: 'Use of AI', q: 'How did the team use AI to solve the problem? What did they build through their conversations with AI, and what decisions did they make? Does the result actually work?' },
    },
    {
      ko: { name: '검증', q: '결과가 의도대로 나오는지 어떤 기준과 사례로 확인했는가? 기대한 결과와 실제 결과를 비교했는가?' },
      en: { name: 'Verification', q: 'What criteria and test cases did they use to check that the results come out as intended? Did they compare expected and actual results?' },
    },
    {
      ko: { name: '개선', q: '프로젝트를 진행하며 발견한 문제를 무엇을 바꿔 고쳤는가? 다시 확인했을 때 무엇이 달라졌고, 남은 한계는 무엇인가?' },
      en: { name: 'Improvement', q: 'What did they change to fix the problems they found? What was different when they checked again, and what limits remain?' },
    },
  ],
};

// The finalist review, which every student gives to each finalist: the four criteria above
// and one more, with no written comment.
config.finalCriteria = [
  ...config.criteria,
  {
    ko: { name: '발표 완성도', q: '발표자가 스크립트에 의존하지 않으며, 짜임새 있게 진행되었는가? 말의 속도와 구성이 청중이 따라가기에 적절했는가?' },
    en: { name: 'Presentation Quality', q: 'Did the presenters speak without relying on a script, and was the presentation well organized? Were the pace and structure easy for the audience to follow?' },
  },
];
