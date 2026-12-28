(function () {
  'use strict';

  var STORE_KEY = 'faa_offline_state_v1';
  var CACHE_NAME = 'faa-offline-v1';
  var view = document.getElementById('view');
  var modeSelect = document.getElementById('modeSelect');
  var tabbar = document.getElementById('tabbar');
  var onlineBtn = document.getElementById('onlineBtn');

  var data = null;
  var qIndex = {};
  var currentMode = 'ppl';
  var activeTab = 'study';
  var searchQuery = '';
  var searchAllModes = false;
  var searchSelectedKey = null;
  var figModal = null;
  var dragState = null;
  var figureStatus = { cached: 0, total: 0, running: false };
  var toastTimer = null;

  var modalRoot = document.createElement('div');
  modalRoot.id = 'modal-root';
  document.body.appendChild(modalRoot);

  var TABS = [
    { id: 'study', icon: '📖', label: 'Study' },
    { id: 'drill', icon: '⚡', label: 'Drill' },
    { id: 'test', icon: '📝', label: 'Test' },
    { id: 'search', icon: '🔍', label: 'Search' },
    { id: 'stats', icon: '📊', label: 'Stats' }
  ];

  function defaultState() {
    return {
      results: {},
      bookmarks: {},
      mastery: {},
      study: {},
      studyActive: { mode: '', chapter: '' },
      quiz: {},
      quizSetup: {},
      drill: {},
      drillSetup: {},
      lastMode: 'ppl',
      streak: { current: 0, longest: 0, lastDate: '' }
    };
  }

  var state = (function () {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        var base = defaultState();
        for (var k in parsed) if (Object.prototype.hasOwnProperty.call(parsed, k)) base[k] = parsed[k];
        return base;
      }
    } catch (e) {}
    return defaultState();
  })();

  function saveState() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) {}
  }

  function toast(msg) {
    var el = document.getElementById('toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.display = 'block';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.style.display = 'none'; }, 1800);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function qKey(q) { return q.mode + ':' + q.id; }
  function qByKey(key) { return qIndex[key] || null; }
  function relOf(q) { return state.results[qKey(q)]; }
  function isBookmarked(q) { return !!state.bookmarks[qKey(q)]; }

  function localDateStr(d) {
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function bumpStreak() {
    var today = localDateStr(new Date());
    var s = state.streak || { current: 0, longest: 0, lastDate: '' };
    if (s.lastDate !== today) {
      var yest = new Date();
      yest.setDate(yest.getDate() - 1);
      if (s.lastDate === localDateStr(yest)) s.current = (s.current || 0) + 1;
      else s.current = 1;
      s.lastDate = today;
      if (s.current > (s.longest || 0)) s.longest = s.current;
      state.streak = s;
    }
  }

  function recordResult(q, isCorrect) {
    var k = qKey(q);
    var cur = state.results[k] || { attempts: 0, correctCount: 0 };
    state.results[k] = {
      correct: isCorrect,
      attempts: (cur.attempts || 0) + 1,
      correctCount: (cur.correctCount || 0) + (isCorrect ? 1 : 0),
      last: Date.now()
    };
    bumpStreak();
    saveState();
  }

  function toggleBookmark(q) {
    var k = qKey(q);
    if (state.bookmarks[k]) delete state.bookmarks[k];
    else state.bookmarks[k] = true;
    saveState();
  }

  function hasFigure(mode, n) {
    if (!data || !data.figureManifest || !data.figureManifest[mode]) return false;
    return data.figureManifest[mode].indexOf(n) >= 0;
  }

  function figureUrl(mode, n) {
    return './figures/' + mode + '/figure_' + n + '.jpg';
  }

  function chapterQuestions(mode, chapterId) {
    return data.modes[mode].questions.filter(function (q) { return q.chapter === chapterId; });
  }

  function modeStats(mode) {
    var qs = data.modes[mode].questions;
    var answered = 0, correct = 0, incorrect = 0, bookmarks = 0, mastered1 = 0, mastered2 = 0, attempts = 0;
    for (var i = 0; i < qs.length; i++) {
      var q = qs[i];
      var k = qKey(q);
      var r = state.results[k];
      if (r) {
        answered++;
        attempts += r.attempts || 1;
        if (r.correct) correct++; else incorrect++;
      }
      if (state.bookmarks[k]) bookmarks++;
      var m = state.mastery[k] || 0;
      if (m >= 1) mastered1++;
      if (m >= 2) mastered2++;
    }
    return {
      total: qs.length, answered: answered, correct: correct, incorrect: incorrect, bookmarks: bookmarks,
      mastered1: mastered1, mastered2: mastered2, attempts: attempts,
      accuracy: attempts > 0 ? Math.round((correct / answered) * 100) : 0
    };
  }

  function modeOfKey(key) { return key.split(':')[0]; }

  // ---------- Figures modal ----------
  function openFigureModal(mode, nums, current, qkey) {
    figModal = { mode: mode, nums: nums, current: current, scale: 1, rotation: 0, x: 0, y: 0, qkey: qkey };
    renderModal();
  }

  function closeFigureModal() {
    figModal = null;
    dragState = null;
    modalRoot.innerHTML = '';
  }

  function figTransform() {
    if (!figModal) return '';
    return 'translate(' + figModal.x + 'px,' + figModal.y + 'px) rotate(' + figModal.rotation + 'deg) scale(' + figModal.scale + ')';
  }

  function renderModal() {
    if (!figModal) { modalRoot.innerHTML = ''; return; }
    var q = figModal.qkey ? qByKey(figModal.qkey) : null;
    var chips = '';
    if (figModal.nums.length > 1) {
      chips = '<div class="chiprow" style="margin-left:4px">' + figModal.nums.map(function (n) {
        return '<button class="pill' + (n === figModal.current ? ' active' : '') + '" data-act="fig-chip" data-num="' + n + '">Figure ' + n + '</button>';
      }).join('') + '</div>';
    }
    var qHtml = '';
    if (q) {
      var optionsHtml = '';
      if (q.options) {
        optionsHtml = ['A', 'B', 'C', 'D'].map(function (k) {
          if (!q.options[k]) return '';
          return '<div style="margin-top:3px"><b>' + k + '.</b> ' + esc(q.options[k]) + '</div>';
        }).join('');
      }
      qHtml = '<div class="mq"><div style="font-size:10px;font-weight:800;color:#38bdf8;letter-spacing:.08em;margin-bottom:4px">QUESTION</div><div style="font-weight:650;margin-bottom:4px">' + esc(q.text) + '</div>' + optionsHtml + '</div>';
    }
    modalRoot.innerHTML =
      '<div class="modal">' +
        '<div class="mhead">' +
          '<strong style="font-size:13px">Figure ' + figModal.current + '</strong>' +
          chips +
          '<span class="spacer"></span>' +
          '<button class="icon-btn" data-act="fig-rot-l" title="Rotate left">↺</button>' +
          '<button class="icon-btn" data-act="fig-rot-r" title="Rotate right">↻</button>' +
          '<button class="icon-btn" data-act="fig-zoom-out" title="Zoom out">−</button>' +
          '<span id="figZoomLabel" style="font-size:11px;color:#93a4bd;min-width:38px;text-align:center">100%</span>' +
          '<button class="icon-btn" data-act="fig-zoom-in" title="Zoom in">+</button>' +
          '<button class="icon-btn" data-act="fig-reset" title="Reset">Reset</button>' +
          '<button class="icon-btn" data-act="fig-close" title="Close">✕</button>' +
        '</div>' +
        '<div class="mbody">' +
          '<div class="mimg" id="figMimg">' +
            '<img id="figModalImg" src="' + figureUrl(figModal.mode, figModal.current) + '" alt="Figure ' + figModal.current + '" draggable="false" style="transform:' + figTransform() + '">' +
          '</div>' +
          qHtml +
        '</div>' +
      '</div>';
    var zoom = document.getElementById('figZoomLabel');
    if (zoom) zoom.textContent = Math.round(figModal.scale * 100) + '%';
  }

  function updateFigTransform() {
    if (!figModal) return;
    var img = document.getElementById('figModalImg');
    if (img) {
      img.style.transform = figTransform();
      img.style.transition = dragState ? 'none' : 'transform .12s ease';
    }
    var zoom = document.getElementById('figZoomLabel');
    if (zoom) zoom.textContent = Math.round(figModal.scale * 100) + '%';
  }

  function renderFigureThumbs(q) {
    if (!q.figures || !q.figures.length) return '';
    var avail = q.figures.filter(function (n) { return hasFigure(q.mode, n); });
    var missing = q.figures.filter(function (n) { return !hasFigure(q.mode, n); });
    var html = '';
    if (avail.length) {
      html += '<div class="figs">' + avail.map(function (n) {
        return '<button class="figthumb" data-act="open-fig" data-num="' + n + '" data-qkey="' + esc(qKey(q)) + '"><img loading="lazy" src="' + figureUrl(q.mode, n) + '" alt="Figure ' + n + '"><div class="cap">Figure ' + n + ' · tap to enlarge / rotate</div></button>';
      }).join('') + '</div>';
    }
    if (missing.length) {
      html += '<div class="muted" style="margin:4px 0 8px;color:#fbbf24">Figure ' + missing.join(', ') + ' not available offline — refer to your printed FAA supplement.</div>';
    }
    return html;
  }

  // ---------- Study ----------
  function startStudy(mode, chapterId, ids) {
    var key = mode + ':' + chapterId;
    if (!state.study[key]) {
      state.study[key] = { ids: ids, answers: {}, index: 0 };
    }
    state.studyActive = { mode: mode, chapter: chapterId };
    saveState();
    render();
  }

  function renderStudy() {
    if (state.studyActive.mode === currentMode && state.studyActive.chapter) {
      return renderStudyQuestion();
    }
    return renderStudyChapters();
  }

  function renderStudyChapters() {
    var m = data.modes[currentMode];
    var stats = modeStats(currentMode);
    var html = '';
    html += '<div class="card">';
    html += '<div class="row between" style="margin-bottom:6px"><h2>' + esc(m.label) + '</h2><span class="badge">' + stats.answered + '/' + stats.total + ' solved</span></div>';
    html += '<div class="muted">Pick a chapter to study with instant answers and explanations. Progress is saved on this device and works offline.</div>';
    html += '<div class="bar" style="margin-top:8px"><div style="width:' + (stats.total ? Math.round(stats.answered / stats.total * 100) : 0) + '%"></div></div>';
    html += '</div>';
    if (stats.incorrect > 0) {
      html += '<button class="card" data-act="study-review-missed" style="width:100%;text-align:left;display:flex;align-items:center;gap:10px;border-color:rgba(248,113,113,.4);cursor:pointer;background:rgba(248,113,113,.06)">';
      html += '<div class="num" style="width:32px;height:32px;border-radius:9px;background:rgba(248,113,113,.18);color:#fca5a5;display:flex;align-items:center;justify-content:center;font-weight:800">!</div>';
      html += '<div style="flex:1"><div style="font-weight:700;font-size:13px">Review ' + stats.incorrect + ' missed question' + (stats.incorrect === 1 ? '' : 's') + '</div><div class="muted">Re-study questions you got wrong</div></div>';
      html += '<span style="color:#fca5a5">›</span></button>';
    }
    for (var i = 0; i < m.chapters.length; i++) {
      var ch = m.chapters[i];
      var qs = chapterQuestions(currentMode, ch.id);
      var answered = 0;
      for (var j = 0; j < qs.length; j++) if (state.results[qKey(qs[j])]) answered++;
      var pct = ch.total ? Math.round(answered / ch.total * 100) : 0;
      html += '<button class="chapter" data-act="study-open" data-chapter="' + esc(ch.id) + '">';
      html += '<div class="num">' + esc(ch.id) + '</div>';
      html += '<div class="meta"><div class="title">' + esc(ch.title) + '</div><div class="sub">' + answered + ' / ' + ch.total + ' answered · ' + pct + '%</div><div class="bar"><div style="width:' + pct + '%"></div></div></div>';
      html += '<span style="color:#93a4bd;font-size:18px">›</span></button>';
    }
    return html;
  }

  function renderStudyQuestion() {
    var mode = state.studyActive.mode;
    var chapterId = state.studyActive.chapter;
    var key = mode + ':' + chapterId;
    var session = state.study[key];
    if (!session || !session.ids || !session.ids.length) {
      state.studyActive = { mode: '', chapter: '' };
      saveState();
      return renderStudyChapters();
    }
    var ids = session.ids;
    var idx = Math.max(0, Math.min(session.index || 0, ids.length - 1));
    var q = qByKey(mode + ':' + ids[idx]);
    if (!q) {
      session.index = Math.min(idx + 1, ids.length - 1);
      saveState();
      return renderStudyChapters();
    }
    var selected = session.answers[q.id];
    var answered = selected !== undefined;
    var isCorrect = selected === q.correct;
    var title = chapterId === '__missed__' ? 'Review Missed' : (data.modes[mode].chapters.find(function (c) { return c.id === chapterId; }) || {}).title;
    var html = '';
    html += '<div class="toolbar">';
    html += '<button class="btn sm ghost" data-act="study-back">‹ Chapters</button>';
    html += '<span class="badge">' + esc(mode.toUpperCase()) + '</span>';
    html += '<span class="badge">' + esc(title || 'Chapter') + '</span>';
    html += '<span style="flex:1"></span>';
    html += '<span class="muted">' + (idx + 1) + ' / ' + ids.length + '</span>';
    html += '</div>';
    html += '<div class="progressbar"><div style="width:' + Math.round((idx + 1) / ids.length * 100) + '%"></div></div>';
    html += '<div class="card">';
    html += '<div class="qmeta"><span class="badge">' + esc(q.id) + '</span>' + (q.plt ? '<span class="badge">' + esc(q.plt) + '</span>' : '') + (q.category ? '<span class="badge">' + esc(q.category) + '</span>' : '') + (isBookmarked(q) ? '<span class="badge ok">Bookmarked</span>' : '') + '</div>';
    html += renderFigureThumbs(q);
    html += '<div class="qtext">' + esc(q.text) + '</div>';
    var keys = ['A', 'B', 'C', 'D'].filter(function (k) { return q.options && q.options[k]; });
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var cls = 'opt';
      if (answered) {
        if (k === q.correct) cls += ' correct';
        else if (k === selected) cls += ' wrong';
        else cls += ' dim';
      }
      html += '<button class="' + cls + '" data-act="study-answer" data-key="' + k + '"' + (answered ? ' disabled' : '') + '>';
      html += '<span class="k">' + k + '</span><span>' + esc(q.options[k]) + '</span></button>';
    }
    if (answered) {
      html += '<div class="explanation' + (isCorrect ? '' : ' bad') + '">';
      html += '<div style="font-weight:800;margin-bottom:4px;color:' + (isCorrect ? '#6ee7b7' : '#fca5a5') + '">' + (isCorrect ? 'Correct!' : 'Incorrect — correct answer: ' + q.correct + (q.answerText ? ' — ' + esc(q.answerText) : '')) + '</div>';
      html += esc(q.explanation || '(No explanation)');
      html += '</div>';
    }
    html += '<div class="navrow">';
    html += '<button class="btn ghost" data-act="study-prev"' + (idx === 0 ? ' disabled' : '') + '>‹ Previous</button>';
    html += '<button class="btn" data-act="bookmark" data-key="' + esc(qKey(q)) + '">' + (isBookmarked(q) ? '★ Saved' : '☆ Save') + '</button>';
    html += '<button class="btn primary" data-act="study-next"' + (idx === ids.length - 1 ? ' disabled' : '') + '>Next ›</button>';
    html += '</div>';
    html += '</div>';
    return html;
  }

  // ---------- Drill ----------
  function getDrillSetup(mode) {
    var m = data.modes[mode];
    var all = m.chapters.map(function (c) { return c.id; });
    var s = state.drillSetup[mode] || { chapters: all, target: 1 };
    if (!Array.isArray(s.chapters)) s.chapters = all;
    return s;
  }

  function startDrill() {
    var setup = getDrillSetup(currentMode);
    var target = setup.target === 2 ? 2 : 1;
    var pool = data.modes[currentMode].questions.filter(function (q) { return setup.chapters.indexOf(q.chapter) >= 0; });
    var unmastered = pool.filter(function (q) { return (state.mastery[qKey(q)] || 0) < target; });
    var list = unmastered.length ? unmastered : pool;
    state.drill[currentMode] = {
      queue: shuffle(list).map(function (q) { return q.id; }),
      selectedChapters: setup.chapters.slice(),
      masteryTarget: target,
      streak: 0,
      bestStreak: 0,
      cardsReviewed: 0,
      selectedKey: null,
      phase: 'answering',
      peek: false
    };
    saveState();
    render();
  }

  function renderDrill() {
    var session = state.drill[currentMode];
    if (!session) return renderDrillSetup();
    if (!session.queue || !session.queue.length) return renderDrillComplete(session);
    return renderDrillQuestion(session);
  }

  function renderDrillSetup() {
    var m = data.modes[currentMode];
    var setup = getDrillSetup(currentMode);
    var stats = modeStats(currentMode);
    var present = m.chapters.filter(function (c) { return setup.chapters.indexOf(c.id) >= 0; });
    var poolCount = 0;
    present.forEach(function (c) { poolCount += c.total; });
    var html = '';
    html += '<div class="card">';
    html += '<h2 style="margin-bottom:4px">⚡ Rapid Drill</h2>';
    html += '<div class="muted">Active recall: wrong answers come back in 2–3 cards; correct answers need ' + (setup.target === 2 ? '2' : '1') + ' pass' + (setup.target === 2 ? 'es' : '') + ' to master. Mastered: ' + (setup.target === 2 ? stats.mastered2 : stats.mastered1) + '/' + stats.total + '.</div>';
    html += '</div>';
    html += '<div class="card">';
    html += '<h3>Chapters <span class="muted" style="font-weight:400">(' + setup.chapters.length + ' selected · ' + poolCount + ' questions)</span></h3>';
    html += '<div class="chiprow" style="margin-bottom:8px">';
    html += '<button class="pill" data-act="drill-all-chapters">Select all</button>';
    html += '<button class="pill" data-act="drill-clear-chapters">Clear</button>';
    html += '</div>';
    html += '<div class="chiprow">';
    for (var i = 0; i < m.chapters.length; i++) {
      var c = m.chapters[i];
      var active = setup.chapters.indexOf(c.id) >= 0;
      html += '<button class="pill' + (active ? ' active' : '') + '" data-act="drill-toggle-chapter" data-chapter="' + esc(c.id) + '">' + esc(c.title) + ' (' + c.total + ')</button>';
    }
    html += '</div></div>';
    html += '<div class="card">';
    html += '<h3>Mastery target</h3>';
    html += '<div class="chiprow">';
    html += '<button class="pill' + (setup.target !== 2 ? ' active' : '') + '" data-act="drill-target" data-target="1">1× correct</button>';
    html += '<button class="pill' + (setup.target === 2 ? ' active' : '') + '" data-act="drill-target" data-target="2">2× correct</button>';
    html += '</div></div>';
    html += '<button class="btn primary" style="width:100%;padding:13px" data-act="drill-start"' + (setup.chapters.length === 0 ? ' disabled' : '') + '>Start Drill (' + poolCount + ' questions)</button>';
    html += '<div style="margin-top:10px;text-align:center"><button class="btn sm ghost" data-act="drill-reset-mastery">Reset mastery for ' + currentMode.toUpperCase() + '</button></div>';
    return html;
  }

  function renderDrillQuestion(session) {
    var qid = session.queue[0];
    var q = qByKey(currentMode + ':' + qid);
    if (!q) {
      session.queue.shift();
      saveState();
      return renderDrill();
    }
    var selected = session.selectedKey;
    var reveal = session.phase !== 'answering' || session.peek;
    var target = session.masteryTarget || 1;
    var mastery = state.mastery[qKey(q)] || 0;
    var pool = data.modes[currentMode].questions.filter(function (x) { return session.selectedChapters.indexOf(x.chapter) >= 0; });
    var mastered = pool.filter(function (x) { return (state.mastery[qKey(x)] || 0) >= target; }).length;
    var percent = pool.length ? Math.round(mastered / pool.length * 100) : 0;
    var html = '';
    html += '<div class="toolbar">';
    html += '<button class="btn sm ghost" data-act="drill-exit">‹ Exit</button>';
    html += '<span class="badge">' + esc(currentMode.toUpperCase()) + '</span>';
    html += '<span class="badge ok">Mastered ' + mastered + '/' + pool.length + '</span>';
    html += '<span class="badge warn">🔥 ' + (session.streak || 0) + '</span>';
    html += '<span style="flex:1"></span>';
    html += '<button class="btn sm ghost" data-act="drill-peek">' + (session.peek ? '👁 Peek ON' : '👁 Peek') + '</button>';
    html += '</div>';
    html += '<div class="progressbar"><div style="width:' + percent + '%"></div></div>';
    html += '<div class="card">';
    html += '<div class="qmeta"><span class="badge">' + esc(q.id) + '</span><span class="badge">' + esc(q.chapterTitle || ('Ch ' + q.chapter)) + '</span>' + (mastery > 0 ? '<span class="badge ok">' + mastery + '/' + target + ' mastered</span>' : '') + '<span class="badge">' + session.queue.length + ' left</span>' + (isBookmarked(q) ? '<span class="badge ok">★</span>' : '') + '</div>';
    html += renderFigureThumbs(q);
    html += '<div class="qtext">' + esc(q.text) + '</div>';
    var keys = ['A', 'B', 'C', 'D'].filter(function (k) { return q.options && q.options[k]; });
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var cls = 'opt';
      if (reveal && k === q.correct) cls += ' correct';
      else if (selected === k && k !== q.correct) cls += ' wrong';
      else if (session.phase !== 'answering' && k !== q.correct) cls += ' dim';
      html += '<button class="' + cls + '" data-act="drill-option" data-key="' + k + '"' + (session.phase !== 'answering' ? ' disabled' : '') + '><span class="k">' + k + '</span><span>' + esc(q.options[k]) + '</span></button>';
    }
    if (reveal) {
      var good = session.phase === 'correct';
      html += '<div class="explanation' + (good ? '' : ' bad') + '">';
      html += '<div style="font-weight:800;margin-bottom:4px;color:' + (good ? '#6ee7b7' : '#fca5a5') + '">' + (good ? 'Correct!' : (session.phase === 'wrong' ? 'Incorrect — correct answer: ' + q.correct : 'Answer: ' + q.correct + (q.answerText ? ' — ' + esc(q.answerText) : ''))) + '</div>';
      html += esc(q.explanation || '');
      html += '</div>';
    }
    html += '<div class="navrow">';
    if (session.phase !== 'answering') {
      html += '<button class="btn primary" data-act="drill-next">Next ›</button>';
    } else {
      html += '<button class="btn ghost" data-act="bookmark" data-key="' + esc(qKey(q)) + '">' + (isBookmarked(q) ? '★ Saved' : '☆ Save') + '</button>';
      if (session.peek) {
        html += '<button class="btn primary" data-act="drill-next">Skip ›</button>';
      }
    }
    html += '</div></div>';
    return html;
  }

  function renderDrillComplete(session) {
    var target = session.masteryTarget || 1;
    var pool = data.modes[currentMode].questions.filter(function (x) { return (session.selectedChapters || []).indexOf(x.chapter) >= 0; });
    var mastered = pool.filter(function (x) { return (state.mastery[qKey(x)] || 0) >= target; }).length;
    var html = '';
    html += '<div class="card" style="text-align:center;padding:22px 14px">';
    html += '<div style="font-size:36px">🏆</div>';
    html += '<h2 style="margin:6px 0">Drill Complete!</h2>';
    html += '<div class="muted" style="margin-bottom:12px">' + mastered + ' / ' + pool.length + ' mastered · Best streak ' + (session.bestStreak || 0) + ' · ' + (session.cardsReviewed || 0) + ' reps</div>';
    html += '<div class="navrow"><button class="btn" data-act="drill-start">Drill Again</button><button class="btn ghost" data-act="drill-exit">Back to Setup</button></div>';
    html += '</div>';
    return html;
  }

  // ---------- Test (custom test) ----------
  function getQuizSetup(mode) {
    var m = data.modes[mode];
    var all = m.chapters.map(function (c) { return c.id; });
    var s = state.quizSetup[mode] || { chapters: all, count: 20, filters: { unseen: false, incorrect: false, bookmarked: false } };
    if (!Array.isArray(s.chapters)) s.chapters = all;
    if (!s.filters) s.filters = { unseen: false, incorrect: false, bookmarked: false };
    return s;
  }

  function startQuizFromIds(ids, category) {
    state.quiz[currentMode] = {
      ids: ids,
      answers: {},
      index: 0,
      startedAt: Date.now(),
      finished: false,
      category: category || 'Custom Test'
    };
    saveState();
    render();
  }

  function renderQuiz() {
    var session = state.quiz[currentMode];
    if (session) {
      if (session.finished) return renderQuizResults(session);
      return renderQuizActive(session);
    }
    return renderQuizSetup();
  }

  function renderQuizSetup() {
    var m = data.modes[currentMode];
    var setup = getQuizSetup(currentMode);
    var filtered = m.questions.filter(function (q) {
      if (setup.chapters.indexOf(q.chapter) < 0) return false;
      var r = state.results[qKey(q)];
      if (setup.filters.unseen && r) return false;
      if (setup.filters.incorrect && !(r && !r.correct)) return false;
      if (setup.filters.bookmarked && !state.bookmarks[qKey(q)]) return false;
      return true;
    });
    var count = setup.count === 'all' ? filtered.length : Math.min(Number(setup.count) || 20, filtered.length);
    var html = '';
    html += '<div class="card">';
    html += '<h2 style="margin-bottom:4px">📝 Custom Test</h2>';
    html += '<div class="muted">Pick chapters and filters, then take a shuffled test. Progress resumes automatically if you leave.</div>';
    html += '</div>';
    html += '<div class="card">';
    html += '<h3>Chapters <span class="muted" style="font-weight:400">(' + setup.chapters.length + ' selected)</span></h3>';
    html += '<div class="chiprow" style="margin-bottom:8px">';
    html += '<button class="pill" data-act="quiz-all-chapters">Select all</button>';
    html += '<button class="pill" data-act="quiz-clear-chapters">Clear</button>';
    html += '</div><div class="chiprow">';
    for (var i = 0; i < m.chapters.length; i++) {
      var c = m.chapters[i];
      var active = setup.chapters.indexOf(c.id) >= 0;
      html += '<button class="pill' + (active ? ' active' : '') + '" data-act="quiz-toggle-chapter" data-chapter="' + esc(c.id) + '">' + esc(c.title) + ' (' + c.total + ')</button>';
    }
    html += '</div></div>';
    html += '<div class="card"><h3>Number of questions</h3><div class="chiprow">';
    [10, 20, 30, 50, 'all'].forEach(function (n) {
      var active = String(setup.count) === String(n);
      html += '<button class="pill' + (active ? ' active' : '') + '" data-act="quiz-count" data-count="' + n + '">' + (n === 'all' ? 'All' : n) + '</button>';
    });
    html += '</div></div>';
    html += '<div class="card"><h3>Filters</h3><div class="chiprow">';
    html += '<button class="pill' + (setup.filters.unseen ? ' active' : '') + '" data-act="quiz-filter" data-filter="unseen">Unseen only</button>';
    html += '<button class="pill' + (setup.filters.incorrect ? ' active' : '') + '" data-act="quiz-filter" data-filter="incorrect">Incorrect only</button>';
    html += '<button class="pill' + (setup.filters.bookmarked ? ' active' : '') + '" data-act="quiz-filter" data-filter="bookmarked">Bookmarked</button>';
    html += '</div></div>';
    html += '<div class="muted" style="margin-bottom:8px;text-align:center">' + filtered.length + ' questions match · starting with ' + count + '</div>';
    html += '<button class="btn primary" style="width:100%;padding:13px" data-act="quiz-start"' + (filtered.length === 0 ? ' disabled' : '') + '>Start Test (' + count + ' questions)</button>';
    return html;
  }

  function renderQuizActive(session) {
    var ids = session.ids;
    var idx = Math.max(0, Math.min(session.index || 0, ids.length - 1));
    var q = qByKey(currentMode + ':' + ids[idx]);
    if (!q) { delete state.quiz[currentMode]; saveState(); return renderQuizSetup(); }
    var selected = session.answers[q.id];
    var answeredCount = Object.keys(session.answers).length;
    var html = '';
    html += '<div class="toolbar">';
    html += '<button class="btn sm danger" data-act="quiz-discard">Exit / Save</button>';
    html += '<span class="badge">' + esc(currentMode.toUpperCase()) + '</span>';
    html += '<span class="badge">' + esc(session.category || 'Custom Test') + '</span>';
    html += '<span style="flex:1"></span>';
    html += '<span class="muted">' + (idx + 1) + ' / ' + ids.length + ' · ' + answeredCount + ' answered</span>';
    html += '</div>';
    html += '<div class="progressbar"><div style="width:' + Math.round((idx + 1) / ids.length * 100) + '%"></div></div>';
    html += '<div class="card">';
    html += '<div class="qmeta"><span class="badge">' + esc(q.id) + '</span><span class="badge">' + esc(q.chapterTitle || ('Ch ' + q.chapter)) + '</span>' + (q.category ? '<span class="badge">' + esc(q.category) + '</span>' : '') + '</div>';
    html += renderFigureThumbs(q);
    html += '<div class="qtext">' + esc(q.text) + '</div>';
    var keys = ['A', 'B', 'C', 'D'].filter(function (k) { return q.options && q.options[k]; });
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var cls = 'opt' + (selected === k ? ' selected' : '');
      html += '<button class="' + cls + '" data-act="quiz-select" data-key="' + k + '"><span class="k">' + k + '</span><span>' + esc(q.options[k]) + '</span></button>';
    }
    html += '<div class="navrow">';
    html += '<button class="btn ghost" data-act="quiz-prev"' + (idx === 0 ? ' disabled' : '') + '>‹ Prev</button>';
    if (idx < ids.length - 1) {
      html += '<button class="btn primary" data-act="quiz-next">Next ›</button>';
    } else {
      html += '<button class="btn primary" data-act="quiz-finish">Finish ✓</button>';
    }
    html += '</div></div>';
    html += '<div class="card"><h3>Questions</h3><div class="chiprow">';
    for (var j = 0; j < ids.length; j++) {
      var done = session.answers[ids[j]] !== undefined;
      var cls2 = 'pill' + (j === idx ? ' active' : '') + (done && j !== idx ? ' ok' : '');
      html += '<button class="' + cls2 + '" style="min-width:34px;justify-content:center" data-act="quiz-jump" data-idx="' + j + '">' + (j + 1) + '</button>';
    }
    html += '</div></div>';
    return html;
  }

  function renderQuizResults(session) {
    var ids = session.ids;
    var qs = ids.map(function (id) { return qByKey(currentMode + ':' + id); }).filter(Boolean);
    var correct = 0;
    var missed = [];
    for (var i = 0; i < qs.length; i++) {
      var q = qs[i];
      if (session.answers[q.id] === q.correct) correct++;
      else missed.push(q);
    }
    var pct = qs.length ? Math.round(correct / qs.length * 100) : 0;
    var elapsed = Math.max(0, Math.round((Date.now() - (session.startedAt || Date.now())) / 1000));
    var mins = Math.floor(elapsed / 60);
    var secs = elapsed % 60;
    var html = '';
    html += '<div class="card" style="text-align:center">';
    html += '<h2>Test Results</h2>';
    html += '<div style="font-size:42px;font-weight:800;color:' + (pct >= 70 ? '#34d399' : '#f87171') + ';margin:4px 0">' + pct + '%</div>';
    html += '<div class="muted" style="margin-bottom:10px">' + correct + ' correct · ' + (qs.length - correct) + ' wrong / skipped · Time ' + mins + ':' + String(secs).padStart(2, '0') + '</div>';
    html += '<div class="navrow">';
    if (missed.length) html += '<button class="btn" data-act="quiz-retest">Retest ' + missed.length + ' Wrong</button>';
    html += '<button class="btn primary" data-act="quiz-new">New Test</button>';
    html += '</div></div>';
    if (missed.length) {
      html += '<div class="card"><h3>Review missed (' + missed.length + ')</h3>';
      for (var j = 0; j < missed.length; j++) {
        var mq = missed[j];
        var userAns = session.answers[mq.id];
        html += '<div style="padding:9px 0;border-bottom:1px solid rgba(148,163,184,.14)">';
        html += '<div class="qmeta"><span class="badge">' + esc(mq.id) + '</span><span class="badge">' + esc(mq.chapterTitle || ('Ch ' + mq.chapter)) + '</span></div>';
        html += '<div style="font-size:13px;font-weight:650;line-height:1.4;margin-bottom:4px">' + esc(mq.text) + '</div>';
        html += '<div class="muted">Your answer: <b style="color:#fca5a5">' + esc(userAns || 'Not answered') + '</b> · Correct: <b style="color:#6ee7b7">' + esc(mq.correct + (mq.answerText ? ' — ' + mq.answerText : '')) + '</b></div>';
        html += '<div class="muted" style="margin-top:3px">' + esc(mq.explanation || '') + '</div>';
        html += '</div>';
      }
      html += '</div>';
    }
    return html;
  }

  // ---------- Search ----------
  function renderSearch() {
    var html = '';
    html += '<div class="card">';
    html += '<input id="searchInput" class="searchbox" type="search" placeholder="Search questions, answers, explanations, IDs…" value="' + esc(searchQuery) + '" autocomplete="off">';
    html += '<div class="toolbar" style="margin:8px 0 0">';
    html += '<button class="pill' + (!searchAllModes ? ' active' : '') + '" data-act="search-scope" data-all="0">' + esc(currentMode.toUpperCase()) + ' only</button>';
    html += '<button class="pill' + (searchAllModes ? ' active' : '') + '" data-act="search-scope" data-all="1">All exams</button>';
    html += '</div></div>';
    html += '<div id="searchResults"></div>';
    return html;
  }

  function renderSearchResultsInto() {
    var container = document.getElementById('searchResults');
    if (!container || !data) return;
    var terms = searchQuery.toLowerCase().trim().split(/\s+/).filter(Boolean);
    var results = [];
    var modes = searchAllModes ? Object.keys(data.modes) : [currentMode];
    for (var mi = 0; mi < modes.length; mi++) {
      var qs = data.modes[modes[mi]].questions;
      for (var i = 0; i < qs.length; i++) {
        var q = qs[i];
        if (terms.length) {
          var opts = q.options ? (q.options.A || '') + ' ' + (q.options.B || '') + ' ' + (q.options.C || '') + ' ' + (q.options.D || '') : '';
          var hay = (q.text + ' ' + opts + ' ' + q.correct + ' ' + (q.answerText || '') + ' ' + (q.explanation || '') + ' ' + q.id + ' ' + (q.chapterTitle || '') + ' ' + (q.category || '') + ' ' + q.mode).toLowerCase();
          for (var t = 0; t < terms.length; t++) if (hay.indexOf(terms[t]) < 0) { q = null; break; }
        }
        if (q) results.push(q);
      }
    }
    var html = '';
    if (searchSelectedKey) {
      var sel = qByKey(searchSelectedKey);
      if (sel) {
        html += '<div class="card" style="border-color:rgba(56,189,248,.45)">';
        html += '<div class="qmeta"><span class="badge">' + esc(sel.mode.toUpperCase()) + '</span><span class="badge">' + esc(sel.id) + '</span><span class="badge">' + esc(sel.chapterTitle || ('Ch ' + sel.chapter)) + '</span>' + (isBookmarked(sel) ? '<span class="badge ok">★ Saved</span>' : '') + '</div>';
        html += renderFigureThumbs(sel);
        html += '<div class="qtext">' + esc(sel.text) + '</div>';
        ['A', 'B', 'C', 'D'].forEach(function (k) {
          if (!sel.options || !sel.options[k]) return;
          html += '<div class="opt' + (k === sel.correct ? ' correct' : '') + '" style="cursor:default"><span class="k">' + k + '</span><span>' + esc(sel.options[k]) + '</span></div>';
        });
        html += '<div class="explanation"><div style="font-weight:800;margin-bottom:4px;color:#6ee7b7">Answer: ' + esc(sel.correct + (sel.answerText ? ' — ' + sel.answerText : '')) + '</div>' + esc(sel.explanation || '') + '</div>';
        html += '<div class="navrow"><button class="btn ghost" data-act="search-clear-selected">Close</button><button class="btn" data-act="bookmark" data-key="' + esc(qKey(sel)) + '">' + (isBookmarked(sel) ? '★ Saved' : '☆ Save') + '</button></div>';
        html += '</div>';
      }
    }
    if (!terms.length) {
      html += '<div class="empty">Type at least one keyword to search ' + (searchAllModes ? 'all exam banks' : currentMode.toUpperCase() + ' questions') + '.</div>';
    } else if (!results.length) {
      html += '<div class="empty">No questions match "' + esc(searchQuery) + '".</div>';
    } else {
      html += '<div class="muted" style="margin:4px 2px 8px">' + results.length + ' match' + (results.length === 1 ? '' : 'es') + (results.length > 80 ? ' · showing first 80' : '') + '</div>';
      var limit = Math.min(results.length, 80);
      for (var r = 0; r < limit; r++) {
        var rr = results[r];
        html += '<button class="result" data-act="search-open" data-key="' + esc(qKey(rr)) + '">';
        html += '<div class="meta">' + esc(rr.mode.toUpperCase()) + ' · ' + esc(rr.id) + ' · ' + esc(rr.chapterTitle || ('Ch ' + rr.chapter)) + '</div>';
        html += '<div class="txt">' + esc(rr.text) + '</div>';
        html += '<div class="ans">Answer: ' + esc(rr.correct + (rr.answerText ? ' — ' + rr.answerText : '')) + '</div>';
        html += '</button>';
      }
    }
    container.innerHTML = html;
  }

  // ---------- Stats ----------
  function figureStatusHtml() {
    if (!figureStatus.total) return 'Calculating…';
    var pct = Math.round(figureStatus.cached / figureStatus.total * 100);
    var label = figureStatus.running ? 'Downloading offline figures… ' : (figureStatus.cached >= figureStatus.total ? 'All figures ready offline ✓ ' : 'Figures cached offline: ');
    return label + figureStatus.cached + ' / ' + figureStatus.total + ' (' + pct + '%)';
  }

  function setFigureStatusText() {
    var el = document.getElementById('figStatus');
    if (el) el.textContent = figureStatusHtml();
    var bar = document.getElementById('figStatusBar');
    if (bar) bar.style.width = (figureStatus.total ? Math.round(figureStatus.cached / figureStatus.total * 100) : 0) + '%';
    var btn = document.getElementById('prefetchBtn');
    if (btn) {
      btn.disabled = figureStatus.running || figureStatus.cached >= figureStatus.total;
      btn.textContent = figureStatus.running ? 'Downloading…' : (figureStatus.cached >= figureStatus.total ? 'Figures ready ✓' : 'Download figures for offline (' + figureStatus.total + ' figures)');
    }
  }

  function renderStats() {
    var stats = modeStats(currentMode);
    var streak = state.streak || { current: 0, longest: 0 };
    var html = '';
    html += '<div class="statgrid">';
    html += '<div class="stat"><div class="v" style="color:#38bdf8">' + stats.answered + '</div><div class="l">Solved / ' + stats.total + '</div></div>';
    html += '<div class="stat"><div class="v" style="color:#34d399">' + stats.correct + '</div><div class="l">Correct</div></div>';
    html += '<div class="stat"><div class="v" style="color:#f87171">' + stats.incorrect + '</div><div class="l">Missed</div></div>';
    html += '</div>';
    html += '<div class="statgrid">';
    html += '<div class="stat"><div class="v">' + stats.accuracy + '%</div><div class="l">Accuracy</div></div>';
    html += '<div class="stat"><div class="v" style="color:#fbbf24">' + stats.mastered1 + '</div><div class="l">Mastered 1×</div></div>';
    html += '<div class="stat"><div class="v" style="color:#a78bfa">' + (streak.current || 0) + '🔥</div><div class="l">Day streak</div></div>';
    html += '</div>';
    html += '<div class="card">';
    html += '<h3>' + esc(data.modes[currentMode].label) + ' chapters</h3>';
    var m = data.modes[currentMode];
    for (var i = 0; i < m.chapters.length; i++) {
      var c = m.chapters[i];
      var qs = chapterQuestions(currentMode, c.id);
      var answered = 0;
      for (var j = 0; j < qs.length; j++) if (state.results[qKey(qs[j])]) answered++;
      var pct = c.total ? Math.round(answered / c.total * 100) : 0;
      html += '<div class="chapter-row"><span class="name">' + esc(c.title) + '</span><span class="val">' + answered + '/' + c.total + '</span></div>';
      html += '<div class="bar" style="margin-bottom:8px"><div style="width:' + pct + '%"></div></div>';
    }
    html += '</div>';
    html += '<div class="card">';
    html += '<h3>📲 Offline figures</h3>';
    html += '<div class="muted" id="figStatus">' + esc(figureStatusHtml()) + '</div>';
    html += '<div class="bar" style="margin:8px 0"><div id="figStatusBar" style="width:' + (figureStatus.total ? Math.round(figureStatus.cached / figureStatus.total * 100) : 0) + '%"></div></div>';
    html += '<button class="btn sm" id="prefetchBtn" data-act="prefetch-figures">' + (figureStatus.cached >= figureStatus.total && figureStatus.total ? 'Figures ready ✓' : 'Download figures for offline') + '</button>';
    html += '<div class="muted" style="margin-top:6px">Questions are always offline. Figure images download automatically when online; tap the button to resume if needed.</div>';
    html += '</div>';
    html += '<div class="card">';
    html += '<h3>Backup & restore</h3>';
    html += '<details><summary>Show progress backup JSON</summary>';
    html += '<textarea class="backup" id="backupBox" readonly>' + esc(JSON.stringify(state)) + '</textarea>';
    html += '<div class="navrow"><button class="btn sm" data-act="backup-copy">Copy backup</button><button class="btn sm ghost" data-act="backup-import">Restore from box</button></div>';
    html += '</details></div>';
    html += '<div class="card">';
    html += '<h3>Reset</h3>';
    html += '<div class="navrow"><button class="btn sm danger" data-act="reset-mode">Reset ' + esc(currentMode.toUpperCase()) + ' progress</button><button class="btn sm danger" data-act="reset-all">Reset everything</button></div>';
    html += '</div>';
    html += '<div class="muted" style="text-align:center;padding:4px 0 12px">FAA Offline · ' + (data.totalQuestions || '') + ' questions · Works without internet once loaded.</div>';
    return html;
  }

  // ---------- Offline figures prefetch ----------
  function allFigureUrls() {
    var urls = [];
    ['ppl', 'ir', 'cpl'].forEach(function (mode) {
      (data.figureManifest[mode] || []).forEach(function (n) {
        urls.push(new URL('./figures/' + mode + '/figure_' + n + '.jpg', location.href).href);
      });
    });
    return urls;
  }

  function getTotalFigures() {
    if (!data || !data.figureManifest) return 0;
    return ['ppl', 'ir', 'cpl'].reduce(function (acc, m) { return acc + (data.figureManifest[m] || []).length; }, 0);
  }

  function countCachedFigures() {
    if (!('caches' in window) || !data) return Promise.resolve(0);
    return caches.open(CACHE_NAME).then(function (cache) { return cache.keys(); }).then(function (reqs) {
      var prefix = new URL('./figures/', location.href).href;
      return reqs.filter(function (r) { return r.url.indexOf(prefix) === 0; }).length;
    }).catch(function () { return 0; });
  }

  function refreshFigureCount() {
    figureStatus.total = getTotalFigures();
    return countCachedFigures().then(function (n) {
      figureStatus.cached = n;
      setFigureStatusText();
    });
  }

  function prefetchFigures() {
    if (!data || figurePrefetchRunning || !('caches' in window)) return;
    if (!navigator.onLine) return;
    var urls = allFigureUrls();
    if (!urls.length) return;
    figurePrefetchRunning = true;
    figureStatus.running = true;
    figureStatus.total = urls.length;
    setFigureStatusText();
    var cache = null;
    caches.open(CACHE_NAME).then(function (c) {
      cache = c;
      return Promise.all(urls.map(function (u) { return c.match(u); }));
    }).then(function (matches) {
      var missing = [];
      for (var i = 0; i < urls.length; i++) if (!matches[i]) missing.push(urls[i]);
      figureStatus.cached = urls.length - missing.length;
      setFigureStatusText();
      if (!missing.length) return;
      var next = 0;
      var done = 0;
      function worker() {
        if (next >= missing.length) return Promise.resolve();
        var url = missing[next++];
        return fetch(url).then(function (res) {
          if (res && res.ok) return cache.put(url, res.clone());
        }).catch(function () {}).then(function () {
          done++;
          figureStatus.cached = urls.length - missing.length + done;
          setFigureStatusText();
          return worker();
        });
      }
      return Promise.all([worker(), worker(), worker()]);
    }).catch(function () {}).then(function () {
      figurePrefetchRunning = false;
      figureStatus.running = false;
      refreshFigureCount();
      if (state.streak) {}
    });
  }
  var figurePrefetchRunning = false;

  // ---------- Tabs / render ----------
  function renderTabs() {
    tabbar.innerHTML = TABS.map(function (t) {
      return '<button class="tab' + (activeTab === t.id ? ' active' : '') + '" data-act="tab" data-tab="' + t.id + '"><span class="ico">' + t.icon + '</span><span>' + t.label + '</span></button>';
    }).join('');
  }

  function render() {
    if (!data) return;
    modeSelect.value = currentMode;
    renderTabs();
    var html = '';
    if (activeTab === 'study') html = renderStudy();
    else if (activeTab === 'drill') html = renderDrill();
    else if (activeTab === 'test') html = renderQuiz();
    else if (activeTab === 'search') html = renderSearch();
    else if (activeTab === 'stats') html = renderStats();
    view.innerHTML = html;
    if (activeTab === 'search') {
      renderSearchResultsInto();
    }
    if (activeTab === 'stats') {
      setFigureStatusText();
      refreshFigureCount();
    }
  }

  function updateOnlineBadge() {
    if (!onlineBtn) return;
    var on = navigator.onLine;
    onlineBtn.textContent = on ? '● Online' : '● Offline';
    onlineBtn.style.color = on ? '#34d399' : '#fbbf24';
    onlineBtn.style.borderColor = on ? 'rgba(52,211,153,.4)' : 'rgba(251,191,36,.5)';
    onlineBtn.title = on ? 'Online — offline figures download automatically' : 'Offline — everything saved works without internet';
  }

  function startNewSessionIfNeeded(mode) {
    // no-op hook for future session resets
  }

  // ---------- Events ----------
  document.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!el) return;
    var act = el.getAttribute('data-act');
    if (act === 'tab') {
      activeTab = el.getAttribute('data-tab');
      if (activeTab !== 'search') searchSelectedKey = null;
      render();
      return;
    }
    if (act === 'open-fig') {
      var qk = el.getAttribute('data-qkey');
      var q = qByKey(qk);
      if (!q) return;
      var nums = q.figures.filter(function (n) { return hasFigure(q.mode, n); });
      var num = Number(el.getAttribute('data-num'));
      openFigureModal(q.mode, nums, num, qk);
      return;
    }
    if (act === 'fig-close') { closeFigureModal(); return; }
    if (act === 'fig-chip') {
      if (!figModal) return;
      figModal.current = Number(el.getAttribute('data-num'));
      figModal.scale = 1; figModal.rotation = 0; figModal.x = 0; figModal.y = 0;
      renderModal();
      return;
    }
    if (act === 'fig-rot-l') { if (figModal) { figModal.rotation = (figModal.rotation + 270) % 360; updateFigTransform(); } return; }
    if (act === 'fig-rot-r') { if (figModal) { figModal.rotation = (figModal.rotation + 90) % 360; updateFigTransform(); } return; }
    if (act === 'fig-zoom-in') { if (figModal) { figModal.scale = Math.min(5, figModal.scale + 0.25); updateFigTransform(); } return; }
    if (act === 'fig-zoom-out') { if (figModal) { figModal.scale = Math.max(0.25, figModal.scale - 0.25); updateFigTransform(); } return; }
    if (act === 'fig-reset') { if (figModal) { figModal.scale = 1; figModal.rotation = 0; figModal.x = 0; figModal.y = 0; updateFigTransform(); } return; }

    // Study
    if (act === 'study-open') {
      var ch = el.getAttribute('data-chapter');
      startStudy(currentMode, ch, chapterQuestions(currentMode, ch).map(function (x) { return x.id; }));
      return;
    }
    if (act === 'study-review-missed') {
      var missedQs = data.modes[currentMode].questions.filter(function (x) { var r = relOf(x); return r && !r.correct; });
      if (!missedQs.length) return;
      startStudy(currentMode, '__missed__', missedQs.map(function (x) { return x.id; }));
      return;
    }
    if (act === 'study-back') {
      state.studyActive = { mode: '', chapter: '' };
      saveState();
      render();
      return;
    }
    if (act === 'study-answer') {
      var sessKey = state.studyActive.mode + ':' + state.studyActive.chapter;
      var sess = state.study[sessKey];
      if (!sess) return;
      var idx = sess.index || 0;
      var qid = sess.ids[idx];
      var sq = qByKey(state.studyActive.mode + ':' + qid);
      if (!sq || sess.answers[sq.id] !== undefined) return;
      var key = el.getAttribute('data-key');
      sess.answers[sq.id] = key;
      recordResult(sq, key === sq.correct);
      saveState();
      render();
      return;
    }
    if (act === 'study-next') {
      var sessKey2 = state.studyActive.mode + ':' + state.studyActive.chapter;
      var sess2 = state.study[sessKey2];
      if (sess2 && (sess2.index || 0) < sess2.ids.length - 1) {
        sess2.index = (sess2.index || 0) + 1;
        saveState();
        render();
      }
      return;
    }
    if (act === 'study-prev') {
      var sessKey3 = state.studyActive.mode + ':' + state.studyActive.chapter;
      var sess3 = state.study[sessKey3];
      if (sess3 && (sess3.index || 0) > 0) {
        sess3.index = (sess3.index || 0) - 1;
        saveState();
        render();
      }
      return;
    }
    if (act === 'bookmark') {
      var bk = el.getAttribute('data-key');
      if (bk) {
        if (state.bookmarks[bk]) delete state.bookmarks[bk]; else state.bookmarks[bk] = true;
        saveState();
        render();
        if (activeTab === 'search') renderSearchResultsInto();
      }
      return;
    }

    // Drill
    if (act === 'drill-toggle-chapter') {
      var setup = getDrillSetup(currentMode);
      var cid = el.getAttribute('data-chapter');
      var pos = setup.chapters.indexOf(cid);
      if (pos >= 0) setup.chapters.splice(pos, 1); else setup.chapters.push(cid);
      state.drillSetup[currentMode] = setup;
      saveState();
      render();
      return;
    }
    if (act === 'drill-all-chapters') {
      var s1 = getDrillSetup(currentMode);
      s1.chapters = data.modes[currentMode].chapters.map(function (c) { return c.id; });
      state.drillSetup[currentMode] = s1;
      saveState();
      render();
      return;
    }
    if (act === 'drill-clear-chapters') {
      var s2 = getDrillSetup(currentMode);
      s2.chapters = [];
      state.drillSetup[currentMode] = s2;
      saveState();
      render();
      return;
    }
    if (act === 'drill-target') {
      var s3 = getDrillSetup(currentMode);
      s3.target = Number(el.getAttribute('data-target')) === 2 ? 2 : 1;
      state.drillSetup[currentMode] = s3;
      saveState();
      render();
      return;
    }
    if (act === 'drill-start') { startDrill(); return; }
    if (act === 'drill-exit') {
      delete state.drill[currentMode];
      saveState();
      render();
      return;
    }
    if (act === 'drill-peek') {
      var ds = state.drill[currentMode];
      if (ds) { ds.peek = !ds.peek; saveState(); render(); }
      return;
    }
    if (act === 'drill-option') {
      var ds2 = state.drill[currentMode];
      if (!ds2 || ds2.phase !== 'answering') return;
      var dq = qByKey(currentMode + ':' + ds2.queue[0]);
      if (!dq) return;
      var dkey = el.getAttribute('data-key');
      ds2.selectedKey = dkey;
      var dcorrect = dkey === dq.correct;
      recordResult(dq, dcorrect);
      if (dcorrect) {
        state.mastery[qKey(dq)] = (state.mastery[qKey(dq)] || 0) + 1;
        ds2.streak = (ds2.streak || 0) + 1;
        if (ds2.streak > (ds2.bestStreak || 0)) ds2.bestStreak = ds2.streak;
        ds2.phase = 'correct';
      } else {
        state.mastery[qKey(dq)] = 0;
        ds2.streak = 0;
        ds2.phase = 'wrong';
      }
      saveState();
      render();
      return;
    }
    if (act === 'drill-next') {
      var ds3 = state.drill[currentMode];
      if (!ds3 || !ds3.queue.length) return;
      var head = ds3.queue.shift();
      var hq = qByKey(currentMode + ':' + head);
      ds3.cardsReviewed = (ds3.cardsReviewed || 0) + 1;
      if (hq) {
        if (ds3.phase === 'wrong') {
          var off = Math.min(ds3.queue.length, 2 + Math.floor(Math.random() * 2));
          ds3.queue.splice(off, 0, head);
        } else if (ds3.phase === 'correct') {
          var mastery = state.mastery[qKey(hq)] || 0;
          if (mastery < (ds3.masteryTarget || 1)) {
            var off2 = Math.min(ds3.queue.length, 4 + Math.floor(Math.random() * 3));
            ds3.queue.splice(off2, 0, head);
          }
        }
      }
      ds3.selectedKey = null;
      ds3.phase = 'answering';
      saveState();
      render();
      return;
    }
    if (act === 'drill-reset-mastery') {
      if (!window.confirm('Reset drill mastery for ' + currentMode.toUpperCase() + '?')) return;
      var qs = data.modes[currentMode].questions;
      for (var i = 0; i < qs.length; i++) delete state.mastery[qKey(qs[i])];
      saveState();
      render();
      return;
    }

    // Quiz
    if (act === 'quiz-toggle-chapter') {
      var qs = getQuizSetup(currentMode);
      var qcid = el.getAttribute('data-chapter');
      var qpos = qs.chapters.indexOf(qcid);
      if (qpos >= 0) qs.chapters.splice(qpos, 1); else qs.chapters.push(qcid);
      state.quizSetup[currentMode] = qs;
      saveState();
      render();
      return;
    }
    if (act === 'quiz-all-chapters') {
      var qs1 = getQuizSetup(currentMode);
      qs1.chapters = data.modes[currentMode].chapters.map(function (c) { return c.id; });
      state.quizSetup[currentMode] = qs1;
      saveState();
      render();
      return;
    }
    if (act === 'quiz-clear-chapters') {
      var qs2 = getQuizSetup(currentMode);
      qs2.chapters = [];
      state.quizSetup[currentMode] = qs2;
      saveState();
      render();
      return;
    }
    if (act === 'quiz-count') {
      var qs3 = getQuizSetup(currentMode);
      var val = el.getAttribute('data-count');
      qs3.count = val === 'all' ? 'all' : Number(val);
      state.quizSetup[currentMode] = qs3;
      saveState();
      render();
      return;
    }
    if (act === 'quiz-filter') {
      var qs4 = getQuizSetup(currentMode);
      var f = el.getAttribute('data-filter');
      qs4.filters[f] = !qs4.filters[f];
      state.quizSetup[currentMode] = qs4;
      saveState();
      render();
      return;
    }
    if (act === 'quiz-start') {
      var qs5 = getQuizSetup(currentMode);
      var filtered = data.modes[currentMode].questions.filter(function (x) {
        if (qs5.chapters.indexOf(x.chapter) < 0) return false;
        var r = relOf(x);
        if (qs5.filters.unseen && r) return false;
        if (qs5.filters.incorrect && !(r && !r.correct)) return false;
        if (qs5.filters.bookmarked && !state.bookmarks[qKey(x)]) return false;
        return true;
      });
      var targetCount = qs5.count === 'all' ? filtered.length : Math.min(Number(qs5.count) || 20, filtered.length);
      var picked = shuffle(filtered).slice(0, targetCount);
      if (!picked.length) return;
      startQuizFromIds(picked.map(function (x) { return x.id; }), 'Custom Test');
      return;
    }
    if (act === 'quiz-select') {
      var zs = state.quiz[currentMode];
      if (!zs) return;
      var zq = qByKey(currentMode + ':' + zs.ids[zs.index || 0]);
      if (!zq) return;
      var zkey = el.getAttribute('data-key');
      zs.answers[zq.id] = zkey;
      recordResult(zq, zkey === zq.correct);
      saveState();
      render();
      return;
    }
    if (act === 'quiz-next') {
      var zn = state.quiz[currentMode];
      if (zn && (zn.index || 0) < zn.ids.length - 1) { zn.index = (zn.index || 0) + 1; saveState(); render(); }
      return;
    }
    if (act === 'quiz-prev') {
      var zp = state.quiz[currentMode];
      if (zp && (zp.index || 0) > 0) { zp.index = (zp.index || 0) - 1; saveState(); render(); }
      return;
    }
    if (act === 'quiz-jump') {
      var zj = state.quiz[currentMode];
      if (zj) { zj.index = Number(el.getAttribute('data-idx')) || 0; saveState(); render(); }
      return;
    }
    if (act === 'quiz-finish') {
      var zf = state.quiz[currentMode];
      if (!zf) return;
      var unanswered = zf.ids.length - Object.keys(zf.answers).length;
      if (unanswered > 0 && !window.confirm('You still have ' + unanswered + ' unanswered question' + (unanswered === 1 ? '' : 's') + '. Submit anyway?')) return;
      zf.finished = true;
      saveState();
      render();
      return;
    }
    if (act === 'quiz-discard') {
      saveState();
      toast('Test saved — resume from Test tab');
      activeTab = 'study';
      render();
      return;
    }
    if (act === 'quiz-new') {
      delete state.quiz[currentMode];
      saveState();
      render();
      return;
    }
    if (act === 'quiz-retest') {
      var zr = state.quiz[currentMode];
      if (!zr) return;
      var wrongIds = zr.ids.filter(function (id) { var oq = qByKey(currentMode + ':' + id); return oq && zr.answers[id] !== oq.correct; });
      if (!wrongIds.length) return;
      startQuizFromIds(wrongIds, 'Retest Wrong');
      return;
    }

    // Search
    if (act === 'search-scope') {
      searchAllModes = el.getAttribute('data-all') === '1';
      searchSelectedKey = null;
      render();
      return;
    }
    if (act === 'search-open') {
      searchSelectedKey = el.getAttribute('data-key');
      renderSearchResultsInto();
      return;
    }
    if (act === 'search-clear-selected') {
      searchSelectedKey = null;
      renderSearchResultsInto();
      return;
    }

    // Stats / offline
    if (act === 'prefetch-figures') {
      if (!navigator.onLine) { toast('Connect to the internet to download figures'); return; }
      prefetchFigures();
      return;
    }
    if (act === 'backup-copy') {
      var text = JSON.stringify(state);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast('Backup copied'); }).catch(function () { toast('Copy failed — select the box manually'); });
      } else {
        toast('Select the backup box and copy manually');
      }
      return;
    }
    if (act === 'backup-import') {
      var box = document.getElementById('backupBox');
      if (!box) return;
      try {
        var parsed = JSON.parse(box.value);
        if (!parsed || typeof parsed !== 'object') throw new Error('bad');
        if (!window.confirm('Replace current progress with the pasted backup?')) return;
        var fresh = defaultState();
        for (var key in parsed) if (Object.prototype.hasOwnProperty.call(parsed, key)) fresh[key] = parsed[key];
        state = fresh;
        saveState();
        render();
        toast('Progress restored');
      } catch (e) {
        toast('Invalid backup JSON');
      }
      return;
    }
    if (act === 'reset-mode') {
      if (!window.confirm('Reset all progress for ' + currentMode.toUpperCase() + '?')) return;
      var mqs = data.modes[currentMode].questions;
      for (var ri = 0; ri < mqs.length; ri++) {
        var rk = qKey(mqs[ri]);
        delete state.results[rk];
        delete state.mastery[rk];
        delete state.bookmarks[rk];
      }
      Object.keys(state.study).forEach(function (k) { if (k.indexOf(currentMode + ':') === 0) delete state.study[k]; });
      Object.keys(state.quiz).forEach(function (k) { if (k === currentMode) delete state.quiz[k]; });
      Object.keys(state.drill).forEach(function (k) { if (k === currentMode) delete state.drill[k]; });
      if (state.studyActive.mode === currentMode) state.studyActive = { mode: '', chapter: '' };
      saveState();
      render();
      return;
    }
    if (act === 'reset-all') {
      if (!window.confirm('Reset ALL offline progress? This cannot be undone.')) return;
      state = defaultState();
      state.lastMode = currentMode;
      saveState();
      render();
      return;
    }
  });

  document.addEventListener('input', function (e) {
    if (e.target && e.target.id === 'searchInput') {
      searchQuery = e.target.value;
      searchSelectedKey = null;
      renderSearchResultsInto();
    }
  });

  document.addEventListener('change', function (e) {
    if (e.target && e.target.id === 'modeSelect') {
      currentMode = e.target.value;
      state.lastMode = currentMode;
      searchSelectedKey = null;
      searchQuery = '';
      saveState();
      render();
    }
  });

  // Figure modal pointer pan / wheel zoom
  document.addEventListener('pointerdown', function (e) {
    if (!figModal) return;
    var imgWrap = e.target.closest ? e.target.closest('#figMimg') : null;
    if (!imgWrap) return;
    dragState = { startX: e.clientX, startY: e.clientY, originX: figModal.x, originY: figModal.y };
    if (imgWrap.setPointerCapture) { try { imgWrap.setPointerCapture(e.pointerId); } catch (err) {} }
    e.preventDefault();
  });
  document.addEventListener('pointermove', function (e) {
    if (!dragState || !figModal) return;
    figModal.x = dragState.originX + (e.clientX - dragState.startX);
    figModal.y = dragState.originY + (e.clientY - dragState.startY);
    updateFigTransform();
  });
  function endDrag() { dragState = null; if (figModal) updateFigTransform(); }
  document.addEventListener('pointerup', endDrag);
  document.addEventListener('pointercancel', endDrag);
  document.addEventListener('wheel', function (e) {
    if (!figModal || !e.target.closest || !e.target.closest('#figMimg')) return;
    e.preventDefault();
    if (e.deltaY < 0) figModal.scale = Math.min(5, figModal.scale + 0.2);
    else figModal.scale = Math.max(0.25, figModal.scale - 0.2);
    updateFigTransform();
  }, { passive: false });

  // Keyboard support
  document.addEventListener('keydown', function (e) {
    var tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      if (e.key === 'Escape' && figModal) { closeFigureModal(); }
      return;
    }
    if (figModal) {
      if (e.key === 'Escape') { closeFigureModal(); return; }
      if (e.key === 'ArrowLeft') { figModal.rotation = (figModal.rotation + 270) % 360; updateFigTransform(); return; }
      if (e.key === 'ArrowRight') { figModal.rotation = (figModal.rotation + 90) % 360; updateFigTransform(); return; }
      if (e.key === '+' || e.key === '=') { figModal.scale = Math.min(5, figModal.scale + 0.25); updateFigTransform(); return; }
      if (e.key === '-') { figModal.scale = Math.max(0.25, figModal.scale - 0.25); updateFigTransform(); return; }
      return;
    }
    if (activeTab === 'study') {
      var kk = e.key.toUpperCase();
      if (['A', 'B', 'C', 'D'].indexOf(kk) >= 0) {
        var btn = view.querySelector('[data-act="study-answer"][data-key="' + kk + '"]');
        if (btn) { btn.click(); e.preventDefault(); return; }
      }
      if (e.key === 'ArrowRight' || e.key === 'Enter') {
        var nb = view.querySelector('[data-act="study-next"]');
        if (nb && !nb.disabled) { nb.click(); e.preventDefault(); }
      } else if (e.key === 'ArrowLeft') {
        var pb = view.querySelector('[data-act="study-prev"]');
        if (pb && !pb.disabled) { pb.click(); e.preventDefault(); }
      }
    } else if (activeTab === 'drill') {
      var dk = e.key.toUpperCase();
      if (['A', 'B', 'C', 'D'].indexOf(dk) >= 0) {
        var dbtn = view.querySelector('[data-act="drill-option"][data-key="' + dk + '"]');
        if (dbtn) { dbtn.click(); e.preventDefault(); return; }
      }
      if (e.key === 'Enter' || e.key === ' ') {
        var dn = view.querySelector('[data-act="drill-next"]');
        if (dn) { dn.click(); e.preventDefault(); }
      }
    } else if (activeTab === 'test') {
      var zk = e.key.toUpperCase();
      if (['A', 'B', 'C', 'D'].indexOf(zk) >= 0) {
        var zbtn = view.querySelector('[data-act="quiz-select"][data-key="' + zk + '"]');
        if (zbtn) { zbtn.click(); e.preventDefault(); return; }
      }
      if (e.key === 'ArrowRight') {
        var qn = view.querySelector('[data-act="quiz-next"]');
        if (qn) { qn.click(); e.preventDefault(); }
      } else if (e.key === 'ArrowLeft') {
        var qp = view.querySelector('[data-act="quiz-prev"]');
        if (qp && !qp.disabled) { qp.click(); e.preventDefault(); }
      }
    }
  });

  window.addEventListener('online', function () { updateOnlineBadge(); prefetchFigures(); });
  window.addEventListener('offline', updateOnlineBadge);

  // ---------- Boot ----------
  function boot() {
    fetch('./questions.json').then(function (r) { return r.json(); }).then(function (d) {
      data = d;
      data.totalQuestions = Object.keys(data.modes).reduce(function (acc, m) { return acc + data.modes[m].questions.length; }, 0);
      Object.keys(data.modes).forEach(function (mode) {
        data.modes[mode].questions.forEach(function (q) { qIndex[qKey(q)] = q; });
      });
      modeSelect.innerHTML = Object.keys(data.modes).map(function (mode) {
        return '<option value="' + esc(mode) + '">' + esc(data.modeLabels[mode] || mode.toUpperCase()) + '</option>';
      }).join('');
      currentMode = state.lastMode && data.modes[state.lastMode] ? state.lastMode : 'ppl';
      modeSelect.value = currentMode;
      updateOnlineBadge();
      render();
      refreshFigureCount();
      if (navigator.onLine) setTimeout(prefetchFigures, 1200);
    }).catch(function (err) {
      view.innerHTML = '<div class="card"><h2>Could not load questions</h2><div class="muted">Open this page once while online or reload. Error: ' + esc(String(err)) + '</div></div>';
    });
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(function () {});
    });
  }

  boot();
})();
