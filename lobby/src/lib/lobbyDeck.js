// @ts-check
// Which slides the lobby plays, as pure functions of their inputs: the typed
// deck (published or this device's own), the calendar's auto-slides, the
// season promo slot, and the facts App asks of them. App.jsx keeps the hooks
// and memoizes each answer on exactly the inputs named here, so a fresh array
// identity never restarts the background slideshow's hold timer.
import { buildCalendarSlides, deriveClubInfo } from './calendarLogic.js';
import { buildEncoreSlot, buildPromoSlot, isPromoSlide } from './promos.js';
import { inSnowSeason } from './snowAlerts.js';
import { mergeSyncedDeck, visibleSlides } from './slides.js';

/**
 * Which typed deck actually renders: the published one wherever this device
 * follows it (the default), else this device's own. An EMPTY published deck is
 * a real deck (the operator cleared the slides everywhere), so it wins too;
 * only "never received one" falls back to the local deck. Either way this
 * device's saved video slides stay in the rotation (mergeSyncedDeck): their
 * bytes exist only in this browser and can never ride a publish.
 * @param {boolean} followPublished
 * @param {{ slides: any[] } | null | undefined} syncedDeck
 * @param {any[]} manualSlides
 */
export function effectiveManualSlides(followPublished, syncedDeck, manualSlides) {
  return (followPublished && syncedDeck)
    ? mergeSyncedDeck(syncedDeck.slides, manualSlides)
    : manualSlides;
}

/**
 * The typed deck that is on air today: per-slide show windows (#345) judged
 * on the local date key, never a toISOString()-derived one (in a US-Eastern
 * evening that is already tomorrow, i.e. club hours).
 * @param {any[]} slides
 * @param {string} todayStr
 */
export function visibleManualSlides(slides, todayStr) {
  return visibleSlides(slides, todayStr);
}

/**
 * The calendar's auto-slides, or none with the calendar off.
 * @param {{
 *   enabled: boolean, events: any, todayStr: string, specialDates: any,
 *   showWelcome: any, showNextWeek: any, showRemaining: any,
 * }} q
 */
export function calendarSlidesFor({
  enabled, events, todayStr, specialDates, showWelcome, showNextWeek, showRemaining,
}) {
  if (!enabled) return [];
  return buildCalendarSlides(deriveClubInfo(events, todayStr, specialDates), {
    calendarShowWelcome: showWelcome,
    calendarShowNextWeek: showNextWeek,
    calendarShowRemaining: showRemaining,
  });
}

/**
 * Whether the season promos may air: the calendar is the source of their
 * counter, so with it off there is no slot at all.
 * @param {boolean} calendarEnabled
 * @param {boolean | undefined} seasonPromos
 */
export function promosAreOn(calendarEnabled, seasonPromos) {
  return Boolean(calendarEnabled) && seasonPromos !== false;
}

/**
 * Whether the snow-alerts forecast is worth asking for: only in the snow
 * season and only when the slide could show, so a September screen or an OBS
 * overlay never calls the weather API for it.
 * @param {boolean} promosOn
 * @param {string} todayStr
 * @param {boolean} overlay
 */
export function wantsSnowForecast(promosOn, todayStr, overlay) {
  return promosOn && inSnowSeason(todayStr) && !overlay;
}

/**
 * The snow slide's phone shows the weather too, so the weather is asked for
 * while that slide can air.
 * @param {{ calendarEnabled: boolean, seasonPromos?: boolean }} config
 * @param {string} todayStr
 */
export function snowPhoneAsksWeather(config, todayStr) {
  return Boolean(config.calendarEnabled && config.seasonPromos !== false && inSnowSeason(todayStr));
}

/**
 * This season's event promos as ONE slot however many are live today, or null.
 * @param {any} events
 * @param {string} todayStr
 * @param {{ specialDates: any, enabled: boolean, snowForecast: any, churchEvents?: Array<any>|null, churchLayout?: string, churchLook?: string, churchWindow?: number }} o
 */
export function promoSlotFor(events, todayStr, { specialDates, enabled, snowForecast, churchEvents = null, churchLayout = undefined, churchLook = undefined, churchWindow = undefined }) {
  return buildPromoSlot(events, todayStr, {
    specialDates,
    enabled,
    snowAlerts: true,
    snowForecast,
    churchEvents,
    churchLayout,
    churchLook,
    churchWindow,
  });
}

/**
 * The calendar slides and the promo slot, concatenated, in that order.
 * @param {any[]} calendarSlides
 * @param {any} promoSlot
 */
export function autoSlideDeck(calendarSlides, promoSlot) {
  return promoSlot ? [...calendarSlides, promoSlot] : calendarSlides;
}

/**
 * The "double time" slot (owner 2026-11-10): a promo's second showing on its
 * own day, or null.
 * @param {any} events
 * @param {string} todayStr
 * @param {{ specialDates: any, enabled: boolean }} o
 */
export function encoreSlotFor(events, todayStr, { specialDates, enabled }) {
  return buildEncoreSlot(events, todayStr, { specialDates, enabled });
}

/**
 * The slides the background plays after the flagship: the auto slides
 * (calendar slides, then the promo slot) and the typed deck, with the encore
 * set as far from the promo slot as the deck allows:
 *   typed slides     [...auto, ...typed, encore]
 *   calendar only    [encore, ...calendar, slot]
 *   neither          no encore (nothing would separate the two showings)
 * The flagship, when on the air, leads and separates them further. Never two
 * showings back to back by this function's choice. Callers memoize on the
 * inputs, so identity only changes when one does.
 * @param {any[]} autoSlides calendar slides then the promo slot
 * @param {any[]} typed
 * @param {any} encore
 */
export function placeEncore(autoSlides, typed, encore) {
  const auto = autoSlides || [];
  const rest = typed || [];
  if (!encore) return [...auto, ...rest];
  if (rest.length) return [...auto, ...rest, encore];
  if (auto.some((s) => !isPromoSlide(s))) return [encore, ...auto];
  return auto;
}

/**
 * Tonight's calendar title, which lets the 'auto' skin pick Easter / VBS /
 * Thanksgiving. `.tonight`, not `.today`: deriveClubInfo has never returned a
 * `today` key.
 * @param {any} events
 * @param {string} todayStr
 * @param {any} specialDates
 * @returns {string | null}
 */
export function tonightTitleOf(events, todayStr, specialDates) {
  return deriveClubInfo(events, todayStr, specialDates)?.tonight?.title ?? null;
}

/**
 * Whether the slideshow itself drives the corner info (every slide load is a
 * step), rather than a timer standing in: the typed deck, on a screen, with
 * more than one slide.
 * @param {{ overlay: boolean, backgroundSource: string, autoCount: number, manualCount: number }} q
 */
export function isSlideDriven({ overlay, backgroundSource, autoCount, manualCount }) {
  return !overlay && backgroundSource === 'manual' && (autoCount + manualCount) > 1;
}
