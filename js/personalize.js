/* ==========================================================================
   Acendmax — Personalized protocol engine
   Deterministic rules built from the shared profile, goals and latest scan.
   No randomness, no network, no state: callers pass the current data.
   ========================================================================== */
(function (global) {
  'use strict';

  var SHAPES = {
    Oval: {
      tagline: 'Balanced proportions',
      hallmark: 'Balanced length-to-width with a gently tapered jaw.',
      hairstyles: ['Textured crop with a soft fringe', 'Classic side part', 'Medium-length layers'],
      eyebrow: 'Keep a soft, natural arch and clear only the strays below the main line.',
      beard: 'Light stubble or a short, shaped beard; keep the neckline crisp.',
      glasses: 'Rectangular or wayfarer frames add structure without competing.',
      avoid: 'Heavy bowl fringes or a full fringe that hides the forehead.'
    },
    Round: {
      tagline: 'Soft, curved outline',
      hallmark: 'Similar face length and width with soft jaw corners.',
      hairstyles: ['High fade with a textured top', 'Angular fringe with length on top', 'Short pompadour'],
      eyebrow: 'Add a gentle angle to the arch; keep the inner edges tidy but not thin.',
      beard: 'A squared beard with short cheeks adds structure to the lower face.',
      glasses: 'Angular, rectangular or geometric frames sharpen a softer outline.',
      avoid: 'Bowl cuts, chin-length styles or volume at the sides.'
    },
    Square: {
      tagline: 'Strong, angular frame',
      hallmark: 'Strong jaw and forehead of similar width, with a shorter midface.',
      hairstyles: ['Textured fringe with movement', 'Soft side part', 'Layered crop'],
      eyebrow: 'Use a soft, rounded arch rather than a hard angle.',
      beard: 'Short stubble with rounded edges; avoid a hard chinstrap.',
      glasses: 'Round or oval thin frames soften a squared jaw.',
      avoid: 'Flat-top or blunt straight bangs that emphasise the boxiness.'
    },
    Rectangle: {
      tagline: 'Long, straight frame',
      hallmark: 'Long face with fairly straight sides and a strong jaw.',
      hairstyles: ['Side part with width at the temples', 'Medium-length waves', 'Curtain fringe'],
      eyebrow: 'Keep a flat, natural arch; avoid a high, sharp peak.',
      beard: 'Fuller cheek coverage and a short chin beard; avoid extending the chin line.',
      glasses: 'Oversized or round frames with depth break the vertical length.',
      avoid: 'Tall quiffs or tight fades that add height without width.'
    },
    Heart: {
      tagline: 'Wide top, tapered chin',
      hallmark: 'Wider forehead and cheekbones tapering to a narrow chin.',
      hairstyles: ['Curtain fringe', 'Side-swept layers', 'Medium-length textured cut'],
      eyebrow: 'A soft, low arch keeps the upper face from looking wider.',
      beard: 'Light jaw and chin beard adds width to the lower third.',
      glasses: 'Bottom-heavy or rimless frames draw the eye down.',
      avoid: 'Slicked-back high volume or very tight sides with a tall top.'
    },
    Diamond: {
      tagline: 'Cheekbone-dominant',
      hallmark: 'Cheekbones are the widest point; forehead and jaw are narrower.',
      hairstyles: ['Textured fringe', 'Side part with volume at the temples', 'Soft layered crop'],
      eyebrow: 'A rounded arch with natural thickness softens the cheekbone line.',
      beard: 'Short beard with squared jaw corners and a low cheek line.',
      glasses: 'Cat-eye, oval or browline frames widen the upper face.',
      avoid: 'Slick-backs and overly tight sides that expose the cheek width.'
    }
  };

  var GENERIC_HAIR = {
    tagline: 'Set your shape',
    hallmark: 'Run a face scan or choose a shape to make this advice specific.',
    hairstyles: ['Add volume where your face is narrowest', 'Keep the sides tidy', 'Choose texture over a heavy block'],
    eyebrow: 'Keep the natural line and remove only strays below the brow.',
    beard: 'Short, shaped stubble is the safest starting point.',
    glasses: 'Match the frame width to your cheekbones and keep the top bar light.',
    avoid: 'Guessing from a single photo; use a consistent front-facing shot.'
  };

  var SKIN_LABELS = {
    oily: 'Oily',
    dry: 'Dry',
    combination: 'Combination',
    acne: 'Acne-prone',
    sensitive: 'Sensitive'
  };

  var CONCERN_LABELS = {
    acne: 'Acne',
    blackheads: 'Blackheads',
    'dark-circles': 'Dark circles',
    'uneven-tone': 'Uneven tone',
    redness: 'Redness',
    'dry-patches': 'Dry patches',
    none: 'None'
  };

  var CONCERN_TIPS = {
    acne: {
      title: 'Treat breakouts gently',
      body: 'Use a salicylic cleanser two or three times a week, a non-comedogenic moisturizer and SPF. Introduce adapalene slowly if you tolerate it; do not scrub active spots.',
      why: 'You flagged acne, so the routine prioritises barrier-friendly actives over harsh scrubs.'
    },
    blackheads: {
      title: 'Keep pores clear without stripping',
      body: 'Use salicylic acid on the nose and chin two or three times a week. Skip pore strips and aggressive extraction; they irritate the barrier without emptying the pore.',
      why: 'You flagged blackheads, so the routine adds a gentle BHA instead of mechanical scrubbing.'
    },
    'dark-circles': {
      title: 'Protect the under-eye area',
      body: 'Keep sleep consistent, use a caffeine eye serum in the morning and SPF daily. If circles persist, ask a clinician about iron, allergies or genetics.',
      why: 'You flagged dark circles, so sleep consistency and sun protection matter more than another cream.'
    },
    'uneven-tone': {
      title: 'Even tone with daily protection',
      body: 'SPF every morning is the main lever. Add niacinamide or azelaic acid and exfoliate once or twice a week at most; avoid stacking brightening acids.',
      why: 'You flagged uneven tone, so the plan protects against new pigment while gently smoothing the surface.'
    },
    redness: {
      title: 'Calm the barrier first',
      body: 'Use fragrance-free cleanser and moisturizer, lukewarm water and azelaic acid if it suits you. Pause exfoliants and hot showers while the redness settles.',
      why: 'You flagged redness, so the plan favors barrier repair over actives that can sting.'
    },
    'dry-patches': {
      title: 'Seal dry patches',
      body: 'Apply a ceramide cream to damp skin and add a thin layer of petrolatum on stubborn patches. Avoid foaming cleansers and over-exfoliating.',
      why: 'You flagged dry patches, so the routine layers humectants under an occlusive instead of stripping oil.'
    },
    none: {
      title: 'Keep the basics boring',
      body: 'Cleanse gently, moisturize, and wear SPF every morning. Consistency beats adding another active you will not use.',
      why: 'You did not flag a concern, so the plan protects the basics and avoids unnecessary actives.'
    }
  };

  function concernTipFor(key, skinType) {
    var tip = CONCERN_TIPS[key] || CONCERN_TIPS.none;
    if (skinType !== 'sensitive') return tip;
    var sensitive = {
      acne: {
        title: 'Calm breakouts without stripping',
        body: 'Keep a fragrance-free cleanser, ceramide moisturizer and mineral SPF. Patch-test azelaic acid before adding it; skip salicylic acid, adapalene and scrubs until the barrier is calm.',
        why: 'Sensitive skin plus acne needs barrier support first, not a stack of harsh actives.'
      },
      blackheads: {
        title: 'Clear pores gently',
        body: 'Use a fragrance-free cleanser and a thin azelaic acid layer only if it does not sting. Skip pore strips and scrubs; they irritate sensitive skin without clearing the pore.',
        why: 'Sensitive skin changes the blackhead plan from BHA-first to barrier-first.'
      },
      'uneven-tone': {
        title: 'Even tone without irritation',
        body: 'Daily mineral SPF is the main lever. Add niacinamide or azelaic acid one at a time, and avoid exfoliating acids while the barrier is reactive.',
        why: 'Sensitive skin needs pigment protection and one gentle active, not a brightening stack.'
      }
    };
    return sensitive[key] || tip;
  }

  var ROUTINES = {
    oily: {
      am: [
        { name: 'Gel cleanser', note: 'Focus on the T-zone; do not strip until tight.' },
        { name: 'Niacinamide 5–10%', note: 'Oil control and barrier support; pat in and wait.' },
        { name: 'Lightweight gel moisturizer', note: 'Hydration without heavy occlusives.' },
        { name: 'Oil-free SPF 50', note: 'Non-comedogenic, two finger-lengths for face and neck.' }
      ],
      pm: [
        { name: 'Oil cleanse + gel cleanse', note: 'Remove sunscreen and sebum without scrubbing.' },
        { name: 'Salicylic acid 2%', note: 'Two or three nights a week; do not stack with a retinoid.' },
        { name: 'Oil-free moisturizer', note: 'Glycerin and ceramides, not coconut oil.' }
      ]
    },
    dry: {
      am: [
        { name: 'Cream cleanser', note: 'Lukewarm water; skip foaming cleansers in winter.' },
        { name: 'Hydrating toner or serum', note: 'Apply to damp skin, then seal immediately.' },
        { name: 'Ceramide cream', note: 'A moisturizing SPF 50 can replace a separate cream.' },
        { name: 'Moisturizing SPF 50', note: 'Reapply through the day if you are outdoors.' }
      ],
      pm: [
        { name: 'Balm cleanser', note: 'Massage 30 seconds and remove with a soft cloth.' },
        { name: 'Hyaluronic serum on damp skin', note: 'Follow immediately with cream so it does not draw water out.' },
        { name: 'Retinoid 2×/week', note: 'Buffer with moisturizer if you are new to it.' },
        { name: 'Ceramide cream + squalane', note: 'Seal the barrier; petrolatum on very dry patches.' }
      ]
    },
    combination: {
      am: [
        { name: 'Gel cleanser', note: 'Focus on the T-zone; be gentle on the cheeks.' },
        { name: 'Niacinamide serum', note: 'Balances oil without drying the cheeks.' },
        { name: 'Light moisturizer', note: 'Gel-cream texture; more on dry areas if needed.' },
        { name: 'SPF 50', note: 'Every morning, even when cloudy.' }
      ],
      pm: [
        { name: 'Double cleanse', note: 'Balm on sunscreen or makeup days, then a gentle gel.' },
        { name: 'BHA on the T-zone', note: 'Two or three nights a week; avoid the dry cheeks.' },
        { name: 'Ceramide cream', note: 'Apply slightly thicker on dry areas.' },
        { name: 'Retinoid 3×/week', note: 'On alternate nights from BHA; moisturize after.' }
      ]
    },
    acne: {
      am: [
        { name: 'Gentle salicylic cleanser', note: 'Do not scrub active breakouts.' },
        { name: 'Azelaic acid or niacinamide', note: 'One active while your skin adjusts, not both.' },
        { name: 'Oil-free moisturizer', note: 'Barrier repair matters even with oily skin.' },
        { name: 'Non-comedogenic SPF 50', note: 'Test new filters before a big day.' }
      ],
      pm: [
        { name: 'Gentle cleanse', note: 'Remove sweat and sunscreen; avoid over-washing.' },
        { name: 'Adapalene or prescribed retinoid', note: 'Pea-sized amount, whole face, three nights a week to start.' },
        { name: 'Benzoyl peroxide spot treatment', note: 'Only on inflamed spots; it bleaches fabric.' },
        { name: 'Moisturizer', note: 'If irritation is strong, pause the active and repair.' }
      ]
    },
    sensitive: {
      am: [
        { name: 'Fragrance-free cream cleanser', note: 'Lukewarm water; no foaming acids in the morning.' },
        { name: 'Colloidal oat or centella serum', note: 'Calm redness; patch-test anything new.' },
        { name: 'Ceramide moisturizer', note: 'Apply while the skin is still damp.' },
        { name: 'Mineral SPF 50', note: 'Zinc or titanium; avoid fragrance and drying alcohol.' }
      ],
      pm: [
        { name: 'Gentle cleanser', note: 'One pass, no washcloth scrubbing.' },
        { name: 'Barrier cream', note: 'Ceramides, panthenol or petrolatum on dry patches.' },
        { name: 'No exfoliant tonight', note: 'Skip acids and retinoids until the barrier is calm; reintroduce one at a time.' }
      ]
    }
  };

  function num(value, fallback) {
    var n = Number(value);
    return isFinite(n) ? n : (fallback == null ? 0 : fallback);
  }

  function waterLabel(key) {
    return key === 'lt1' ? 'less than 1 L' : key === '2plus' ? '2 L or more' : '1–2 L';
  }
  function workoutLabel(key) {
    return key === '0' ? 'no sessions' : key === '1-2' ? '1–2 sessions' : key === '5plus' ? '5+ sessions' : '3–4 sessions';
  }
  function experienceLabel(key) {
    return key === 'advanced' ? 'Advanced' : key === 'intermediate' ? 'Intermediate' : 'Beginner';
  }
  function goalLabel(key) {
    return key === 'leanbulk' ? 'Lean bulk' : key === 'aggressive' ? 'Aggressive cut' : 'Maintain';
  }

  function trainingFor(profile) {
    var freq = profile.workoutFrequency || '3-4';
    var exp = profile.experience || 'beginner';
    var goal = profile.goal || 'maintain';
    var split;
    var focus;
    var cardio;

    if (freq === '0') {
      split = 'Two full-body sessions to start';
      focus = 'Restart with two short full-body sessions and build the habit before adding days.';
    } else if (freq === '1-2') {
      split = exp === 'advanced' ? 'Two full-body sessions, 2 days' : 'Two full-body sessions';
      focus = 'Keep both sessions repeatable; two quality days beat a four-day plan you cannot attend.';
    } else if (exp === 'advanced') {
      split = freq === '5plus' ? 'Push / pull / legs, 5–6 days' : 'Push / pull / legs, 4 days';
      focus = 'Progressive overload with one or two reps in reserve; keep one easy day.';
    } else if (exp === 'intermediate') {
      split = freq === '5plus' ? 'Upper / lower + accessories, 5 days' : 'Upper / lower, 4 days';
      focus = 'Add load slowly and keep protein high; do not chase soreness.';
    } else {
      split = freq === '5plus' ? 'Full body 3 days + two low-impact days' : 'Full body, 3 days';
      focus = 'Master the big movements and keep sessions short enough to repeat.';
    }

    if (goal === 'aggressive') {
      cardio = 'Two or three low-impact zone-2 sessions, plus a daily walk; keep resistance training to preserve muscle.';
    } else if (goal === 'leanbulk') {
      cardio = 'One or two easy zone-2 sessions; save the recovery budget for lifting.';
    } else {
      cardio = 'Two zone-2 sessions or 7,000–10,000 steps most days.';
    }

    var principles = [
      goal === 'aggressive'
        ? 'A slow deficit protects the jawline and muscle better than a crash cut.'
        : goal === 'leanbulk'
          ? 'A small surplus supports strength without blurring facial definition.'
          : 'Recomposition works when protein and resistance training stay consistent.',
      exp === 'beginner'
        ? 'Two repeatable sessions beat a perfect plan you skip.'
        : 'Keep one or two reps in reserve and add load in small steps.',
      'Sleep and hydration are part of training, not extras.'
    ];

    return { split: split, focus: focus, cardio: cardio, principles: principles, frequency: freq, experience: exp, goal: goal };
  }

  function metricList(scan) {
    var m = scan && scan.metrics ? scan.metrics : scan;
    if (!m) return [];
    return [
      { key: 'symmetry', label: 'Symmetry', score: num(m.symmetry, null) },
      { key: 'thirds', label: 'Vertical thirds', score: num(m.thirds, null) },
      { key: 'eyes', label: 'Eye area', score: num(m.eyes, null) },
      { key: 'jaw', label: 'Jaw & fWHR', score: num(m.jaw, null) }
    ].filter(function (item) { return item.score != null; });
  }

  function metricTip(key, score, shape) {
    var tips = {
      symmetry: {
        title: 'Even out the left–right read',
        body: 'Alternate sleep sides, chew evenly and keep the camera square to your face. Small asymmetries are normal; angle and lens distortion amplify them.',
        habit: 'Alternate your sleep side tonight'
      },
      thirds: {
        title: 'Balance the vertical thirds',
        body: 'Change where the eye lands: a fringe shortens a long upper third, while a fuller beard or shorter chin adds weight to a short lower third.',
        habit: 'Style your hair to balance the thirds'
      },
      eyes: {
        title: 'Protect the eye area',
        body: 'Sleep consistency, steady sodium and a cool compress do more than a new cream. Keep the brow line tidy without over-plucking.',
        habit: 'Lights out 30 minutes earlier'
      },
      jaw: {
        title: 'Sharpen the jaw and neck',
        body: 'A modest body-fat reduction and better posture change the read before any exercise changes bone. Add chin tucks and keep resistance training.',
        habit: 'Chin tucks: 3 sets of 10'
      }
    };
    var t = tips[key] || tips.symmetry;
    return {
      title: t.title,
      why: 'Your ' + (key === 'thirds' ? 'thirds' : key === 'jaw' ? 'jaw' : key) + ' score is ' + score.toFixed(1) + '/10' + (shape ? ' with a ' + shape.toLowerCase() + ' shape' : '') + ', so this is the highest-leverage lever in your scan.',
      body: t.body,
      habit: t.habit,
      difficulty: key === 'jaw' ? 'Medium' : 'Easy'
    };
  }

  function scanHighlights(scan) {
    var list = metricList(scan);
    if (!list.length) return { strengths: [], improvements: [] };
    var desc = list.slice().sort(function (a, b) { return b.score - a.score; });
    var asc = list.filter(function (item) { return item.score < 8.5; }).sort(function (a, b) { return a.score - b.score; });
    var improvements = asc.slice(0, 3).map(function (item) {
      var tip = metricTip(item.key, item.score, scan.faceShape || (scan.metrics && scan.metrics.faceShape));
      return { label: item.label, score: item.score, hint: tip.habit, title: tip.title };
    });
    var strong = desc.filter(function (item) { return item.score >= 8.5; });
    for (var i = 0; improvements.length < 3 && i < strong.length; i++) {
      improvements.push({
        label: strong[i].label,
        score: strong[i].score,
        hint: 'Already ' + strong[i].score.toFixed(1) + '/10 — keep the same sleep, lighting and grooming inputs.',
        title: 'Maintain ' + strong[i].label.toLowerCase()
      });
    }
    return {
      strengths: desc.slice(0, 3).map(function (item) {
        return { label: item.label, score: item.score, text: item.label + ' ' + item.score.toFixed(1) + '/10' };
      }),
      improvements: improvements
    };
  }

  function buildPriorities(profile, goals, scan) {
    var candidates = [];
    var order = 0;
    function add(title, why, difficulty, weight) {
      candidates.push({ title: title, why: why, difficulty: difficulty || 'Easy', weight: weight, order: order++ });
    }

    var metrics = metricList(scan);
    var asc = metrics.filter(function (item) { return item.score < 8.5; }).sort(function (a, b) { return a.score - b.score; });
    if (!scan) {
      add('Run a baseline face scan', 'A scan turns generic advice into targets for symmetry, thirds, eyes and jaw.', 'Easy', 96);
    } else if (asc.length) {
      asc.slice(0, 2).forEach(function (item) {
        var tip = metricTip(item.key, item.score, scan.faceShape || (scan.metrics && scan.metrics.faceShape));
        add(tip.title, tip.why, tip.difficulty, 92 - item.score);
      });
    }

    if (profile.waterHabit === 'lt1') add('Build a hydration floor', 'You reported less than 1 L a day; your target is ' + goals.waterMl + ' ml, so start with 500 ml on waking.', 'Easy', 84);
    else if (profile.waterHabit === '1-2') add('Spread your water earlier', 'You reported 1–2 L a day; front-loading ' + goals.waterMl + ' ml reduces evening urgency and puffiness.', 'Easy', 62);

    if (num(profile.sleepHours, 8) < 7) add('Protect a sleep window', 'You reported ' + num(profile.sleepHours, 0).toFixed(1) + ' h; an 8 h target supports skin, appetite and training.', 'Easy', 88);
    else if (num(profile.sleepHours, 8) < 7.5) add('Add 30 minutes of sleep', 'You reported ' + num(profile.sleepHours, 0).toFixed(1) + ' h; moving toward 8 h is the simplest recovery win.', 'Easy', 66);

    var concerns = (profile.skinConcerns || []).filter(function (c) { return c !== 'none'; });
    if (concerns.length) {
      var concern = concernTipFor(concerns[0], profile.skinType);
      add(concern.title, concern.why, 'Easy', 78);
    }

    if (profile.workoutFrequency === '0') add('Restart training gently', 'You reported no sessions; two short full-body days are enough to begin.', 'Medium', 82);
    else if (profile.workoutFrequency === '1-2') add('Add one repeatable session', 'You reported 1–2 sessions; one extra full-body day makes the plan easier to progress.', 'Medium', 58);

    if (profile.goal === 'aggressive') add('Keep protein high in the deficit', 'Your aggressive cut needs ' + goals.protein + ' g protein to protect muscle while facial fat comes down.', 'Medium', 64);
    else if (profile.goal === 'leanbulk') add('Keep the surplus small', 'Your lean-bulk target is ' + goals.calorieTarget + ' kcal; a slow surplus limits fat gain.', 'Medium', 52);

    if (!metrics.length) add('Hydrate before coffee', 'A 500 ml glass on waking is the easiest habit to keep while you build the rest.', 'Easy', 48);
    add('SPF 50 every morning', 'UV exposure is the biggest controllable driver of uneven tone and visible aging.', 'Easy', 44);
    add('Walk 10 minutes after a meal', 'Post-meal walking supports glucose control and adds low-cost cardio.', 'Easy', 40);
    var calorieTarget = goals.calorieTarget || 2200;
    var waterTarget = goals.waterMl || 2500;
    add('Hold ' + calorieTarget + ' kcal', 'Your ' + goalLabel(profile.goal).toLowerCase() + ' target is ' + calorieTarget + ' kcal; consistency is the result.', 'Medium', 36);
    add('Drink ' + waterTarget + ' ml water', 'Your weight-based target is ' + waterTarget + ' ml; spread it across the day rather than at night.', 'Easy', 34);
    add('Protect your 8 h sleep window', 'You reported ' + num(profile.sleepHours, 8).toFixed(1) + ' h; keeping the window consistent protects recovery and skin.', 'Easy', 32);

    candidates.sort(function (a, b) {
      return b.weight - a.weight || a.order - b.order;
    });
    var seen = {};
    return candidates.filter(function (item) {
      if (seen[item.title]) return false;
      seen[item.title] = true;
      return true;
    }).slice(0, 5);
  }

  function buildHabits(profile, goals, scan, training) {
    var habits = [];
    function add(id, title, why, difficulty, category) {
      if (!habits.some(function (h) { return h.id === id; })) {
        habits.push({ id: id, title: title, why: why, difficulty: difficulty || 'Easy', category: category || 'today' });
      }
    }
    var skin = SKIN_LABELS[profile.skinType] || 'Combination';
    var routine = ROUTINES[profile.skinType] || ROUTINES.combination;
    var shape = profile.faceShape ? SHAPES[profile.faceShape] : null;
    var sleep = num(profile.sleepHours, 8);
    var water = goals.waterMl || 2500;
    var protein = goals.protein || 140;
    var metrics = metricList(scan);
    var lowest = metrics.filter(function (item) { return item.score < 8.5; }).sort(function (a, b) { return a.score - b.score; })[0];

    add('plan-am-skincare', 'Morning skincare: ' + routine.am[0].name.toLowerCase() + ' + SPF',
      'Your ' + skin.toLowerCase() + ' skin routine starts with ' + routine.am[0].name.toLowerCase() + ' and finishes with SPF.',
      'Easy', 'skincare');
    add('plan-pm-skincare', 'Evening skincare: ' + routine.pm[0].name.toLowerCase(),
      'Your ' + skin.toLowerCase() + ' skin routine uses ' + routine.pm[0].name.toLowerCase() + ' at night.',
      'Easy', 'skincare');
    add('plan-water', 'Drink ' + water + ' ml water',
      'You reported ' + waterLabel(profile.waterHabit) + ' a day; your weight-based target is ' + water + ' ml.',
      'Easy', 'habits');
    add('plan-sleep', sleep < 8 ? 'Lights out for an 8 h sleep window' : 'Protect your 8 h sleep window',
      sleep < 8
        ? 'You reported ' + sleep.toFixed(1) + ' h; moving toward 8 h supports skin, appetite and training.'
        : 'You reported ' + sleep.toFixed(1) + ' h; keep the 8 h window consistent so recovery stays predictable.',
      'Easy', 'habits');
    add('plan-protein', 'Hit ' + protein + ' g protein',
      'Your ' + goalLabel(profile.goal).toLowerCase() + ' target is ' + protein + ' g; protein protects muscle while the face leans out.',
      'Medium', 'training');
    add('plan-training', 'Train: ' + training.split,
      'With ' + workoutLabel(profile.workoutFrequency) + ' and a ' + goalLabel(profile.goal).toLowerCase() + ' goal, this is your simplest repeatable split.',
      'Medium', 'training');

    if (lowest) {
      var tip = metricTip(lowest.key, lowest.score, profile.faceShape);
      add('plan-' + lowest.key, tip.habit, tip.why, tip.difficulty, 'today');
    } else if (scan) {
      add('plan-maintain', 'Protect your strongest ratios',
        'All four scan metrics are 8.5+; keep the same sleep, lighting and grooming inputs.',
        'Easy', 'today');
    }
    if (shape) {
      add('plan-hair', 'Style with ' + shape.hairstyles[0].toLowerCase(),
        'Your ' + profile.faceShape.toLowerCase() + ' shape benefits from ' + shape.hairstyles[0].toLowerCase() + '.',
        'Easy', 'hair');
    }
    var concerns = (profile.skinConcerns || []).filter(function (c) { return c !== 'none'; });
    if (concerns.length) {
      var concern = concernTipFor(concerns[0], profile.skinType);
      add('plan-concern', concern.title, concern.why, 'Easy', 'skincare');
    }
    add('plan-walk', 'Walk 10 minutes after a meal',
      'You reported ' + workoutLabel(profile.workoutFrequency) + '; a short walk adds cardio without stealing recovery.',
      'Easy', 'habits');
    return habits;
  }

  function buildPlan(profile, goals, scan) {
    profile = profile || {};
    goals = goals || {};
    var scanShape = scan && (scan.faceShape || (scan.metrics && scan.metrics.faceShape));
    var shape = profile.faceShape && SHAPES[profile.faceShape]
      ? profile.faceShape
      : (scanShape && SHAPES[scanShape] ? scanShape : null);
    var shapeInfo = shape ? SHAPES[shape] : GENERIC_HAIR;
    var skin = SKIN_LABELS[profile.skinType] || 'Combination';
    var routine = ROUTINES[profile.skinType] || ROUTINES.combination;
    var training = trainingFor(profile);
    var metrics = metricList(scan);
    var highlights = scanHighlights(scan);
    var scanMetrics = scan && scan.metrics ? scan.metrics : scan;
    var concerns = (profile.skinConcerns || []).filter(function (c) { return c !== 'none'; });
    var concernTips = concerns.length
      ? concerns.map(function (key) { return Object.assign({ key: key, label: CONCERN_LABELS[key] || key }, concernTipFor(key, profile.skinType)); })
      : [Object.assign({ key: 'none', label: 'None' }, CONCERN_TIPS.none)];
    var priorities = buildPriorities(profile, goals, scan);
    var habits = buildHabits(profile, goals, scan, training);
    var lowest = metrics.slice().sort(function (a, b) { return a.score - b.score; })[0] || null;

    return {
      shape: shape,
      shapeInfo: shapeInfo,
      shapeTagline: shapeInfo.tagline,
      skinType: profile.skinType || 'combination',
      skinLabel: skin,
      goal: profile.goal || 'maintain',
      goalLabel: goalLabel(profile.goal),
      experienceLabel: experienceLabel(profile.experience),
      waterLabel: waterLabel(profile.waterHabit),
      workoutLabel: workoutLabel(profile.workoutFrequency),
      sleepHours: num(profile.sleepHours, 8),
      sleepTarget: 8,
      waterTarget: goals.waterMl || 2500,
      proteinTarget: goals.protein || 140,
      score: scan && scan.overall != null ? num(scan.overall, 0) : null,
      tier: scanMetrics && scanMetrics.tier ? scanMetrics.tier : (scan && scan.tier ? scan.tier : null),
      shapeConfidence: scanMetrics && scanMetrics.shapeConfidence != null ? scanMetrics.shapeConfidence : null,
      scan: scan || null,
      metrics: metrics,
      lowest: lowest,
      highlights: highlights,
      priorities: priorities,
      today: habits,
      habits: habits,
      skincare: {
        am: routine.am,
        pm: routine.pm,
        concerns: concernTips,
        sensitive: profile.skinType === 'sensitive'
      },
      hair: {
        shape: shape,
        info: shapeInfo,
        hasShape: !!shape,
        styles: shapeInfo.hairstyles,
        eyebrow: shapeInfo.eyebrow,
        beard: shapeInfo.beard,
        glasses: shapeInfo.glasses,
        avoid: shapeInfo.avoid
      },
      training: training
    };
  }

  global.Personalize = {
    SHAPES: SHAPES,
    ROUTINES: ROUTINES,
    SKIN_LABELS: SKIN_LABELS,
    CONCERN_LABELS: CONCERN_LABELS,
    CONCERN_TIPS: CONCERN_TIPS,
    buildPlan: buildPlan,
    scanHighlights: scanHighlights,
    trainingFor: trainingFor
  };
})(window);
