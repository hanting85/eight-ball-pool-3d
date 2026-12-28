// Story / Career campaign chapters persisted locally in IndexedDB

export const STORY_CHAPTERS = [
  {
    id: 'ch1_warmup',
    number: 1,
    title: 'Corner Room Warmup',
    opponent: 'Rookie Sam',
    difficulty: 'easy',
    xpReward: 100,
    goal: 'Win your first rack on the steel-blue table.',
    story: 'Friday night down at the corner lounge. Rack up against Sam and sink your first 8-ball.',
  },
  {
    id: 'ch2_chalk',
    number: 2,
    title: 'Chalk & Rhythm',
    opponent: 'Steady Maya',
    difficulty: 'easy',
    xpReward: 160,
    goal: 'Win with ≤ 1 foul to earn 3 stars.',
    story: 'Maya rarely rushes. Stay focused, use gentle cue speed, and keep the cue ball safe.',
  },
  {
    id: 'ch3_hustler',
    number: 3,
    title: 'Downtown Hustler',
    opponent: 'Marco "Bank"',
    difficulty: 'medium',
    xpReward: 240,
    goal: 'Defeat Marco at the local money table.',
    story: 'Word spread fast. Marco sees clean angles and punishes careless scratches.',
  },
  {
    id: 'ch4_semifinal',
    number: 4,
    title: 'City Semifinal',
    opponent: 'Elena Vance',
    difficulty: 'hard',
    xpReward: 340,
    goal: 'Beat the sharpest tactician in the bracket.',
    story: 'Bright lights, tight pockets, and Elena waiting for a single mistake.',
  },
  {
    id: 'ch5_final',
    number: 5,
    title: 'Classic VIII Final',
    opponent: 'Champion Viktor',
    difficulty: 'hard',
    xpReward: 500,
    goal: 'Win the championship trophy.',
    story: 'One rack for the lounge title plaque. Read the angles, apply spin, and run the table.',
  },
];

export function computeChapterStars({ won, playerFouls, shotCount }) {
  if (!won) return 0;
  let stars = 1;
  if (playerFouls <= 1) stars = 2;
  if (playerFouls === 0 && shotCount <= 22) stars = 3;
  return stars;
}
