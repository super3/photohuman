// How strong people are at each joint, and which muscle does what share of it. Tables only, for src/motion/effort.js, the panel (src/ui/effort.js) and the muscle view.
// Behind every number stands where it was read, or "assumed" where nobody was found who measured it. The full list of sources is in docs/CREDITS.md, "Muscle effort".

/** The 50 muscle groups in the order of the panel: key, name. The number of a group is its place here; effort is stored as 2 x group + side (0 left, 1 right). */
export const GROUPS = [['neck_back', 'Back of neck'], ['neck_front', 'Front of neck'], ['neck_side', 'Side of neck'],
  ['trapezius_upper', 'Upper trapezius'], ['supraspinatus', 'Supraspinatus'], ['deltoid_front', 'Front deltoid'], ['deltoid_side', 'Side deltoid'], ['deltoid_back', 'Back deltoid'], ['infraspinatus', 'Infraspinatus'], ['teres_minor', 'Teres minor'], ['subscapularis', 'Subscapularis'], ['teres_major', 'Teres major'], ['coracobrachialis', 'Coracobrachialis'],
  ['biceps', 'Biceps'], ['brachialis', 'Brachialis'], ['triceps', 'Triceps'], ['brachioradialis', 'Brachioradialis'], ['forearm_twist', 'Forearm twist'], ['forearm_inner', 'Inner forearm'], ['forearm_outer', 'Outer forearm'],
  ['chest_upper', 'Upper chest'], ['chest_middle', 'Middle chest'], ['chest_lower', 'Lower chest'], ['serratus', 'Serratus'], ['rhomboids', 'Rhomboids'], ['trapezius_lower', 'Lower trapezius'], ['latissimus', 'Latissimus dorsi'], ['erector', 'Erector spinae'],
  ['rectus_abdominis', 'Rectus abdominis'], ['oblique_outer', 'Outer oblique'], ['oblique_inner', 'Inner oblique'], ['quadratus_lumborum', 'Quadratus lumb.'], ['iliopsoas', 'Iliopsoas'], ['gluteus_maximus', 'Gluteus maximus'], ['gluteus_medius', 'Gluteus medius'], ['gluteus_minimus', 'Gluteus minimus'], ['deep_rotators', 'Deep rotators'],
  ['rectus_femoris', 'Rectus femoris'], ['vastus', 'Vastus'], ['sartorius', 'Sartorius'], ['adductor_longus', 'Adductor longus'], ['adductor_magnus', 'Adductor magnus'], ['hamstrings', 'Hamstrings'], ['biceps_femoris_short', 'Short biceps fem.'],
  ['gastrocnemius', 'Gastrocnemius'], ['soleus', 'Soleus'], ['peroneus', 'Peroneus'], ['tibialis_posterior', 'Tibialis posterior'], ['tibialis_anterior', 'Tibialis anterior'], ['toe_lifters', 'Toe lifters']];
export const INDEX = Object.fromEntries(GROUPS.map(([k], i) => [k, i]));
/** How many groups stand together in the panel: neck, shoulder, arm, chest, back, belly, hip, thigh, lower leg. */
export const BLOCKS = [3, 10, 7, 4, 4, 4, 5, 7, 6];

