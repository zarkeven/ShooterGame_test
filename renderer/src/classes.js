// Custom classes: CLASS_COUNT saved loadouts, each with its own guns (and their own attachments), lethal, tactical
// and perks. Killstreaks are shared by every class. One class is `active`: the one you spawn with.
// Stored as {active, list} under 'fp.classes' (main.js); game.loadout is the active class plus the streaks.
import { WEAPONS, GRENADES, DEFAULT_LOADOUT, PRIMARY_CATS, SECONDARY_CATS } from './weapons.js';
import { DEFAULT_PERKS, fixPerks, fixSpec, perksOf } from './perks.js';
import { cleanAtt } from './attachments.js';

export const CLASS_COUNT = 5;

// Packhorse (perk 2): the secondary slot also takes any primary, as long as it isn't the gun already in the primary slot
export const TWO_PRIMARIES = 'packhorse';
export const secondaryCats = (lo) => perksOf(lo).has(TWO_PRIMARIES) ? [...PRIMARY_CATS, ...SECONDARY_CATS] : SECONDARY_CATS;
export function secondaryOk(id, lo) {
  if (!WEAPONS[id] || !secondaryCats(lo).includes(WEAPONS[id].cat)) return false;
  return SECONDARY_CATS.includes(WEAPONS[id].cat) || id !== lo.primary;
}
// put a valid gun back in the secondary slot (after the perk is taken off, say)
export function fixSecondary(lo) {
  if (!secondaryOk(lo.secondary, lo)) lo.secondary = DEFAULT_LOADOUT.secondary;
  return lo;
}

const firstOf = (cat) => Object.keys(WEAPONS).find((id) => WEAPONS[id].cat === cat);
// what a fresh class starts as
const PRESETS = [
  { name: 'Assault', primary: DEFAULT_LOADOUT.primary },
  { name: 'Close Quarters', primary: firstOf('smg') },
  { name: 'Marksman', primary: firstOf('marksman') },
  { name: 'Support', primary: firstOf('lmg') },
  { name: 'Breacher', primary: firstOf('shotgun') },
];

// One class with everything checked: unknown guns, grenades or perks fall back to the preset; attachments are
// trimmed to what each gun takes.
export function fixClass(c, i) {
  const p = PRESETS[i] || PRESETS[0];
  const src = c && typeof c === 'object' ? c : {};
  const ok = (id, cats) => WEAPONS[id] && cats.includes(WEAPONS[id].cat);
  const o = {
    name: String(src.name || p.name).trim().slice(0, 24) || p.name,
    primary: ok(src.primary, PRIMARY_CATS) ? src.primary : p.primary,
    secondary: src.secondary,         // checked below, once the perks are known
    lethal: GRENADES[src.lethal]?.slot === 'lethal' ? src.lethal : DEFAULT_LOADOUT.lethal,
    tactical: GRENADES[src.tactical]?.slot === 'tactical' ? src.tactical : DEFAULT_LOADOUT.tactical,
    perk1: src.perk1, perk2: src.perk2, perk3: src.perk3,
    att: {},
  };
  // builds for every gun tried in this class are kept, so swapping back to a gun brings its build back
  for (const id of Object.keys(src.att || {})) {
    if (!WEAPONS[id]) continue;
    const a = cleanAtt(id, src.att[id]);
    if (Object.keys(a).length) o.att[id] = a;
  }
  return fixSecondary(fixPerks(o));
}

// All classes. `legacy` (the single loadout from before classes existed) becomes class 1 the first time.
export function fixClasses(data, legacy = null) {
  const list = [];
  for (let i = 0; i < CLASS_COUNT; i++) {
    let c = data?.list?.[i];
    if (!c && i === 0 && legacy) c = { ...DEFAULT_PERKS, ...legacy, name: PRESETS[0].name };
    list.push(fixClass(c, i));
  }
  const active = Number.isInteger(data?.active) && data.active >= 0 && data.active < CLASS_COUNT ? data.active : 0;
  return { active, list };
}

// the loadout the game uses for a class (plus the shared killstreaks, or the Specialist perks when sp.on)
export function loadoutOf(cls, ks, sp) {
  return { ...cls, att: structuredClone(cls.att || {}), ks: (ks || []).slice(), sp: fixSpec(sp) };
}
