// @ts-check
// Every Grand Prix email this Worker sends goes to the Awana mailbox too, as a blind copy (owner
// 2026-12-27: "awana@kvbchurch.org should get bccd on all emails that go out for this"). The copy is
// the whole email: a family's names and its private link are readable to whoever reads that mailbox.
// The print emails have their own (scripts/grandprix/gp-jobs.mjs GP_BCC).

export const GP_BCC = 'awana@kvbchurch.org';

/** A Graph message with the blind copy, unless the mailbox is already on its To line. @template {any} M @param {M} message @returns {M} */
export function withBcc(message) {
  const m = /** @type {any} */ (message);
  const has = (m.toRecipients || []).some((/** @type {any} */ r) => String(r?.emailAddress?.address || '').toLowerCase() === GP_BCC);
  return has ? message : { ...m, bccRecipients: [{ emailAddress: { address: GP_BCC } }] };
}