/** Largest torque that is held still, Nm per kg of body mass: [woman, man]. */
export const TORQUE = {
  knee_extension: [2.2, 2.74],      // read: Barrue-Belou 2024, 80 degrees, trained people, 143.5 +- 34.4 Nm at 66.0 kg and 199.8 +- 47.3 at 73.1 kg
  knee_flexion: [1.04, 1.24],       // read: the same
  hip_extension: [2.2, 2.6],        // women from Alvarenga 2019: 27.0 +- 6.5 % of body weight 5 cm above the ankle, times .79 m; men assumed
  hip_flexion: [1.36, 1.7],         // women from Alvarenga 2019: 38.5 +- 7.6 % of body weight 5 cm above the kneecap, sitting, times .36 m (lever assumed); men assumed. More force than the extensors, but at less than half the lever. This is the value at 90 degrees, see ANGLE
  hip_abduction: [1.35, 1.7],       // women read: 1.28 to 1.39 (PMC6405087, 19 to 29 years); men assumed from 140 against 86 Nm
  hip_adduction: [1.15, 1.5],       // women read: the same source, 1.11 to 1.18; men assumed
  hip_turn_in: [.6, .75],           // assumed
  hip_turn_out: [.6, .75],          // assumed
  plantarflexion: [2.7, 3.2],       // assumed: what the calf must give while running (2.2 to 2.9 measured); a strength machine shows less, about 1.8 to 2.2
  dorsiflexion: [.5, .6],           // read: Avin 2010, women 30.1 +- 1.0, men 45.0 +- 1.7 Nm
  sole_in: [.35, .42],              // assumed
  sole_out: [.3, .36],              // assumed
  trunk_extension: [2.7, 3.2],      // read: Anders 2026, standing, women 162, men 241 Nm, divided by 60 and 75 kg. Lecoq 2021 has 2.72 for women of 30 to 39 on a machine, Moreno Catala 2018 3.9 +- 1.1 sitting (5 women, 9 men)
  trunk_flexion: [1.4, 2.0],        // women read from the bars of Lecoq 2021 (23 women, 30 to 39 years, +- .02); men from Moreno Catala 2018 (CC BY 4.0): 2.06 +- .37 for 5 women and 9 men. Deering 2017 found only .85 in women (another test)
  trunk_side: [1.97, 2.35],         // women read: Lecoq 2021, 1.95 and 2.00; men assumed (as extension: 1.19 times)
  trunk_turn: [1.3, 1.55],          // women read: Lecoq 2021, 1.32 and 1.28; men assumed (1.19 times)
  neck_extension: [.35, .69],       // read: Vasavada 2001, women 21 +- 12, men 52 +- 11 Nm about the base of the neck
  neck_flexion: [.25, .4],          // read: the same, 15 +- 4 and 30 +- 5 Nm
  neck_side: [.27, .48],            // read: the same, 16 +- 8 and 36 +- 8 Nm
  neck_turn: [.1, .2],              // read: the same, 6 +- 3 and 15 +- 4 Nm
  shoulder_raise: [.7, 1.03],       // men read: Aronis 2026 (CC BY 4.0), 77.2 +- 13.8 Nm with the arm level in front; women 55 % per person, 69 % per kg of it (Kritzer 2024: 40 to 70 %)
  shoulder_lower: [.8, 1.15],       // read: Holzbaur 2007, adduction 67.9 +- 28.4 Nm, mean of ten women and men
  shoulder_side: [.65, 1.],         // abduction of a hanging arm: assumed, close to the raise
  shoulder_push: [.85, 1.4],        // arm forwards across the chest: assumed
  shoulder_open: [.55, .85],        // the other way: assumed
  shoulder_turn: [.35, .5],         // about its own length: assumed
  elbow_flexion: [.59, .97],        // read twice: women 35.4 and 34.4, men 69.5 and 75.7 Nm (untrained adults, McMaster; Avin 2010)
  elbow_extension: [.42, .64],      // men 41 to 52 Nm (Donkers 1993: 23.1 Nm is 56 %; Holzbaur 2005: 52); women 60 % per person assumed
  forearm_turn: [.07, .12],         // men from Donkers 1993: 3.15 Nm is 35 % of what turns the palm up; women assumed
  wrist: [.1, .16],                 // read: Holzbaur 2007, bending back 10.2 +- 4.6 Nm; bending in about 11 in men
};
/** What the shoulder blade carries and pushes, and what a hand holds, newton per kg: assumed. */
export const FORCE = { shoulder_up: [7.5, 9.5], shoulder_forward: [8.5, 11], grip: [5, 6.5] };
/** How strength changes with the angle of the joint: degrees, factor. Assumed, apart from the raised arm (in a bent hip the two smaller glutei turn the leg inwards, see the levers in LEG; read: Aronis 2026, 77.2 Nm at 90 degrees down to 43.2 at 160 in 14 men). */
export const ANGLE = {
  knee_extension: [20, .7, 60, 1, 80, 1, 110, .75, 130, .65], hip_extension: [0, 1, 45, 1.25, 90, 1.5], hip_flexion: [0, 1.3, 90, 1, 120, .8], hip_turn_in: [0, .9, 90, 1.5], plantarflexion: [-20, .55, 0, .85, 15, 1],
  elbow_flexion: [20, .75, 90, 1, 130, .7], shoulder_raise: [0, 1.3, 90, 1, 120, .84, 160, .56],
};
/** And with its speed: a muscle that shortens at `fast` rad/s has lost `loss` of its strength, one that is drawn out gains `gain` (all of it from `slow` rad/s on). Assumed, the usual shape; in the lunge with a load the way down needs .52 to .79 of the way up (PMC7112217, CC BY 4.0). */
export const SPEED = { fast: 5, loss: .35, slow: 1.5, gain: .3 };

