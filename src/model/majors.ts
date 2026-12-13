/**
 * The majors people can pick, and how strong each school is in each.
 *
 * Used only at build time (scripts/pack.ts). Each line is
 *     name | federal program codes (CIP) | OpenAlex research subjects | related majors
 * A research subject can be a whole field ("17" is all computer science) or part of
 * one ("1702"). Related majors earn half credit where a school lacks the major itself:
 * small subjects such as cognitive science are often taught inside a bigger one.
 * The first program code doubles as the major's id, so keep it when editing a line.
 */
export const MAJORS: Record<string, string> = {
  'Computing & math': `
    Computer science | 1107 1101 1102 3008 | 17
    Computer engineering | 1409 1447 1512 | 1708 1705 1712 2208 | 1410 1107
    Data science & analytics | 3070 3071 | 1702 1804 2613 1802 | 2705 1107
    Information science | 1104 1105 | 1710 1802 3309 1709 | 1107
    Information technology & cybersecurity | 1110 1109 | 1705 1710 1712 | 1107
    Mathematics | 2701 2799 | 26
    Applied & computational math | 2703 3030 | 2604 2605 2611 2612 | 2701
    Statistics | 2705 | 2613 1804 | 2701`,
  Engineering: `
    Aerospace engineering | 1402 | 2202 | 1419
    Agricultural & biological engineering | 1403 1445 | 1502 1102 2312 | 1405
    Architectural engineering | 1404 | 2215 2216 | 1408
    Biomedical engineering | 1405 | 2204 1502 2502
    Chemical engineering | 1407 | 15
    Civil engineering | 1408 | 2205 2215 3313
    Construction management | 5220 1433 1510 | 2215 2205 | 1408
    Electrical engineering | 1410 1447 | 2208 1711 2504
    Engineering, general | 1401 1413 1499 | 22
    Engineering physics | 1412 | 31 2504 | 4008
    Engineering technology | 1500 1502 1503 1504 1506 1508 1511 1515 1599 | 22
    Environmental engineering | 1414 | 2305 2312 2311 | 1408
    Industrial & systems engineering | 1435 1427 1436 | 2209 1803 2207
    Materials science | 1418 | 25 | 1407
    Mechanical engineering | 1419 | 2210 2211
    Nuclear engineering | 1423 | 2104 3106 | 1419
    Petroleum engineering | 1425 | 2102 2103 | 1407
    Robotics & mechatronics | 1442 | 2207 1707 | 1419 1410`,
  'Natural sciences': `
    Astronomy & astrophysics | 4002 | 3103 1912 | 4008
    Atmospheric science & meteorology | 4004 | 1902 2306 | 4006
    Biochemistry & molecular biology | 2602 | 1303 1312 1304 1315 | 4005 2601
    Bioinformatics | 2611 | 1312 1703 | 2601 1107
    Biology | 2601 3027 | 13 1105
    Biotechnology | 2612 | 1305 1502 | 2601
    Cell biology & physiology | 2609 2604 | 1314 1307 | 2601
    Chemistry | 4005 | 16
    Ecology & evolution | 2613 | 1105 2303 1104 | 2601
    Environmental science | 0301 0302 | 23
    Genetics | 2608 | 1311 | 2601
    Geology & earth science | 4006 | 19
    Microbiology & immunology | 2605 | 24 | 2601
    Neuroscience | 2615 | 28 | 2601 4201
    Physics | 4008 | 31
    Plant science | 2603 0111 | 1110 1102 1111 | 2601
    Sustainability | 3033 | 2308 2105 2306 | 0301
    Zoology & animal biology | 2607 | 1103 | 2601`,
  'Agriculture & environment': `
    Agribusiness | 0101 | 2002 1102
    Agriculture | 0100 0103 0102 0108 | 11
    Animal science & pre-vet | 0109 0113 0183 0105 | 1103 34
    Food science | 0110 | 1106 | 3019
    Forestry | 0305 | 1107 2309 | 0301
    Horticulture | 0106 | 1108 1110 | 2603
    Wildlife management | 0306 | 2309 1105 | 0301`,
  Health: `
    Communication disorders & speech | 5102 | 3616 3310 2733
    Dental hygiene | 5106 | 35
    Diagnostic & medical imaging | 5109 | 2741 3614
    Health administration | 5107 | 2719 3605
    Health sciences | 5100 5199 | 36 2739
    Kinesiology & exercise science | 3105 | 3612 2732 3699
    Medical laboratory science | 5110 | 2704 1308 | 2605
    Nursing | 5138 | 29
    Nutrition & dietetics | 3019 5131 1905 | 2916 1106
    Pharmacy & pharmacology | 5120 2610 | 30
    Pre-medicine & pre-health | 5111 | 27 | 2601
    Public health | 5122 | 2739 2713 2719
    Rehabilitation & occupational therapy | 5123 | 3612 3609 | 3105`,
  'Social sciences': `
    Anthropology | 4502 4513 | 3314
    Archaeology | 4503 | 3302 1204 | 4502
    Area & international studies | 3020 0501 | 3316 3303 | 4509
    Cognitive science | 3025 3010 | 2805 3205 1702 3310 | 2615 4201 1601
    Criminology & criminal justice | 4301 4504 | 3308 3311 3312
    Economics | 4506 5206 | 2002
    Ethnic, cultural & gender studies | 0502 3023 | 3318 3316 | 4511
    Geography | 4507 3044 | 3305 1903
    Human development & family studies | 1907 1901 1904 | 3204 3319
    International relations | 4509 | 3320 3303 | 4510
    Linguistics | 1601 | 3310 1203
    Political science | 4510 | 3320 3312
    Psychology | 4201 4227 4228 4299 3017 | 32
    Public policy & administration | 4405 4404 | 3321 3320 | 4510
    Social work & human services | 4407 4400 4402 | 3312 3306
    Sociology | 4511 4501 4599 | 3312 3317
    Urban studies & planning | 4512 0403 | 3322 3305 | 4507`,
  Business: `
    Accounting | 5203 | 1402
    Business administration | 5202 5201 5299 | 14
    Business analytics & actuarial science | 5213 5217 | 1803 1804
    Entrepreneurship | 5207 | 1405 1408 | 5202
    Finance | 5208 | 2003
    Hospitality & culinary management | 5209 1205 | 1409
    Human resources | 5210 | 1407 | 5202
    International business | 5211 | 1403 | 5202
    Management information systems | 5212 | 1404 1802 | 1104
    Marketing | 5214 5218 5219 | 1406
    Real estate | 5215 | 2003 3322 | 5208
    Recreation & sport management | 3103 3101 | 1409 | 3105`,
  'Arts & design': `
    Architecture | 0402 0409 0404 | 2216
    Art & art history | 5007 5001 | 1213
    Arts management | 5010 | 1209 1213
    Dance | 5003 | 1213
    Design | 5004 1003 | 1213 1709
    Digital media & game design | 1108 1002 | 1704 1709 | 5004 1107
    Fashion & textiles | 1909 | 1406 2507 | 5004
    Film & photography | 5006 | 1213 3315
    Landscape architecture | 0406 | 2216 2309 | 0402
    Music | 5009 | 1210
    Theatre | 5005 | 1213`,
  'Humanities & languages': `
    Classics | 1612 3022 | 1205 | 5401
    East Asian languages | 1603 | 1203 3316 | 1609
    English & literature | 2301 2314 2399 | 1208
    History | 5401 | 1202
    Languages, other | 1605 1604 1611 1616 1699 | 1203 3310 | 1609
    Liberal arts & humanities | 2401 | 12
    Philosophy | 3801 3800 | 1211 1207
    Religion & theology | 3802 3902 3906 3903 3904 3905 3907 3999 3899 | 1212
    Spanish & Romance languages | 1609 | 1203
    Writing & rhetoric | 2313 | 1208 | 2301`,
  'Media & communication': `
    Communication | 0901 0999 5205 | 3315
    Journalism | 0904 | 3315 | 0901
    Public relations & advertising | 0909 | 3315 1406 | 0901
    Radio, TV & digital media | 0907 | 3315 2214 | 0901`,
  'Education, law & service': `
    Aviation | 4901 | 2202 3313
    Education, general | 1301 1399 | 3304
    Elementary & early education | 1312 | 3304 3204
    Homeland security & emergency services | 4303 4302 4304 2902 | 3311 3320 | 4301
    Legal studies | 2200 2203 2299 | 3308 | 4510
    Secondary & subject teaching | 1313 1314 | 3304
    Special education | 1310 | 3304 3204`,
};

