// The window's own few words. What is wrong, what to do and what each action's button says come from
// src/answer.js and static/help.json; nothing here says anything about the printer, the internet or the TV
// that those files do not say. Plain and short, no dashes, no technical words except under `owner`
// (test/window-page.test.cjs reads every line).
'use strict';

const SAY = Object.freeze({
  // the top of the window
  help: 'Help',
  setUp: 'Set up',
  close: 'Close',
  back: 'All help cards',
  now: 'Right now:',

  // home
  noTag: 'No tag?',
  testTag: 'Print a test tag',
  until: 'Until then',
  visiting: 'Is a visitor showing slides?',
  visitor: 'Let a visitor use the TV',
  controls: 'Open the Cast controls',
  forOwner: 'For the owner',
  passphrase: 'The church passphrase',
  signIn: 'Sign in',
  signingIn: 'Signing in',
  typeFirst: 'Type the passphrase first.',
  signedIn: 'Signed in. One moment.',
  askTag: 'A test tag was sent. Did a tag come out?',
  yes: 'Yes',
  no: 'No',
  failed: 'That did not work. Try again.',

  // help
  whatIsWrong: 'What is wrong?',
  thisOne: 'Right now',
  paperCard: 'Write tags by hand',
  sentTag: 'Sent. Look for a tag that says TEST.',

  // for the owner
  owner: Object.freeze({
    title: 'For the owner',
    under: 'Nobody needs this page on a club night.',
    restart: 'Restart printing',
    update: 'Look for an update',
    log: 'Open the log',
    settings: 'Open the settings page',
    boot: 'Open by itself when Windows starts',
    address: 'The check-in page\'s address',
    change: 'Change it',
    save: 'Save',
    keep: 'Leave it as it is',
    noAddress: 'None yet',
    resetTitle: 'The full printer reset',
    resetReady: 'Set up. The app uses it by itself when Fix it is not enough.',
    resetWhat: 'When Fix it is not enough, the app can restart more of Windows for the printer. Windows asks for permission once.',
    resetSetUp: 'Set it up',
    resetOld: 'Update it',
    reading: 'One moment.',
    unread: 'This part did not load. Close this page and open it again.',
    saved: 'Saved.',
  }),
});