/** Mass (share of the body) and centre (share of the length from the upper end) of body parts, [woman, man]: de Leva 1996. Only for a body of which nothing but the mass is known; people of the app are weighed by src/motion/weigh.js. */
export const PARTS = { head: [[.0668, .59], [.0694, .60]], chest: [[.1545, .5], [.1596, .5]], middle: [[.1465, .5], [.1633, .5]], pelvis: [[.1247, .5], [.1117, .5]], upperarm: [[.0255, .5754], [.0271, .5772]], forearm: [[.0138, .4559], [.0162, .4574]], hand: [[.0056, .7474], [.0061, .79]], thigh: [[.1478, .3612], [.1416, .4095]], shank: [[.0481, .4352], [.0433, .4395]], foot: [[.0129, .4014], [.0137, .4415]] };

/** Legs: greatest pull (N) and levers (mm) of each group. hip: [bends, draws in, turns in] at -20, 0, 30, 60, 90 and 110 degrees of bend; knee (+ closes) at 0, 20, 40, 60, 90, 120; ankle: [toes up, sole in] at -20, 0, 20, 35.
 *  Worked out from the leg muscles of the Rajagopal model as they stand in OpenSim (MIT, Copyright (c) Stanford University, see docs/CREDITS.md), groups added up by their pull. They only decide who does which share; how much a joint can do is in TORQUE. */
