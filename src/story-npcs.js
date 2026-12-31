'use strict';

// people_archive also holds the heroes, Pokémon, stage props, close-ups and
// stunt doubles. Limit substitutions to ordinary walking characters. Keep
// the file number and animation count so a script can still call every slot.
const { entries } = require('./fsys');
const { fieldMotions } = require('./hsd-model');

const roles = {
  agent_m: 'Cipher Peon ♂', agent_f: 'Cipher Peon ♀', agent1_m: 'Cipher Peon ♂', agent1_f: 'Cipher Peon ♀',
  agent2_m: 'Cipher agent', agent3_m: 'Cipher guard', thief_m: 'Bandana Guy', thief_f: 'Bandana Girl',
  snach_zako: 'Team Snagem', snatchdan: 'Team Snagem', hunter_m: 'Hunter ♂', hunter_f: 'Hunter ♀',
  rider_m: 'Rider ♂', rider_f: 'Rider ♀', niku_m: 'Bodybuilder ♂', niku_f: 'Bodybuilder ♀',
  warugaki: 'Street Kid', hexa: 'Hexagon Brother', trainer_m: 'Trainer ♂', trainer_f: 'Trainer ♀',
  traner_m: 'Trainer ♂', traner_f: 'Trainer ♀', worker_m: 'Worker', worker: 'Worker',
  sport_m: 'Athlete ♂', sport_f: 'Athlete ♀', juggler: 'Juggler', mania: 'Maniac', battleyama: 'Mt. Battle',
  gym_a: 'Gym trainer A', gym_b: 'Gym trainer B', gym_c: 'Gym trainer C', gyma_m: 'Gym trainer ♂', gym_f: 'Gym trainer ♀',
  research1_m: 'Researcher', research2_m: 'Lab assistant', research_f: 'Scientist', kenkyuin: 'Scientist',
  sailor1: 'Sailor A', sailor2: 'Sailor B', sailor3: 'Sailor C', sheriff: 'Officer', sheriff_as: 'Deputy',
  barten: 'Bartender', caster_a: 'Reporter', tv_crew: 'TV crew', shop_m: 'Shop clerk', shopboy: 'Shop clerk',
  info: 'Receptionist', pc: 'Pokémon Center', pc_f: 'Pokémon Center', cook: 'Cook', sensei: 'Teacher',
  ippan_m: 'Citizen ♂', ippan_f: 'Citizen ♀', geinin: 'Entertainer', uranai: 'Fortune teller',
  obo: 'Youngster', ojo: 'Lass', boy: 'Boy', girl: 'Girl', heboy: 'Young boy',
  jiji1: 'Old man A', jiji2: 'Old man B', jiji_a: 'Old man A', jiji_b: 'Old man B', grandma: 'Grandmother',
  grandpa: 'Grandfather', baba_a: 'Old woman A', baba_b: 'Old woman B', baba1: 'Old woman',
  ojisan: 'Man', ojisan_b: 'Gentleman', ojisan1: 'Man', ojisan2: 'Gentleman', obasan: 'Woman'
};

// Only the walking variant of each story trainer. Scene doubles such as
// boss_s_c1 and bigboss_1000 have their own motions for scripted events.
const named = {
  boss_s_b1: 'Gonzap', boss555_b1: 'Miror B.', boss777_b1: 'Venus', boss999_b1: 'Nascour',
  syotyou_b1: 'Ein', sityo_b1: 'Mayor Es Cade',
  gonza_0000: 'Gonzap', mirrabo_0000: 'Miror B.', ardos_0000: 'Ardos', bigboss_0000: 'Greevil',
  eldes_0000: 'Eldes', gaderi_0000: 'Gorigan', logan_0000: 'Eagun', mage_0000: 'Lovrina',
  seigi_0000: 'Justy', tessla_0000: 'Chobin', wazzle_0000: 'Snattle', willy_0000: 'Willie'
};

function people(disc, game) {
  const result = [];
  if (!disc.files.has('people_archive.fsys')) return result;
  const xd = game === 'xd';
  for (const entry of entries(disc.file('people_archive.fsys'))) {
    const parts = (xd ? /^(.+)_(\d)000$/ : /^(.+)_b(\d)$/).exec(entry.name);
    if (!parts || (entry.id & 0xffff) !== 0x400) continue;
    const name = Object.hasOwn(named, entry.name) ? named[entry.name] : Object.hasOwn(roles, parts[1]) && roles[parts[1]];
    if (!name) continue;
    const id = entry.id >>> 16;
    let lengths;
    try { lengths = fieldMotions(entry.data()); } catch { continue; }
    const motions = lengths.length;
    const slots = lengths.flatMap((duration, index) => duration > 0 ? [index] : []);
    if (!slots.length) continue;
    if (!id || motions < 3 || motions > 255 || result.some(row => row.id === id)) continue;
    result.push({ id, motions, slots, name, variant: Number(parts[2]) + Number(xd) });
  }
  for (const row of result) {
    if (result.some(other => other !== row && other.name === row.name)) row.label = row.name + ' ' + row.variant;
    else row.label = row.name;
  }
  return result.sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }));
}

function normalize(input, data) {
  const byId = data && new Map((data.npcs || []).map(row => [row.id, row]));
  const changes = {};
  for (const [key, target] of Object.entries(input || {})) {
    if (!/^[1-9]\d{0,4}$/.test(key) || +key > 65535 || !Number.isInteger(target) || target <= 0 || target > 65535 || target === +key) continue;
    if (byId) {
      const from = byId.get(+key), to = byId.get(target);
      if (!from || from.motions !== to?.motions || String(from.slots) !== String(to.slots)) continue;
    }
    changes[key] = target;
    if (Object.keys(changes).length >= 128) break;
  }
  return Object.keys(changes).length ? changes : undefined;
}

module.exports = { people, normalize };
