// Block-to-Study — block page script.
//
// Flow: a Jeopardy-style question from the active study set is shown. The user
// must spell the answer exactly (case does not matter, everything else does).
// On a wrong answer the correct spelling appears between the question and the
// input, and the exact answer must then be typed to continue. On a correct
// answer the user is redirected to the site immediately.
//
// An Anki-style scheduler (simplified SM-2, in store.js) moves cards the user
// knows to later visits and failed cards back sooner. The schedule is written
// first; the redirect happens as soon as the write has landed.
//
// Optional: Chrome's built-in AI (Prompt API, Chrome 138+) regrades the answer
// in the background service worker so it can never delay the redirect. If the
// API is unavailable, heuristic grading alone is used.

(function () {
  var els = {
    question: document.getElementById('question'),
    reveal: document.getElementById('reveal'),
    revealAnswer: document.getElementById('reveal-answer'),
    form: document.getElementById('answer-form'),
    input: document.getElementById('answer-input'),
    noSet: document.getElementById('no-set'),
    continueAnyway: document.getElementById('continue-anyway'),
  };

  // allowThrough() is provided by the extension shell (gate.js). Guard for
  // standalone previews (opening block.html directly in a browser).
  var allow =
    typeof window.allowThrough === 'function'
      ? window.allowThrough
      : function () {
          if (window.blockedUrl) window.location.replace(window.blockedUrl);
        };

  // Colour theme chosen in the options popup (default: sunset).
  try {
    getSettings()
      .then(function (settings) {
        document.body.classList.add('theme-' + (settings.theme || 'sunset'));
      })
      .catch(function () {});
  } catch (e) {
    /* fall back to the default gradient */
  }

  var card = null;
  var setName = '';
  var revealed = false;
  var wrongAttempts = 0;
  var edits = 0;
  var startedAt = 0;
  var finished = false;

  // ------------------------------------------------------------------
  // Grading heuristics. Returns an SM-2 quality: 1, 3, 4 or 5.
  // ------------------------------------------------------------------
  function heuristicQuality() {
    if (revealed) return 1; // failed, relearned after seeing the answer
    if (wrongAttempts > 0) return 3; // passed, but with real difficulty
    var seconds = (Date.now() - startedAt) / 1000;
    if (seconds < 8 && edits <= 2) return 5; // fast, confident, first try
    return 4; // correct first try
  }

  function applySchedule(prevState, quality) {
    return chrome.storage.local.get('studySets').then(function (data) {
      var sets = data.studySets || {};
      var set = sets[setName];
      if (!set || !set.srs) return null;
      set.srs[card.q] = scheduleCard(prevState, quality, Date.now());
      return chrome.storage.local.set({ studySets: sets }).then(function () {
        return quality;
      });
    });
  }

  // Optional background AI regrade. Fire-and-forget: the service worker does
  // the Prompt API call after the page has already redirected, so it can
  // never delay or block the gate.
  function requestAiRegrade(prevState, context) {
    try {
      if (!chrome.runtime || !chrome.runtime.sendMessage) return;
      chrome.runtime.sendMessage({
        type: 'aiRegrade',
        setName: setName,
        question: context.question,
        answer: context.answer,
        attempts: context.attempts,
        revealed: context.revealed,
        seconds: context.seconds,
        prevState: prevState,
      });
    } catch (e) {
      /* AI is a bonus, never a requirement */
    }
  }

  // ------------------------------------------------------------------
  // Page flow
  // ------------------------------------------------------------------
  function pass() {
    if (finished) return;
    finished = true;

    var prevState = card.srsState;
    var quality = heuristicQuality();
    var seconds = (Date.now() - startedAt) / 1000;

    // Schedule first so it survives the navigation, then redirect instantly.
    applySchedule(prevState, quality)
      .catch(function () {})
      .then(function () {
        allow();
      });

    requestAiRegrade(prevState, {
      question: card.q,
      answer: card.a,
      attempts: card.attempts,
      revealed: revealed,
      seconds: seconds,
    });
  }

  function markWrong() {
    wrongAttempts += 1;
    if (!revealed) {
      revealed = true;
      els.revealAnswer.textContent = card.a;
      els.reveal.hidden = false;
    }
    els.input.value = '';
    els.input.placeholder = 'Type it exactly';
    els.input.classList.remove('shake');
    // Restart the shake animation.
    void els.input.offsetWidth;
    els.input.classList.add('shake');
    els.input.focus();
  }

  function checkAnswer() {
    if (!card || finished) return;
    var given = els.input.value;
    if (!given.trim()) return;
    card.attempts.push(given);
    if (answersMatch(given, card.a)) {
      pass();
    } else {
      markWrong();
    }
  }

  function showNoSet() {
    els.question.hidden = true;
    els.form.hidden = true;
    els.noSet.hidden = false;
    els.continueAnyway.focus();
  }

  function loadCard() {
    var now = Date.now();
    var load;
    try {
      load = chrome.storage.local.get(['studySets', 'activeSet']);
    } catch (e) {
      showNoSet(); // e.g. previewing block.html outside the extension
      return;
    }
    load.then(function (data) {
      var sets = data.studySets || {};
      var active = data.activeSet || '';
      var set = sets[active] || null;

      if (!set || !Array.isArray(set.cards) || set.cards.length === 0) {
        // Nothing to study: do not lock the user out.
        showNoSet();
        return;
      }

      card = pickDueCard(set, now);
      if (!card) {
        showNoSet();
        return;
      }

      setName = active;
      startedAt = now;
      card.attempts = [];
      card.srsState = (set.srs && set.srs[card.q]) || null;
      els.question.textContent = card.q;
      els.input.focus();
    });
  }

  els.form.addEventListener('submit', function (event) {
    event.preventDefault();
    checkAnswer();
  });
  els.input.addEventListener('input', function () {
    edits += 1;
  });
  els.continueAnyway.addEventListener('click', function () {
    allow();
  });

  loadCard();
})();
