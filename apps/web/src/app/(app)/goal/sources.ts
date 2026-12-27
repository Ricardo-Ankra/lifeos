import type { GoalKind } from '@/domain/goal';

type GoalSource = { figure: string; why: string; links: { label: string; href: string }[] };

const MORTON = { label: 'Morton 2018', href: 'https://pubmed.ncbi.nlm.nih.gov/28698222/' };
const IRAKI = { label: 'Iraki 2019', href: 'https://pubmed.ncbi.nlm.nih.gov/31247944/' };

const FAT_LOSS: GoalSource[] = [
  {
    figure: 'Pace: 0.7% of your weight a week',
    why: 'Athletes who trained with weights and lost 0.7% a week kept or gained more muscle than those losing 1.4%. It was a small trial, and a year later the difference was gone.',
    links: [{ label: 'Garthe 2011', href: 'https://www.pubmed.gov/21896944/' }],
  },
  {
    figure: 'Warning over about 500 kcal a day',
    why: 'Across many studies, larger deficits held back muscle gained from strength training. The exact cut-off is disputed.',
    links: [{ label: 'Murphy and Koehler 2022', href: 'https://www.pubmed.gov/34623696/' }],
  },
  {
    figure: 'Protein: 2.0 g per kg',
    why: 'Benefits level off near 1.6 g when you are not dieting. Dieting studies point higher.',
    links: [
      MORTON,
      { label: 'Mettler 2010', href: 'https://pubmed.ncbi.nlm.nih.gov/19927027/' },
      { label: 'Helms 2014', href: 'https://pubmed.ncbi.nlm.nih.gov/24092765/' },
    ],
  },
];

const MAINTENANCE: GoalSource[] = [
  {
    figure: 'Protein: 1.6 g per kg',
    why: 'Across 49 strength training studies, protein beyond about 1.6 g added no more muscle.',
    links: [MORTON],
  },
];

const MUSCLE_GAIN: GoalSource[] = [
  {
    figure: 'Pace: 0.25% of your weight a week',
    why: 'The low end of the 0.25 to 0.5% advised for people who strength train. In a small trial, faster gain mostly added fat.',
    links: [IRAKI, { label: 'Helms 2023', href: 'https://pubmed.ncbi.nlm.nih.gov/37914977/' }],
  },
  {
    figure: 'Protein: 1.8 g per kg',
    why: 'The middle of the 1.6 to 2.2 g range advised while gaining.',
    links: [IRAKI],
  },
];

const EVERY_GOAL: GoalSource[] = [
  {
    figure: 'Fat: 0.8 g per kg',
    why: 'Inside the 0.5 to 1.5 g range advised for people who strength train.',
    links: [IRAKI],
  },
  {
    figure: 'Burn with a body fat reading',
    why: '370 plus 21.6 for each kg of lean mass. In a review of athlete studies it was one of five formulas that matched measured values.',
    links: [{ label: 'O’Neill 2023', href: 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10687135/' }],
  },
  {
    figure: 'Burn without a reading',
    why: 'The Mifflin-St Jeor formula, within 10% of measured for about 82% of 337 adults.',
    links: [{ label: 'Accuracy study', href: 'https://pubmed.ncbi.nlm.nih.gov/23631843/' }],
  },
];

const OWN_SOURCES: Record<GoalKind, GoalSource[]> = {
  fat_loss: FAT_LOSS,
  maintenance: MAINTENANCE,
  muscle_gain: MUSCLE_GAIN,
};

/** The research behind a goal's figures, for "Where these figures come from". */
export function goalSources(kind: GoalKind): GoalSource[] {
  return [...OWN_SOURCES[kind], ...EVERY_GOAL];
}