export const LEG = {
  iliopsoas: { pull: 2218, hip: [28, -4, 5, 28, 1, 4, 31, 6, 4, 36, 13, 4, 35, 25, 1, 21, 37, -3] },
  gluteus_maximus: { pull: 3024, hip: [-57, 17, -28, -60, 6, -20, -55, -6, -10, -45, -14, 0, -34, -18, 8, -26, -21, 14] },
  gluteus_medius: { pull: 2846, hip: [-14, -49, -21, -12, -52, -5, -5, -47, 18, 5, -32, 36, 14, -11, 45, 19, 4, 46] },
  gluteus_minimus: { pull: 1102, hip: [1, -44, -18, 2, -47, -2, 4, -43, 21, 4, -27, 39, 4, -2, 48, 3, 15, 45] },
  deep_rotators: { pull: 933, hip: [-6, -16, -35, -9, -25, -26, -11, -32, -10, -10, -30, 7, -7, -20, 19, -3, -12, 24] },
  rectus_femoris: { pull: 1986, hip: [21, -18, -2, 34, -18, -2, 48, -17, -2, 50, -17, -2, 40, -16, -1, 26, -15, -1], knee: [-44, -46, -46, -40, -26, -21] },
  vastus: { pull: 8694, knee: [-38, -43, -40, -34, -20, -22] },
  sartorius: { pull: 226, hip: [10, -22, -1, 31, -23, -3, 56, -25, -6, 71, -29, -8, 68, -34, -8, 55, -38, -6], knee: [13, 21, 26, 30, 35, 34] },
  adductor_longus: { pull: 1653, hip: [38, 54, 3, 36, 59, 3, 24, 67, 3, 3, 72, 2, -20, 71, 0, -31, 67, -2], knee: [4, 4, 5, 6, 6, 4] },
  adductor_magnus: { pull: 2165, hip: [6, 52, 0, -9, 53, 0, -28, 52, -2, -37, 48, -4, -35, 41, -5, -30, 37, -5] },
  hamstrings: { pull: 3720, hip: [-28, 26, -2, -45, 24, -2, -58, 20, -2, -55, 17, -2, -38, 14, -1, -22, 14, -1], knee: [32, 32, 35, 36, 32, 21] },
  biceps_femoris_short: { pull: 505, knee: [22, 19, 21, 24, 26, 15] },
  gastrocnemius: { pull: 4250, knee: [24, 21, 23, 25, 28, 24], ankle: [-43, 2, -43, 3, -38, 4, -32, 4] },
  soleus: { pull: 5614, ankle: [-44, 3, -41, 4, -34, 4, -27, 4] },
  peroneus: { pull: 1483, ankle: [-9, -22, -8, -25, -6, -26, -5, -26] },
  tibialis_posterior: { pull: 2774, ankle: [-13, 19, -10, 16, -7, 13, -4, 10] },
  tibialis_anterior: { pull: 1112, ankle: [37, 11, 42, 9, 43, 8, 40, 8] },
  toe_lifters: { pull: 806, ankle: [33, -8, 36, -9, 37, -10, 32, -10] },
};
/** The left shoulder: greatest pull (N, read: Holzbaur 2005), and where the muscle leaves the shoulder blade (`blade`) or the chest and where it reaches the upper arm, metres from the middle of the ball (x to the side, y up, z forwards, arm hanging, a body of 1.71 m), `round`: it cannot come nearer to the middle than this, it lies on the ball. The places are ours, set by hand after the usual anatomy: assumed. elbow: lever in mm, read there. */
export const ARM = {
  supraspinatus: { pull: 488, blade: 1, from: [-.07, .030, -.030], to: [.022, .018, .004], round: .022 },
  deltoid_front: { pull: 1143, blade: 1, from: [-.022, .034, .034], to: [.034, -.115, .008], round: .026 },
  deltoid_side: { pull: 1143, blade: 1, from: [.010, .034, .000], to: [.036, -.115, .004], round: .028 },
  deltoid_back: { pull: 260, blade: 1, from: [-.055, .020, -.050], to: [.034, -.115, .002], round: .022 },
  infraspinatus: { pull: 1211, blade: 1, from: [-.070, -.030, -.055], to: [.026, .008, -.010], round: .020 },
  teres_minor: { pull: 354, blade: 1, from: [-.045, -.050, -.045], to: [.026, -.006, -.014], round: .020 },
  subscapularis: { pull: 1378, blade: 1, from: [-.045, -.015, .008], to: [.006, .000, .024], round: .020 },
  teres_major: { pull: 425, blade: 1, from: [-.060, -.110, -.050], to: [.010, -.055, .010], round: .016 },
  coracobrachialis: { pull: 243, blade: 1, from: [-.025, .008, .035], to: [.014, -.130, .002], round: .018 },
  biceps: { pull: 1060, blade: 1, from: [-.015, .012, .030], to: [.030, -.240, .012], round: .016, share: .3, elbow: 36 },   // its long head runs over the ball: share of its pull that counts at the shoulder, assumed
  triceps: { pull: 2047, blade: 1, from: [-.020, -.030, -.010], to: [.035, -.240, -.020], round: .016, share: .3, elbow: -21 },  // only its long head
  brachialis: { pull: 987, elbow: 18 }, brachioradialis: { pull: 261, elbow: 57 },
  chest_upper: { pull: 364, from: [-.110, .025, .045], to: [.020, -.085, .016], round: .018 },
  chest_middle: { pull: 515, from: [-.150, -.060, .080], to: [.020, -.078, .016], round: .018 },
  chest_lower: { pull: 391, from: [-.140, -.140, .085], to: [.020, -.068, .016], round: .018 },
  latissimus: { pull: 1060, from: [-.070, -.150, -.055], to: [.012, -.050, .014], round: .018 },
};
/** Trunk: pull (N) and levers (mm) of the muscles of the LEFT side about the lowest joint of the spine: [bends forwards, to their left, turns to their left]. Straight lines between points on our own body, pulls assumed (our own estimate, the same as in the solver). */
export const TRUNK = { erector: [2600, -60, 35, 1], rectus_abdominis: [850, 105, 44, -7], oblique_outer: [1300, 52, 117, -28], oblique_inner: [1100, 36, 53, 62], quadratus_lumborum: [450, -39, 51, -2] };
/** Neck, the same about its base: assumed. */
export const NECK = { neck_back: [420, -35, 22, 14], neck_front: [260, 30, 34, -26], neck_side: [240, 6, 36, 4] };
/** Shoulder blade: what full effort of a muscle does of [carry it up, push it forwards, turn it upwards], as shares of what the whole shoulder can do: assumed. */
export const BLADE = { trapezius_upper: [1, 0, .5], serratus: [0, 1, .55], trapezius_lower: [-.25, -.45, .5], rhomboids: [.25, -.6, -.45] };

