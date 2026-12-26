// Balance v1. Keyed by stable shop IDs. Each row lists roles and roles countered.
const traits={
  upgrade_close_range: [["Ближний бой"], []],
  upgrade_clip_size: [["Магазин"], []],
  upgrade_headshot_booster: [["Точность"], []],
  upgrade_high_velocity_mag: [["Точность"], []],
  upgrade_non_player_bonus: [["Накопление"], []],
  upgrade_rapid_rounds: [["Темп"], []],
  upgrade_medic_bullets: [["Лечение"], []],
  upgrade_active_reload: [["Темп","Лечение"], []],
  upgrade_fleetfoot_boots: [["Рывок"], []],
  upgrade_intensifying_clip: [["Темп","Магазин"], []],
  upgrade_kinetic_sash: [["Рывок"], []],
  upgrade_long_range: [["Точность"], []],
  upgrade_melee_charge: [["Ближний бой"], []],
  upgrade_crackshot: [["Дух"], []],
  upgrade_pristine_emblem: [["Точность"], []],
  upgrade_rechargingbullets: [["Магазин"], []],
  upgrade_slowing_bullets: [["Серия попаданий","Контроль"], []],
  upgrade_tech_defense_shredders: [["Серия попаданий","Дух"], []],
  upgrade_split_shot: [["Серия попаданий"], []],
  upgrade_weapon_backstabber: [["Рывок"], []],
  upgrade_blitz_bullets: [["Темп"], []],
  upgrade_titan_round: [["Магазин"], []],
  upgrade_headshot_booster2: [["Точность","Пробитие"], []],
  upgrade_thermal_detonator: [["Пробитие","Зона"], []],
  upgrade_bulletshredimbue: [["Серия попаданий"], []],
  upgrade_berserker: [["Здоровье"], []],
  upgrade_blood_tribute: [["Темп"], []],
  upgrade_burst_fire: [["Темп"], []],
  upgrade_non_player_bonus_sacrifice: [["Накопление"], []],
  upgrade_reinforcing_casings: [["Серия попаданий","Броня"], []],
  upgrade_express_shot: [["Магазин"], []],
  upgrade_headhunter: [["Точность","Лечение"], []],
  upgrade_dps_aura: [["Зона"], []],
  upgrade_hollow_point_rounds: [["Точность"], []],
  upgrade_bullet_armor_reduction_aura: [["Пробитие"], []],
  upgrade_close_quarter_combat: [["Ближний бой"], []],
  upgrade_cloaking_device_active: [["Рывок"], []],
  upgrade_sharpshooter: [["Точность"], []],
  upgrade_spellslinger_headshots: [["Серия попаданий","Дух"], []],
  upgrade_chain_lightning: [["Серия попаданий","Зона"], []],
  upgrade_toxic_bullets: [["Серия попаданий","Истощение"], ["Вампиризм","Лечение"]],
  upgrade_weighted_shots: [["Точность"], []],
  upgrade_aprounds: [["Пробитие"], ["Броня"]],
  upgrade_capacitor: [["Серия попаданий","Контроль"], []],
  upgrade_banshee_slugs: [["Точность","Пробитие"], []],
  upgrade_crushing_fists: [["Ближний бой","Контроль"], []],
  upgrade_fervor: [["Темп"], []],
  upgrade_glass_cannon: [["Пробитие"], []],
  upgrade_critshot: [["Точность","Серия попаданий"], []],
  upgrade_ricochet: [["Серия попаданий"], []],
  upgrade_proc_silence: [["Серия попаданий","Контроль"], ["Частота умений"]],
  upgrade_enchanted_holsters: [["Дух"], []],
  upgrade_tech_overflow: [["Серия попаданий","Дух"], []],
  upgrade_health: [["Здоровье"], []],
  upgrade_endurance: [["Лечение"], []],
  upgrade_improved_stamina: [["Рывок"], []],
  upgrade_grit: [["Здоровье"], []],
  upgrade_health_stimpak: [["Лечение"], []],
  upgrade_lifestrike_gauntlets: [["Ближний бой","Вампиризм"], []],
  upgrade_melee_rebuttal: [["Ближний бой","Броня"], []],
  upgrade_sprint_booster: [["Рывок"], []],
  upgrade_regenerating_bullet_shield: [["Здоровье","Броня"], []],
  upgrade_vampire: [["Вампиризм"], []],
  upgrade_debuff_reducer: [["Очищение"], ["Контроль"]],
  upgrade_magic_shield: [["Здоровье","Дух"], []],
  upgrade_cardio_calibrator: [["Рывок"], []],
  upgrade_guardian_ward: [["Барьер"], []],
  upgrade_healbane: [["Истощение"], ["Вампиризм","Лечение"]],
  upgrade_healing_booster: [["Лечение"], []],
  upgrade_vex_barrier: [["Барьер"], []],
  upgrade_restorative_locket: [["Лечение"], []],
  upgrade_return_fire: [["Броня"], []],
  upgrade_health_stealing_magic: [["Вампиризм"], []],
  upgrade_spirit_bubble: [["Барьер"], []],
  upgrade_trophy_collector: [["Здоровье","Дух","Накопление"], []],
  upgrade_weapon_shielding: [["Барьер"], []],
  upgrade_improved_bullet_armor: [["Броня"], ["Темп","Точность","Серия попаданий"]],
  upgrade_counterspell: [["Очищение"], []],
  upgrade_reduce_debuff_duration: [["Очищение"], ["Контроль"]],
  upgrade_chonky: [["Лечение","Здоровье"], []],
  upgrade_fury_trance: [["Темп"], []],
  upgrade_health_nova: [["Лечение","Зона"], []],
  upgrade_boxing_glove: [["Ближний бой"], []],
  upgrade_rocket_booster: [["Рывок"], []],
  upgrade_metal_skin: [["Броня"], ["Темп","Точность","Серия попаданий"]],
  upgrade_rescue_beam: [["Барьер"], []],
  upgrade_tech_purge: [["Броня"], ["Дух","Истощение"]],
  upgrade_superior_stamina: [["Рывок"], []],
  upgrade_static_sweater: [["Зона","Истощение"], []],
  upgrade_veil_walker: [["Рывок","Барьер"], []],
  upgrade_warp_stone: [["Рывок"], []],
  upgrade_cheat_death: [["Здоровье"], []],
  upgrade_colossus: [["Здоровье"], []],
  upgrade_divine_barrier: [["Барьер"], []],
  upgrade_diviners_kevlar: [["Барьер","Дух"], []],
  upgrade_healbuff: [["Темп","Лечение"], []],
  upgrade_auto_cleanse: [["Здоровье","Очищение"], []],
  upgrade_infuser: [["Вампиризм","Дух"], []],
  upgrade_inhibitor: [["Серия попаданий","Контроль"], []],
  upgrade_juggernaut: [["Здоровье"], []],
  upgrade_damage_recycler: [["Вампиризм"], []],
  upgrade_phantom_strike: [["Рывок","Контроль"], []],
  upgrade_deflecting_armor: [["Броня"], ["Темп","Точность","Серия попаданий"]],
  upgrade_siphon_bullets: [["Серия попаданий","Здоровье"], []],
  upgrade_spellbreaker: [["Броня"], ["Дух","Истощение"]],
  upgrade_unstoppable: [["Очищение"], ["Контроль"]],
  upgrade_surging_power: [["Темп","Вампиризм"], []],
  upgrade_absorbing_armor: [["Броня"], []],
  upgrade_extra_charge: [["Частота умений"], []],
  upgrade_improved_spirit: [["Дух"], []],
  upgrade_goose_egg: [["Накопление"], []],
  upgrade_magic_burst: [["Дух"], []],
  upgrade_magic_reach: [["Зона"], []],
  upgrade_mystic_regeneration: [["Лечение"], []],
  upgrade_withering_whip: [["Контроль"], []],
  upgrade_acolytes_glove: [["Ближний бой","Дух"], []],
  upgrade_arcane_surge: [["Рывок","Дух"], []],
  upgrade_bullet_resist_shredder: [["Пробитие"], []],
  upgrade_cold_front: [["Контроль","Зона"], []],
  upgrade_magic_tempo: [["Частота умений"], []],
  upgrade_arcane_extension: [["Длительность"], []],
  upgrade_soaring_spirit: [["Дух"], []],
  upgrade_magic_slow: [["Контроль"], []],
  upgrade_magic_vulnerability: [["Дух"], []],
  upgrade_quick_silver: [["Магазин","Частота умений"], []],
  upgrade_containment: [["Контроль"], ["Рывок"]],
  upgrade_spirit_sap: [["Дух"], []],
  upgrade_suppressor: [["Контроль"], ["Темп"]],
  upgrade_rupture: [["Истощение"], ["Вампиризм","Лечение"]],
  upgrade_greater_withering_whip: [["Контроль"], []],
  upgrade_tech_range: [["Зона"], []],
  upgrade_target_stun: [["Контроль"], []],
  upgrade_resonant_healing: [["Лечение"], []],
  upgrade_rapid_recharge: [["Частота умений"], []],
  upgrade_targeted_silence: [["Контроль","Зона"], ["Частота умений"]],
  upgrade_spirit_snatch: [["Ближний бой","Дух"], []],
  upgrade_cooldown_reduction: [["Частота умений"], []],
  upgrade_imbued_duration_extender: [["Длительность"], []],
  upgrade_magic_storm: [["Дух"], []],
  upgrade_magic_shock: [["Дух"], ["Здоровье"]],
  upgrade_tech_damage_pulse: [["Зона","Истощение"], []],
  upgrade_arctic_blast: [["Контроль","Зона"], []],
  upgrade_boundless_spirit: [["Дух"], []],
  upgrade_glitch: [["Контроль"], []],
  upgrade_ability_power_shard: [["Частота умений"], []],
  upgrade_escalating_exposure: [["Истощение"], []],
  upgrade_self_bubble: [["Очищение"], []],
  upgrade_focus_lens: [["Дух"], []],
  upgrade_ultimate_burst: [["Дух"], []],
  upgrade_magic_carpet: [["Рывок"], []],
  upgrade_ethereal_bullets: [["Дух"], []],
  upgrade_mystic_reverb: [["Длительность","Истощение"], []],
  upgrade_ability_refresher: [["Частота умений"], []],
  upgrade_discord: [["Зона","Истощение"], []],
  upgrade_spirit_burn: [["Истощение"], []],
  upgrade_transcendent_cooldown: [["Частота умений"], []],
  upgrade_aoe_root: [["Контроль","Зона"], []],
};
const pairs=[["Темп","Магазин"],["Темп","Серия попаданий"],["Точность","Пробитие"],["Ближний бой","Рывок"],["Серия попаданий","Вампиризм"],["Вампиризм","Лечение"],["Здоровье","Броня"],["Барьер","Очищение"],["Контроль","Длительность"],["Частота умений","Дух"],["Зона","Истощение"],["Накопление","Здоровье"],["Рывок","Барьер"],["Дух","Зона"],["Очищение","Броня"],["Накопление","Пробитие"],["Точность","Магазин"],["Лечение","Барьер"],["Ближний бой","Вампиризм"],["Длительность","Истощение"]];
export function describe(item){
  const [roles,counters]=traits[item.key];
  return {...item,roles,counters,power:[10,15,22,32][item.tier]};
}
export function strength(build,enemy=[]){
  let raw=50,bonus=0,penalty=0;
  const links=new Set(),details=new Map();
  for(const item of build){
    raw+=item.power;
    const partners=[];
    for(const other of build){
      if(other===item)continue;
      const link=pairs.find(([a,b])=>
        (item.roles.includes(a)&&other.roles.includes(b))||
        (item.roles.includes(b)&&other.roles.includes(a)));
      if(link){
        links.add(link.join(' + '));
        partners.push(other.name);
      }
    }
    const percent=9*Math.min(2,partners.length);
    details.set(item.key,{partners,percent});
    bonus+=item.power*percent/100;
    if(enemy.some(e=>e.counters.some(role=>item.roles.includes(role))))penalty+=item.power*.18;
  }
  // One cheap counter cannot suppress an entire build.
  penalty=Math.min(penalty,enemy.reduce((sum,e)=>sum+(e.counters.length?e.power*.5:0),0));
  return {total:raw+bonus-penalty,bonus,penalty,details,links:[...links]};
}
export function matchup(a,b){
  const left=strength(a,b),right=strength(b,a);
  // Gentle near equality, steeper at large disparities, symmetric on side swap.
  const x=Math.log(left.total/right.total);
  const percent=Math.max(1,Math.min(99,100/(1+Math.exp(-1.65*x-1.5*x**3))));
  return {left,right,percent};
}

// Rank is derived from lifetime copies. Partial progress never occupies another slot.
export function stack(item,copies=1){
  if(!Number.isSafeInteger(copies)||copies<1)copies=1;
  const level=Math.min(5,Math.floor(Math.log2(copies)));
  const basePower=item.basePower??item.power;
  return {...item,basePower,copies,rank:['I','II','III','IV','V','VI'][level],
    next:level===5?null:2**(level+1),power:basePower*(5+level)/5};
}
export function addCopy(build,item){
  const i=build.findIndex(it=>it.key===item.key);
  if(i<0){
    if(build.length<12)build.push(stack(item));
  }else build[i]=stack(build[i],(build[i].copies??1)+1);
}
