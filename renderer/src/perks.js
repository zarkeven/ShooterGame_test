// Perks: three slots, one pick each, chosen on the loadout screen and applied on spawn (immediately in the range).
// Each perk is a small, always-on bonus. Where the effect lives:
//   bandolier  - weapon.js (spare magazines), game.js (grenade counts)
//   fleetfoot  - player.js (move speed, tactical sprint length)
//   padding    - server.js (explosive damage taken), game.js (the same, offline)
//   quickload  - weapon.js (reload speed)
//   readyup    - weapon.js (ADS speed, sprint-to-fire)
//   hipdrill   - weapon.js (hip-fire spread)
//   secondwind - server.js (health regen), game.js (the same, offline)
//   lowprofile - game.js (shot message flag; receivers skip the minimap ping)
//   optics     - game.js (flashbang and stun duration)
//   packhorse  - classes.js (secondaryOk/secondaryCats: any primary allowed in the secondary slot), main.js loadout
//                screen, game.js effectiveLoadout. Class-only (`classOnly`): not a Specialist pick, since it only
//                matters when the class is spawned
//   scavenger  - drops.js (ammo from any dropped gun), game.js scavengeNades (grenades back every 30 s), server stim limit
export const PERK_SLOTS = [
  { key: 'perk1', label: 'Perk 1', kind: 'Gear' },
  { key: 'perk2', label: 'Perk 2', kind: 'Weapon' },
  { key: 'perk3', label: 'Perk 3', kind: 'Field' },
];

export const PERKS = {
  bandolier: { slot: 'perk1', name: 'Bandolier', desc: 'Two extra magazines for each gun, and one more of each grenade.' },
  fleetfoot: { slot: 'perk1', name: 'Fleetfoot', desc: 'Move 8% faster. Tactical sprint lasts twice as long.' },
  scavenger: { slot: 'perk1', name: 'Scavenger', desc: 'Walk over any dropped gun to take its ammo for the gun in your hands, as if it were the same gun. The gun stays there to swap for. A lethal and a tactical you have used come back every 30 seconds, up to what you spawned with.' },
  padding: { slot: 'perk1', name: 'Blast Padding', desc: 'Take half damage from explosives, your own included.' },
  quickload: { slot: 'perk2', name: 'Quick Loader', desc: 'Reload about 35% faster, magazines and shells alike.' },
  readyup: { slot: 'perk2', name: 'Ready Up', desc: 'Aim down sights 35% faster, and fire 40% sooner after sprinting.' },
  hipdrill: { slot: 'perk2', name: 'Hipfire Drill', desc: 'Hip-fire spread 40% tighter. (Shotgun pellet spread stays the same.)' },
  packhorse: { slot: 'perk2', name: 'Packhorse', classOnly: true, desc: 'Carry two primaries: the secondary slot takes any primary weapon too (rifle, SMG, shotgun, sniper...), with its own attachments. Take the perk off and a primary in that slot goes back to the default pistol.' },
  secondwind: { slot: 'perk3', name: 'Second Wind', desc: 'Health starts coming back after 2 s instead of 4, and 50% faster.' },
  lowprofile: { slot: 'perk3', name: 'Low Profile', desc: 'Your gunfire doesn’t show you on the enemy minimap. Bots still hear it.' },
  nvg: { slot: 'perk3', name: 'Night Vision', desc: 'Press N to switch night-vision goggles on or off: the world goes bright and green, great on dark maps. Flashbangs hit harder while they’re on.' },
  optics: { slot: 'perk3', name: 'Shaded Optics', desc: 'Flashbangs and stun grenades wear off 60% sooner.' },
};

export const DEFAULT_PERKS = { perk1: 'bandolier', perk2: 'quickload', perk3: 'secondwind' };

// A loadout's perks as a Set, ignoring anything that isn't a real perk in the right slot.
export function perksOf(lo) {
  const out = new Set();
  for (const s of PERK_SLOTS) if (PERKS[lo?.[s.key]]?.slot === s.key) out.add(lo[s.key]);
  return out;
}

// Specialist: picked on the Killstreaks tab instead of killstreaks. Three bonus perks (any slot), earned at SPEC_KILLS
// kills in one life, and every perk at SPEC_ALL; all lost on death. Shared by every class like the killstreaks, and
// stored as loadout.sp = {on, perks}. Earning: killstreaks.js onKill -> game.js specialistKill / grantPerks; the
// server accepts the bigger perk set when the player's streak allows it ('perks' message with sp: 1).
export const SPEC_KILLS = [2, 4, 6];
export const SPEC_ALL = 8;
// perks Specialist can hand out mid-life (class-only ones, like Packhorse, only do anything at spawn)
export const SPEC_PERKS = Object.keys(PERKS).filter((id) => !PERKS[id].classOnly);
export const DEFAULT_SPEC = { on: false, perks: ['fleetfoot', 'readyup', 'lowprofile'] };
export function fixSpec(sp) {
  const out = [];
  for (const id of Array.isArray(sp?.perks) ? sp.perks : []) if (PERKS[id] && !PERKS[id].classOnly && !out.includes(id) && out.length < 3) out.push(id);
  for (const id of [...DEFAULT_SPEC.perks, ...SPEC_PERKS]) if (out.length < 3 && !out.includes(id)) out.push(id);
  return { on: !!sp?.on, perks: out };
}

// Fill in missing or invalid perk picks with the defaults.
export function fixPerks(lo) {
  for (const s of PERK_SLOTS) if (PERKS[lo[s.key]]?.slot !== s.key) lo[s.key] = DEFAULT_PERKS[s.key];
  return lo;
}
