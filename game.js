(() => {
  'use strict';

  const ROUND_SECONDS = 30;
  const HOLE_COUNT = 9;
  const BASE_SPAWN_MS = 800;
  const MIN_SPAWN_MS = 390;
  const BASE_STAY_MS = 1000;
  const MIN_STAY_MS = 500;
  const HIT_SPIN_MS = 370;
  const SINK_MS = 180;
  const BEST_STORAGE_KEY = 'bondhu_bash_best_v1';

  const CHARACTERS = {
    munzir: {
      name: 'Munzir',
      img: 'assets/munzir.png',
      audio: 'assets/munzir.ogg',
    },
    nahin: {
      name: 'Nahin',
      img: 'assets/nahin.png',
      audio: 'assets/nahin.ogg',
    },
  };

  const BANGLA_SFX = ['ঠাস!', 'পটাস!', 'ধুপ!', 'থ্যাপ!'];

  const stageEl = document.getElementById('game-stage');
  const gridEl = document.getElementById('board-grid');
  const timerEl = document.getElementById('timer-value');
  const scoreEl = document.getElementById('score-value');
  const bestEl = document.getElementById('best-value');
  const muteBtn = document.getElementById('mute-btn');

  const overlayEl = document.getElementById('overlay');
  const overlayBadgeEl = document.getElementById('overlay-badge');
  const overlayTitleEl = document.getElementById('overlay-title');
  const overlaySubtitleEl = document.getElementById('overlay-subtitle');
  const resultBoxEl = document.getElementById('result-box');
  const finalScoreEl = document.getElementById('final-score');
  const finalBestEl = document.getElementById('final-best');
  const resultBreakdownEl = document.getElementById('result-breakdown');
  const startBtn = document.getElementById('start-btn');

  const holes = [];
  let score = 0;
  let bestScore = readBestScore();
  let timeLeft = ROUND_SECONDS;
  let isPlaying = false;
  let isMuted = false;
  let lastHoleIndex = -1;
  let munzirHits = 0;
  let nahinHits = 0;

  let spawnTimerId = null;
  let countdownTimerId = null;
  let shakeTimerId = null;
  let audioCtx = null;

  // Pool of Audio instances per character for rapid, zero-stutter playback
  const audioPools = {
    munzir: createAudioPool(CHARACTERS.munzir.audio, 4),
    nahin: createAudioPool(CHARACTERS.nahin.audio, 4),
  };
  const poolIndex = { munzir: 0, nahin: 0 };

  function createAudioPool(src, size) {
    const pool = [];
    for (let i = 0; i < size; i += 1) {
      const audio = new Audio(src);
      audio.preload = 'auto';
      pool.push(audio);
    }
    return pool;
  }

  function readBestScore() {
    try {
      const raw = window.localStorage.getItem(BEST_STORAGE_KEY);
      const parsed = Number.parseInt(raw || '0', 10);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    } catch (_err) {
      return 0;
    }
  }

  function writeBestScore(value) {
    try {
      window.localStorage.setItem(BEST_STORAGE_KEY, String(value));
    } catch (_err) {
      // Ignore storage failures in private browsing or restricted contexts
    }
  }

  function unlockAudioContext() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        try {
          audioCtx = new Ctx();
        } catch (_err) {
          audioCtx = null;
        }
      }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  }

  function playBambooThwack() {
    if (isMuted || !audioCtx) return;
    try {
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(72, now + 0.055);

      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.065);
    } catch (_err) {
      // Ignore Web Audio errors
    }
  }

  function playCharacterClip(charKey) {
    if (isMuted) return;
    playBambooThwack();

    const pool = audioPools[charKey];
    if (!pool || pool.length === 0) return;

    const idx = poolIndex[charKey];
    poolIndex[charKey] = (idx + 1) % pool.length;
    const clip = pool[idx];

    try {
      clip.currentTime = 0;
      const playPromise = clip.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {});
      }
    } catch (_err) {
      // Ignore playback restrictions or unsupported codec errors
    }
  }

  function createBambooSvg() {
    return `
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <g transform="rotate(34 60 60)">
          <!-- Slightly curved realistic bamboo stalk (no hand/arm) -->
          <path d="M54,6 Q59,40 57,74 Q55,96 52,114 L64,115 Q67,96 68,74 Q70,40 65,6 Z"
                fill="url(#bamboo-stalk-grad)" stroke="#2c350c" stroke-width="1.4" />
          <!-- Soft sun highlight along stalk -->
          <path d="M59,10 Q63,42 61,74 Q60,94 58,111"
                fill="none" stroke="#eef39c" stroke-width="2" opacity="0.55" stroke-linecap="round" />
          <!-- 3 darker bamboo nodes/joints -->
          <path d="M53.5,33 Q61,36.5 67.5,33 L67.8,37.5 Q61,40.5 53.5,37.5 Z" fill="url(#bamboo-node-grad)" />
          <path d="M54,68 Q61.5,71.5 68.5,68 L68.3,72.5 Q61.5,75.5 54,72.5 Z" fill="url(#bamboo-node-grad)" />
          <path d="M52.5,99 Q59,102 65.8,99 L65.4,103.2 Q59,106 52.3,103.2 Z" fill="url(#bamboo-node-grad)" />
          <!-- Small cut end rim -->
          <ellipse cx="59.5" cy="6.2" rx="5.3" ry="2.2" fill="#bfc96b" stroke="#354012" stroke-width="1" />
        </g>
      </svg>
    `;
  }

  function createSoilLipSvg(seed) {
    const grassLeft = seed % 2 === 0;
    const grassX = grassLeft ? 18 : 164;
    return `
      <svg viewBox="0 0 200 66" preserveAspectRatio="none" aria-hidden="true">
        <!-- Main freshly dug dark soil mound in front of the hole -->
        <path d="M2,48 Q20,18 55,25 Q84,12 114,22 Q146,11 174,25 Q194,28 198,50 Q176,65 100,65 Q24,65 2,48 Z"
              fill="url(#soil-mound-grad)" stroke="#1b0e05" stroke-width="1.5" />
        <!-- Wet earth ridge highlights -->
        <path d="M24,33 Q52,24 76,29 M118,27 Q148,20 172,32"
              fill="none" stroke="#855834" stroke-width="2.5" stroke-linecap="round" opacity="0.55" />
        <!-- Small soil clods & pebbles along front rim -->
        <ellipse cx="40" cy="46" rx="8" ry="5" fill="#2c190c" />
        <ellipse cx="76" cy="52" rx="10" ry="5.5" fill="#4f311b" />
        <ellipse cx="126" cy="49" rx="9" ry="5" fill="#2b180b" />
        <ellipse cx="158" cy="44" rx="7" ry="4.5" fill="#634025" />
        <ellipse cx="96" cy="42" rx="5.5" ry="3.4" fill="#6b5647" />
        <!-- Tiny grass / seedling tuft on soil lip -->
        <g transform="translate(${grassX}, 26)" fill="#628f29">
          <path d="M0,12 Q-5,1 -10,-3 Q-2,2 2,12 Q3,-2 5,-8 Q6,3 4,12 Q10,1 15,-2 Q9,5 6,12 Z" />
        </g>
      </svg>
    `;
  }

  function createBurstSvg() {
    return `
      <svg class="burst-svg" viewBox="0 0 120 72" preserveAspectRatio="none" aria-hidden="true">
        <polygon points="60,2 73,16 95,7 91,26 116,29 98,44 113,60 88,58 84,70 62,59 41,70 36,56 10,60 24,42 4,29 28,25 22,7 45,17"
                 fill="#ffd447" stroke="#b92d17" stroke-width="3.2" stroke-linejoin="round" />
      </svg>
    `;
  }

  function buildBoard() {
    const fragment = document.createDocumentFragment();

    for (let i = 0; i < HOLE_COUNT; i += 1) {
      const holeEl = document.createElement('div');
      holeEl.className = 'hole';
      holeEl.dataset.index = String(i);
      holeEl.setAttribute('role', 'gridcell');
      holeEl.setAttribute('aria-label', `Hole ${i + 1}`);

      holeEl.innerHTML = `
        <div class="hole-pit"></div>
        <div class="hole-mask">
          <div class="mole">
            <div class="mole-body">
              <img class="mole-img" src="assets/munzir.png" alt="" draggable="false">
              <div class="red-mark"></div>
            </div>
          </div>
        </div>
        <div class="hole-lip">${createSoilLipSvg(i)}</div>
        <div class="hole-fx">
          <div class="bamboo-stick">${createBambooSvg()}</div>
          <div class="dizzy-ring">
            <span class="dizzy-star dizzy-star-1">&#9733;</span>
            <span class="dizzy-star dizzy-star-2">&#9733;</span>
            <span class="dizzy-star dizzy-star-3">&#9733;</span>
          </div>
          <div class="mud-splash">
            <span class="mud-clod mud-clod-1"></span>
            <span class="mud-clod mud-clod-2"></span>
            <span class="mud-clod mud-clod-3"></span>
            <span class="mud-clod mud-clod-4"></span>
            <span class="mud-clod mud-clod-5"></span>
            <span class="mud-clod mud-clod-6"></span>
            <span class="mud-clod mud-clod-7"></span>
          </div>
          <div class="impact-burst">
            <div class="burst-star-wrap">
              ${createBurstSvg()}
              <span class="bangla-sfx">ঠাস!</span>
            </div>
            <span class="plus-one">+1</span>
          </div>
        </div>
      `;

      const moleEl = holeEl.querySelector('.mole');
      const imgEl = holeEl.querySelector('.mole-img');
      const sfxEl = holeEl.querySelector('.bangla-sfx');

      const state = {
        index: i,
        el: holeEl,
        moleEl,
        imgEl,
        sfxEl,
        active: false,
        hit: false,
        character: 'munzir',
        hideTimer: null,
        cleanupTimer: null,
        fxTimer: null,
      };

      holeEl.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        handleHoleTap(state);
      });

      holes.push(state);
      fragment.appendChild(holeEl);
    }

    gridEl.appendChild(fragment);
  }

  function clearHoleTimers(hole) {
    if (hole.hideTimer) {
      clearTimeout(hole.hideTimer);
      hole.hideTimer = null;
    }
    if (hole.cleanupTimer) {
      clearTimeout(hole.cleanupTimer);
      hole.cleanupTimer = null;
    }
    if (hole.fxTimer) {
      clearTimeout(hole.fxTimer);
      hole.fxTimer = null;
    }
  }

  function resetHoleImmediate(hole) {
    clearHoleTimers(hole);
    hole.active = false;
    hole.hit = false;
    hole.moleEl.classList.remove('is-up', 'is-hit', 'is-sinking');
    hole.el.classList.remove('is-whacking', 'is-whacking-left', 'is-impact');
  }

  function getSpeedTimings() {
    const spawnMs = Math.max(MIN_SPAWN_MS, BASE_SPAWN_MS - score * 12);
    const stayMs = Math.max(MIN_STAY_MS, BASE_STAY_MS - score * 14);
    return { spawnMs, stayMs };
  }

  function pickEmptyHole() {
    const available = holes.filter((h) => !h.active && h.index !== lastHoleIndex);
    const pool = available.length > 0 ? available : holes.filter((h) => !h.active);
    if (pool.length === 0) return null;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    lastHoleIndex = chosen.index;
    return chosen;
  }

  function spawnFace() {
    if (!isPlaying) return;

    const hole = pickEmptyHole();
    if (hole) {
      const charKey = Math.random() < 0.5 ? 'munzir' : 'nahin';
      const charInfo = CHARACTERS[charKey];

      resetHoleImmediate(hole);
      hole.active = true;
      hole.hit = false;
      hole.character = charKey;
      hole.imgEl.src = charInfo.img;
      hole.imgEl.alt = charInfo.name;

      // Force layout flush before adding is-up so consecutive spawns always slide smoothly
      void hole.moleEl.offsetWidth;
      hole.moleEl.classList.add('is-up');

      const { stayMs } = getSpeedTimings();
      hole.hideTimer = setTimeout(() => {
        sinkHole(hole);
      }, stayMs);
    }

    const { spawnMs } = getSpeedTimings();
    spawnTimerId = setTimeout(spawnFace, spawnMs);
  }

  function sinkHole(hole) {
    if (!hole.active || hole.hit) return;
    hole.moleEl.classList.remove('is-up');
    hole.moleEl.classList.add('is-sinking');

    hole.cleanupTimer = setTimeout(() => {
      resetHoleImmediate(hole);
    }, SINK_MS);
  }

  function triggerScreenShake() {
    if (shakeTimerId) {
      clearTimeout(shakeTimerId);
    }
    stageEl.classList.remove('is-shaking');
    void stageEl.offsetWidth;
    stageEl.classList.add('is-shaking');
    shakeTimerId = setTimeout(() => {
      stageEl.classList.remove('is-shaking');
      shakeTimerId = null;
    }, 170);
  }

  function handleHoleTap(hole) {
    if (!isPlaying || !hole.active || hole.hit) return;

    unlockAudioContext();
    hole.hit = true;

    if (hole.hideTimer) {
      clearTimeout(hole.hideTimer);
      hole.hideTimer = null;
    }

    // Score & stats
    score += 1;
    if (hole.character === 'munzir') {
      munzirHits += 1;
    } else {
      nahinHits += 1;
    }

    if (score > bestScore) {
      bestScore = score;
      writeBestScore(bestScore);
    }
    updateHud();

    // Random Bangla comic word & whack angle
    const sfxWord = BANGLA_SFX[Math.floor(Math.random() * BANGLA_SFX.length)];
    hole.sfxEl.textContent = sfxWord;

    const whackFromLeft = hole.index % 3 === 0 || (hole.index % 3 === 1 && Math.random() < 0.5);
    hole.el.classList.remove('is-whacking', 'is-whacking-left', 'is-impact');
    void hole.el.offsetWidth;

    hole.el.classList.add(whackFromLeft ? 'is-whacking-left' : 'is-whacking');
    hole.el.classList.add('is-impact');
    hole.moleEl.classList.add('is-hit');

    triggerScreenShake();
    playCharacterClip(hole.character);

    // After squash + 360 wobble, drop the face back into the soil
    hole.cleanupTimer = setTimeout(() => {
      hole.moleEl.classList.remove('is-up');
      hole.moleEl.classList.add('is-sinking');

      hole.fxTimer = setTimeout(() => {
        resetHoleImmediate(hole);
      }, SINK_MS + 60);
    }, HIT_SPIN_MS);
  }

  function updateHud() {
    scoreEl.textContent = String(score);
    bestEl.textContent = String(bestScore);
    timerEl.textContent = `${timeLeft}s`;
    timerEl.classList.toggle('is-urgent', isPlaying && timeLeft <= 5);
  }

  function startRound() {
    unlockAudioContext();
    stopRoundTimers();
    holes.forEach(resetHoleImmediate);

    score = 0;
    timeLeft = ROUND_SECONDS;
    lastHoleIndex = -1;
    munzirHits = 0;
    nahinHits = 0;
    isPlaying = true;

    overlayEl.classList.remove('is-visible');
    updateHud();

    // First face pops up promptly after starting
    spawnTimerId = setTimeout(spawnFace, 240);

    countdownTimerId = setInterval(() => {
      timeLeft -= 1;
      updateHud();
      if (timeLeft <= 0) {
        endRound();
      }
    }, 1000);
  }

  function stopRoundTimers() {
    if (spawnTimerId) {
      clearTimeout(spawnTimerId);
      spawnTimerId = null;
    }
    if (countdownTimerId) {
      clearInterval(countdownTimerId);
      countdownTimerId = null;
    }
  }

  function endRound() {
    isPlaying = false;
    stopRoundTimers();
    holes.forEach(resetHoleImmediate);
    updateHud();

    overlayBadgeEl.textContent = score >= bestScore && score > 0 ? 'NOTUN RECORD!' : 'KHELA SHESH';
    overlayTitleEl.textContent = score > 0 ? 'Darun Bari!' : 'Arre Dhur!';
    overlaySubtitleEl.textContent =
      score >= 25
        ? 'Bansh-er bari-te khet ekdom shaf!'
        : 'Bondhura matha tule palailo — abar dhoro!';

    finalScoreEl.textContent = String(score);
    finalBestEl.textContent = String(bestScore);
    resultBreakdownEl.textContent = `Munzir: ${munzirHits} bari  •  Nahin: ${nahinHits} bari`;
    resultBoxEl.classList.remove('hidden');
    startBtn.textContent = 'Abar Khelo';

    overlayEl.classList.add('is-visible');
  }

  function toggleMute() {
    isMuted = !isMuted;
    muteBtn.classList.toggle('is-muted', isMuted);
    muteBtn.setAttribute('aria-pressed', String(isMuted));
    muteBtn.title = isMuted ? 'Sound Off' : 'Sound On';
  }

  // Initialize
  buildBoard();
  updateHud();

  startBtn.addEventListener('click', startRound);
  muteBtn.addEventListener('click', toggleMute);
})();