/** Tension on the other side of the joint: the first muscle takes this share of what the second one does (people stiffen their joints; the smallest sum of squares would never do it). 10 to 20 %, assumed; so do the small muscles that keep the ball of hip and shoulder in its place; .22 for the front of the thigh against the big gluteus is what a squat measures (Khaiyat 2018). */
export const AGAINST = [['triceps', 'biceps', .12], ['biceps', 'triceps', .12], ['brachialis', 'triceps', .1], ['forearm_outer', 'forearm_inner', .15], ['forearm_inner', 'forearm_outer', .15], ['deltoid_back', 'deltoid_front', .1], ['supraspinatus', 'deltoid_front', .25], ['infraspinatus', 'deltoid_front', .2], ['subscapularis', 'deltoid_side', .15], ['teres_minor', 'infraspinatus', .3], ['latissimus', 'chest_middle', .12],
  ['rectus_abdominis', 'erector', .08], ['oblique_outer', 'erector', .12], ['oblique_inner', 'erector', .12], ['erector', 'rectus_abdominis', .1], ['neck_front', 'neck_back', .1], ['neck_side', 'neck_back', .15], ['neck_back', 'neck_front', .15],
  ['adductor_magnus', 'gluteus_maximus', .2], ['gluteus_medius', 'gluteus_maximus', .2], ['deep_rotators', 'gluteus_maximus', .2], ['adductor_longus', 'gluteus_medius', .1],
  ['rectus_femoris', 'gluteus_maximus', .22], ['hamstrings', 'vastus', .12], ['biceps_femoris_short', 'vastus', .1], ['vastus', 'hamstrings', .1], ['gastrocnemius', 'vastus', .08], ['tibialis_anterior', 'soleus', .15], ['toe_lifters', 'soleus', .12], ['peroneus', 'gastrocnemius', .15], ['tibialis_posterior', 'soleus', .15], ['soleus', 'tibialis_anterior', .1]];
/** What a muscle keeps up while somebody stands or moves at ease: .02, these a little more. Assumed. */
export const TONE = { rest: .02, neck_back: .04, trapezius_upper: .03, serratus: .03, forearm_twist: .03, forearm_outer: .03, erector: .03, gluteus_medius: .03, soleus: .04, tibialis_posterior: .03 };

/** Colours of effort, for the bars and the muscles alike: [place on the bar, colour]. Our own: dark red-brown, red, orange, yellow, lighter all the way, so it also works without seeing colours. */
export const SCALE = [[0, '#3a1f1d'], [.05, '#4a2320'], [.15, '#6d2a1c'], [.25, '#9a3416'], [.35, '#c84412'], [.45, '#e65f10'], [.55, '#f77f12'], [.7, '#fda31c'], [.85, '#fdc53a'], [1, '#f9e27a']];
/** Place on the bar for an effort of 0 to 1: its square root, for every muscle and every movement the same. */
export const shown = e => e > 0 ? e < 1 ? Math.sqrt(e) : 1 : 0;
