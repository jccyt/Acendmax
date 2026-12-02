/* ==========================================================================
   Acendmax — Analytics charts (Chart.js 4)
   7 / 30-day weight, calories, hydration, and sleep/energy visualisations.
   ========================================================================== */
(function (global) {
  'use strict';

  var instances = {};
  var currentRange = 7;

  var COLORS = {
    emerald: '#70856f',
    emeraldLight: '#8fa38b',
    cyan: '#2548c8',
    cyanLight: '#5471e8',
    violet: '#cf4b2e',
    violetLight: '#e7765e',
    amber: '#a97723',
    rose: '#a63c44',
    grid: 'rgba(25,29,24,0.09)',
    tick: '#626b60',
    text: '#3f473e',
    paper: '#f5f6ef'
  };

  function ready() {
    return typeof global.Chart !== 'undefined' && typeof global.AppStore !== 'undefined';
  }

  function applyDefaults() {
    if (!ready()) return;
    var C = global.Chart;
    C.defaults.font.family = 'Archivo, ui-sans-serif, system-ui, sans-serif';
    C.defaults.font.size = 10;
    C.defaults.color = COLORS.tick;
    C.defaults.animation.duration = 650;
    C.defaults.animation.easing = 'easeOutQuart';
    C.defaults.plugins.legend.display = false;
    C.defaults.maintainAspectRatio = false;
  }

  function baseScales(extra) {
    var scales = {
      x: {
        grid: { display: false, drawBorder: false },
        border: { display: false },
        ticks: {
          color: COLORS.tick,
          font: { size: 9, family: 'Archivo, sans-serif' },
          maxRotation: 0,
          autoSkip: true,
          maxTicksLimit: currentRange === 30 ? 7 : 7
        }
      },
      y: {
        beginAtZero: false,
        grid: { color: COLORS.grid, drawBorder: false },
        border: { display: false },
        ticks: {
          color: COLORS.tick,
          font: { size: 9, family: 'Archivo, sans-serif' },
          maxTicksLimit: 5,
          padding: 4
        }
      }
    };
    return Object.assign(scales, extra || {});
  }

  function tooltipConfig(extraCallbacks) {
    return {
      enabled: true,
      backgroundColor: 'rgba(25,29,24,0.97)',
      borderColor: 'rgba(245,246,239,0.18)',
      borderWidth: 1,
      titleColor: '#f5f6ef',
      bodyColor: '#d8ddd2',
      titleFont: { family: 'Archivo', size: 11, weight: '600' },
      bodyFont: { family: 'Archivo', size: 10 },
      padding: 11,
      cornerRadius: 2,
      displayColors: false,
      caretSize: 5,
      callbacks: extraCallbacks || {}
    };
  }

  function el(id) { return document.getElementById(id); }

  function setEmpty(id, isEmpty, text) {
    var canvas = el(id);
    if (!canvas) return;
    var empty = el(id + '-empty');
    if (empty) {
      empty.hidden = !isEmpty;
      if (text) {
        var p = empty.querySelector('[data-empty-text]');
        if (p) p.textContent = text;
      }
    }
    canvas.style.opacity = isEmpty ? '0.15' : '1';
  }

  function destroy(id) {
    if (instances[id]) {
      try { instances[id].destroy(); } catch (e) { /* already gone */ }
      delete instances[id];
    }
  }

  function make(id, config) {
    var canvas = el(id);
    if (!canvas) return null;
    destroy(id);
    try {
      instances[id] = new global.Chart(canvas.getContext('2d'), config);
      return instances[id];
    } catch (e) {
      console.warn('[Acendmax charts] failed to render', id, e);
      return null;
    }
  }

  function gradient(ctx, top, bottom, height) {
    var g = ctx.createLinearGradient(0, 0, 0, height || 220);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    return g;
  }

  /* ---------- chart renderers ---------- */
  function renderWeight(rows) {
    var canvas = el('weightChart');
    if (!canvas) return;
    if (!ready()) return;
    var ctx = canvas.getContext('2d');
    var points = rows.filter(function (r) { return r.weight != null; });
    var isEmpty = points.length === 0;
    setEmpty('weightChart', isEmpty, 'Log your morning weight on a few days to unlock the trend and 7-day moving average.');

    var values = points.map(function (p) { return p.weight; }).concat(points.map(function (p) { return p.movingAvg; }).filter(function (v) { return v != null; }));
    var min = values.length ? Math.min.apply(null, values) : 60;
    var max = values.length ? Math.max.apply(null, values) : 90;
    var pad = Math.max(0.6, (max - min) * 0.25);
    var suggestedMin = Math.floor((min - pad) * 2) / 2;
    var suggestedMax = Math.ceil((max + pad) * 2) / 2;

    make('weightChart', {
      type: 'line',
      data: {
        labels: rows.map(function (r) { return r.label; }),
        datasets: [
          {
            label: 'Daily weight',
            data: rows.map(function (r) { return r.weight; }),
            borderColor: COLORS.cyanLight,
            backgroundColor: gradient(ctx, 'rgba(37,72,200,0.16)', 'rgba(37,72,200,0)', 230),
            borderWidth: 2,
            fill: true,
            tension: 0.35,
            pointRadius: 2.5,
            pointHoverRadius: 5,
            pointBackgroundColor: COLORS.paper,
            pointBorderColor: COLORS.cyanLight,
            pointBorderWidth: 1.5,
            spanGaps: true
          },
          {
            label: '7-day average',
            data: rows.map(function (r) { return r.movingAvg; }),
            borderColor: COLORS.violetLight,
            borderWidth: 1.5,
            borderDash: [5, 4],
            fill: false,
            tension: 0.35,
            pointRadius: 0,
            pointHoverRadius: 3,
            spanGaps: true
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: tooltipConfig({
            label: function (c) { return ' ' + c.dataset.label + ': ' + (c.parsed.y == null ? '—' : c.parsed.y.toFixed(1) + ' kg'); }
          })
        },
        scales: baseScales({
          y: {
            suggestedMin: suggestedMin,
            suggestedMax: suggestedMax,
            grid: { color: COLORS.grid, drawBorder: false },
            border: { display: false },
            ticks: { color: COLORS.tick, font: { size: 9, family: 'Archivo, sans-serif' }, maxTicksLimit: 5, padding: 4, callback: function (v) { return v + ''; } }
          }
        })
      }
    });
  }

  function renderCalories(rows) {
    if (!ready() || !el('calorieChart')) return;
    var withFood = rows.filter(function (r) { return !r.noData; });
    setEmpty('calorieChart', withFood.length === 0, 'Log a meal to compare intake against your daily calorie target.');
    var targets = rows.map(function (r) { return r.calorieTarget; });
    make('calorieChart', {
      type: 'bar',
      data: {
        labels: rows.map(function (r) { return r.label; }),
        datasets: [
          {
            label: 'Calories',
            data: rows.map(function (r) { return r.calories; }),
            backgroundColor: rows.map(function (r) {
              if (r.calories === 0) return 'rgba(25,29,24,0.06)';
              return r.calories > r.calorieTarget * 1.08 ? 'rgba(169,119,35,0.42)' : 'rgba(112,133,111,0.42)';
            }),
            hoverBackgroundColor: rows.map(function (r) {
              if (r.calories === 0) return 'rgba(25,29,24,0.1)';
              return r.calories > r.calorieTarget * 1.08 ? 'rgba(169,119,35,0.68)' : 'rgba(112,133,111,0.68)';
            }),
            borderColor: rows.map(function (r) {
              return r.calories > r.calorieTarget * 1.08 ? 'rgba(169,119,35,0.8)' : 'rgba(112,133,111,0.75)';
            }),
            borderWidth: 1,
            borderRadius: 2,
            borderSkipped: false,
            barPercentage: 0.62,
            categoryPercentage: 0.75
          },
          {
            type: 'line',
            label: 'Target',
            data: targets,
            borderColor: COLORS.amber,
            borderWidth: 1.2,
            borderDash: [4, 4],
            pointRadius: 0,
            fill: false,
            tension: 0
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: tooltipConfig({
            label: function (c) {
              if (c.dataset.type === 'line') return ' Target: ' + Math.round(c.parsed.y) + ' kcal';
              var row = rows[c.dataIndex];
              if (!row || row.noData) return ' No food logged';
              return ' ' + Math.round(c.parsed.y) + ' kcal (' + Math.round((c.parsed.y / (row.calorieTarget || 1)) * 100) + '% of target)';
            }
          })
        },
        scales: baseScales({
          y: {
            beginAtZero: true,
            grid: { color: COLORS.grid, drawBorder: false },
            border: { display: false },
            ticks: { color: COLORS.tick, font: { size: 9, family: 'Archivo, sans-serif' }, maxTicksLimit: 5, padding: 4, callback: function (v) { return v >= 1000 ? (v / 1000) + 'k' : v; } }
          }
        })
      }
    });
  }

  function renderWater(rows) {
    if (!ready() || !el('waterChart')) return;
    var logged = rows.filter(function (r) { return r.water > 0; });
    setEmpty('waterChart', logged.length === 0, 'Quick-add water from the dashboard or nutrition page to build your hydration consistency record.');
    make('waterChart', {
      type: 'bar',
      data: {
        labels: rows.map(function (r) { return r.label; }),
        datasets: [
          {
            label: 'Water',
            data: rows.map(function (r) { return r.water; }),
            backgroundColor: rows.map(function (r) {
              var pct = r.waterGoal ? (r.water / r.waterGoal) * 100 : 0;
              if (pct >= 100) return 'rgba(112,133,111,0.62)';
              if (pct >= 80) return 'rgba(37,72,200,0.5)';
              if (pct > 0) return 'rgba(98,107,96,0.32)';
              return 'rgba(25,29,24,0.06)';
            }),
            hoverBackgroundColor: 'rgba(37,72,200,0.72)',
            borderRadius: 2,
            borderSkipped: false,
            barPercentage: 0.62,
            categoryPercentage: 0.75
          },
          {
            type: 'line',
            label: 'Goal',
            data: rows.map(function (r) { return r.waterGoal; }),
            borderColor: 'rgba(37,72,200,0.8)',
            borderWidth: 1.2,
            borderDash: [4, 4],
            pointRadius: 0,
            fill: false
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: tooltipConfig({
            label: function (c) {
              var row = rows[c.dataIndex];
              if (c.dataset.type === 'line') return ' Goal: ' + Math.round(c.parsed.y) + ' ml';
              var pct = row.waterGoal ? Math.round((c.parsed.y / row.waterGoal) * 100) : 0;
              return ' ' + Math.round(c.parsed.y) + ' ml · ' + pct + '% of goal' + (pct >= 100 ? ' ✓' : '');
            }
          })
        },
        scales: baseScales({
          y: {
            beginAtZero: true,
            grid: { color: COLORS.grid, drawBorder: false },
            border: { display: false },
            ticks: { color: COLORS.tick, font: { size: 9, family: 'Archivo, sans-serif' }, maxTicksLimit: 5, padding: 4, callback: function (v) { return v >= 1000 ? (v / 1000).toFixed(1) + 'L' : v + 'ml'; } }
          }
        })
      }
    });
  }

  function renderSleep(rows) {
    if (!ready() || !el('sleepChart')) return;
    var logged = rows.filter(function (r) { return r.sleep != null || r.energy != null; });
    setEmpty('sleepChart', logged.length === 0, 'Check in with sleep hours and an energy score to reveal how recovery tracks with how you feel.');
    make('sleepChart', {
      type: 'bar',
      data: {
        labels: rows.map(function (r) { return r.label; }),
        datasets: [
          {
            label: 'Sleep (h)',
            data: rows.map(function (r) { return r.sleep; }),
            backgroundColor: 'rgba(207,75,46,0.32)',
            hoverBackgroundColor: 'rgba(207,75,46,0.58)',
            borderColor: 'rgba(207,75,46,0.62)',
            borderWidth: 1,
            borderRadius: 2,
            borderSkipped: false,
            barPercentage: 0.6,
            yAxisID: 'y',
            order: 2
          },
          {
            type: 'line',
            label: 'Energy',
            data: rows.map(function (r) { return r.energy; }),
            borderColor: COLORS.emeraldLight,
            backgroundColor: 'transparent',
            borderWidth: 2,
            tension: 0.35,
            pointRadius: 2.5,
            pointBackgroundColor: COLORS.paper,
            pointBorderColor: COLORS.emeraldLight,
            pointBorderWidth: 1.5,
            spanGaps: true,
            yAxisID: 'y1',
            order: 1
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: tooltipConfig({
            label: function (c) {
              if (c.dataset.label === 'Energy') return ' Energy: ' + (c.parsed.y == null ? '—' : Math.round(c.parsed.y) + ' / 10');
              return ' Sleep: ' + (c.parsed.y == null ? '—' : Number(c.parsed.y).toFixed(1) + ' h');
            }
          })
        },
        scales: baseScales({
          y: {
            beginAtZero: true,
            suggestedMax: 10,
            title: { display: true, text: 'Hours', color: '#596356', font: { size: 9, family: 'Archivo, sans-serif' } },
            grid: { color: COLORS.grid, drawBorder: false },
            border: { display: false },
            ticks: { color: COLORS.tick, font: { size: 9, family: 'Archivo, sans-serif' }, maxTicksLimit: 5, padding: 4 }
          },
          y1: {
            position: 'right',
            beginAtZero: true,
            suggestedMin: 0,
            suggestedMax: 10,
            title: { display: true, text: 'Energy', color: '#596356', font: { size: 9, family: 'Archivo, sans-serif' } },
            grid: { display: false },
            border: { display: false },
            ticks: { color: COLORS.tick, font: { size: 9, family: 'Archivo, sans-serif' }, maxTicksLimit: 5, padding: 4 }
          }
        })
      }
    });
  }

  /* ---------- aggregation ---------- */
  function average(list) {
    var values = list.filter(function (v) { return typeof v === 'number' && isFinite(v); });
    if (!values.length) return null;
    return values.reduce(function (a, b) { return a + b; }, 0) / values.length;
  }

  function stats(days) {
    if (!ready()) return {};
    var rows = global.AppStore.series(days);
    var weights = rows.filter(function (r) { return r.weight != null; });
    var delta = null;
    if (weights.length >= 2) delta = weights[weights.length - 1].weight - weights[0].weight;
    else if (weights.length === 1) delta = 0;
    var sleep = average(rows.map(function (r) { return r.sleep; }));
    var energy = average(rows.map(function (r) { return r.energy; }));
    var foodDays = rows.filter(function (r) { return !r.noData; });
    var calories = average(foodDays.filter(function (r) { return r.calories > 0; }).map(function (r) { return r.calories; }));
    var hydrationHits = rows.filter(function (r) { return r.waterGoal > 0 && r.water >= r.waterGoal; }).length;
    var hydrationPct = rows.length ? (hydrationHits / rows.length) * 100 : 0;
    var habitAvg = average(rows.map(function (r) { return r.habits; })) || 0;
    return {
      range: days,
      weightChange: delta == null ? null : Math.round(delta * 10) / 10,
      avgSleep: sleep == null ? null : Math.round(sleep * 10) / 10,
      avgEnergy: energy == null ? null : Math.round(energy * 10) / 10,
      avgCalories: calories == null ? null : Math.round(calories),
      hydrationAdherence: Math.round(hydrationPct),
      habitAdherence: Math.round(habitAvg),
      loggedDays: foodDays.length,
      weightEntries: weights.length
    };
  }

  function render(days) {
    currentRange = days === 30 ? 30 : 7;
    if (typeof global.Chart === 'undefined') {
      console.warn('[Acendmax charts] Chart.js is not loaded; charts skipped.');
      return;
    }
    applyDefaults();
    var rows = global.AppStore.series(currentRange);
    renderWeight(rows);
    renderCalories(rows);
    renderWater(rows);
    renderSleep(rows);
  }

  function destroyAll() {
    Object.keys(instances).forEach(function (id) { destroy(id); });
  }

  var api = {
    render: render,
    stats: stats,
    setRange: function (days) { render(days); },
    getRange: function () { return currentRange; },
    destroy: destroyAll
  };
  global.AcendCharts = api;
})(window);
