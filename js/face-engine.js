/* ==========================================================================
   Acendmax — Face geometry engine
   MediaPipe FaceLandmarker (478 landmarks) + Euclidean ratios + scoring.
   All processing happens in this browser tab; no image ever leaves the device.
   ========================================================================== */
(function (global) {
  'use strict';

  var TASKS_VERSION = '0.10.14';
  var MODULE_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@' + TASKS_VERSION + '/vision_bundle.mjs';
  var WASM_ROOT = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@' + TASKS_VERSION + '/wasm';
  var MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

  var visionModule = null;
  var fileset = null;
  var imageLandmarker = null;
  var videoLandmarker = null;
  var imageLoading = null;
  var videoLoading = null;
  var lastVisionError = null;

  var L = {
    hairlineTop: 10,
    glabella: 9,
    nasion: 168,
    subnasale: 2,
    noseTip: 1,
    menton: 152,
    rightCanthusOuter: 33,
    rightCanthusInner: 133,
    leftCanthusOuter: 263,
    leftCanthusInner: 362,
    rightUpperLid: 159,
    rightLowerLid: 145,
    leftUpperLid: 386,
    leftLowerLid: 374,
    rightCheek: 234,
    leftCheek: 454,
    rightTemple: 127,
    leftTemple: 356,
    rightGonion: 172,
    leftGonion: 397,
    rightRamus: 132,
    leftRamus: 361,
    rightMouth: 61,
    leftMouth: 291,
    upperLip: 0,
    lowerLip: 17,
    chinLeft: 148,
    chinRight: 377
  };

  var TIERS = [
    { min: 9.3, label: 'Model Tier', blurb: 'Rare geometric harmony across all four indices.' },
    { min: 8.6, label: 'High Tier', blurb: 'Very harmonious proportions and a clearly defined structure.' },
    { min: 7.8, label: 'Harmonious', blurb: 'Strong overall harmony with one area worth refining.' },
    { min: 7.0, label: 'Above Average', blurb: 'Strong baseline with a few improvable angles.' },
    { min: 6.0, label: 'Average', blurb: 'Typical proportions; grooming and leanness move the needle.' },
    { min: 5.0, label: 'Developing', blurb: 'Distinct structure with several improvable angles.' },
    { min: 0, label: 'Foundation', blurb: 'Use the protocol foundations: sleep, body fat, grooming.' }
  ];

  var SHAPE_COPY = {
    Oval: {
      tagline: 'Balanced proportions',
      hair: 'Almost any cut works. Keep balanced volume on top and avoid heavy fringes that hide the forehead.',
      beard: 'Light stubble or a short, shaped beard maintains the natural balance. Keep the neckline defined.',
      glasses: 'Rectangular or wayfarer frames add structure without competing with the oval outline.'
    },
    Square: {
      tagline: 'Strong, angular frame',
      hair: 'Textured fringe, soft layers, or a crop with movement on top to soften the angular corners.',
      beard: 'Short stubble and a softly rounded beard keep the jaw strong but not boxy. Avoid a hard chinstrap.',
      glasses: 'Round or oval frames soften a squared jaw; thin metal frames work well.'
    },
    Rectangle: {
      tagline: 'Long, straight frame',
      hair: 'A side part or medium-length style with width at the sides reduces perceived face length. Avoid tall quiffs.',
      beard: 'Fuller cheek coverage adds width; keep the chin beard short so it does not extend the face.',
      glasses: 'Oversized or round frames with depth break up the vertical length.'
    },
    Round: {
      tagline: 'Soft, curved outline',
      hair: 'High volume on top and tight, faded sides create verticality and angular contrast.',
      beard: 'A defined beard with squared jaw corners adds structure. Keep it close on the cheeks.',
      glasses: 'Angular, rectangular, or geometric frames sharpen a softer outline.'
    },
    Heart: {
      tagline: 'Wide top, tapered chin',
      hair: 'A fringe or medium-length layered cut balances a wider forehead with a narrower chin.',
      beard: 'Light beard along the jaw and chin adds width to the lower third. Avoid heavy chin-only growth.',
      glasses: 'Bottom-heavy or rimless frames draw the eye down; avoid oversized top bars.'
    },
    Diamond: {
      tagline: 'Cheekbone-dominant',
      hair: 'Volume at the forehead and jaw corners balances prominent cheekbones. Avoid tight sides.',
      beard: 'A short beard with squared jaw corners fills the lower face; keep cheek lines low.',
      glasses: 'Cat-eye, oval, or browline frames widen the upper face and soften the cheekbones.'
    }
  };

  /* ---------- geometry helpers ---------- */
  function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }
  function round(n, dp) { var f = Math.pow(10, dp || 0); return Math.round(n * f) / f; }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function angleAt(vertex, a, b) {
    var v1x = a.x - vertex.x, v1y = a.y - vertex.y;
    var v2x = b.x - vertex.x, v2y = b.y - vertex.y;
    var mag = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
    if (!mag) return 0;
    return Math.acos(clamp((v1x * v2x + v1y * v2y) / mag, -1, 1)) * 180 / Math.PI;
  }
  function rollPoints(points, angle, center) {
    var c = Math.cos(-angle), s = Math.sin(-angle);
    return points.map(function (q) {
      var dx = q.x - center.x, dy = q.y - center.y;
      return { x: center.x + dx * c - dy * s, y: center.y + dx * s + dy * c, z: q.z };
    });
  }
  function rangeScore(value, ideal, tolerance, falloff) {
    var d = Math.abs(value - ideal);
    if (d <= tolerance) return 10;
    return clamp(10 - (d - tolerance) * falloff, 1, 10);
  }
  function gauss(value, center, sigma) {
    return Math.exp(-Math.pow((value - center) / sigma, 2));
  }
  function tierFor(score) {
    for (var i = 0; i < TIERS.length; i++) if (score >= TIERS[i].min) return TIERS[i];
    return TIERS[TIERS.length - 1];
  }

  /* ---------- MediaPipe loading ---------- */
  async function loadVision(onStatus) {
    if (visionModule) return visionModule;
    if (onStatus) onStatus({ phase: 'runtime', message: 'Loading MediaPipe vision runtime…' });
    visionModule = await import(MODULE_URL);
    if (onStatus) onStatus({ phase: 'wasm', message: 'Preparing WASM inference engine…' });
    fileset = await visionModule.FilesetResolver.forVisionTasks(WASM_ROOT);
    return visionModule;
  }

  async function createLandmarker(mode, onStatus) {
    var vision = await loadVision(onStatus);
    if (onStatus) onStatus({ phase: 'model', message: 'Loading 478-point face model (≈4 MB)…' });
    var options = {
      baseOptions: {
        modelAssetPath: MODEL_URL,
        delegate: 'GPU'
      },
      runningMode: mode,
      numFaces: 1,
      minFaceDetectionConfidence: 0.35,
      minFacePresenceConfidence: 0.35,
      minTrackingConfidence: 0.35,
      outputFaceBlendshapes: false,
      outputFacialTransformationMatrixes: false
    };
    try {
      return await vision.FaceLandmarker.createFromOptions(fileset, options);
    } catch (gpuError) {
      console.warn('[Acendmax] GPU delegate failed, retrying CPU.', gpuError);
      options.baseOptions.delegate = 'CPU';
      return await vision.FaceLandmarker.createFromOptions(fileset, options);
    }
  }

  async function init(onStatus) {
    if (imageLandmarker) return true;
    if (imageLoading) return imageLoading;
    imageLoading = (async function () {
      try {
        imageLandmarker = await createLandmarker('IMAGE', onStatus);
        if (onStatus) onStatus({ phase: 'ready', message: 'Vision engine ready' });
        return true;
      } catch (e) {
        lastVisionError = e;
        imageLoading = null;
        console.error('[Acendmax] FaceLandmarker failed to initialise', e);
        if (onStatus) onStatus({ phase: 'error', message: 'Could not load the vision model' });
        throw new Error('Could not load the face model. Check your connection, then retry. (' + (e && e.message ? e.message : 'unknown error') + ')');
      }
    })();
    return imageLoading;
  }

  async function ensureVideoMode() {
    if (videoLandmarker) return videoLandmarker;
    if (videoLoading) return videoLoading;
    videoLoading = (async function () {
      try {
        videoLandmarker = await createLandmarker('VIDEO');
        return videoLandmarker;
      } catch (e) {
        videoLoading = null;
        throw e;
      }
    })();
    return videoLoading;
  }

  function isReady() { return !!imageLandmarker; }
  function errorMessage() { return lastVisionError ? String(lastVisionError.message || lastVisionError) : null; }

  /* ---------- frame helpers ---------- */
  function sourceSize(source) {
    var w = source.videoWidth || source.naturalWidth || source.width || 0;
    var h = source.videoHeight || source.naturalHeight || source.height || 0;
    return { w: w, h: h };
  }

  function frameCanvas(source, maxSide) {
    var size = sourceSize(source);
    if (!size.w || !size.h) return null;
    var scale = Math.min(1, (maxSide || 1200) / Math.max(size.w, size.h));
    var canvas = document.createElement('canvas');
    canvas.width = Math.max(2, Math.round(size.w * scale));
    canvas.height = Math.max(2, Math.round(size.h * scale));
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  function boundingBox(points, W, H) {
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    points.forEach(function (p) {
      var x = p.x * W, y = p.y * H;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    });
    return { minX: minX, minY: minY, maxX: maxX, maxY: maxY, width: maxX - minX, height: maxY - minY };
  }

  function measureBrightness(ctx, box, W, H) {
    try {
      var padX = box.width * 0.1, padY = box.height * 0.1;
      var x = Math.max(0, Math.floor(box.minX - padX));
      var y = Math.max(0, Math.floor(box.minY - padY));
      var w = Math.min(W - x, Math.ceil(box.width + padX * 2));
      var h = Math.min(H - y, Math.ceil(box.height + padY * 2));
      if (w < 3 || h < 3) return null;
      var data = ctx.getImageData(x, y, w, h).data;
      var total = 0, count = 0;
      var step = Math.max(4, Math.floor(data.length / 4 / 16000)) * 4;
      for (var i = 0; i < data.length; i += step) {
        total += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
        count++;
      }
      return count ? total / count : null;
    } catch (e) {
      return null;
    }
  }

  /* ---------- the ratio engine ---------- */
  function computeMetrics(landmarks, W, H) {
    var p = landmarks.map(function (l) {
      return { x: l.x * W, y: l.y * H, z: (l.z || 0) * W };
    });
    var eps = 1e-6;

    var cheekMid = { x: (p[L.rightCheek].x + p[L.leftCheek].x) / 2, y: (p[L.rightCheek].y + p[L.leftCheek].y) / 2 };
    var cheekW = Math.max(eps, dist(p[L.rightCheek], p[L.leftCheek]));
    var roll = Math.atan2(p[L.leftCheek].y - p[L.rightCheek].y, p[L.leftCheek].x - p[L.rightCheek].x);
    var rp = rollPoints(p, roll, cheekMid);

    var jawW = Math.max(eps, dist(p[L.rightGonion], p[L.leftGonion]));
    var foreheadW = Math.max(eps, dist(p[L.rightTemple], p[L.leftTemple]));
    var chinW = Math.max(eps, dist(p[L.chinLeft], p[L.chinRight]));
    var faceLen = Math.max(eps, dist(p[L.hairlineTop], p[L.menton]));
    var upperFace = Math.max(eps, Math.abs(rp[L.upperLip].y - rp[L.glabella].y));
    var bizygomatic = cheekW;

    /* --- symmetry --- */
    var midX = (rp[L.nasion].x + rp[L.subnasale].x + rp[L.menton].x) / 3;
    var pairs = [
      [33, 263, 1.0], [133, 362, 1.0], [159, 386, 0.6], [145, 374, 0.6],
      [234, 454, 1.2], [93, 323, 0.7], [172, 397, 1.1], [61, 291, 0.8],
      [0, 17, 0.5], [50, 280, 0.8], [132, 361, 0.7], [58, 288, 0.7],
      [127, 356, 0.9], [129, 358, 0.5], [6, 351, 0.6]
    ];
    var devSum = 0, weightSum = 0;
    pairs.forEach(function (pair) {
      var a = rp[pair[0]], b = rp[pair[1]], w = pair[2];
      var da = Math.abs(a.x - midX) / bizygomatic;
      var db = Math.abs(b.x - midX) / bizygomatic;
      var rel = Math.abs(da - db);
      var dy = Math.abs(a.y - b.y) / faceLen;
      devSum += w * (rel * 0.8 + dy * 1.6);
      weightSum += w;
    });
    var symmetryDev = devSum / Math.max(eps, weightSum);
    var symmetryScore = clamp(10 - symmetryDev * 70, 1, 10);

    /* --- vertical thirds --- */
    var upper = Math.abs(rp[L.glabella].y - rp[L.hairlineTop].y);
    var middle = Math.abs(rp[L.subnasale].y - rp[L.glabella].y);
    var lower = Math.abs(rp[L.menton].y - rp[L.subnasale].y);
    var thirdTotal = Math.max(eps, upper + middle + lower);
    var thirdPct = [upper / thirdTotal, middle / thirdTotal, lower / thirdTotal];
    var thirdDev = thirdPct.reduce(function (t, v) { return t + Math.abs(v - 1 / 3); }, 0);
    // The mesh's trichion estimate sits at the visible forehead edge, so a fringe or
    // hairline can shrink the upper third. Score against a forgiving tolerance rather
    // than pretending the landmark is an anthropometric trichion.
    var thirdsScore = clamp(10 - thirdDev * 16, 1, 10);

    /* --- eyes --- */
    function tiltFor(lateralIdx, medialIdx) {
      var lat = rp[lateralIdx], med = rp[medialIdx];
      var dx = Math.max(eps, Math.abs(lat.x - med.x));
      return Math.atan2(-(lat.y - med.y), dx) * 180 / Math.PI;
    }
    var tiltRight = tiltFor(L.rightCanthusOuter, L.rightCanthusInner);
    var tiltLeft = tiltFor(L.leftCanthusOuter, L.leftCanthusInner);
    var canthalTilt = (tiltRight + tiltLeft) / 2;

    var irisCenter = function (start) {
      var sx = 0, sy = 0, n = 0;
      for (var i = start; i < start + 5; i++) {
        if (p[i]) { sx += p[i].x; sy += p[i].y; n++; }
      }
      return n ? { x: sx / n, y: sy / n } : null;
    };
    var pupilA = p.length >= 478 ? irisCenter(468) : null;
    var pupilB = p.length >= 478 ? irisCenter(473) : null;
    var ipd = pupilA && pupilB ? dist(pupilA, pupilB) : (function () {
      var right = { x: (p[33].x + p[133].x) / 2, y: (p[33].y + p[133].y) / 2 };
      var left = { x: (p[263].x + p[362].x) / 2, y: (p[263].y + p[362].y) / 2 };
      return dist(right, left);
    })();
    var ipdRatio = ipd / bizygomatic;

    var tiltScore;
    if (canthalTilt >= 3 && canthalTilt <= 9) tiltScore = 8.6 + (1 - Math.abs(canthalTilt - 6) / 3) * 1.4;
    else if (canthalTilt > 9) tiltScore = Math.max(6.5, 10 - (canthalTilt - 9) * 0.7);
    else if (canthalTilt >= 0) tiltScore = 6.4 + canthalTilt * 0.73;
    else tiltScore = Math.max(2.5, 6.4 + canthalTilt * 0.95);
    var ipdScore = clamp(10 - Math.abs(ipdRatio - 0.457) * 55, 3, 10);
    var eyeScore = clamp(tiltScore * 0.68 + ipdScore * 0.32, 1, 10);

    var eyeAspectRight = Math.abs(rp[L.rightUpperLid].y - rp[L.rightLowerLid].y) / Math.max(eps, Math.abs(rp[L.rightCanthusOuter].x - rp[L.rightCanthusInner].x));
    var eyeAspectLeft = Math.abs(rp[L.leftUpperLid].y - rp[L.leftLowerLid].y) / Math.max(eps, Math.abs(rp[L.leftCanthusOuter].x - rp[L.leftCanthusInner].x));

    /* --- jaw --- */
    var fwhr = bizygomatic / upperFace;
    var jawRatio = jawW / bizygomatic;
    var gonialRight = angleAt(rp[L.rightGonion], rp[L.rightRamus], rp[L.menton]);
    var gonialLeft = angleAt(rp[L.leftGonion], rp[L.leftRamus], rp[L.menton]);
    var gonialAngle = (gonialRight + gonialLeft) / 2;

    var jawWidthScore = rangeScore(jawRatio, 0.79, 0.055, 28);
    var fwhrScore = rangeScore(fwhr, 1.9, 0.12, 12);
    // The landmark "gonial" angle uses the jaw corner, ramus point and chin; it runs
    // wider than a clinical gonial angle, so it is reported as a proxy and excluded
    // from the score. Jaw width ratio and fWHR carry the measured jaw score.
    var gonialScore = rangeScore(gonialAngle, 123, 6, 0.35);
    var jawScore = clamp(jawWidthScore * 0.55 + fwhrScore * 0.45, 1, 10);

    /* --- composite --- */
    var overall = clamp(symmetryScore * 0.30 + thirdsScore * 0.20 + eyeScore * 0.25 + jawScore * 0.25, 1, 10);
    var tier = tierFor(overall);

    /* --- face shape classification --- */
    var lengthRatio = faceLen / bizygomatic;
    var foreheadRatio = foreheadW / bizygomatic;
    var jawToCheek = jawW / bizygomatic;
    var chinToCheek = chinW / bizygomatic;
    var shapeScores = {
      Oval: gauss(lengthRatio, 1.42, 0.10) * 1.25 + gauss(foreheadRatio, 0.91, 0.07) + gauss(jawToCheek, 0.79, 0.08) + gauss(chinToCheek, 0.47, 0.12) * 0.5,
      Round: gauss(lengthRatio, 1.27, 0.08) * 1.5 + gauss(foreheadRatio, 0.92, 0.06) + gauss(jawToCheek, 0.87, 0.07) + gauss(chinToCheek, 0.56, 0.1) * 0.5,
      Square: gauss(lengthRatio, 1.37, 0.10) * 1.2 + gauss(foreheadRatio, 0.95, 0.05) + gauss(jawToCheek, 0.94, 0.06) + gauss(chinToCheek, 0.6, 0.1) * 0.6,
      Rectangle: gauss(lengthRatio, 1.62, 0.11) * 1.5 + gauss(foreheadRatio, 0.93, 0.06) + gauss(jawToCheek, 0.88, 0.07) + gauss(chinToCheek, 0.55, 0.1) * 0.4,
      Heart: gauss(lengthRatio, 1.41, 0.11) + gauss(foreheadRatio, 1.02, 0.05) + gauss(jawToCheek, 0.73, 0.07) * 1.4 + gauss(chinToCheek, 0.4, 0.09) * 0.6,
      Diamond: gauss(lengthRatio, 1.48, 0.11) + gauss(foreheadRatio, 0.84, 0.055) * 1.3 + gauss(jawToCheek, 0.72, 0.06) * 1.3 + gauss(chinToCheek, 0.4, 0.09) * 0.6
    };
    var ranked = Object.keys(shapeScores).sort(function (a, b) { return shapeScores[b] - shapeScores[a]; });
    var faceShape = ranked[0];
    var margin = shapeScores[ranked[0]] - shapeScores[ranked[1]];
    var shapeConfidence = Math.round(clamp(52 + margin * 70, 52, 88));

    var metrics = {
      overall: round(overall, 1),
      tier: tier.label,
      tierBlurb: tier.blurb,
      symmetry: round(symmetryScore, 1),
      symmetryDeviationPct: round(symmetryDev * 100, 2),
      thirds: round(thirdsScore, 1),
      upperPct: round(thirdPct[0] * 100, 1),
      middlePct: round(thirdPct[1] * 100, 1),
      lowerPct: round(thirdPct[2] * 100, 1),
      eyes: round(eyeScore, 1),
      canthalTilt: round(canthalTilt, 1),
      canthalLabel: Math.abs(canthalTilt) < 0.6 ? 'Neutral' : canthalTilt > 0 ? 'Positive' : 'Negative',
      tiltRight: round(tiltRight, 1),
      tiltLeft: round(tiltLeft, 1),
      ipdRatio: round(ipdRatio, 3),
      ipdPx: Math.round(ipd),
      eyeAspect: round((eyeAspectRight + eyeAspectLeft) / 2, 2),
      jaw: round(jawScore, 1),
      jawRatio: round(jawRatio, 3),
      fwhr: round(fwhr, 2),
      gonialAngle: round(gonialAngle, 1),
      jawWidthScore: round(jawWidthScore, 1),
      fwhrScore: round(fwhrScore, 1),
      gonialScore: round(gonialScore, 1),
      faceShape: faceShape,
      shapeConfidence: shapeConfidence,
      shapeScores: Object.keys(shapeScores).reduce(function (o, k) { o[k] = round(shapeScores[k], 2); return o; }, {}),
      raw: {
        faceWidthPx: Math.round(bizygomatic),
        jawWidthPx: Math.round(jawW),
        foreheadWidthPx: Math.round(foreheadW),
        chinWidthPx: Math.round(chinW),
        faceLengthPx: Math.round(faceLen),
        upperThirdPx: Math.round(upper),
        middleThirdPx: Math.round(middle),
        lowerThirdPx: Math.round(lower),
        cheekToJaw: round(jawToCheek, 3),
        cheekToForehead: round(foreheadRatio, 3),
        lengthToWidth: round(lengthRatio, 3),
        headRollDeg: round(roll * 180 / Math.PI, 2)
      }
    };
    return { metrics: metrics, points: p, rolledPoints: rp, cheekMid: cheekMid, roll: roll, cheekW: cheekW };
  }

  function buildFeedback(metrics) {
    var ordered = [
      { key: 'symmetry', score: metrics.symmetry },
      { key: 'thirds', score: metrics.thirds },
      { key: 'eyes', score: metrics.eyes },
      { key: 'jaw', score: metrics.jaw }
    ].sort(function (a, b) { return a.score - b.score; });
    var tips = [];
    var lowest = ordered[0].key;
    var copy = {
      symmetry: {
        title: 'Balance the left–right read',
        body: 'Sleep on alternating sides, chew evenly, and keep the camera square to your face. Small asymmetries are normal — angle and lens distortion amplify them in photos.'
      },
      thirds: {
        title: 'Tune the vertical thirds',
        body: 'A fringe or layered top can shorten a long upper third; a full beard adds visual height to a short lower third. Brow shape and hairline styling change perceived thirds more than any cream.'
      },
      eyes: {
        title: 'Open up the eye area',
        body: 'Prioritise sleep, keep sodium consistent, and use a cool compress for puffiness. Positive canthal tilt is genetic — brow shaping, lash care, and well-fitted glasses are the honest levers.'
      },
      jaw: {
        title: 'Sharpen the jawline',
        body: 'The fastest visible change is a modest reduction in body fat. Add chin tucks, tongue posture, and a defined beard line. Chewing hard foods supports masseter tone but will not change bone.'
      }
    };
    tips.push(Object.assign({ tag: 'Priority · ' + Math.round(ordered[0].score * 10) / 10 + '/10' }, copy[lowest]));
    var shape = SHAPE_COPY[metrics.faceShape] || SHAPE_COPY.Oval;
    tips.push({
      tag: metrics.faceShape + ' shape',
      title: 'Groom for your outline',
      body: shape.hair + ' ' + shape.beard
    });
    tips.push({
      tag: 'Highest leverage',
      title: 'Sleep, protein, and body fat',
      body: 'No topical beats 7.5–9 hours of sleep, 1.8–2.2 g/kg protein, and a consistent calorie target. Those three change the face more than any single product.'
    });
    return tips;
  }

  function qualityReport(landmarks, W, H, box, brightness) {
    var warnings = [];
    var yaw = null, rollDeg = null;
    try {
      var p = landmarks.map(function (l) { return { x: l.x * W, y: l.y * H }; });
      var cheekMid = { x: (p[234].x + p[454].x) / 2, y: (p[234].y + p[454].y) / 2 };
      var cheekW = Math.max(1, dist(p[234], p[454]));
      yaw = Math.abs((p[1].x - cheekMid.x) / cheekW) * 100;
      rollDeg = Math.abs(Math.atan2(p[454].y - p[234].y, p[454].x - p[234].x) * 180 / Math.PI);
      if (yaw > 7) warnings.push('Your head is turned — a front-facing shot gives truer symmetry.');
      if (rollDeg > 5) warnings.push('Your head is tilted — keep your eyes level with the camera.');
      var faceRatio = box.height / H;
      if (faceRatio < 0.3) warnings.push('Move closer to the camera for a more precise read.');
      if (faceRatio > 0.94) warnings.push('The face fills the frame — step back slightly.');
    } catch (e) { /* partial landmarks */ }
    if (brightness != null) {
      if (brightness < 55) warnings.push('The photo is dark — face even, soft light toward the camera.');
      if (brightness > 218) warnings.push('The photo is overexposed — avoid direct sunlight or flash.');
    }
    var score = clamp(100 - warnings.length * 16, 35, 100);
    return {
      score: Math.round(score),
      warnings: warnings.slice(0, 3),
      brightness: brightness == null ? null : Math.round(brightness),
      yawPct: yaw == null ? null : round(yaw, 1),
      rollDeg: rollDeg == null ? null : round(rollDeg, 1)
    };
  }

  /* ---------- analysis ---------- */
  function prepareResult(frame, detection, sourceKind) {
    var lms = detection.faceLandmarks && detection.faceLandmarks[0];
    if (!lms || lms.length < 468) {
      return { ok: false, error: 'no-face', message: 'No face detected. Please upload a clear, front-facing photo in good lighting.' };
    }
    var W = frame.width, H = frame.height;
    var box = boundingBox(lms, W, H);
    var brightness = measureBrightness(frame.getContext('2d', { willReadFrequently: true }), box, W, H);
    var computed;
    try {
      computed = computeMetrics(lms, W, H);
    } catch (e) {
      console.error('[Acendmax] Ratio computation failed', e);
      return { ok: false, error: 'geometry', message: 'The face was found, but the geometry could not be measured. Try a sharper, front-facing photo.' };
    }
    var metrics = computed.metrics;
    var quality = qualityReport(lms, W, H, box, brightness);
    var feedback = buildFeedback(metrics);
    return {
      ok: true,
      version: 1,
      timestamp: new Date().toISOString(),
      source: sourceKind || 'upload',
      width: W,
      height: H,
      landmarks: lms,
      metrics: metrics,
      feedback: feedback,
      quality: quality,
      shapeCopy: SHAPE_COPY[metrics.faceShape] || SHAPE_COPY.Oval
    };
  }

  async function analyze(source, options) {
    options = options || {};
    if (!source) return { ok: false, error: 'source', message: 'No image was provided.' };
    try {
      await init(options.onStatus);
    } catch (e) {
      return { ok: false, error: 'model', message: e.message || 'The vision engine could not load.' };
    }
    var frame = frameCanvas(source, options.maxSide || 1100);
    if (!frame) return { ok: false, error: 'source', message: 'That image could not be read. Try a JPG, PNG, or WebP photo.' };
    try {
      var detection = imageLandmarker.detect(frame);
      return prepareResult(frame, detection, options.source || 'upload');
    } catch (e) {
      console.error('[Acendmax] detect failed', e);
      return { ok: false, error: 'detect', message: 'Face detection failed. Please try again with a clear, front-facing photo.' };
    }
  }

  async function detectVideo(video) {
    if (!video || video.readyState < 2 || !video.videoWidth) return { landmarks: null };
    try {
      var lm = await ensureVideoMode();
      var ts = performance.now();
      if (lastVideoTs >= ts) ts = lastVideoTs + 0.01;
      lastVideoTs = ts;
      var result = lm.detectForVideo(video, ts);
      return { landmarks: result && result.faceLandmarks && result.faceLandmarks[0] ? result.faceLandmarks[0] : null };
    } catch (e) {
      return { landmarks: null, error: e };
    }
  }
  var lastVideoTs = 0;

  function loadImageFile(file) {
    return new Promise(function (resolve, reject) {
      if (!file) { reject(new Error('No file selected.')); return; }
      if (!/^image\//.test(file.type)) { reject(new Error('That file is not an image. Use a JPG, PNG, or WebP.')); return; }
      if (file.size > 20 * 1024 * 1024) { reject(new Error('That image is larger than 20 MB. Use a smaller photo.')); return; }
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.decoding = 'async';
      img.onload = function () {
        URL.revokeObjectURL(url);
        if (!img.naturalWidth || !img.naturalHeight) { reject(new Error('The image is empty or unreadable.')); return; }
        resolve(img);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('That image could not be decoded. Try a different JPG or PNG.'));
      };
      img.src = url;
    });
  }

  /* ---------- canvas drawing ---------- */
  function connections() {
    var out = { tesselation: [], contours: [], oval: [], lips: [] };
    try {
      var FL = visionModule && visionModule.FaceLandmarker;
      if (!FL) return out;
      out.tesselation = FL.FACE_LANDMARKS_TESSELATION || [];
      out.contours = FL.FACE_LANDMARKS_CONTOURS || [];
      out.oval = FL.FACE_LANDMARKS_FACE_OVAL || [];
      out.lips = FL.FACE_LANDMARKS_LIPS || [];
    } catch (e) { /* drawing falls back to points */ }
    return out;
  }

  function strokeConnections(ctx, lms, list, W, H, color, width) {
    if (!list || !list.length) return;
    ctx.beginPath();
    for (var i = 0; i < list.length; i++) {
      var seg = list[i];
      var a = lms[seg.start], b = lms[seg.end];
      if (!a || !b) continue;
      ctx.moveTo(a.x * W, a.y * H);
      ctx.lineTo(b.x * W, b.y * H);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  function drawMesh(ctx, lms, W, H) {
    var c = connections();
    var unit = Math.max(0.5, W / 900);
    if (c.tesselation.length) {
      strokeConnections(ctx, lms, c.tesselation, W, H, 'rgba(147,164,238,0.12)', 0.55 * unit);
    }
    strokeConnections(ctx, lms, c.contours.concat(c.oval), W, H, 'rgba(147,164,238,0.62)', 1.05 * unit);
    strokeConnections(ctx, lms, c.lips, W, H, 'rgba(231,118,94,0.8)', 1.1 * unit);
    var featurePoints = [1, 2, 9, 10, 152, 33, 133, 159, 145, 263, 362, 386, 374, 61, 291, 0, 17, 234, 454, 127, 356, 172, 397];
    for (var i = 0; i < featurePoints.length; i++) {
      var p = lms[featurePoints[i]];
      if (!p) continue;
      ctx.beginPath();
      ctx.arc(p.x * W, p.y * H, 2.1 * unit, 0, Math.PI * 2);
      ctx.fillStyle = '#fbfcf6';
      ctx.fill();
      ctx.strokeStyle = 'rgba(16,20,15,0.85)';
      ctx.lineWidth = 0.7 * unit;
      ctx.stroke();
    }
  }

  function drawProportions(ctx, lms, W, H) {
    var unit = Math.max(0.6, W / 900);
    function pt(i) { return { x: lms[i].x * W, y: lms[i].y * H }; }
    var p10 = pt(10), p9 = pt(9), p2 = pt(2), p152 = pt(152), p168 = pt(168);
    var bbox = boundingBox(lms, W, H);
    var left = bbox.minX - bbox.width * 0.04;
    var right = bbox.maxX + bbox.width * 0.04;

    ctx.save();
    ctx.setLineDash([5 * unit, 5 * unit]);
    ctx.strokeStyle = 'rgba(251,252,246,0.4)';
    ctx.lineWidth = 1 * unit;
    ctx.beginPath();
    ctx.moveTo(p168.x, bbox.minY - 6);
    ctx.lineTo(p152.x, bbox.maxY + 6);
    ctx.stroke();
    ctx.setLineDash([]);

    var thirds = [
      { y: p10.y, label: 'Trichion', color: 'rgba(231,118,94,0.6)' },
      { y: p9.y, label: 'Glabella', color: 'rgba(231,118,94,0.8)' },
      { y: p2.y, label: 'Subnasale', color: 'rgba(231,118,94,0.8)' },
      { y: p152.y, label: 'Menton', color: 'rgba(231,118,94,0.6)' }
    ];
    ctx.font = '600 ' + Math.round(8 * unit) + 'px Archivo, sans-serif';
    thirds.forEach(function (line) {
      ctx.beginPath();
      ctx.moveTo(left, line.y);
      ctx.lineTo(right, line.y);
      ctx.strokeStyle = line.color;
      ctx.lineWidth = 1 * unit;
      ctx.stroke();
      ctx.fillStyle = 'rgba(231,161,110,0.8)';
      ctx.save();
      ctx.translate(left - 4 * unit, line.y - 3 * unit);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(line.label, 0, 0);
      ctx.restore();
    });

    ctx.strokeStyle = 'rgba(147,164,238,0.9)';
    ctx.lineWidth = 1.2 * unit;
    ctx.beginPath();
    ctx.moveTo(pt(234).x, pt(234).y);
    ctx.lineTo(pt(454).x, pt(454).y);
    ctx.stroke();
    ctx.fillStyle = 'rgba(191,203,250,0.9)';
    ctx.beginPath(); ctx.arc(pt(234).x, pt(234).y, 2.6 * unit, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(pt(454).x, pt(454).y, 2.6 * unit, 0, Math.PI * 2); ctx.fill();

    ctx.strokeStyle = 'rgba(231,118,94,0.9)';
    ctx.beginPath();
    ctx.moveTo(pt(172).x, pt(172).y);
    ctx.lineTo(pt(397).x, pt(397).y);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(143,163,139,0.95)';
    ctx.lineWidth = 1.2 * unit;
    [[33, 133], [362, 263]].forEach(function (pair) {
      ctx.beginPath();
      ctx.moveTo(pt(pair[0]).x, pt(pair[0]).y);
      ctx.lineTo(pt(pair[1]).x, pt(pair[1]).y);
      ctx.stroke();
    });

    ctx.strokeStyle = 'rgba(231,177,96,0.85)';
    ctx.lineWidth = 1.1 * unit;
    [[172, 132, 152], [397, 361, 152]].forEach(function (triple) {
      var v = pt(triple[0]), a = pt(triple[1]), b = pt(triple[2]);
      ctx.beginPath(); ctx.moveTo(v.x, v.y); ctx.lineTo(a.x, a.y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(v.x, v.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      var start = Math.atan2(a.y - v.y, a.x - v.x);
      var end = Math.atan2(b.y - v.y, b.x - v.x);
      ctx.beginPath();
      ctx.arc(v.x, v.y, 26 * unit, Math.min(start, end), Math.max(start, end));
      ctx.strokeStyle = 'rgba(231,177,96,0.55)';
      ctx.stroke();
    });
    ctx.restore();
  }

  function drawOverlay(canvas, source, analysis, layers) {
    if (!canvas) return;
    layers = Object.assign({ photo: true, mesh: true, proportions: false }, layers || {});
    var W = analysis && analysis.width ? analysis.width : (sourceSize(source).w || 800);
    var H = analysis && analysis.height ? analysis.height : (sourceSize(source).h || 1000);
    if (!W || !H) return;
    canvas.width = W;
    canvas.height = H;
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    if (layers.photo && source) {
      try { ctx.drawImage(source, 0, 0, W, H); } catch (e) { /* tainted or not ready */ }
    } else {
      ctx.fillStyle = '#10140f';
      ctx.fillRect(0, 0, W, H);
    }
    if (analysis && analysis.landmarks && analysis.landmarks.length) {
      if (layers.mesh) drawMesh(ctx, analysis.landmarks, W, H);
      if (layers.proportions) drawProportions(ctx, analysis.landmarks, W, H);
    }
  }

  function drawPreview(canvas, source) {
    if (!canvas || !source) return;
    var size = sourceSize(source);
    if (!size.w || !size.h) return;
    var scale = Math.min(1, 1100 / Math.max(size.w, size.h));
    canvas.width = Math.round(size.w * scale);
    canvas.height = Math.round(size.h * scale);
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  }

  function drawVideoMesh(canvas, video, landmarks) {
    if (!canvas || !video) return;
    var W = video.videoWidth, H = video.videoHeight;
    if (!W || !H) return;
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    if (!landmarks) return;
    var c = connections();
    var unit = Math.max(0.55, W / 900);
    strokeConnections(ctx, landmarks, (c.contours || []).concat(c.oval || []), W, H, 'rgba(147,164,238,0.55)', 1.2 * unit);
    ctx.fillStyle = 'rgba(251,252,246,0.78)';
    [1, 33, 133, 263, 362, 152, 10, 234, 454].forEach(function (idx) {
      var p = landmarks[idx];
      if (!p) return;
      ctx.beginPath();
      ctx.arc(p.x * W, p.y * H, 2 * unit, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  function createThumbnail(source, analysis, size) {
    try {
      size = size || 320;
      var frame = frameCanvas(source, 960);
      if (!frame) return null;
      var W = frame.width, H = frame.height;
      var cropX = 0, cropY = 0, cropSize = Math.min(W, H);
      if (analysis && analysis.landmarks && analysis.landmarks.length) {
        var box = boundingBox(analysis.landmarks, W, H);
        cropSize = Math.max(box.width, box.height) * 1.45;
        cropSize = Math.min(cropSize, Math.min(W, H));
        cropX = (box.minX + box.maxX) / 2 - cropSize / 2;
        cropY = (box.minY + box.maxY) / 2 - cropSize / 2;
      } else {
        cropX = (W - cropSize) / 2;
        cropY = (H - cropSize) / 2;
      }
      cropX = clamp(cropX, 0, Math.max(0, W - cropSize));
      cropY = clamp(cropY, 0, Math.max(0, H - cropSize));
      var off = document.createElement('canvas');
      off.width = size; off.height = size;
      var ctx = off.getContext('2d');
      ctx.fillStyle = '#10140f';
      ctx.fillRect(0, 0, size, size);
      ctx.drawImage(frame, cropX, cropY, cropSize, cropSize, 0, 0, size, size);
      return off.toDataURL('image/jpeg', 0.72);
    } catch (e) {
      console.warn('[Acendmax] thumbnail failed', e);
      return null;
    }
  }

  global.FaceEngine = {
    init: init,
    isReady: isReady,
    errorMessage: errorMessage,
    analyze: analyze,
    detectVideo: detectVideo,
    loadImageFile: loadImageFile,
    drawOverlay: drawOverlay,
    drawPreview: drawPreview,
    drawVideoMesh: drawVideoMesh,
    createThumbnail: createThumbnail,
    computeMetrics: computeMetrics,
    SHAPE_COPY: SHAPE_COPY,
    TIERS: TIERS,
    MODEL_URL: MODEL_URL,
    _debug: { sourceSize: sourceSize, frameCanvas: frameCanvas, boundingBox: boundingBox, connections: connections }
  };
})(window);
