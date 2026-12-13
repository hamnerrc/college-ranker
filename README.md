# College preference calculator

Rank 1,445 US colleges by your own priorities. Take the quiz (majors, what's fun, where), move the sliders, and the order updates at once. Then add your GPA, and the picker builds a list of reaches, targets and safeties.

**Use it here: https://hamnerrc.github.io/college-ranker/**

It runs entirely in your browser. What you enter (income, GPA, ZIP code, schools you applied to) is saved there and never sent anywhere. Use "Download backup" under Saved to move your settings to another browser or computer.

Scores are comparative decision aids. They are not admission probabilities or predicted outcomes. The picker's chances of admission are separate, and rough.

## How it fits together

```
scripts/build_data.py     downloads public datasets, writes facts only   (rarely run)
        |
data/schools.json         facts about every college
data/programs.json        degrees, pay and research papers by subject at every college
        |
scripts/pack.ts           turns facts into ratings, drops what the page doesn't need   (every build)
        |
src/data/packed.json      what the page carries
        |
src/main.ts, src/quiz.ts, index.html   the page: plain TypeScript and HTML, no framework
```

```
src/model/config.ts       factors, default weights, hidden schools
src/model/ratings.ts      recipes for ratings, and for what the quiz asks about   (build time only)
src/model/majors.ts       the list of majors and how each school is scored in them   (build time only)
src/model/program.ts      folds the chosen majors into academics and research
src/model/social.ts       "fun", from the quiz
src/model/location.ts     location, from the quiz
src/model/cost.ts         net price, merit aid, regional tuition deals, affordability
src/model/chances.ts      chance of admission, from admit rate, GPA and test score
src/model/picks.ts        the picker: which schools make the best list
src/model/ranking.ts      weights, the "still pay off?" scaling, sorting
src/model/code.ts         packs small numbers into text
src/state.ts              what is remembered, profiles, reading saved data safely
data/wue.txt              schools in the Western Undergraduate Exchange, kept by hand
data/residency.txt        admit rates for in-state and out-of-state applicants, with sources, kept by hand
tests/                    checks on the data, the model and saved state
```

## Layout

The page fits the window: sliders on the left, the list or another section in the middle, and on the right your applied schools or the school you opened. Only the list scrolls. Below 1,200 pixels wide your schools move above the list and an opened school takes the list's place. On phones the sliders become a section of their own.

## Staying light

The page is meant to run on a machine with little memory or CPU to spare. To keep it that way:

- No framework, web font or animation. When you aren't touching it, it does nothing.
- Fast slider movement is folded into one update per frame.
- Ratings sit in one flat array, so re-ranking every school takes a millisecond or so.
- The list scrolls through every school, but only the rows in view exist. They are reused, and only text that changed is rewritten.
- The quiz isn't built until it's opened, and only the chosen majors are unpacked.

**Score** = sum(weight × rating) / sum(weight).

**"Will a top college still pay off?"** (called the wildcard in the code) multiplies the weights of academics, research and prestige by `wildcard / 10`, with a floor of 5%. It never changes a rating or any other weight.

**Academics** is the school overall (SAT, graduation rate, breadth, research). With majors chosen, 60% of it becomes strength in those majors, the first counting 60% and the second 40%. Strength compares a school with others that offer the same major: graduates a year, share of degrees, research papers, and papers per student. A school without the major gets half credit for a closely related one, if it has it.

**Research & career** likewise becomes 30% pay in the chosen majors, relative to the same major elsewhere.

**Social and location** come from the quiz. "A lot" counts three times as much as "some". Until the social questions are answered they all count equally.

**Chances of admission** start from a school's real admit rate (for in-state or out-of-state applicants, where `data/residency.txt` has it). GPA and test score are put on one scale and compared with that school's applicants. `tests/chances.test.ts` checks the results against admit rates by GPA and score that UC Davis, UC San Diego, UCLA, Princeton and Stanford have published: they typically land within a factor of 1.6 in odds, so 30% could mean 21% or 41%. Those are all selective schools, so expect less elsewhere.

**The picker** chooses the list with the best expected result, where a list is worth the best school on it that says yes. It treats scores a few tenths apart as near ties, assumes luck is partly shared between schools, and holds to a counselor's usual mix. It leaves out schools over the budget, without the first-choice major, or for one gender unless asked.

## Working on it

```
npm install
npm run dev       # live-reloading development server
npm test          # model, data and saved-state tests
npm run build     # type-check, then write dist/index.html, one self-contained file
npm run data      # rebuild data/schools.json (needs Python with pandas, openpyxl and xlrd)
```

| To change | Edit |
|---|---|
| What goes into a rating, and how much | `RECIPES` in `src/model/ratings.ts` |
| The majors offered | `MAJORS` in `src/model/majors.ts`, one line each |
| A quiz question answered no, some or a lot | `TRAIT_KEYS` in `types.ts`, a recipe in `TRAITS` in `ratings.ts`, and its wording in `SOCIAL_WANTS` or `PLACE_WANTS` |
| The aid model | `src/model/cost.ts` |
| How much grades and scores count toward admission | `SLOPES` in `src/model/chances.ts` |
| The mix of reaches, targets and safeties | `mix` in `src/model/picks.ts`, `kindOf` in `chances.ts` |
| Which schools are included | `MIN_UNDERGRADS`, `SKIP_CARNEGIE`, `SKIP_NAMES` in `scripts/build_data.py` |
| Add a fact about every school | a column in `build()` in `scripts/build_data.py`, plus the `Facts` type in `src/model/types.ts` |
| Add a factor | `FACTOR_KEYS` in `types.ts`, `FACTORS` and `DEFAULT_WEIGHTS` in `config.ts`, then either a recipe in `ratings.ts` and its key in `FIXED_KEYS`, or a live rating like `location.ts` |

Every push to `main` runs the tests, builds the page and publishes it to GitHub Pages (`.github/workflows/pages.yml`).

`npm run data` uses cached downloads in `data/raw`. To fetch everything again, run `python3 scripts/build_data.py --refresh`: it takes about 15 minutes, and 800 of the 1,000 requests OpenAlex allows a day without a key. It reads citations from a download of OpenAlex's institutions snapshot in `../openalex-institutions`. When College Scorecard publishes a new release, update the two file names in `SOURCES`.

Schools are matched to OpenAlex by website and name, one to one. Ambiguous ones are pinned by hand in `OPENALEX_IDS`. If a school's research numbers look wrong, check there first.

## Known limits

- Chances of admission can't see essays, activities, course rigor, early decision or the major applied to. Majors like computer science and nursing can be far harder to get into than the school as a whole. In-state and out-of-state rates are known for about 50 schools.
- Social life and class size are inferred from proxies. No federal dataset measures either.
- Strength in a major means size and research, which are not the same as good teaching. Papers by subject are exact for the 800 schools that publish most and estimated for the rest.
- Net prices are averages by income. They miss assets and siblings in college. Out-of-state aid at public universities is the least certain part. A price typed in for a school always replaces the estimate.
- Merit aid is inferred from how many students get a school's own grants. Colleges don't report it separately. Schools that publish no SAT range aren't adjusted for a test score.
- Regional tuition rates are assumed to be granted. Western Undergraduate Exchange schools can limit majors and places. Exchanges that cover only certain majors (Midwest Student Exchange, Academic Common Market, New England's Tuition Break) are not priced.
- Debt covers federal student loans only, not parents' or private loans.
- Crime counts robberies, assaults, burglaries and murders reported on and beside campus, 2021-23. It leaves out sexual offences, whose counts mostly track how safe students feel reporting, and vehicle theft, which is now largely scooters.
- ZIP codes are placed by their first three digits, so distances can be off by 20 miles, more in rural areas.
- Earnings describe federally aided students who started college over a decade ago.

## Sources

College Scorecard (November 2026 release), IPEDS 2022–24, OpenAlex, NOAA 1991–2020 climate normals, Census Bureau, EPA National Walkability Index (2021), Campus Safety and Security 2021–23, WICHE's list of exchange schools (December 2026).
