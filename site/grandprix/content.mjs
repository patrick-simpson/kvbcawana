// The Grand Prix page's words: the questions (awana.kvbchurch.org/grandprix/faq/) and the rules
// (behind the sign-up page's disclosure). ONE data file (owner 2026-12-11: "Build an FAQ page"),
// rendered by site/build.mjs into static HTML, so leaders could later edit it in /settings.
//
// FACTS ONLY. Every answer comes from what the owner gave (2026-12-11), the earlier years' race
// guides and the 2025 Adult League guide. A question whose answer we do NOT know is marked
// `draft: true` with `todo` saying what the owner must fill in: drafts are NEVER published (the
// build leaves them out; site/test/grandprix.test.mjs pins it). Fill the answer, drop `draft`.
//
// `[words](https://...)` = a link (https only), opened in a new tab.
// `{token}` = a live season value (site/grandprix/logic.js seasonTokens): rendered as
// <span data-gp="token">, which the page fills again from the Worker's season, so a date a
// leader changes in /settings is right on the page without a rebuild. `*words*` = bold.

/** @typedef {{ id: string, q: string, a: string[], list?: string[], draft?: boolean, todo?: string }} Faq */

/** @type {Faq[]} */
export const FAQ = [
  {
    id: 'who', q: 'Who can race?',
    a: ['Anyone {minAge} or older: Awana clubbers, their friends, brothers and sisters, students and adults. Parents can race too. Just add yourself as a racer.'],
  },
  {
    id: 'awana', q: 'Do I have to be in Awana?',
    a: ['No. Friends and visiting families are welcome. Everyone signs up on the same page.'],
  },
  {
    id: 'cost', q: 'What does it cost?',
    a: [
      'Racing is free for Awana-aged clubbers and students, Journey included.',
      'Adults {feeAge} and up race in the Adult League for {fee}. Pay it at the check-in desk any Wednesday night before the race. We can’t take payments on race day.',
      'If enough adults sign up, we’ll order specialty higher-performance car kits for the Adult League. Those take a little longer to arrive than the kids’ kits, so sign up early.',
    ],
  },
  {
    id: 'leagues', q: 'What are the leagues?',
    a: ['Pick one for each racer when you sign up:'],
    list: ['{choice_junior}', '{choice_senior}', '{choice_adult}', '{choice_adult_pay}'],
  },
  {
    id: 'how-many', q: 'Can I sign up more than one racer?',
    a: ['Yes. Add up to {perSignup} racers on one sign-up. Each racer gets their own car number and races their own car.'],
  },
  {
    id: 'deadline', q: 'When do sign-ups close?',
    a: ['{closes}{closesWhy}. After that you can still change names or cancel with your private link, but you can’t add a racer.'],
  },
  {
    id: 'kit', q: 'Where do we get a car kit?',
    a: ['Kids’ car kits are free. Pick one up at the check-in desk on a Wednesday night. Every car is built from the church’s kit.'],
  },
  {
    id: 'build-day', q: 'When and where is build day?',
    a: ['{buildDay}, {buildFrom} to {buildTo}, in the {buildWhere}. Tick “We’re coming to build day” when you sign up so we know how many to expect.', '{buildSafety}'],
  },
  {
    id: 'no-build-day', q: 'What if we can’t come to build day?',
    a: ['Build day is optional. Build your car at home with the kit and the car rules, then check it in on {checkinDay} during club or on race day by {raceDayBy}. Mr. Brian can look it over when you check it in.'],
  },
  {
    id: 'check-in', q: 'How does car check-in work?',
    a: [
      'On {checkinDay}, leave your car at club and Mr. Brian will make sure it’s good to go. Parents can watch from about 6:30 to 7:00 PM.',
      'Or check your car in on race day by {raceDayBy}.',
    ],
  },
  {
    id: 'car-rules', q: 'What are the car rules?',
    a: ['In plain words:'],
    list: [
      'At most 5 ounces on the official scale.',
      'Only the kit’s own wheels and axles: no washers, inserts, sleeves or bearings.',
      'Wheels may only be trimmed, trued and polished.',
      'Dry lubricant only, wiped clean.',
      'A three-wheel car’s raised wheel may be at most 1/8 inch up.',
      'Built from the church’s kit.',
    ],
  },
  {
    id: 'race-day', q: 'What happens on race day?',
    a: ['{raceDay} in the {raceWhere}. The race starts at {raceTime} sharp, so have your car checked in by {checkInBy}.'],
    list: [
      'Only the driver, the pit crew (parents) and the officials touch a car, and only their own.',
      'No running in the sanctuary.',
      'When your number is called, place your car at the gate, then walk to the finish.',
      'Every car runs four heats.',
    ],
  },
  {
    id: 'adult-league', q: 'How does the Adult League work?',
    a: ['Adults race after the kids. Journey students race in the Adult League for free; adults {feeAge} and up pay {fee}. The Adult League’s rules:'],
    list: [
      'No fire and no liquid.',
      'The car must fit the track and can’t affect other cars.',
      'It must not hurt the officials, the track or the building.',
      'The officials won’t launch or trigger anything for you. Anything extra must work by itself or by remote, with no wires.',
      'Four runs. The slowest one is thrown out, and the fastest average wins.',
    ],
  },
  {
    id: 'awards', q: 'Are there prizes or awards?',
    a: ['Yes. We give trophies for 1st, 2nd and 3rd place in speed, and 1st, 2nd and 3rd for design.'],
  },
  {
    id: 'change', q: 'How do I change or cancel my sign-up?',
    a: [
      'Open the private link from your confirmation email, or the one shown when you signed up. You can change names, ages and your contact details, add or remove a racer, or cancel. New racers can be added until {closes}.',
      'Your link is saved on the phone you signed up on, so the sign-up page can find your sign-up again there.',
    ],
  },
  {
    id: 'help', q: 'How can I help?',
    a: ['We use car weights at build day so every racer can reach the 5-ounce limit. If you’d like to donate a pack, this is the one we use: [Car weights on Amazon](https://www.amazon.com/dp/B0CB2YD5Y1). Drop them off at the check-in desk on a Wednesday night. It’s completely optional. Thank you!'],
  },
  {
    id: 'contact', q: 'Who do I ask if I have a question?',
    a: ['Ask Brian Smith or Patrick Simpson, or reply to your confirmation email.'],
  },
];

