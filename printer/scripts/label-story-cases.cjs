'use strict';
// The name tags (owner 2026-12-22, design C "Storybook") the golden suite pins in pixels, and the
// little script that made their baselines reads. Made-up names only: the baselines are committed.
//
// Every case fixes the picture's night and key, so the picture is the same on every run (the
// renderer reads no clock). Words are plain letters and digits: no emoji, so nothing here depends
// on a font the host has. `expect` says what the pixel checks may demand of the case.
//   fits   the first name must print at least this tall (fraction of the paper, 1200x600 view)
//   foot   safety signs that must be on the tag, in order

const NIGHT = '2027-01-06';
const FOOT = 'KVBC Awana Wednesdays 6:15 to 8:00pm';

const tag = (firstName, clubName, more = {}) => ({
  firstName, lastName: 'Sample', clubName, pictureNight: NIGHT,
  pictureKey: `${firstName} sample ${clubName}`.toLowerCase(), ...more,
});
const MANY = ['NUTS', 'DAIRY', 'GLUTEN', 'EGG', 'DYE', 'SHELLFISH', 'SESAME', 'BEES', 'LATEX'];

const TWENTY = [...MANY, 'FISH', 'SOY', 'COCONUT', 'STRAWBERRY', 'KIWI', 'BANANA', 'CORN', 'MUSTARD', 'WASP', 'PENICILLIN', 'SEASONAL'];

