// STS2016 has its own Supabase project, the one behind its team-building classroom (published
// there under the folder name "sts2026"). The key below is the publishable key: it is meant to
// be public and grants nothing without a signed-in account.
export const config = {
  courseCode: 'STS2016',
  prefix: 'sts2016',
  title: { ko: 'STS2016 생성형 AI의 이해와 활용', en: 'STS2016 Understanding and Using Generative AI' },
  supabaseUrl: 'https://cjenolxbtxcbohuprylg.supabase.co',
  supabaseKey: 'sb_publishable_Ago80M81yZDTFi730LUAyw_uGz6Ce9-',
  // The team-building classroom keeps its session under Supabase's default key, so a student
  // signed in there is signed in here.
  authStorageKey: 'sb-cjenolxbtxcbohuprylg-auth-token',
  readRpc: 'sts2016_pr_read',
  actionRpc: 'sts2016_pr_action',
  teamBuildingUrl: 'https://haicolab.sogang.ac.kr/courses/sts2026/2026-fall/team-building/',
  // The course guide asks each student to review six teams, with a short comment: at least
  // one strength and one point to improve.
  reviewsPerStudent: 6,
  minItems: 1,
  // Off until this Supabase project can send mail (custom SMTP and redirect URL).
  passwordReset: false,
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