/** The rules on the sign-up page (behind a disclosure): the same facts, grouped. */
export const RULES = [
  { title: 'Build day', items: ['{buildDay}, {buildFrom} to {buildTo}, {buildWhere}.'] },
  { title: 'Car check-in', items: ['On {checkinDay}, leave your car at club and Mr. Brian will make sure it’s good to go (parents can watch from about 6:30 to 7:00 PM).', 'Or check in on race day by {raceDayBy}.'] },
  { title: 'Car rules', items: FAQ.find((f) => f.id === 'car-rules')?.list || [] },
  { title: 'Race day', items: ['{raceDay}, {raceTime} sharp. Cars checked in {checkInMinutes} minutes before.', ...(FAQ.find((f) => f.id === 'race-day')?.list || [])] },
];

/** The questions that are published (drafts never are). */
export const publishedFaq = () => FAQ.filter((f) => !f.draft);

const esc = (/** @type {string} */ s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);

/**
 * One line of words as HTML: escaped, `*bold*`, and each `{token}` a live span.
 * @param {string} text @param {Record<string, string>} tokens
 */
export function wordsHtml(text, tokens) {
  return esc(text)
    .replace(/\*([^*]+)\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https:\/\/[^)\s"<>]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\{(\w+)\}/g, (m, k) => {
      if (!(k in tokens)) throw new Error(`grandprix content: unknown token {${k}}`);
      return `<span data-gp="${k}">${esc(tokens[k])}</span>`;
    });
}