const CASES = [
  // Every club, a short name: the biggest the name gets.
  { name: 'story-puggles', model: tag('Ivy', 'Puggles') },
  { name: 'story-cubbies', model: tag('Ivy', 'Cubbies') },
  { name: 'story-sparks', model: tag('Ivy', 'Sparks') },
  { name: 'story-tnt', model: tag('Ivy', 'T&T') },
  { name: 'story-trek', model: tag('Ivy', 'Trek') },
  { name: 'story-journey', model: tag('Ivy', 'Journey') },
  // A mid-length name with the footer and a handbook group.
  { name: 'story-footer-group', model: tag('Testkid', 'Sparks', { handbookGroup: 'Flight 3:16', footerText: FOOT }) },
  // Long and accented names.
  { name: 'story-long-tnt', model: tag('Bartholomew', 'T&T', { lastName: 'Fitzwilliam' }) },
  { name: 'story-very-long', model: tag('Wilhelmina-Josephine', 'Puggles', { lastName: 'Featherstonehaugh-Fitzwilliam' }) },
  { name: 'story-no-last-name', model: tag('Testkid', 'Trek', { lastName: '' }) },
  { name: 'story-vietnamese', model: tag('Th\u1ea3o', 'Sparks', { lastName: 'Nguy\u1ec5n' }) },
  { name: 'story-tall-accent', model: tag('\u1ea4n', 'Sparks', { lastName: '\u0110\u1eb7ng', allergyTokens: ['NUTS'] }), foot: ['NUTS'] },
  { name: 'story-cyrillic', model: tag('\u0414\u0438\u043c\u0430', 'T&T', { lastName: '\u0418\u0432\u0430\u043d\u043e\u0432' }) },
  { name: 'story-twin-hint', model: tag('Ivy', 'Cubbies', { nameHint: 'b. Mar', middleInitial: 'g' }) },
  // The safety cases. `foot` is what must be seen at the bottom left.
  { name: 'story-allergy-one', model: tag('Testkid', 'Sparks', { allergyTokens: ['NUTS'], footerText: FOOT }), foot: ['NUTS'] },
  { name: 'story-no-photo', model: tag('Testkid', 'Journey', { noPhoto: true, footerText: FOOT }), foot: ['PHOTO'] },
  { name: 'story-allergy-and-photo', model: tag('Testkid', 'Cubbies', { allergyTokens: ['DAIRY'], noPhoto: true }), foot: ['DAIRY', 'PHOTO'] },
  { name: 'story-allergy-bees', model: tag('Ivy', 'Puggles', { allergyTokens: ['BEES'], noPhoto: true }), foot: ['BEES', 'PHOTO'] },
  { name: 'story-allergy-unknown', model: tag('Testkid', 'Puggles', { allergyTokens: ['ALLERGY'] }), foot: ['ALLERGY'] },
  // A word that is not on our own list (a parent's note, half read) never prints: it says "Allergy".
  { name: 'story-allergy-new-word', model: tag('Testkid', 'Trek', { allergyTokens: ['SOMETHING NEW'] }), foot: ['ALLERGY'] },
  { name: 'story-allergy-five', model: tag('Testkid', 'Sparks', { allergyTokens: MANY.slice(0, 5), noPhoto: true }), foot: [...MANY.slice(0, 5), 'PHOTO'] },
  { name: 'story-allergy-seven', model: tag('Testkid', 'T&T', { allergyTokens: MANY.slice(0, 7), noPhoto: true }), foot: [...MANY.slice(0, 7), 'PHOTO'] },
  { name: 'story-allergy-nine', model: tag('Bartholomew', 'Journey', { lastName: 'Fitzwilliam', allergyTokens: MANY, noPhoto: true, handbookGroup: 'Flight 3:16' }), foot: [...MANY, 'PHOTO'] },
  { name: 'story-allergy-nine-puggles', model: tag('Ivy', 'Puggles', { allergyTokens: MANY, noPhoto: true }), foot: [...MANY, 'PHOTO'] },
  { name: 'story-allergy-twenty', model: tag('Testkid', 'T&T', { allergyTokens: TWENTY, noPhoto: true }), foot: [...TWENTY, 'PHOTO'] },
  // Who is wearing it.
  { name: 'story-visitor', model: tag('Testkid', 'Sparks', { isVisitor: true, footerText: FOOT }) },
  { name: 'story-visitor-inverted', model: tag('Testkid', 'Sparks', { isVisitor: true, extras: { inverted: true } }) },
  { name: 'story-leader', model: tag('Pat', 'Sparks', { isLeader: true, greeting: 'Sparks Leader', template: { showClubLine: false } }) },
  { name: 'story-leader-nursery', model: tag('Pat', 'Nursery', { isLeader: true, greeting: 'Nursery Leader', template: { showClubLine: false } }) },
  { name: 'story-leader-no-club', model: tag('Pat', '', { isLeader: true, greeting: 'Leader' }) },
  { name: 'story-connect-card', model: tag('Testkid', 'Sparks', { isVisitor: true, greeting: 'We are so glad you are here tonight!', footerText: FOOT, extras: { goToLine: 'Go to: Main Hall, Rm 4' } }) },
  // Special nights and moments.
  { name: 'story-birthday', model: tag('Testkid', 'Sparks', { isBirthday: true, birthdayAge: 7 }) },
  { name: 'story-birthday-trek', model: tag('Ivy', 'Trek', { isBirthday: true, birthdayAge: 12 }) },
  { name: 'story-birthday-no-age', model: tag('Testkid', 'Puggles', { isBirthday: true }) },
  { name: 'story-birthday-allergy', model: tag('Testkid', 'T&T', { isBirthday: true, birthdayAge: 11, allergyTokens: ['EGG'] }), foot: ['EGG'] },
  { name: 'story-christmas', model: tag('Testkid', 'Cubbies', { season: 'christmas', pictureNight: '2026-12-16' }) },
  { name: 'story-christmas-allergy', model: tag('Testkid', 'Journey', { season: 'christmas', pictureNight: '2026-12-16', allergyTokens: ['NUTS'] }), foot: ['NUTS'] },
  { name: 'story-step-up', model: tag('Testkid', 'Sparks', { stepUp: true, stepUpNextClub: 'T&T', footerText: FOOT }) },
  { name: 'story-step-up-busy', model: tag('Bartholomew', 'Trek', { stepUp: true, stepUpNextClub: 'Journey', allergyTokens: ['NUTS', 'EGG', 'DYE'], noPhoto: true, isVisitor: true }), foot: ['NUTS', 'EGG', 'DYE', 'PHOTO'] },
  { name: 'story-backwards', model: tag('Liam', 'Sparks', { handbookGroup: 'Red Group', backwards: true }) },
  { name: 'story-test-band', model: tag('Testkid', 'Sparks', { testBanner: true }) },
  { name: 'story-milestone', model: tag('Testkid', 'Sparks', { handbookGroup: 'Flight 3:16', extras: { goToLine: 'Go to: Music, Rm 4', trophyBand: 'Finished WingRunner', milestoneLine: '10th club night tonight!' } }) },
  { name: 'story-long-book', model: tag('Jackson', 'Puggles', { extras: { trophyBand: 'Finished My Little Book of Colors' } }) },
  { name: 'story-shares', model: tag('Ivy', 'Trek', { lastName: 'Fitzwilliam', handbookGroup: 'Flight 3:16', awanaShares: 12 }) },
  { name: 'story-streak-new', model: tag('Bartholomew', 'Journey', { streakCount: 12, handbookGroup: 'Red', isNewKid: true }) },
  // No club, a club we have no mark for, and a church's own template.
  { name: 'story-no-club', model: tag('Testkid', '', { footerText: FOOT }) },
  { name: 'story-unknown-club', model: tag('Testkid', 'Rookies', { footerText: FOOT }) },
  { name: 'story-template-no-panel', model: tag('Testkid', 'Sparks', { template: { showIconPanel: false } }) },
  { name: 'story-template-name-size', model: tag('Ivy', 'Cubbies', { template: { nameMaxPt: 24, showLastName: false } }) },
  // The busiest tags the layout is asked to draw.
  { name: 'story-busiest', model: tag('Bartholomew', 'Sparks', {
    lastName: 'Fitzwilliam', nameHint: 'b. Mar', isVisitor: true, handbookGroup: 'Flight 3:16', isNewKid: true, isBirthday: true, birthdayAge: 7,
    awanaShares: 99, allergyTokens: ['NUTS', 'DAIRY', 'GLUTEN', 'EGG', 'DYE'], noPhoto: true, footerText: FOOT,
    extras: { goToLine: 'Go to: Music, Rm 4', trophyBand: 'Finished WingRunner', milestoneLine: '50th club night tonight!' },
  }), foot: ['NUTS', 'DAIRY', 'GLUTEN', 'EGG', 'DYE', 'PHOTO'] },
  { name: 'story-busiest-puggles', model: tag('Christopher', 'Puggles', {
    lastName: 'Worthington', isVisitor: true, handbookGroup: 'Honey', isBirthday: true, birthdayAge: 4, streakCount: 9,
    allergyTokens: ['NUTS', 'SESAME', 'BEES'], noPhoto: true, footerText: FOOT, extras: { goToLine: 'Go to: Gym' },
  }), foot: ['NUTS', 'SESAME', 'BEES', 'PHOTO'] },
];

module.exports = { CASES, NIGHT, FOOT };