export interface MajorInfo { id: string; name: string; group: string; cips: string[]; research: string[]; near: string[] }

export const MAJOR_LIST: MajorInfo[] = Object.entries(MAJORS).flatMap(([group, text]) =>
  text.trim().split('\n').map((line) => {
    const [name, cips, research, near = ''] = line.split('|').map((part) => part.trim());
    const codes = cips.split(' ');
    return { id: codes[0], name, group, cips: codes, research: research.split(' '), near: near ? near.split(' ') : [] };
  }));

/** One school's raw numbers in one major. */
export interface Program { degrees: number; share: number; papers: number; perStudent: number }

/**
 * How strong a major looks next to the same major elsewhere: a weighted average of
 * percentiles among the schools that offer it. Comparing like with like is what lets
 * one recipe work for both nursing and astrophysics.
 */
const WEIGHTS: Program = { degrees: 0.3, share: 0.15, papers: 0.3, perStudent: 0.25 };

export function rateMajor(offered: Map<number, Program>): Map<number, number> {
  const keys = Object.keys(WEIGHTS) as (keyof Program)[];
  const score = new Map([...offered.keys()].map((i) => [i, 0]));
  for (const k of keys) {
    const sorted = [...offered.values()].map((p) => p[k]).sort((a, b) => a - b);
    for (const [i, p] of offered) {
      let below = 0, hi = sorted.length; // count of schools with less, by bisection
      while (below < hi) { const mid = (below + hi) >> 1; if (sorted[mid] < p[k]) below = mid + 1; else hi = mid; }
      const percentile = sorted.length > 1 ? below / (sorted.length - 1) : 0.5;
      score.set(i, score.get(i)! + WEIGHTS[k] * (2 + 8 * percentile));
    }
  }
  return score;
}
