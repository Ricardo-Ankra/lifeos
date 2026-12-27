/** The research behind the fat-loss figures, for "Where these figures come from". */
export const GOAL_SOURCES: { figure: string; why: string; links: { label: string; href: string }[] }[] = [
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
      { label: 'Morton 2018', href: 'https://pubmed.ncbi.nlm.nih.gov/28698222/' },
      { label: 'Mettler 2010', href: 'https://pubmed.ncbi.nlm.nih.gov/19927027/' },
      { label: 'Helms 2014', href: 'https://pubmed.ncbi.nlm.nih.gov/24092765/' },
    ],
  },
  {
    figure: 'Fat: 0.8 g per kg',
    why: 'Inside the 0.5 to 1.5 g range advised for people who strength train.',
    links: [{ label: 'Iraki 2019', href: 'https://pubmed.ncbi.nlm.nih.gov/31247944/' }],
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
