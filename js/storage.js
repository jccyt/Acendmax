/* ==========================================================================
   Acendmax — Central state engine
   Single localStorage namespace, daily rollover, streaks, goals, backups.
   Loaded as a classic script on every page before nav.js / page scripts.
   ========================================================================== */
(function (global) {
  'use strict';

  var KEY = 'acendmax_appData_v1';
  var LEGACY_KEYS = ['auraMax_appData_v1'];
  var VERSION = 1;
  var MAX_HISTORY = 400;
  var MAX_SCANS = 24;

  var FACE_SHAPES = ['Oval', 'Square', 'Rectangle', 'Round', 'Heart', 'Diamond'];
  var PERIODS = ['morning', 'daytime', 'evening'];
  var SKIN_TYPES = ['oily', 'dry', 'combination', 'acne', 'sensitive'];
  var SKIN_CONCERNS = ['acne', 'blackheads', 'dark-circles', 'uneven-tone', 'redness', 'dry-patches', 'none'];
  var WATER_HABITS = ['lt1', '1-2', '2plus'];
  var WORKOUT_FREQUENCIES = ['0', '1-2', '3-4', '5plus'];
  var DIET_PREFERENCES = ['none', 'vegetarian', 'vegan', 'halal', 'lactose-free', 'high-protein'];
  var EXPERIENCES = ['beginner', 'intermediate', 'advanced'];
  var ONBOARDING_DRAFT_KEY = 'acendmax_onboarding_draft_v1';

  var ACTIVITY_LEVELS = {
    sedentary: { label: 'Sedentary', factor: 1.2, hint: 'Desk job, little exercise' },
    light: { label: 'Lightly active', factor: 1.375, hint: '1–3 sessions / week' },
    moderate: { label: 'Moderately active', factor: 1.55, hint: '3–5 sessions / week' },
    active: { label: 'Very active', factor: 1.725, hint: '6–7 sessions / week' },
    athlete: { label: 'Athlete', factor: 1.9, hint: 'Twice-daily training' }
  };

  var GOALS = {
    leanbulk: { label: 'Lean Bulk', delta: 0.10, proteinPerKg: 1.8, blurb: 'Controlled surplus' },
    maintain: { label: 'Maintain', delta: 0, proteinPerKg: 1.9, blurb: 'Recomposition' },
    aggressive: { label: 'Aggressive Cut / Jawline Lean-Out', delta: -0.20, proteinPerKg: 2.2, blurb: 'Slow jawline lean-out' }
  };

  /* ---------- small helpers ---------- */
  function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }
  function round(n, dp) {
    var f = Math.pow(10, dp == null ? 0 : dp);
    return Math.round((Number(n) + Number.EPSILON) * f) / f;
  }
  function num(v, fallback) {
    var n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
    return typeof n === 'number' && isFinite(n) ? n : (fallback == null ? 0 : fallback);
  }
  function sumBy(arr, key) { return (arr || []).reduce(function (t, x) { return t + num(x[key], 0); }, 0); }
  function uid() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') return global.crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
  }
  function isoOf(d) {
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }
  function todayISO() { return isoOf(new Date()); }
  function parseISO(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return null;
    var p = String(iso).split('-').map(Number);
    var d = new Date(p[0], p[1] - 1, p[2], 12, 0, 0, 0);
    return isNaN(d.getTime()) ? null : d;
  }
  function addDays(iso, delta) {
    var d = parseISO(iso) || new Date();
    d.setDate(d.getDate() + delta);
    return isoOf(d);
  }
  function formatDateLong(iso) {
    var d = parseISO(iso) || new Date();
    try {
      return new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(d);
    } catch (e) { return iso; }
  }
  function formatDateShort(iso) {
    var d = parseISO(iso) || new Date();
    try {
      return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(d);
    } catch (e) { return iso; }
  }
  function formatTime(ts) {
    var d = ts ? new Date(ts) : new Date();
    if (isNaN(d.getTime())) return '';
    try { return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(d); }
    catch (e) { return ''; }
  }
  function deepClone(obj) {
    try { return JSON.parse(JSON.stringify(obj)); } catch (e) { return obj; }
  }

  /* ---------- targets ---------- */
  function computeTargets(profile) {
    var p = Object.assign({}, profile || {});
    if (p.goal === 'cut') p.goal = 'aggressive';
    var gender = p.gender === 'female' ? 'female' : (p.gender === 'male' ? 'male' : 'other');
    var weight = clamp(num(p.weightKg, 75), 25, 400);
    var height = clamp(num(p.heightCm, 175), 120, 250);
    var age = clamp(num(p.age, 25), 13, 100);
    var activity = ACTIVITY_LEVELS[p.activity] ? p.activity : 'moderate';
    var goalKey = GOALS[p.goal] ? p.goal : 'maintain';
    var goal = GOALS[goalKey];

    var bmr = 10 * weight + 6.25 * height - 5 * age + (gender === 'male' ? 5 : gender === 'female' ? -161 : -78);
    var tdee = bmr * ACTIVITY_LEVELS[activity].factor;
    var rawTarget = tdee * (1 + goal.delta);
    var floor = gender === 'female' ? 1200 : 1500;
    // Keep the returned targets inside the same bounds used by schema sanitisation,
    // otherwise an extreme profile would visibly change after a reload.
    var calorieTarget = Math.min(6000, Math.max(floor, Math.round(rawTarget / 10) * 10));

    var protein = Math.min(400, Math.round(weight * goal.proteinPerKg));
    var maxProteinCal = calorieTarget * 0.42;
    if (protein * 4 > maxProteinCal) protein = Math.floor(maxProteinCal / 4);

    var fatMin = Math.round(weight * 0.6);
    var fat = Math.min(300, Math.max(fatMin, Math.round((calorieTarget * 0.27) / 9)));
    var carbs = Math.round((calorieTarget - protein * 4 - fat * 9) / 4);
    if (carbs < 40) {
      carbs = 40;
      var excess = protein * 4 + fat * 9 + carbs * 4 - calorieTarget;
      if (excess > 0) fat = Math.max(fatMin, Math.round((fat * 9 - excess) / 9));
      if (fat * 9 + protein * 4 + carbs * 4 > calorieTarget) {
        protein = Math.max(60, Math.round((calorieTarget - fat * 9 - carbs * 4) / 4));
      }
    }

    var waterMl = Math.min(10000, Math.round(weight * 35));
    var bmi = height > 0 ? weight / Math.pow(height / 100, 2) : 0;

    return {
      bmr: Math.round(bmr),
      tdee: Math.round(tdee),
      calorieTarget: calorieTarget,
      protein: protein,
      carbs: carbs,
      fat: fat,
      waterMl: waterMl,
      proteinPerKg: goal.proteinPerKg,
      goal: goalKey,
      goalLabel: goal.label,
      activity: activity,
      activityLabel: ACTIVITY_LEVELS[activity].label,
      bmi: round(bmi, 1),
      calculatedAt: new Date().toISOString()
    };
  }

  function bmiInfo(weightKg, heightCm) {
    var h = num(heightCm, 0) / 100;
    var w = num(weightKg, 0);
    var value = h > 0 ? w / (h * h) : 0;
    var category = 'No data';
    if (value > 0) {
      if (value < 18.5) category = 'Underweight';
      else if (value < 25) category = 'Healthy range';
      else if (value < 30) category = 'Overweight';
      else category = 'Obese range';
    }
    return { value: round(value, 1), category: category };
  }

  /* ---------- schema ---------- */
  function emptyBiometrics() {
    return { weightKg: null, sleepHours: null, sleepQuality: 0, energy: null, workoutDone: false, workoutType: '', note: '' };
  }
  function emptyDay(date) {
    return {
      date: date || todayISO(),
      meals: [],
      waterLog: [],
      waterMl: 0,
      habits: {},
      biometrics: emptyBiometrics(),
      protocol: {},
      protocolPlan: [],
      archived: false,
      finishedAt: null
    };
  }
  function defaultProfile() {
    return {
      name: '',
      gender: 'male',
      age: 24,
      heightCm: 178,
      weightKg: 75,
      activity: 'moderate',
      goal: 'maintain',
      skinType: 'combination',
      skinConcerns: ['none'],
      sleepHours: 7.5,
      sleepQuality: 3,
      waterHabit: '1-2',
      workoutFrequency: '3-4',
      dietPreference: ['none'],
      experience: 'beginner',
      faceShape: null,
      faceShapeMode: 'auto'
    };
  }
  function defaultState() {
    var profile = defaultProfile();
    return {
      version: VERSION,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      onboardingComplete: false,
      wrappedSeenDate: null,
      profile: profile,
      goals: computeTargets(profile),
      today: emptyDay(todayISO()),
      history: [],
      scans: [],
      recentMeals: [],
      customHabits: [],
      settings: { toastSounds: false, waterPresets: [250, 500, 750, 1000], theme: 'light' }
    };
  }
  function sanitizeSettings(rawSettings, baseSettings) {
    var merged = Object.assign({}, baseSettings, rawSettings && typeof rawSettings === 'object' ? rawSettings : {});
    merged.theme = merged.theme === 'dark' ? 'dark' : 'light';
    if (!Array.isArray(merged.waterPresets)) merged.waterPresets = baseSettings.waterPresets.slice();
    merged.toastSounds = !!merged.toastSounds;
    return merged;
  }
  function hasMeaningfulUsage(raw) {
    if (!raw || typeof raw !== 'object') return false;
    if (raw.profile) {
      var p = raw.profile;
      if (String(p.name || '').trim()) return true;
      if (p.heightCm != null && num(p.heightCm, 178) !== 178) return true;
      if (p.weightKg != null && num(p.weightKg, 75) !== 75) return true;
      if (p.age != null && num(p.age, 24) !== 24) return true;
      if (p.goal && p.goal !== 'maintain') return true;
      if (p.activity && p.activity !== 'moderate') return true;
      if (p.faceShape) return true;
    }
    if (Array.isArray(raw.scans) && raw.scans.length) return true;
    if (Array.isArray(raw.history) && raw.history.length) return true;
    if (Array.isArray(raw.customHabits) && raw.customHabits.length) return true;
    if (Array.isArray(raw.recentMeals) && raw.recentMeals.length) return true;
    var today = raw.today || {};
    if (Array.isArray(today.meals) && today.meals.length) return true;
    if (num(today.waterMl, 0) > 0) return true;
    if (today.habits && Object.keys(today.habits).some(function (k) { return !!today.habits[k]; })) return true;
    var b = today.biometrics || {};
    return b.weightKg != null || b.sleepHours != null || b.energy != null || !!b.workoutDone;
  }

  function mergeHabits(obj) {
    var out = {};
    if (obj && typeof obj === 'object') {
      Object.keys(obj).forEach(function (k) {
        if (typeof k === 'string' && k.length < 80) out[k] = !!obj[k];
      });
    }
    return out;
  }
  function sanitizeProtocolPlan(list) {
    var seen = {};
    if (!Array.isArray(list)) return [];
    return list.filter(function (id) {
      return typeof id === 'string' && id.length > 0 && id.length < 80 && !seen[id] && (seen[id] = true);
    }).slice(0, 40);
  }
  function samePlan(a, b) {
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  function sanitizeEnumArray(value, allowed, noneKey) {
    if (!Array.isArray(value)) return noneKey ? [noneKey] : [];
    var seen = {};
    var out = [];
    value.forEach(function (item) {
      if (allowed.indexOf(item) < 0 || seen[item]) return;
      seen[item] = true;
      out.push(item);
    });
    if (noneKey && out.indexOf(noneKey) >= 0 && out.length > 1) {
      out = out.filter(function (item) { return item !== noneKey; });
    }
    if (!out.length) return noneKey ? [noneKey] : [];
    return out.slice(0, allowed.length);
  }
  function sanitizeMeals(list) {
    if (!Array.isArray(list)) return [];
    return list.slice(0, 80).map(function (m) {
      m = m || {};
      return {
        id: typeof m.id === 'string' ? m.id : uid(),
        name: String(m.name || 'Meal').slice(0, 80),
        category: ['breakfast', 'lunch', 'dinner', 'snack'].indexOf(m.category) >= 0 ? m.category : 'snack',
        calories: clamp(num(m.calories, 0), 0, 5000),
        protein: clamp(num(m.protein, 0), 0, 500),
        carbs: clamp(num(m.carbs, 0), 0, 900),
        fat: clamp(num(m.fat, 0), 0, 400),
        time: m.time || new Date().toISOString()
      };
    });
  }
  function sanitizeBiometrics(b) {
    b = b || {};
    var out = emptyBiometrics();
    if (b.weightKg != null && isFinite(Number(b.weightKg))) out.weightKg = clamp(num(b.weightKg), 25, 400);
    if (b.sleepHours != null && isFinite(Number(b.sleepHours))) out.sleepHours = clamp(num(b.sleepHours), 0, 24);
    out.sleepQuality = clamp(Math.round(num(b.sleepQuality, 0)), 0, 5);
    if (b.energy != null && isFinite(Number(b.energy))) out.energy = clamp(Math.round(num(b.energy)), 1, 10);
    out.workoutDone = !!b.workoutDone;
    out.workoutType = String(b.workoutType || '').slice(0, 60);
    out.note = String(b.note || '').slice(0, 400);
    return out;
  }
  function sanitizeScans(list) {
    if (!Array.isArray(list)) return [];
    return list.filter(function (s) { return s && typeof s === 'object'; }).slice(0, MAX_SCANS).map(function (s) {
      return {
        id: typeof s.id === 'string' ? s.id : uid(),
        ts: s.ts || new Date().toISOString(),
        overall: round(num(s.overall, 0), 1),
        symmetry: round(num(s.symmetry, 0), 1),
        thirds: round(num(s.thirds, 0), 1),
        eyes: round(num(s.eyes, 0), 1),
        jaw: round(num(s.jaw, 0), 1),
        faceShape: FACE_SHAPES.indexOf(s.faceShape) >= 0 ? s.faceShape : null,
        thumb: typeof s.thumb === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s.thumb) && s.thumb.length < 300000 ? s.thumb : null,
        metrics: s.metrics && typeof s.metrics === 'object' ? s.metrics : {},
        source: s.source === 'webcam' ? 'webcam' : 'upload'
      };
    });
  }
  function sanitizeHistory(list) {
    if (!Array.isArray(list)) return [];
    var seen = {};
    return list.filter(function (e) {
      return e && typeof e === 'object' && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && !seen[e.date] && (seen[e.date] = true);
    }).map(function (e) {
      return {
        date: e.date,
        calories: round(num(e.calories, 0), 0),
        protein: round(num(e.protein, 0), 0),
        carbs: round(num(e.carbs, 0), 0),
        fat: round(num(e.fat, 0), 0),
        waterMl: round(num(e.waterMl, 0), 0),
        waterGoal: round(num(e.waterGoal, 0), 0),
        caloriesGoal: round(num(e.caloriesGoal, e.calorieTarget), 0),
        habitsCompleted: round(num(e.habitsCompleted, 0), 0),
        habitsTotal: round(num(e.habitsTotal, 0), 0),
        habitPct: clamp(num(e.habitPct, 0), 0, 100),
        waterPct: clamp(num(e.waterPct, e.waterGoal ? (num(e.waterMl, 0) / e.waterGoal) * 100 : 0), 0, 100),
        weightKg: e.weightKg != null && isFinite(Number(e.weightKg)) ? round(num(e.weightKg), 1) : null,
        sleepHours: e.sleepHours != null && isFinite(Number(e.sleepHours)) ? round(num(e.sleepHours), 1) : null,
        sleepQuality: clamp(Math.round(num(e.sleepQuality, 0)), 0, 5),
        energy: e.energy != null ? clamp(Math.round(num(e.energy)), 1, 10) : null,
        workoutDone: !!e.workoutDone,
        workoutType: String(e.workoutType || '').slice(0, 60),
        noData: !!e.noData
      };
    }).sort(function (a, b) { return a.date < b.date ? -1 : 1; }).slice(-MAX_HISTORY);
  }
  function ensureState(raw) {
    var base = defaultState();
    if (!raw || typeof raw !== 'object') return base;
    var scans = sanitizeScans(raw.scans);
    var latestShape = scans.slice().sort(function (a, b) {
      return new Date(b.ts || 0) - new Date(a.ts || 0);
    })[0];
    latestShape = latestShape && latestShape.faceShape ? latestShape.faceShape : null;
    var profile = Object.assign({}, base.profile, raw.profile || {});
    profile.age = clamp(num(profile.age, 24), 13, 100);
    profile.heightCm = clamp(num(profile.heightCm, 178), 120, 250);
    profile.weightKg = clamp(num(profile.weightKg, 75), 25, 400);
    profile.gender = ['male', 'female', 'other'].indexOf(profile.gender) >= 0 ? profile.gender : 'male';
    profile.activity = ACTIVITY_LEVELS[profile.activity] ? profile.activity : 'moderate';
    if (profile.goal === 'cut') profile.goal = 'aggressive';
    profile.goal = GOALS[profile.goal] ? profile.goal : 'maintain';
    profile.skinType = SKIN_TYPES.indexOf(profile.skinType) >= 0 ? profile.skinType : 'combination';
    profile.skinConcerns = sanitizeEnumArray(profile.skinConcerns, SKIN_CONCERNS, 'none');
    profile.sleepHours = clamp(num(profile.sleepHours, 7.5), 4, 12);
    profile.sleepQuality = clamp(Math.round(num(profile.sleepQuality, 3)), 0, 5);
    profile.waterHabit = WATER_HABITS.indexOf(profile.waterHabit) >= 0 ? profile.waterHabit : '1-2';
    profile.workoutFrequency = WORKOUT_FREQUENCIES.indexOf(profile.workoutFrequency) >= 0 ? profile.workoutFrequency : '3-4';
    profile.dietPreference = sanitizeEnumArray(profile.dietPreference, DIET_PREFERENCES, 'none');
    profile.experience = EXPERIENCES.indexOf(profile.experience) >= 0 ? profile.experience : 'beginner';
    profile.faceShape = FACE_SHAPES.indexOf(profile.faceShape) >= 0 ? profile.faceShape : null;
    // Explicit source so a manual choice is durable and "Auto" can follow the latest scan.
    var savedMode = raw.profile && raw.profile.faceShapeMode;
    if (savedMode === 'manual' || savedMode === 'auto') profile.faceShapeMode = savedMode;
    else profile.faceShapeMode = profile.faceShape && profile.faceShape !== latestShape ? 'manual' : 'auto';
    if (profile.faceShapeMode === 'manual' && !profile.faceShape) profile.faceShapeMode = 'auto';
    if (profile.faceShapeMode === 'auto') profile.faceShape = latestShape;
    profile.name = String(profile.name || '').slice(0, 40);

    var goals = raw.goals && typeof raw.goals === 'object' ? raw.goals : computeTargets(profile);
    var computed = computeTargets(profile);
    goals = Object.assign({}, computed, goals, {
      calorieTarget: clamp(num(goals.calorieTarget, computed.calorieTarget), 1000, 6000),
      protein: clamp(num(goals.protein, computed.protein), 40, 400),
      carbs: clamp(num(goals.carbs, computed.carbs), 0, 900),
      fat: clamp(num(goals.fat, computed.fat), 20, 300),
      waterMl: clamp(num(goals.waterMl, computed.waterMl), 500, 10000)
    });

    var todayRaw = raw.today && typeof raw.today === 'object' ? raw.today : {};
    var today = emptyDay(/^\d{4}-\d{2}-\d{2}$/.test(todayRaw.date) ? todayRaw.date : todayISO());
    today.meals = sanitizeMeals(todayRaw.meals);
    today.waterMl = clamp(num(todayRaw.waterMl, sumBy(todayRaw.waterLog, 'ml')), 0, 20000);
    today.waterLog = Array.isArray(todayRaw.waterLog) ? todayRaw.waterLog.slice(-120).map(function (w) {
      return { ml: clamp(num(w && w.ml, 0), 0, 4000), at: (w && w.at) || new Date().toISOString() };
    }) : [];
    today.habits = mergeHabits(todayRaw.habits);
    today.protocol = mergeHabits(todayRaw.protocol);
    today.protocolPlan = sanitizeProtocolPlan(todayRaw.protocolPlan);
    today.biometrics = sanitizeBiometrics(todayRaw.biometrics);
    today.archived = !!todayRaw.archived;
    today.finishedAt = todayRaw.finishedAt || null;
    var onboardingComplete = typeof raw.onboardingComplete === 'boolean'
      ? raw.onboardingComplete
      : hasMeaningfulUsage(raw);
    var wrappedSeenDate = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.wrappedSeenDate || '')) ? raw.wrappedSeenDate : null;

    var state = {
      version: VERSION,
      createdAt: raw.createdAt || base.createdAt,
      updatedAt: raw.updatedAt || base.updatedAt,
      onboardingComplete: onboardingComplete,
      wrappedSeenDate: wrappedSeenDate,
      profile: profile,
      goals: goals,
      today: today,
      history: sanitizeHistory(raw.history),
      scans: scans,
      recentMeals: Array.isArray(raw.recentMeals) ? raw.recentMeals.slice(0, 10).map(function (m) {
        return {
          name: String((m && m.name) || 'Meal').slice(0, 80),
          category: ['breakfast', 'lunch', 'dinner', 'snack'].indexOf(m && m.category) >= 0 ? m.category : 'snack',
          calories: clamp(num(m && m.calories, 0), 0, 5000),
          protein: clamp(num(m && m.protein, 0), 0, 500),
          carbs: clamp(num(m && m.carbs, 0), 0, 900),
          fat: clamp(num(m && m.fat, 0), 0, 400)
        };
      }) : [],
      customHabits: Array.isArray(raw.customHabits) ? raw.customHabits.filter(function (h) {
        return h && typeof h.id === 'string' && h.label;
      }).slice(0, 40).map(function (h) {
        return {
          id: h.id,
          label: String(h.label).slice(0, 80),
          desc: String(h.desc || 'Custom protocol').slice(0, 160),
          period: PERIODS.indexOf(h.period) >= 0 ? h.period : 'daytime'
        };
      }) : [],
      settings: sanitizeSettings(raw.settings, base.settings)
    };
    return state;
  }

  /* ---------- persistence ---------- */
  var state;
  var lastError = null;

  function parseStateText(text) {
    try {
      var parsed = JSON.parse(text);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  function isUsableState(parsed) {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
    return !!(parsed.profile || parsed.today || parsed.history);
  }

  function dropLegacyKeys() {
    for (var i = 0; i < LEGACY_KEYS.length; i++) {
      try { global.localStorage.removeItem(LEGACY_KEYS[i]); } catch (e) { /* unavailable */ }
    }
  }

  // Move a legacy save into the new namespace. Prefer a copy so the source stays
  // intact until the destination is verified; if quota blocks the duplicate,
  // remove the source first and put it back if the new write fails.
  function migrateLegacy(legacyKey, text) {
    var copied = false;
    try {
      global.localStorage.setItem(KEY, text);
      copied = true;
    } catch (e) {
      try {
        global.localStorage.removeItem(legacyKey);
        global.localStorage.setItem(KEY, text);
      } catch (e2) {
        try { global.localStorage.setItem(legacyKey, text); } catch (e3) { /* last resort */ }
        return false;
      }
    }
    if (copied) {
      try { global.localStorage.removeItem(legacyKey); } catch (e4) { /* retry next boot */ }
    }
    return true;
  }

  function readRaw() {
    try {
      var currentText = global.localStorage.getItem(KEY);
      if (currentText) {
        var current = parseStateText(currentText);
        if (isUsableState(current)) {
          // A usable new namespace wins; clean up any duplicate left by older builds.
          dropLegacyKeys();
          return current;
        }
        // Invalid JSON or unrelated JSON must not shadow a valid legacy save.
        try { global.localStorage.setItem(KEY + '_corrupt_' + Date.now(), currentText); } catch (e) { /* no backup space */ }
        try { global.localStorage.removeItem(KEY); } catch (e2) { /* unavailable */ }
      }
      for (var i = 0; i < LEGACY_KEYS.length; i++) {
        var legacyKey = LEGACY_KEYS[i];
        var legacyText = global.localStorage.getItem(legacyKey);
        if (!legacyText) continue;
        var legacy = parseStateText(legacyText);
        if (!isUsableState(legacy)) continue;
        migrateLegacy(legacyKey, legacyText);
        return legacy;
      }
    } catch (e) { /* storage unavailable */ }
    return null;
  }

  function persistFailed() {
    // The write failed, so put the in-memory state back to the last good copy
    // instead of letting the UI display data that will vanish on reload.
    try {
      var raw = readRaw();
      if (raw) state = ensureState(raw);
    } catch (e) { /* storage itself is unavailable */ }
    return { ok: false, error: lastError || 'The browser could not save this change.' };
  }

  function persist() {
    state.updatedAt = new Date().toISOString();
    try {
      global.localStorage.setItem(KEY, JSON.stringify(state));
      lastError = null;
      return true;
    } catch (e) {
      // Storage pressure: drop oldest scan thumbnails, then retry once.
      var dropped = false;
      for (var i = state.scans.length - 1; i >= 0; i--) {
        if (state.scans[i].thumb) {
          state.scans[i].thumb = null;
          dropped = true;
          break;
        }
      }
      if (dropped) {
        try {
          global.localStorage.setItem(KEY, JSON.stringify(state));
          lastError = 'Storage was full, so the oldest scan thumbnail was removed.';
          emit('storage-warning');
          return true;
        } catch (e2) { lastError = 'Storage is full. Export a backup, then remove old scans or data.'; }
      } else {
        lastError = 'Storage is full or unavailable. Your browser may block localStorage in private mode.';
      }
      emit('error', { message: lastError });
      return false;
    }
  }

  function emit(type, extra) {
    try {
      global.dispatchEvent(new CustomEvent('acendmax:change', { detail: Object.assign({ type: type }, extra || {}) }));
    } catch (e) { /* very old browser */ }
  }

  /* ---------- summaries ---------- */
  function habitList() {
    return state.customHabits.map(function (h) {
      return { id: h.id, label: h.label, desc: h.desc, period: h.period, custom: true };
    });
  }
  function protocolIds(day) {
    return sanitizeProtocolPlan(day && day.protocolPlan);
  }
  function habitStats(day) {
    day = day || state.today;
    var custom = habitList();
    var plan = protocolIds(day);
    var protocolDone = plan.filter(function (id) { return !!day.protocol[id]; }).length;
    var customDone = custom.filter(function (h) { return !!day.habits[h.id]; }).length;
    var done = protocolDone + customDone;
    var total = plan.length + custom.length;
    return {
      done: done,
      total: total,
      pct: total ? (done / total) * 100 : 0,
      protocolDone: protocolDone,
      protocolTotal: plan.length,
      customDone: customDone,
      customTotal: custom.length
    };
  }
  function setProtocolPlan(ids, options) {
    // Archive yesterday before writing today's plan, so history keeps its own counts.
    rolloverIfNeeded();
    var clean = sanitizeProtocolPlan(ids);
    var current = protocolIds(state.today);
    if (samePlan(clean, current)) return { ok: true, changed: false, plan: clean.slice() };
    state.today.protocolPlan = clean;
    if (!persist()) return persistFailed();
    if (!options || !options.silent) emit('protocol-plan');
    return { ok: true, changed: true, plan: clean.slice() };
  }
  function refreshProtocolPlanState() {
    if (!global.Personalize || typeof global.Personalize.buildPlan !== 'function') return false;
    var plan = global.Personalize.buildPlan(state.profile, state.goals, latestScan());
    var clean = sanitizeProtocolPlan((plan.today || []).map(function (item) { return item.id; }));
    if (samePlan(clean, protocolIds(state.today))) return false;
    state.today.protocolPlan = clean;
    return true;
  }
  function syncProtocolPlan() {
    if (!global.Personalize || typeof global.Personalize.buildPlan !== 'function') return null;
    var plan = global.Personalize.buildPlan(state.profile, state.goals, latestScan());
    var changed = refreshProtocolPlanState();
    if (changed && !persist()) return null;
    return plan;
  }
  function mealTotals(meals) {
    return {
      calories: Math.round(sumBy(meals, 'calories')),
      protein: Math.round(sumBy(meals, 'protein')),
      carbs: Math.round(sumBy(meals, 'carbs')),
      fat: Math.round(sumBy(meals, 'fat'))
    };
  }
  function summarizeDay(day, goals) {
    var totals = mealTotals(day.meals);
    var hs = habitStats(day);
    var g = goals || state.goals;
    var waterPct = g.waterMl > 0 ? (day.waterMl / g.waterMl) * 100 : 0;
    var hasData = day.meals.length > 0 || day.waterMl > 0 || hs.done > 0 ||
      day.biometrics.weightKg != null || day.biometrics.sleepHours != null ||
      day.biometrics.energy != null || day.biometrics.workoutDone;
    return {
      date: day.date,
      calories: totals.calories,
      protein: totals.protein,
      carbs: totals.carbs,
      fat: totals.fat,
      waterMl: Math.round(day.waterMl),
      waterGoal: g.waterMl,
      caloriesGoal: g.calorieTarget,
      habitsCompleted: hs.done,
      habitsTotal: hs.total,
      habitPct: round(hs.pct, 1),
      waterPct: round(clamp(waterPct, 0, 150), 1),
      weightKg: day.biometrics.weightKg,
      sleepHours: day.biometrics.sleepHours,
      sleepQuality: day.biometrics.sleepQuality,
      energy: day.biometrics.energy,
      workoutDone: !!day.biometrics.workoutDone,
      workoutType: day.biometrics.workoutType || '',
      noData: !hasData
    };
  }
  function upsertHistory(entry) {
    var idx = -1;
    for (var i = 0; i < state.history.length; i++) {
      if (state.history[i].date === entry.date) { idx = i; break; }
    }
    if (idx >= 0) state.history[idx] = Object.assign({}, state.history[idx], entry);
    else state.history.push(entry);
    state.history.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    if (state.history.length > MAX_HISTORY) state.history = state.history.slice(-MAX_HISTORY);
  }
  function emptyHistory(date) {
    var g = state.goals;
    return {
      date: date, calories: 0, protein: 0, carbs: 0, fat: 0, waterMl: 0,
      waterGoal: g.waterMl, caloriesGoal: g.calorieTarget,
      habitsCompleted: 0,
      habitsTotal: protocolIds(state.today).length + habitList().length,
      habitPct: 0, waterPct: 0,
      weightKg: null, sleepHours: null, sleepQuality: 0, energy: null,
      workoutDone: false, workoutType: '', noData: true
    };
  }
  function rolloverIfNeeded() {
    var t = todayISO();
    if (!state.today || !state.today.date) {
      var blankPrev = deepClone(state);
      state.today = emptyDay(t);
      if (!persist()) { state = blankPrev; return false; }
      return true;
    }
    if (state.today.date === t) return false;
    var previous = deepClone(state);
    var oldDate = state.today.date;
    var entry = summarizeDay(state.today, state.goals);
    entry.archivedAt = new Date().toISOString();
    upsertHistory(entry);
    var cursor = addDays(oldDate, 1);
    var guard = 0;
    while (cursor < t && guard < MAX_HISTORY) {
      var exists = state.history.some(function (h) { return h.date === cursor; });
      if (!exists) state.history.push(emptyHistory(cursor));
      cursor = addDays(cursor, 1);
      guard++;
    }
    state.history.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    state.today = emptyDay(t);
    if (!persist()) { state = previous; return false; }
    return true;
  }
  function touch() {
    if (rolloverIfNeeded()) emit('rollover');
  }

  /* ---------- streak engine ---------- */
  function streakInfo() {
    var map = {};
    state.history.forEach(function (h) { map[h.date] = h; });
    var hs = habitStats(state.today);
    var waterPct = state.goals.waterMl > 0 ? (state.today.waterMl / state.goals.waterMl) * 100 : 0;
    var live = { date: state.today.date, habitPct: hs.pct, waterPct: waterPct };
    map[state.today.date] = live;
    function qualifies(entry) {
      return !!entry && num(entry.habitPct) >= 80 && num(entry.waterPct) >= 80;
    }
    var current = 0;
    var cursor = todayISO();
    if (!qualifies(map[cursor])) cursor = addDays(cursor, -1);
    for (var i = 0; i < MAX_HISTORY; i++) {
      if (!qualifies(map[cursor])) break;
      current++;
      cursor = addDays(cursor, -1);
    }
    var dates = Object.keys(map).filter(function (d) { return qualifies(map[d]); }).sort();
    var best = 0;
    var run = 0;
    var prev = null;
    dates.forEach(function (d) {
      if (prev && d === addDays(prev, 1)) run += 1;
      else run = 1;
      best = Math.max(best, run);
      prev = d;
    });
    return {
      current: current,
      best: best,
      qualifiedToday: qualifies(map[todayISO()]),
      habitPct: round(hs.pct, 0),
      waterPct: round(clamp(waterPct, 0, 999), 0)
    };
  }

  /* ---------- public read API ---------- */
  function latestScan() {
    if (!state.scans.length) return null;
    var sorted = state.scans.slice().sort(function (a, b) {
      return new Date(b.ts || 0) - new Date(a.ts || 0);
    });
    return sorted[0] || null;
  }
  function currentWeight() {
    // The profile is updated on every logged weigh-in, so it is the single source
    // of truth for BMI and nutrition targets; history keeps the trend data.
    return num(state.profile.weightKg, 75);
  }
  function summary() {
    touch();
    var totals = mealTotals(state.today.meals);
    var hs = habitStats(state.today);
    var g = state.goals;
    var waterPct = g.waterMl > 0 ? (state.today.waterMl / g.waterMl) * 100 : 0;
    var caloriePct = g.calorieTarget > 0 ? (totals.calories / g.calorieTarget) * 100 : 0;
    var scan = latestScan();
    var bmi = bmiInfo(currentWeight(), state.profile.heightCm);
    return {
      date: state.today.date,
      formattedDate: formatDateLong(state.today.date),
      calories: totals.calories,
      protein: totals.protein,
      carbs: totals.carbs,
      fat: totals.fat,
      calorieTarget: g.calorieTarget,
      proteinTarget: g.protein,
      carbsTarget: g.carbs,
      fatTarget: g.fat,
      caloriePct: caloriePct,
      proteinPct: g.protein > 0 ? (totals.protein / g.protein) * 100 : 0,
      carbsPct: g.carbs > 0 ? (totals.carbs / g.carbs) * 100 : 0,
      fatPct: g.fat > 0 ? (totals.fat / g.fat) * 100 : 0,
      remainingCalories: Math.max(0, g.calorieTarget - totals.calories),
      remainingProtein: Math.max(0, g.protein - totals.protein),
      waterMl: state.today.waterMl,
      waterGoal: g.waterMl,
      waterPct: waterPct,
      habitsDone: hs.done,
      habitsTotal: hs.total,
      habitPct: hs.pct,
      meals: state.today.meals.slice(),
      streak: streakInfo(),
      scan: scan,
      faceShape: state.profile.faceShape || null,
      bmi: bmi,
      weightKg: currentWeight(),
      profile: deepClone(state.profile),
      goals: deepClone(g)
    };
  }

  function series(days) {
    touch();
    days = days === 30 ? 30 : 7;
    var end = todayISO();
    var histMap = {};
    state.history.forEach(function (h) { histMap[h.date] = h; });
    function entryFor(date) {
      if (date === state.today.date) return summarizeDay(state.today, state.goals);
      return histMap[date] || null;
    }
    var rows = [];
    for (var i = days - 1; i >= 0; i--) {
      var date = addDays(end, -i);
      var e = entryFor(date);
      var row = {
        date: date,
        label: formatDateShort(date),
        calories: e && !e.noData ? e.calories : 0,
        calorieTarget: (e && e.caloriesGoal) || state.goals.calorieTarget,
        water: e && !e.noData ? e.waterMl : 0,
        waterGoal: (e && e.waterGoal) || state.goals.waterMl,
        waterPct: e && !e.noData ? e.waterPct : 0,
        weight: e && e.weightKg != null ? e.weightKg : null,
        sleep: e && e.sleepHours != null ? e.sleepHours : null,
        sleepQuality: e && e.sleepQuality ? e.sleepQuality : null,
        energy: e && e.energy != null ? e.energy : null,
        habits: e && !e.noData ? e.habitPct : 0,
        noData: !e || !!e.noData
      };
      var weights = [];
      for (var j = 0; j < 7; j++) {
        var we = entryFor(addDays(date, -j));
        if (we && we.weightKg != null) weights.push(we.weightKg);
      }
      row.movingAvg = weights.length ? round(weights.reduce(function (a, b) { return a + b; }, 0) / weights.length, 1) : null;
      rows.push(row);
    }
    return rows;
  }

  function recentMeals() { return deepClone(state.recentMeals); }
  function getHistory() { return deepClone(state.history); }
  function getScans() { return deepClone(state.scans); }

  function markDayActive() {
    state.today.archived = false;
    state.today.finishedAt = null;
  }

  /* ---------- mutation API ---------- */
  function addWater(ml) {
    touch();
    ml = Math.round(num(ml, 0));
    if (!(ml > 0) || ml > 4000) return { ok: false, error: 'Enter a water amount between 1 and 4000 ml.' };
    markDayActive();
    state.today.waterMl = clamp(state.today.waterMl + ml, 0, 20000);
    state.today.waterLog.push({ ml: ml, at: new Date().toISOString() });
    if (state.today.waterLog.length > 120) state.today.waterLog = state.today.waterLog.slice(-120);
    if (!persist()) return persistFailed();
    emit('water');
    return { ok: true, waterMl: state.today.waterMl, pct: state.goals.waterMl ? (state.today.waterMl / state.goals.waterMl) * 100 : 0 };
  }
  function undoWater() {
    touch();
    if (state.today.waterMl <= 0) return { ok: false, error: 'There is no water logged today to undo.' };
    var last = state.today.waterLog.pop();
    var ml = last ? num(last.ml, 0) : 250;
    markDayActive();
    state.today.waterMl = Math.max(0, state.today.waterMl - ml);
    if (!persist()) return persistFailed();
    emit('water');
    return { ok: true, waterMl: state.today.waterMl };
  }
  function toggleHabit(id) {
    touch();
    var exists = habitList().some(function (h) { return h.id === id; });
    if (!exists) return { ok: false, error: 'That habit no longer exists.' };
    markDayActive();
    state.today.habits[id] = !state.today.habits[id];
    if (!persist()) return persistFailed();
    emit('habits');
    return { ok: true, done: !!state.today.habits[id], stats: habitStats(state.today) };
  }
  function toggleProtocol(id) {
    touch();
    id = String(id || '');
    if (!id || id.length > 80) return { ok: false, error: 'That protocol step is not valid.' };
    var plan = protocolIds(state.today);
    if (plan.length && plan.indexOf(id) < 0) return { ok: false, error: 'Refresh the protocol before checking that step.' };
    markDayActive();
    state.today.protocol[id] = !state.today.protocol[id];
    if (!persist()) return persistFailed();
    emit('protocol');
    return { ok: true, done: !!state.today.protocol[id], stats: habitStats(state.today) };
  }
  function addCustomHabit(data) {
    data = data || {};
    var label = String(data.label || '').trim().replace(/\s+/g, ' ');
    var period = PERIODS.indexOf(data.period) >= 0 ? data.period : 'daytime';
    if (label.length < 3) return { ok: false, error: 'Habit name must be at least 3 characters.' };
    if (label.length > 70) return { ok: false, error: 'Habit name must be 70 characters or fewer.' };
    var duplicate = habitList().some(function (h) { return h.label.toLowerCase() === label.toLowerCase(); });
    if (duplicate) return { ok: false, error: 'That habit already exists.' };
    if (state.customHabits.length >= 40) return { ok: false, error: 'Custom habit limit reached (40).' };
    var habit = {
      id: 'custom-' + uid(),
      label: label,
      desc: String(data.desc || '').trim().slice(0, 160) || 'Custom protocol',
      period: period
    };
    markDayActive();
    state.customHabits.push(habit);
    if (!persist()) return persistFailed();
    emit('habits');
    return { ok: true, habit: habit };
  }
  function removeCustomHabit(id) {
    touch();
    var before = state.customHabits.length;
    var filtered = state.customHabits.filter(function (h) { return h.id !== id; });
    if (filtered.length === before) return { ok: false, error: 'Only custom habits can be removed.' };
    state.customHabits = filtered;
    delete state.today.habits[id];
    markDayActive();
    if (!persist()) return persistFailed();
    emit('habits');
    return { ok: true };
  }
  function addMeal(data) {
    touch();
    data = data || {};
    var name = String(data.name || '').trim().slice(0, 80);
    if (!name) return { ok: false, error: 'Give the meal a name.' };
    var calories = num(data.calories, 0);
    var protein = num(data.protein, 0);
    var carbs = num(data.carbs, 0);
    var fat = num(data.fat, 0);
    if ([calories, protein, carbs, fat].some(function (v) { return !isFinite(v) || v < 0; })) {
      return { ok: false, error: 'Calories and macros must be positive numbers.' };
    }
    if (calories > 5000) return { ok: false, error: 'Calories per meal cannot exceed 5000.' };
    if (protein > 500 || carbs > 900 || fat > 400) return { ok: false, error: 'One of the macro values is unrealistically high.' };
    var category = ['breakfast', 'lunch', 'dinner', 'snack'].indexOf(data.category) >= 0 ? data.category : 'snack';
    var meal = {
      id: uid(), name: name, category: category,
      calories: Math.round(calories), protein: Math.round(protein),
      carbs: Math.round(carbs), fat: Math.round(fat),
      time: new Date().toISOString()
    };
    markDayActive();
    state.today.meals.push(meal);
    var dedupe = state.recentMeals.filter(function (m) {
      return !(m.name.toLowerCase() === name.toLowerCase() && m.calories === meal.calories && m.protein === meal.protein);
    });
    dedupe.unshift({ name: meal.name, category: meal.category, calories: meal.calories, protein: meal.protein, carbs: meal.carbs, fat: meal.fat });
    state.recentMeals = dedupe.slice(0, 10);
    if (!persist()) return persistFailed();
    emit('meal');
    return { ok: true, meal: meal };
  }
  function deleteMeal(id) {
    touch();
    var before = state.today.meals.length;
    state.today.meals = state.today.meals.filter(function (m) { return m.id !== id; });
    if (state.today.meals.length === before) return { ok: false, error: 'Meal not found.' };
    markDayActive();
    if (!persist()) return persistFailed();
    emit('meal');
    return { ok: true };
  }
  function saveBiometrics(data) {
    touch();
    var b = sanitizeBiometrics(Object.assign({}, state.today.biometrics, data || {}));
    state.today.biometrics = b;
    markDayActive();
    if (b.weightKg != null) state.profile.weightKg = b.weightKg;
    state.goals = computeTargets(state.profile);
    if (!persist()) return persistFailed();
    emit('biometrics');
    return { ok: true, biometrics: b, goals: deepClone(state.goals) };
  }
  function updateProfile(patch) {
    touch();
    patch = patch || {};
    var p = Object.assign({}, state.profile, patch);
    if (['male', 'female', 'other'].indexOf(p.gender) < 0) return { ok: false, error: 'Choose a valid sex for the BMR equation.' };
    var age = Math.round(num(p.age, 0));
    var height = Math.round(num(p.heightCm, 0));
    var weight = num(p.weightKg, 0);
    if (age < 13 || age > 100) return { ok: false, error: 'Age must be between 13 and 100.' };
    if (height < 120 || height > 250) return { ok: false, error: 'Height must be between 120 and 250 cm.' };
    if (weight < 25 || weight > 400) return { ok: false, error: 'Weight must be between 25 and 400 kg.' };
    p.age = age;
    p.heightCm = height;
    p.weightKg = weight;
    p.activity = ACTIVITY_LEVELS[p.activity] ? p.activity : 'moderate';
    if (p.goal === 'cut') p.goal = 'aggressive';
    p.goal = GOALS[p.goal] ? p.goal : 'maintain';
    p.skinType = SKIN_TYPES.indexOf(p.skinType) >= 0 ? p.skinType : 'combination';
    p.skinConcerns = sanitizeEnumArray(p.skinConcerns, SKIN_CONCERNS, 'none');
    p.sleepHours = clamp(num(p.sleepHours, 7.5), 4, 12);
    p.sleepQuality = clamp(Math.round(num(p.sleepQuality, 3)), 0, 5);
    p.waterHabit = WATER_HABITS.indexOf(p.waterHabit) >= 0 ? p.waterHabit : '1-2';
    p.workoutFrequency = WORKOUT_FREQUENCIES.indexOf(p.workoutFrequency) >= 0 ? p.workoutFrequency : '3-4';
    p.dietPreference = sanitizeEnumArray(p.dietPreference, DIET_PREFERENCES, 'none');
    p.experience = EXPERIENCES.indexOf(p.experience) >= 0 ? p.experience : 'beginner';
    if (FACE_SHAPES.indexOf(p.faceShape) < 0) p.faceShape = null;
    p.faceShapeMode = p.faceShapeMode === 'manual' && p.faceShape ? 'manual' : 'auto';
    if (p.faceShapeMode === 'auto') {
      var latest = latestScan();
      p.faceShape = latest && latest.faceShape ? latest.faceShape : null;
    }
    state.profile = p;
    state.goals = computeTargets(p);
    refreshProtocolPlanState();
    if (!persist()) return persistFailed();
    emit('profile');
    return { ok: true, goals: deepClone(state.goals), profile: deepClone(state.profile) };
  }
  function setFaceShape(shape) {
    touch();
    if (shape != null && FACE_SHAPES.indexOf(shape) < 0) return { ok: false, error: 'Unknown face shape.' };
    if (shape == null) {
      var latest = latestScan();
      state.profile.faceShape = latest && latest.faceShape ? latest.faceShape : null;
      state.profile.faceShapeMode = 'auto';
    } else {
      state.profile.faceShape = shape;
      state.profile.faceShapeMode = 'manual';
    }
    refreshProtocolPlanState();
    if (!persist()) return persistFailed();
    emit('face-shape');
    return { ok: true, shape: state.profile.faceShape, mode: state.profile.faceShapeMode };
  }
  function saveScan(scan) {
    if (!scan || typeof scan !== 'object') return { ok: false, error: 'No scan data to save.' };
    var clean = sanitizeScans([Object.assign({}, scan, {
      id: scan.id || uid(),
      ts: scan.ts || new Date().toISOString()
    })])[0];
    if (!clean) return { ok: false, error: 'The scan was incomplete.' };
    state.scans.unshift(clean);
    state.scans = state.scans.slice(0, MAX_SCANS);
    if (clean.faceShape && state.profile.faceShapeMode !== 'manual') {
      state.profile.faceShape = clean.faceShape;
      state.profile.faceShapeMode = 'auto';
    }
    refreshProtocolPlanState();
    if (!persist()) return persistFailed();
    emit('scan');
    return { ok: true, scan: clean, error: null };
  }
  function deleteScan(id) {
    touch();
    var before = state.scans.length;
    state.scans = state.scans.filter(function (s) { return s.id !== id; });
    if (state.scans.length === before) return { ok: false, error: 'Scan not found.' };
    if (state.profile.faceShapeMode === 'auto') {
      var latest = latestScan();
      state.profile.faceShape = latest && latest.faceShape ? latest.faceShape : null;
    }
    refreshProtocolPlanState();
    if (!persist()) return persistFailed();
    emit('scan');
    return { ok: true };
  }
  function finishDay() {
    touch();
    var entry = summarizeDay(state.today, state.goals);
    entry.archivedAt = new Date().toISOString();
    state.today.finishedAt = entry.archivedAt;
    upsertHistory(entry);
    if (!persist()) return persistFailed();
    emit('archive', { entry: entry });
    return { ok: true, entry: entry };
  }

  /* ---------- onboarding ---------- */
  function needsOnboarding() { return !state.onboardingComplete; }

  function completeOnboarding(payload) {
    payload = payload || {};
    var patch = payload.profile || payload;
    var scan = payload.scan || null;
    if (scan) {
      var saved = saveScan(scan);
      if (!saved.ok) return saved;
      if (!patch.faceShape && saved.scan && saved.scan.faceShape) {
        patch.faceShape = saved.scan.faceShape;
        patch.faceShapeMode = 'auto';
      }
    }
    var result = updateProfile(patch);
    if (!result.ok) return result;
    state.onboardingComplete = true;
    state.wrappedSeenDate = null;
    clearOnboardingDraft();
    if (!persist()) return persistFailed();
    emit('onboarding');
    return { ok: true, goals: deepClone(state.goals), profile: deepClone(state.profile) };
  }

  function saveOnboardingDraft(draft) {
    try {
      global.localStorage.setItem(ONBOARDING_DRAFT_KEY, JSON.stringify(draft || {}));
      return { ok: true };
    } catch (e) {
      return { ok: false, error: 'The browser could not save your draft. You can keep going in this tab.' };
    }
  }
  function readOnboardingDraft() {
    try {
      var text = global.localStorage.getItem(ONBOARDING_DRAFT_KEY);
      if (!text) return null;
      var parsed = JSON.parse(text);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch (e) { return null; }
  }
  function clearOnboardingDraft() {
    try { global.localStorage.removeItem(ONBOARDING_DRAFT_KEY); } catch (e) { /* unavailable */ }
  }

  /* ---------- daily wrapped ---------- */
  function wrappedSeenToday() { return state.wrappedSeenDate === todayISO(); }
  function markWrappedSeen() {
    state.wrappedSeenDate = todayISO();
    if (!persist()) return persistFailed();
    emit('wrapped');
    return { ok: true };
  }
  function yesterdayEntry() {
    touch();
    var date = addDays(todayISO(), -1);
    for (var i = 0; i < state.history.length; i++) {
      if (state.history[i].date === date) return deepClone(state.history[i]);
    }
    return null;
  }

  /* ---------- backup / import / reset ---------- */
  function exportPayload() {
    return {
      app: 'Acendmax',
      schema: VERSION,
      exportedAt: new Date().toISOString(),
      data: deepClone(state)
    };
  }
  function downloadBackup() {
    try {
      var payload = JSON.stringify(exportPayload(), null, 2);
      var blob = new Blob([payload], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'acendmax-backup-' + todayISO() + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      return { ok: true, bytes: new Blob([payload]).size };
    } catch (e) {
      return { ok: false, error: 'Your browser blocked the download. Try exporting from a normal (non-private) window.' };
    }
  }
  function unwrapBackup(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      throw new Error('The file is not a JSON object.');
    }
    var data = obj.data && typeof obj.data === 'object' ? obj.data : obj;
    if (!data.profile && !data.today && !data.history) {
      throw new Error('This is not an Acendmax backup: profile, today, and history are all missing.');
    }
    if (data.history != null && !Array.isArray(data.history)) throw new Error('The history field is not a list.');
    if (data.scans != null && !Array.isArray(data.scans)) throw new Error('The scans field is not a list.');
    if (data.today != null && typeof data.today !== 'object') throw new Error('The today field is not an object.');
    return data;
  }
  function validateBackup(obj) {
    var data = unwrapBackup(obj);
    return {
      scans: Array.isArray(data.scans) ? data.scans.length : 0,
      days: Array.isArray(data.history) ? data.history.length : 0,
      customHabits: Array.isArray(data.customHabits) ? data.customHabits.length : 0,
      hasToday: !!data.today,
      hasProfile: !!data.profile,
      exportedAt: obj.exportedAt || null
    };
  }
  function importData(obj) {
    var data = unwrapBackup(obj);
    var previous = state;
    state = ensureState(data);
    if (state.today.date !== todayISO()) {
      var entry = summarizeDay(state.today, state.goals);
      entry.archivedAt = new Date().toISOString();
      upsertHistory(entry);
      state.today = emptyDay(todayISO());
    }
    state.createdAt = state.createdAt || new Date().toISOString();
    if (!persist()) { state = previous; return { ok: false, error: lastError }; }
    emit('import');
    return { ok: true, error: null };
  }
  function updateSettings(patch) {
    if (!patch || typeof patch !== 'object') return { ok: false, error: 'Nothing to update.' };
    var next = Object.assign({}, state.settings, patch);
    state.settings = sanitizeSettings(next, defaultState().settings);
    if (!persist()) return persistFailed();
    emit('settings');
    return { ok: true, settings: deepClone(state.settings) };
  }
  function resetAll() {
    var previous = state;
    state = defaultState();
    clearOnboardingDraft();
    if (!persist()) { state = previous; return { ok: false, error: lastError }; }
    emit('reset');
    return { ok: true };
  }

  /* ---------- subscriptions ---------- */
  function subscribe(callback) {
    if (typeof callback !== 'function') return function () {};
    var handler = function (e) { callback(e.detail || {}); };
    global.addEventListener('acendmax:change', handler);
    return function () { global.removeEventListener('acendmax:change', handler); };
  }

  /* ---------- boot ---------- */
  var initialRaw = readRaw();
  state = ensureState(initialRaw);
  if (!initialRaw) persist();
  else rolloverIfNeeded();

  global.addEventListener('storage', function (e) {
    if (e.key !== KEY && e.key !== null) return;
    var raw = readRaw();
    state = ensureState(raw);
    rolloverIfNeeded();
    emit('external');
  });

  function dateWatch() { if (rolloverIfNeeded()) emit('change', { type: 'rollover' }); }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) dateWatch(); });
  global.addEventListener('focus', dateWatch);
  global.setInterval(dateWatch, 60000);

  global.AppStore = {
    KEY: KEY,
    VERSION: VERSION,
    FACE_SHAPES: FACE_SHAPES.slice(),
    PERIODS: PERIODS.slice(),
    SKIN_TYPES: SKIN_TYPES.slice(),
    SKIN_CONCERNS: SKIN_CONCERNS.slice(),
    WATER_HABITS: WATER_HABITS.slice(),
    WORKOUT_FREQUENCIES: WORKOUT_FREQUENCIES.slice(),
    DIET_PREFERENCES: DIET_PREFERENCES.slice(),
    EXPERIENCES: EXPERIENCES.slice(),
    ACTIVITY_LEVELS: ACTIVITY_LEVELS,
    GOALS: GOALS,
    get: function () { return state; },
    summary: summary,
    series: series,
    habits: function () { return habitList(); },
    habitStats: function () { return habitStats(state.today); },
    toggleHabit: toggleHabit,
    addCustomHabit: addCustomHabit,
    removeCustomHabit: removeCustomHabit,
    addWater: addWater,
    undoWater: undoWater,
    addMeal: addMeal,
    deleteMeal: deleteMeal,
    recentMeals: recentMeals,
    saveBiometrics: saveBiometrics,
    updateProfile: updateProfile,
    setFaceShape: setFaceShape,
    saveScan: saveScan,
    deleteScan: deleteScan,
    toggleProtocol: toggleProtocol,
    setProtocolPlan: setProtocolPlan,
    syncProtocolPlan: syncProtocolPlan,
    needsOnboarding: needsOnboarding,
    completeOnboarding: completeOnboarding,
    saveOnboardingDraft: saveOnboardingDraft,
    readOnboardingDraft: readOnboardingDraft,
    clearOnboardingDraft: clearOnboardingDraft,
    wrappedSeenToday: wrappedSeenToday,
    markWrappedSeen: markWrappedSeen,
    yesterdayEntry: yesterdayEntry,
    latestScan: latestScan,
    getScans: getScans,
    getHistory: getHistory,
    finishDay: finishDay,
    streak: streakInfo,
    bmiInfo: bmiInfo,
    computeTargets: computeTargets,
    exportPayload: exportPayload,
    downloadBackup: downloadBackup,
    validateBackup: validateBackup,
    importData: importData,
    updateSettings: updateSettings,
    resetAll: resetAll,
    subscribe: subscribe,
    formatDateLong: formatDateLong,
    formatDateShort: formatDateShort,
    formatTime: formatTime,
    todayISO: todayISO,
    addDays: addDays,
    uid: uid,
    lastError: function () { return lastError; }
  };
})(window);
