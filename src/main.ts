import './style.css';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { audio } from './audio';
import { RunwayGameEngine } from './game';
import { haptics } from './haptics';
import { fetchLeaderboard, sanitizeCallsign, submitLeaderboardScore } from './leaderboard';
import { UPGRADES } from './perks';
import { STAGES, buildDailyChallengeStage, getTodayDateKey } from './stages';
import { SaveStore } from './storage';
import type {
  DifficultyTier,
  HudSnapshot,
  LeaderboardBoard,
  LeaderboardEntry,
  RunSummary,
  StageDef,
  TacticalPerkDef,
} from './types';
import { icon, setIconLabel, hydrateIcons } from './icons';
import {
  BASE_SHARE_URL,
  type ChallengeInfo,
  buildChallengeUrl,
  buildShareCardText,
  challengeMatchesStage,
  parseChallengeFromUrl,
  renderSharePreviewHtml,
} from './share';

function diffClass(diff: DifficultyTier): string {
  if (diff === 'SUPER COMPLEX') return 'diff-SUPER';
  if (diff === 'DAILY OPS') return 'diff-DAILY';
  return `diff-${diff}`;
}

function getFeatureBadges(stage: StageDef): string[] {
  const tags: Array<[string, string]> = [];
  if (stage.features.maydayEmergencies) tags.push(['flame', 'Mayday + fire crew']);
  if (stage.features.rogueDrones) tags.push(['zap', 'Rogue drones']);
  if (stage.features.ufoEvents) tags.push(['radar', 'UFO sightings']);
  if (stage.features.storms) tags.push(['cloud', `${stage.features.storms} storm cells`]);
  if (stage.features.windShifts) tags.push(['refresh', 'Wind shifts']);
  if (stage.features.outboundTakeoffs) tags.push(['arrow', 'Departures']);
  if (stage.features.movingCarrier) tags.push(['radar', 'Moving carrier']);
  if (stage.features.dayToNight) tags.push(['timer', 'Nightfall']);
  if (stage.features.heavyCargo) tags.push(['truck', 'Heavy cargo']);
  if (stage.features.lowFuel) tags.push(['fuel', 'Low fuel']);
  if (stage.features.vipJets) tags.push(['trend', 'VIP jets']);
  if (tags.length === 0) tags.push(['orbit', 'Double-tap to hold'], ['timer', 'Slow-mo']);
  return tags.map(([ic, label]) => `${icon(ic)}<span>${label}</span>`);
}

const starsHtml = (n: number) =>
  [0, 1, 2].map((i) => `<i class="${i < n ? 'on' : ''}">★</i>`).join('');

async function bootstrap() {
  if (Capacitor.isNativePlatform()) {
    document.body.classList.add('native-app');
    try {
      await StatusBar.setStyle({ style: Style.Dark });
      await StatusBar.hide();
    } catch {
      // Ignore on unsupported devices
    }
  }

  const store = new SaveStore();
  await store.load();
  audio.enabled = store.data.soundEnabled;
  haptics.enabled = store.data.hapticsEnabled;

  const $ = <T extends HTMLElement>(id: string): T => {
    const el = document.getElementById(id);
    if (!el) throw new Error(`Missing DOM element #${id}`);
    return el as T;
  };

  const dom = {
    stageWrap: $<HTMLElement>('stage-wrap'),
    canvas: $<HTMLCanvasElement>('gameCanvas'),
    stageLabel: $<HTMLElement>('stage-label'),
    landingsVal: $<HTMLElement>('landings-val'),
    launchesWrap: $<HTMLElement>('launches-wrap'),
    launchesVal: $<HTMLElement>('launches-val'),
    scoreVal: $<HTMLElement>('score-val'),
    comboPill: $<HTMLElement>('combo-pill'),
    creditsVal: $<HTMLElement>('credits-val'),
    tcasPill: $<HTMLElement>('tcas-pill'),
    tcasVal: $<HTMLElement>('tcas-val'),
    livesBox: $<HTMLElement>('lives-box'),
    atcMessage: $<HTMLElement>('atc-message'),
    activeCount: $<HTMLElement>('active-count'),
    bestVal: $<HTMLElement>('best-val'),
    eventBanner: $<HTMLElement>('event-banner'),

    btnStages: $<HTMLButtonElement>('btn-stages'),
    btnHangar: $<HTMLButtonElement>('btn-hangar'),
    btnSpeed: $<HTMLButtonElement>('btn-speed'),
    btnSound: $<HTMLButtonElement>('btn-sound'),
    btnShare: $<HTMLButtonElement>('btn-share'),
    btnPause: $<HTMLButtonElement>('btn-pause'),
    btnStrips: $<HTMLButtonElement>('btn-strips'),
    btnFullscreen: $<HTMLButtonElement>('btn-fullscreen'),
    desktopSidebar: $<HTMLElement>('desktop-sidebar'),
    sideCount: $<HTMLElement>('side-count'),
    stripsContainer: $<HTMLElement>('strips-container'),
    btnSlowmo: $<HTMLButtonElement>('btn-slowmo'),
    slowmoFill: $<HTMLElement>('slowmo-fill'),
    slowmoLabel: $<HTMLElement>('slowmo-label'),
    btnOrbit: $<HTMLButtonElement>('btn-orbit'),
    orbitLabel: $<HTMLElement>('orbit-label'),
    empChip: $<HTMLElement>('emp-chip'),
    empLabel: $<HTMLElement>('emp-label'),

    titleModal: $<HTMLElement>('title-modal'),
    titleStars: $<HTMLElement>('title-stars'),
    titleBest: $<HTMLElement>('title-best'),
    titleCredits: $<HTMLElement>('title-credits'),
    btnTitlePlay: $<HTMLButtonElement>('btn-title-play'),
    btnTitleDaily: $<HTMLButtonElement>('btn-title-daily'),
    btnTitleRanks: $<HTMLButtonElement>('btn-title-ranks'),
    btnInstall: $<HTMLButtonElement>('btn-install'),
    iosInstallHint: $<HTMLElement>('ios-install-hint'),
    btnSpeedDock: $<HTMLButtonElement>('btn-speed-dock'),
    btnPauseSound: $<HTMLButtonElement>('btn-pause-sound'),
    btnPauseShare: $<HTMLButtonElement>('btn-pause-share'),
    btnSideRanks: $<HTMLButtonElement>('btn-side-ranks'),
    sideBoardList: $<HTMLElement>('side-board-list'),
    sideBestDaily: $<HTMLElement>('side-best-daily'),
    introModal: $<HTMLElement>('intro-modal'),
    introBadge: $<HTMLElement>('intro-badge'),
    introCredits: $<HTMLElement>('intro-credits'),
    introTitle: $<HTMLElement>('intro-title'),
    introSub: $<HTMLElement>('intro-sub'),
    introChallenge: $<HTMLElement>('intro-challenge'),
    introTags: $<HTMLElement>('intro-tags'),
    introTip: $<HTMLElement>('intro-tip'),
    btnStartStage: $<HTMLButtonElement>('btn-start-stage'),
    btnOpenMap: $<HTMLButtonElement>('btn-open-map'),
    btnOpenUpgrades: $<HTMLButtonElement>('btn-open-upgrades'),

    hubModal: $<HTMLElement>('hub-modal'),
    totalStarsLabel: $<HTMLElement>('total-stars-label'),
    btnCloseHub: $<HTMLButtonElement>('btn-close-hub'),
    tabStages: $<HTMLButtonElement>('tab-stages'),
    tabRanks: $<HTMLButtonElement>('tab-ranks'),
    tabUpgrades: $<HTMLButtonElement>('tab-upgrades'),
    tabStats: $<HTMLButtonElement>('tab-stats'),
    panelStages: $<HTMLElement>('panel-stages'),
    panelRanks: $<HTMLElement>('panel-ranks'),
    panelUpgrades: $<HTMLElement>('panel-upgrades'),
    panelStats: $<HTMLElement>('panel-stats'),
    btnLbDaily: $<HTMLButtonElement>('btn-lb-daily'),
    btnLbAlltime: $<HTMLButtonElement>('btn-lb-alltime'),
    btnLbRefresh: $<HTMLButtonElement>('btn-lb-refresh'),
    inputHubCallsign: $<HTMLInputElement>('input-hub-callsign'),
    btnSaveCallsign: $<HTMLButtonElement>('btn-save-callsign'),
    lbStatus: $<HTMLElement>('lb-status'),
    lbList: $<HTMLElement>('lb-list'),
    dailyKicker: $<HTMLElement>('daily-kicker'),
    dailyTitle: $<HTMLElement>('daily-title'),
    dailyMutators: $<HTMLElement>('daily-mutators'),
    btnPlayDaily: $<HTMLButtonElement>('btn-play-daily'),
    btnUnlockAll: $<HTMLButtonElement>('btn-unlock-all'),
    stageGrid: $<HTMLElement>('stage-grid'),
    upgradeCreditsVal: $<HTMLElement>('upgrade-credits-val'),
    upgradesList: $<HTMLElement>('upgrades-list'),
    statsGrid: $<HTMLElement>('stats-grid'),
    btnToggleHaptics: $<HTMLButtonElement>('btn-toggle-haptics'),

    pauseModal: $<HTMLElement>('pause-modal'),
    pauseStageSub: $<HTMLElement>('pause-stage-sub'),
    btnResumePause: $<HTMLButtonElement>('btn-resume-pause'),
    btnRestartPause: $<HTMLButtonElement>('btn-restart-pause'),
    btnPauseMap: $<HTMLButtonElement>('btn-pause-map'),

    perkModal: $<HTMLElement>('perk-modal'),
    perkGrid: $<HTMLElement>('perk-grid'),

    clearModal: $<HTMLElement>('clear-modal'),
    clearStars: $<HTMLElement>('clear-stars'),
    clearTitle: $<HTMLElement>('clear-title'),
    clearSub: $<HTMLElement>('clear-sub'),
    clearChallenge: $<HTMLElement>('clear-challenge'),
    clearScore: $<HTMLElement>('clear-score'),
    clearLandings: $<HTMLElement>('clear-landings'),
    clearCredits: $<HTMLElement>('clear-credits'),
    clearSpecial: $<HTMLElement>('clear-special'),
    clearSharePreview: $<HTMLElement>('clear-share-preview'),
    inputClearCallsign: $<HTMLInputElement>('input-clear-callsign'),
    btnSubmitClear: $<HTMLButtonElement>('btn-submit-clear'),
    clearLbMsg: $<HTMLElement>('clear-lb-msg'),
    btnNextStage: $<HTMLButtonElement>('btn-next-stage'),
    btnEndless: $<HTMLButtonElement>('btn-endless'),
    btnClearUpgrades: $<HTMLButtonElement>('btn-clear-upgrades'),
    btnShareClear: $<HTMLButtonElement>('btn-share-clear'),
    btnReplayClear: $<HTMLButtonElement>('btn-replay-clear'),

    gameoverModal: $<HTMLElement>('gameover-modal'),
    overReason: $<HTMLElement>('over-reason'),
    overChallenge: $<HTMLElement>('over-challenge'),
    overScore: $<HTMLElement>('over-score'),
    overLandings: $<HTMLElement>('over-landings'),
    overCredits: $<HTMLElement>('over-credits'),
    overStreak: $<HTMLElement>('over-streak'),
    overSharePreview: $<HTMLElement>('over-share-preview'),
    inputOverCallsign: $<HTMLInputElement>('input-over-callsign'),
    btnSubmitOver: $<HTMLButtonElement>('btn-submit-over'),
    overLbMsg: $<HTMLElement>('over-lb-msg'),
    btnRetry: $<HTMLButtonElement>('btn-retry'),
    btnShareOver: $<HTMLButtonElement>('btn-share-over'),
    btnOverUpgrades: $<HTMLButtonElement>('btn-over-upgrades'),
    btnOverMap: $<HTMLButtonElement>('btn-over-map'),
  };

  hydrateIcons();
  const setSoundIcon = () => {
    setIconLabel(dom.btnSound, audio.enabled ? 'volume' : 'mute');
    setIconLabel(dom.btnPauseSound, audio.enabled ? 'volume' : 'mute', audio.enabled ? 'Sound on' : 'Sound off');
  };
  const setPauseIcon = (paused: boolean) => setIconLabel(dom.btnPause, paused ? 'play' : 'pause');
  setSoundIcon();
  setPauseIcon(false);

  const closeAllModals = () => {
    dom.titleModal.classList.remove('active');
    dom.introModal.classList.remove('active');
    dom.hubModal.classList.remove('active');
    dom.pauseModal.classList.remove('active');
    dom.perkModal.classList.remove('active');
    dom.clearModal.classList.remove('active');
    dom.gameoverModal.classList.remove('active');
  };

  let hubReturnToTitle = false;
  const activeChallenge: ChallengeInfo | null = parseChallengeFromUrl(
    window.location.search,
    STAGES.length
  );
  const isCompact = () => window.innerWidth <= 560;

  const showTitle = () => {
    closeAllModals();
    const bestOverall = STAGES.reduce((m, st) => Math.max(m, store.getRecord(st.id).bestScore), 0);
    dom.titleStars.textContent = `${store.totalStars()}/${STAGES.length * 3}`;
    dom.titleBest.textContent = bestOverall.toLocaleString();
    dom.titleCredits.textContent = String(store.data.credits);
    const nextId = Math.min(STAGES.length, Math.max(1, store.data.highestUnlocked));
    setIconLabel(
      dom.btnTitlePlay,
      'play',
      store.totalStars() === 0 ? 'Start your first shift' : `Continue · Stage ${nextId}`
    );
    dom.titleModal.classList.add('active');
  };

  const showIntro = (stage: StageDef) => {
    closeAllModals();
    dom.introBadge.className = `diff-badge ${diffClass(stage.difficulty)}`;
    dom.introBadge.textContent = stage.isDaily
      ? `DAILY OPS • ${stage.dailyDateKey}`
      : `STAGE ${stage.id} • ${stage.difficulty}`;
    dom.introCredits.innerHTML = `${icon('coin')}<span>${store.data.credits}</span>`;
    dom.introTitle.textContent = stage.name;
    const goalText = stage.targetLaunches
      ? `Goal: ${stage.targetLandings} Land + ${stage.targetLaunches} Launch`
      : `Goal: ${stage.targetLandings} Landings`;
    dom.introSub.textContent = `${stage.subtitle} • ${goalText}`;

    const matchesChallenge =
      activeChallenge &&
      ((activeChallenge.mode === 'daily' &&
        stage.isDaily &&
        stage.dailyDateKey === activeChallenge.dailyDateKey) ||
        (activeChallenge.mode === 'stage' &&
          !stage.isDaily &&
          stage.id === activeChallenge.stageId));
    if (matchesChallenge && activeChallenge) {
      const from = activeChallenge.fromCallsign || 'A FRIEND';
      dom.introChallenge.className = 'challenge-banner';
      dom.introChallenge.textContent =
        activeChallenge.targetScore > 0
          ? `CHALLENGE FROM ${from} · BEAT ${activeChallenge.targetScore.toLocaleString()} PTS`
          : `SHIFT CHALLENGE FROM ${from}`;
      dom.introChallenge.hidden = false;
    } else {
      dom.introChallenge.hidden = true;
    }

    dom.introTags.innerHTML = getFeatureBadges(stage)
      .map((t) => `<span class="ftag">${t}</span>`)
      .join('');
    dom.introTip.textContent = stage.tip;
    dom.btnStartStage.textContent = stage.isDaily
      ? 'Launch Daily Ops (2x Credits)'
      : `Take Control — Stage ${stage.id}`;
    dom.introModal.classList.add('active');
  };

  let activeLeaderboard: LeaderboardBoard = 'daily';

  const renderLeaderboardList = (entries: LeaderboardEntry[], online: boolean) => {
    dom.lbList.innerHTML = '';
    if (!online) {
      dom.lbStatus.textContent = 'Global Tower offline — deploy the Cloudflare Worker to go live.';
      return;
    }
    const todayKey = getTodayDateKey();
    if (entries.length === 0) {
      dom.lbStatus.textContent =
        activeLeaderboard === 'daily'
          ? `No Daily Ops scores yet for ${todayKey} — be #1 today!`
          : 'No global scores posted yet — claim #1!';
      return;
    }
    dom.lbStatus.textContent =
      activeLeaderboard === 'daily'
        ? `Today's Daily Ops (${todayKey}) • Top ${entries.length}`
        : `Global All-Time • Top ${entries.length}`;

    const myCs = sanitizeCallsign(store.data.callsign);
    entries.forEach((entry, idx) => {
      const rank = idx + 1;
      const medal = String(rank).padStart(2, '0');
      const row = document.createElement('div');
      row.className = `lb-row${rank <= 3 ? ` podium p${rank}` : ''}${myCs && entry.callsign === myCs ? ' me' : ''}`;
      row.innerHTML = `
        <div class="lb-rank">${medal}</div>
        <div>
          <div class="lb-name">${entry.callsign}</div>
          <div class="lb-meta">${entry.stageName} • ${entry.landings} landed</div>
        </div>
        <div class="lb-score">${entry.score.toLocaleString()}</div>
      `;
      dom.lbList.appendChild(row);
    });
  };

  const sidebarVisible = () =>
    !Capacitor.isNativePlatform() &&
    window.innerWidth >= 980 &&
    !dom.desktopSidebar.classList.contains('collapsed');

  const loadSideBoard = async () => {
    const todayKey = getTodayDateKey();
    const myBest = store.getDailyBest(todayKey);
    dom.sideBestDaily.textContent = myBest > 0 ? myBest.toLocaleString() : '—';
    if (!sidebarVisible()) return;
    const { entries, online } = await fetchLeaderboard('daily', todayKey);
    if (!online) {
      dom.sideBoardList.innerHTML = '<div class="strip-empty">Rankings offline.</div>';
      return;
    }
    if (entries.length === 0) {
      dom.sideBoardList.innerHTML =
        '<div class="strip-empty">No scores yet today.<br />Play Daily Ops to claim #1.</div>';
      return;
    }
    const myCs = sanitizeCallsign(store.data.callsign);
    dom.sideBoardList.innerHTML = entries
      .slice(0, 5)
      .map(
        (e, i) => `<div class="sb-row${i === 0 ? ' p1' : ''}${myCs && e.callsign === myCs ? ' me' : ''}">
          <span class="sb-rank">${String(i + 1).padStart(2, '0')}</span>
          <span class="sb-name">${e.callsign}</span>
          <span class="sb-score">${e.score.toLocaleString()}</span>
        </div>`
      )
      .join('');
  };

  const loadLeaderboard = async (board: LeaderboardBoard = activeLeaderboard) => {
    activeLeaderboard = board;
    dom.btnLbDaily.classList.toggle('active', board === 'daily');
    dom.btnLbAlltime.classList.toggle('active', board === 'alltime');
    dom.inputHubCallsign.value = store.data.callsign;
    dom.lbStatus.textContent = 'Fetching live tower rankings...';
    dom.lbList.innerHTML = '';
    const { entries, online } = await fetchLeaderboard(board, getTodayDateKey());
    renderLeaderboardList(entries, online);
  };

  const setHubTab = (tab: 'stages' | 'ranks' | 'upgrades' | 'stats') => {
    dom.tabStages.classList.toggle('active', tab === 'stages');
    dom.tabRanks.classList.toggle('active', tab === 'ranks');
    dom.tabUpgrades.classList.toggle('active', tab === 'upgrades');
    dom.tabStats.classList.toggle('active', tab === 'stats');
    dom.panelStages.classList.toggle('active', tab === 'stages');
    dom.panelRanks.classList.toggle('active', tab === 'ranks');
    dom.panelUpgrades.classList.toggle('active', tab === 'upgrades');
    dom.panelStats.classList.toggle('active', tab === 'stats');
    if (tab === 'ranks') {
      void loadLeaderboard(activeLeaderboard);
    }
  };

  const isDevMode = new URLSearchParams(window.location.search).get('dev') === '1';

  const renderHub = () => {
    dom.totalStarsLabel.textContent = `${store.totalStars()} / ${STAGES.length * 3} stars · ${store.data.credits} credits`;
    dom.upgradeCreditsVal.innerHTML = `${icon('coin')}<span>${store.data.credits}</span>`;
    if (isDevMode) {
      dom.btnUnlockAll.style.display = 'inline-block';
      dom.btnUnlockAll.textContent = store.data.unlockAllDev ? 'Lock Progress' : 'Unlock All';
    } else {
      dom.btnUnlockAll.style.display = 'none';
    }

    // Daily Ops card (scaled to player's highest unlocked stage)
    const todayKey = getTodayDateKey();
    const highestUnlocked = store.data.highestUnlocked;
    const dailyStage = buildDailyChallengeStage(todayKey, highestUnlocked);
    const clearedToday = store.isDailyCleared(todayKey);
    const dailyBest = store.getDailyBest(todayKey);
    const tierTag =
      highestUnlocked <= 3
        ? 'Cadet tier'
        : highestUnlocked <= 7
          ? 'Veteran tier'
          : 'Ace tier';
    dom.dailyKicker.textContent = `Daily Ops · ${tierTag} · 2× credits`;
    dom.dailyTitle.textContent = `${dailyStage.name}${clearedToday ? ' ✓' : ''}`;
    dom.dailyMutators.textContent = `${dailyStage.dailyMutators?.join(' · ') ?? ''}${
      dailyBest > 0 ? ` · Best ${dailyBest}` : ''
    }`;
    dom.btnPlayDaily.textContent = clearedToday ? 'Replay Daily' : 'Play Daily';

    // 12 Stages Grid
    dom.stageGrid.innerHTML = '';
    for (const st of STAGES) {
      const unlocked = store.isStageUnlocked(st.id, isDevMode);
      const rec = store.getRecord(st.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `stage-tile${unlocked ? '' : ' locked'}${
        !engine.stage.isDaily && engine.stage.id === st.id ? ' active-stage' : ''
      }`;
      btn.innerHTML = `
        <div class="st-top">
          <span class="st-num">${String(st.id).padStart(2, '0')}</span>
          <span class="st-stars">${unlocked ? starsHtml(rec.stars) : icon('lock')}</span>
        </div>
        <div class="st-name">${st.name}</div>
        <div class="st-sub">${st.subtitle}</div>
        <div class="st-foot">
          <span class="diff-badge ${diffClass(st.difficulty)}">${st.difficulty}</span>
          <span class="st-best">${rec.bestScore > 0 ? `Best ${rec.bestScore}` : `${st.targetLandings} flights`}</span>
        </div>
      `;
      if (unlocked) {
        btn.addEventListener('click', () => {
          engine.loadStage(st.id, false);
          showIntro(st);
        });
      }
      dom.stageGrid.appendChild(btn);
    }

    // Tower Upgrades List
    dom.upgradesList.innerHTML = '';
    for (const u of UPGRADES) {
      const lvl = store.getUpgradeLevel(u.id);
      const isMax = lvl >= u.maxLevel;
      const cost = isMax ? 0 : u.costs[lvl];
      const canBuy = !isMax && store.data.credits >= cost;

      const row = document.createElement('div');
      row.className = 'upgrade-row';
      const pips = Array.from({ length: u.maxLevel })
        .map((_, idx) => `<span class="pip${idx < lvl ? ' filled' : ''}"></span>`)
        .join('');

      row.innerHTML = `
        <div class="upg-info">
          <div class="upg-title-row">
            <span class="upg-ico">${icon(u.icon)}</span>
            <span>${u.name}</span>
            <span class="upg-pips">${pips}</span>
          </div>
          <div class="upg-desc">${isMax ? u.summary(lvl) : u.nextBenefit(lvl + 1)}</div>
        </div>
      `;

      const buyBtn = document.createElement('button');
      buyBtn.type = 'button';
      buyBtn.className = `upg-buy-btn${isMax ? ' maxed' : ''}`;
      buyBtn.disabled = !canBuy && !isMax;
      if (isMax) buyBtn.textContent = 'Maxed';
      else buyBtn.innerHTML = `${icon('coin')}<span>${cost}</span>`;
      if (!isMax) {
        buyBtn.addEventListener('click', () => {
          audio.init();
          if (store.buyUpgrade(u.id)) {
            audio.playUpgradeBuy();
            haptics.lock();
            engine.rebuildZones();
            engine.pushHud();
            renderHub();
          } else {
            audio.playMismatch();
          }
        });
      }
      row.appendChild(buyBtn);
      dom.upgradesList.appendChild(row);
    }

    // Career Flight Log Stats
    const s = store.data.stats;
    dom.statsGrid.innerHTML = `
      <div class="stat-card"><div class="stat-card-k">TOTAL LANDINGS</div><div class="stat-card-v">${s.totalLandings}</div></div>
      <div class="stat-card"><div class="stat-card-k">MAYDAYS SAVED</div><div class="stat-card-v">${s.maydaysSaved}</div></div>
      <div class="stat-card"><div class="stat-card-k">DRONES / UFOS EMP'D</div><div class="stat-card-v">${s.hazardsJammed}</div></div>
      <div class="stat-card"><div class="stat-card-k">BEST LANDING STREAK</div><div class="stat-card-v">${s.bestStreak}</div></div>
      <div class="stat-card"><div class="stat-card-k">DAILY OPS CLEARED</div><div class="stat-card-v">${s.dailyCompletedDates.length}</div></div>
      <div class="stat-card"><div class="stat-card-k">ATC CREDITS</div><div class="stat-card-v">${store.data.credits}</div></div>
    `;
    dom.btnToggleHaptics.textContent = store.data.hapticsEnabled ? 'ON' : 'OFF';
  };

  const openHub = (tab: 'stages' | 'ranks' | 'upgrades' | 'stats' = 'stages', fromTitle = false) => {
    hubReturnToTitle = fromTitle;
    engine.isPaused = true;
    setPauseIcon(true);
    closeAllModals();
    setHubTab(tab);
    renderHub();
    dom.hubModal.classList.add('active');
  };

  const updateHud = (hud: HudSnapshot) => {
    const compact = isCompact();
    dom.stageLabel.textContent = hud.stage.isDaily
      ? hud.endlessMode
        ? 'Daily ∞'
        : compact
          ? 'Daily'
          : 'Daily Ops'
      : hud.endlessMode
        ? `S${hud.stage.id} ∞`
        : compact
          ? `S${hud.stage.id}`
          : `Stage ${hud.stage.id}`;
    dom.landingsVal.textContent = hud.endlessMode
      ? `${hud.landings}`
      : `${hud.landings}/${hud.stage.targetLandings}`;
    if (hud.stage.targetLaunches) {
      dom.launchesWrap.style.display = 'inline-flex';
      dom.launchesVal.textContent = `${hud.launches}/${hud.stage.targetLaunches}`;
    } else {
      dom.launchesWrap.style.display = 'none';
    }
    dom.scoreVal.textContent = String(hud.score);
    dom.bestVal.textContent = String(hud.bestScore);
    dom.creditsVal.textContent = String(hud.credits + hud.runCredits);
    dom.activeCount.textContent = `${hud.activeFlights} active${
      hud.orbitingCount > 0 ? ` (${hud.orbitingCount} orbit)` : ''
    }`;
    dom.atcMessage.textContent = hud.atcMessage;

    if (hud.multiplier > 1) {
      dom.comboPill.style.display = 'inline-block';
      dom.comboPill.textContent = `${hud.multiplier}x`;
    } else {
      dom.comboPill.style.display = 'none';
    }

    if (hud.tcasShields > 0) {
      dom.tcasPill.style.display = 'inline-flex';
      dom.tcasVal.textContent = String(hud.tcasShields);
    } else {
      dom.tcasPill.style.display = 'none';
    }

    dom.livesBox.querySelectorAll('.life-heart').forEach((heart, idx) => {
      heart.classList.toggle('lost', idx >= hud.lives);
    });

    if (hud.eventBanner) {
      dom.eventBanner.textContent = hud.eventBanner;
      dom.eventBanner.className = `event-banner visible tone-${hud.eventBannerTone}`;
    } else {
      dom.eventBanner.classList.remove('visible');
    }

    // Slow-Mo button charge
    dom.slowmoFill.style.width = `${Math.round(hud.slowMoCharge * 100)}%`;
    dom.btnSlowmo.classList.toggle('active', hud.slowMoActive);
    dom.slowmoLabel.textContent = hud.slowMoActive
      ? '0.35x'
      : `${Math.round(hud.slowMoCharge * 100)}%`;

    // Orbit button state
    dom.btnOrbit.classList.toggle('active', hud.selectedPlaneOrbiting);
    dom.orbitLabel.textContent = hud.selectedPlaneOrbiting ? 'RESUME' : 'ORBIT';

    // Sync speed button from engine truth
    dom.btnSpeed.textContent = `${hud.gameSpeed}x`;
    dom.btnSpeedDock.textContent = `${hud.gameSpeed}x`;

    // EMP chip state (hidden on stages with no drones or UFOs)
    const hasEmpTargets = Boolean(hud.stage.features.rogueDrones || hud.stage.features.ufoEvents);
    dom.empChip.style.display = hasEmpTargets ? 'inline-flex' : 'none';
    if (hasEmpTargets) {
      if (hud.empCooldownRatio > 0.01) {
        dom.empChip.className = 'emp-chip cooling';
        dom.empLabel.textContent = `EMP ${Math.round((1 - hud.empCooldownRatio) * 100)}%`;
      } else if (hud.activeHazards > 0) {
        dom.empChip.className = 'emp-chip alert';
        dom.empLabel.textContent = `TAP INTRUDER (${hud.activeHazards})`;
      } else {
        dom.empChip.className = 'emp-chip';
        dom.empLabel.textContent = 'EMP READY';
      }
    }

    // Desktop Flight Strips Sidebar (only rendered when visible on desktop >= 980px)
    if (
      !Capacitor.isNativePlatform() &&
      window.innerWidth >= 980 &&
      !dom.desktopSidebar.classList.contains('collapsed')
    ) {
      const totalItems =
        hud.flightStrips.length + hud.outboundStrips.length + hud.hazardStrips.length;
      dom.sideCount.textContent = `${hud.activeFlights} ACTIVE`;

      if (totalItems === 0) {
        dom.stripsContainer.innerHTML =
          '<div class="strip-empty">Radar clear — awaiting inbound traffic.</div>';
      } else {
        const frag = document.createDocumentFragment();

        // 1. Active Intruders (Drones / UFOs)
        for (const hz of hud.hazardStrips) {
          const el = document.createElement('div');
          el.className = 'flight-strip strip-hazard';
          el.innerHTML = `
            <div class="strip-row">
              <span class="strip-id">${hz.kind === 'ufo' ? 'UFO' : 'DRONE'}</span>
              <button type="button" class="strip-act-btn">${
                hud.empCooldownRatio > 0.01 ? 'COOLING' : 'EMP'
              }</button>
            </div>
            <div class="strip-sub">Hostile airspace intruder • ${hz.lifeSec}s</div>
          `;
          el.querySelector('button')?.addEventListener('click', (ev) => {
            ev.stopPropagation();
            engine.zapHazardByIndex(hz.index);
          });
          frag.appendChild(el);
        }

        // 2. Waiting Outbound Departures
        for (const dep of hud.outboundStrips) {
          const el = document.createElement('div');
          el.className = 'flight-strip strip-outbound';
          el.innerHTML = `
            <div class="strip-row">
              <span class="strip-id">DEP ${dep.id}</span>
              <button type="button" class="strip-act-btn">LAUNCH</button>
            </div>
            <div class="strip-row">
              <span class="strip-sub">Hold short RWY ${dep.zoneName}</span>
              <span class="strip-pill ${dep.patienceRatio < 0.3 ? 'danger' : 'orbit'}">${dep.patienceSec}s</span>
            </div>
          `;
          el.querySelector('button')?.addEventListener('click', (ev) => {
            ev.stopPropagation();
            engine.launchOutboundById(dep.id);
          });
          frag.appendChild(el);
        }

        // 3. Inbound Aircraft Strips
        for (const fl of hud.flightStrips) {
          const el = document.createElement('div');
          el.className = `flight-strip color-${fl.padColor}${fl.selected ? ' selected' : ''}${
            fl.danger || fl.isMayday ? ' strip-danger' : ''
          }`;

          let pillCls = '';
          let pillText = 'CRUISE';
          if (fl.danger) {
            pillCls = 'danger';
            pillText = 'TCAS!';
          } else if (fl.isMayday) {
            pillCls = 'danger';
            pillText = `MAYDAY ${fl.fuelSec}s`;
          } else if (fl.lowFuel) {
            pillCls = fl.fuelSec < 9 ? 'danger' : 'warn';
            pillText = `FUEL ${fl.fuelSec}s`;
          } else if (fl.state === 'orbiting') {
            pillCls = 'orbit';
            pillText = 'HOLDING';
          } else if (fl.state === 'approaching' || fl.state === 'landing') {
            pillCls = 'final';
            pillText = fl.lockedZoneName ? `FINAL ${fl.lockedZoneName}` : 'FINAL';
          } else if (fl.lockedZoneName) {
            pillCls = 'final';
            pillText = `→ ${fl.lockedZoneName}`;
          }

          const fuelBar = fl.lowFuel
            ? `<div class="strip-bar"><div class="strip-bar-fill" style="width:${Math.round(
                fl.fuelRatio * 100
              )}%;background:${fl.fuelRatio < 0.3 || fl.isMayday ? '#ef4444' : '#f59e0b'};"></div></div>`
            : '';

          el.innerHTML = `
            <div class="strip-row">
              <span class="strip-id">${fl.isVip ? '★ ' : ''}${fl.id}</span>
              <span class="strip-pill ${pillCls}">${pillText}</span>
            </div>
            <div class="strip-row">
              <span class="strip-sub">${fl.name}</span>
              ${
                fl.state !== 'landing' && fl.state !== 'foam_hold'
                  ? `<button type="button" class="strip-act-btn">${
                      fl.state === 'orbiting' ? 'Resume' : 'Hold'
                    }</button>`
                  : ''
              }
            </div>
            ${fuelBar}
          `;
          el.addEventListener('click', () => engine.selectPlaneById(fl.id));
          el.querySelector('button')?.addEventListener('click', (ev) => {
            ev.stopPropagation();
            engine.toggleOrbitById(fl.id);
          });
          frag.appendChild(el);
        }

        dom.stripsContainer.innerHTML = '';
        dom.stripsContainer.appendChild(frag);
      }
    }
  };

  const showPerkDraft = (perks: TacticalPerkDef[]) => {
    closeAllModals();
    const openedAt = Date.now();
    dom.perkGrid.innerHTML = '';
    const cards: HTMLButtonElement[] = [];
    for (const p of perks) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'perk-card tap-guarded';
      card.innerHTML = `
        <div class="perk-top">
          <span class="perk-ico">${icon(p.icon)}</span>
          <span class="perk-tag">${p.tag}</span>
        </div>
        <div class="perk-name">${p.name}</div>
        <div class="perk-desc">${p.description}</div>
      `;
      card.addEventListener('click', () => {
        if (Date.now() - openedAt < 450) return;
        closeAllModals();
        engine.applyTacticalPerk(p.id);
      });
      cards.push(card);
      dom.perkGrid.appendChild(card);
    }
    dom.perkModal.classList.add('active');
    window.setTimeout(() => {
      for (const c of cards) c.classList.remove('tap-guarded');
    }, 450);
  };

  let lastSummary: RunSummary | null = null;
  let lastRankText = '';

  const triggerShare = async (
    btn: HTMLButtonElement,
    text: string,
    source: string,
    url: string = BASE_SHARE_URL,
    clipboardText?: string
  ) => {
    const originalLabel = btn.innerHTML;
    const gtagFn = (window as unknown as { gtag?: (...args: unknown[]) => void }).gtag;
    if (gtagFn) {
      gtagFn('event', 'share', { method: 'web_share', content_type: source });
    }
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Runway Control — Super ATC', text, url });
        return;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
    }
    const fullText = clipboardText ?? `${text} ${url}`;
    try {
      await navigator.clipboard.writeText(fullText);
      setIconLabel(btn, 'check', btn === dom.btnShare ? '' : 'Copied');
      engine.showBanner(
        clipboardText ? 'Flight log copied — paste to challenge friends' : 'Link copied — paste to share',
        'success'
      );
      window.setTimeout(() => {
        btn.innerHTML = originalLabel;
      }, 1800);
    } catch {
      window.prompt('Copy to share:', fullText);
    }
  };

  const renderChallengeVerdict = (el: HTMLElement, sum: RunSummary) => {
    if (!activeChallenge || activeChallenge.targetScore <= 0 || !challengeMatchesStage(activeChallenge, sum)) {
      el.hidden = true;
      return;
    }
    const from = activeChallenge.fromCallsign || 'YOUR FRIEND';
    const diff = sum.score - activeChallenge.targetScore;
    if (diff > 0) {
      el.className = 'challenge-banner beaten';
      el.textContent = `CHALLENGE BEATEN · +${diff.toLocaleString()} PTS OVER ${from}`;
    } else if (diff === 0) {
      el.className = 'challenge-banner beaten';
      el.textContent = `TIED ${from} AT ${sum.score.toLocaleString()} PTS`;
    } else {
      el.className = 'challenge-banner';
      el.textContent = `${Math.abs(diff).toLocaleString()} PTS SHY OF ${from} (${activeChallenge.targetScore.toLocaleString()})`;
    }
    el.hidden = false;
  };

  const handleScoreSubmit = async (
    input: HTMLInputElement,
    btn: HTMLButtonElement,
    msgEl: HTMLElement
  ) => {
    if (!lastSummary) return;
    const clean = sanitizeCallsign(input.value);
    input.value = clean;
    if (clean.length < 3) {
      msgEl.className = 'lb-msg err';
      msgEl.textContent = 'Enter 3–12 letters/numbers for your callsign.';
      return;
    }
    store.setCallsign(clean);
    dom.inputHubCallsign.value = clean;
    btn.disabled = true;
    btn.textContent = 'Posting...';
    msgEl.className = 'lb-msg';
    msgEl.textContent = '';

    const res = await submitLeaderboardScore({
      callsign: clean,
      score: lastSummary.score,
      landings: lastSummary.landings,
      stageId: lastSummary.stage.id,
      stageName: lastSummary.stage.isDaily
        ? `Daily • ${lastSummary.stage.name.replace(/^Daily Ops • /, '')}`
        : `S${lastSummary.stage.id} ${lastSummary.stage.name}`,
      isDaily: Boolean(lastSummary.stage.isDaily),
      dateKey: lastSummary.stage.dailyDateKey,
    });

    if (res.ok) {
      void loadSideBoard();
      const rankParts: string[] = [];
      if (res.dailyRank) rankParts.push(`#${res.dailyRank} Today`);
      if (res.allTimeRank) rankParts.push(`#${res.allTimeRank} All-Time`);
      lastRankText = res.dailyRank
        ? `#${res.dailyRank} Today`
        : res.allTimeRank
          ? `#${res.allTimeRank} All-Time`
          : '';
      if (lastSummary) {
        const html = renderSharePreviewHtml(lastSummary, lastRankText);
        dom.clearSharePreview.innerHTML = html;
        dom.overSharePreview.innerHTML = html;
      }
      setIconLabel(btn, 'check', 'Posted');
      msgEl.className = 'lb-msg';
      msgEl.textContent =
        rankParts.length > 0
          ? `Ranked ${rankParts.join(' · ')}`
          : 'Score posted to the global board';
    } else {
      btn.disabled = false;
      btn.textContent = 'Post Score';
      msgEl.className = 'lb-msg err';
      msgEl.textContent = res.error ?? 'Could not post score.';
    }
  };

  const showStageClear = (sum: RunSummary) => {
    lastSummary = sum;
    lastRankText = '';
    closeAllModals();
    dom.clearStars.innerHTML = starsHtml(sum.stars);
    dom.clearTitle.textContent = sum.stage.isDaily
      ? 'Daily Ops cleared'
      : `Stage ${sum.stage.id} cleared`;
    dom.clearSub.textContent = `${sum.stage.name} complete with ${sum.stars}/3 stars.`;
    renderChallengeVerdict(dom.clearChallenge, sum);
    dom.clearScore.textContent = String(sum.score);
    dom.clearLandings.textContent = String(sum.landings);
    dom.clearCredits.textContent = `+${sum.creditsEarned}`;
    dom.clearSpecial.textContent = `${sum.maydaysSaved} / ${sum.hazardsJammed}`;
    dom.clearSharePreview.innerHTML = renderSharePreviewHtml(sum);
    dom.inputClearCallsign.value = store.data.callsign;
    dom.btnSubmitClear.disabled = false;
    dom.btnSubmitClear.textContent = 'Post Score';
    dom.clearLbMsg.textContent = '';

    const hasNext = !sum.stage.isDaily && sum.stage.id < STAGES.length;
    dom.btnNextStage.style.display = hasNext ? 'block' : 'none';
    if (hasNext) {
      const next = STAGES[sum.stage.id];
      setIconLabel(dom.btnNextStage, 'arrow', `Next · ${next.name}`);
    }
    dom.clearModal.classList.add('active');
  };

  const showGameOver = (sum: RunSummary) => {
    lastSummary = sum;
    lastRankText = '';
    closeAllModals();
    dom.overReason.textContent = sum.reason ?? 'Airspace closed';
    renderChallengeVerdict(dom.overChallenge, sum);
    dom.overScore.textContent = String(sum.score);
    dom.overLandings.textContent = String(sum.landings);
    dom.overCredits.textContent = `+${sum.creditsEarned}`;
    dom.overStreak.textContent = String(sum.maxStreak);
    dom.overSharePreview.innerHTML = renderSharePreviewHtml(sum);
    dom.inputOverCallsign.value = store.data.callsign;
    dom.btnSubmitOver.disabled = sum.score < 100 || sum.landings < 1;
    dom.btnSubmitOver.textContent = 'Post Score';
    dom.overLbMsg.textContent = '';
    dom.gameoverModal.classList.add('active');
  };

  const engine = new RunwayGameEngine(dom.stageWrap, dom.canvas, store, {
    onHudUpdate: updateHud,
    onStageClear: showStageClear,
    onGameOver: showGameOver,
    onPerkDraft: showPerkDraft,
  });

  // Button bindings
  dom.btnSubmitClear.addEventListener('click', () => {
    void handleScoreSubmit(dom.inputClearCallsign, dom.btnSubmitClear, dom.clearLbMsg);
  });

  dom.btnSubmitOver.addEventListener('click', () => {
    void handleScoreSubmit(dom.inputOverCallsign, dom.btnSubmitOver, dom.overLbMsg);
  });

  dom.tabRanks.addEventListener('click', () => setHubTab('ranks'));
  dom.btnLbDaily.addEventListener('click', () => void loadLeaderboard('daily'));
  dom.btnLbAlltime.addEventListener('click', () => void loadLeaderboard('alltime'));
  dom.btnLbRefresh.addEventListener('click', () => void loadLeaderboard(activeLeaderboard));
  dom.btnSaveCallsign.addEventListener('click', () => {
    const clean = sanitizeCallsign(dom.inputHubCallsign.value);
    dom.inputHubCallsign.value = clean;
    store.setCallsign(clean);
    void loadLeaderboard(activeLeaderboard);
  });
  dom.btnShare.addEventListener('click', () => {
    void triggerShare(
      dom.btnShare,
      'Play Runway Control — 12-stage Air Traffic Control game in your browser (free, zero ads):',
      'hud'
    );
  });

  const shareRunSummary = (btn: HTMLButtonElement, source: string, callsignInput: HTMLInputElement) => {
    if (!lastSummary) return;
    const cs = sanitizeCallsign(callsignInput.value) || store.data.callsign;
    const challengeUrl = buildChallengeUrl(lastSummary, cs);
    const shareTextNoUrl = buildShareCardText(lastSummary, {
      callsign: cs,
      rankText: lastRankText || undefined,
      includeUrl: false,
    });
    const fullClipboardText = buildShareCardText(lastSummary, {
      callsign: cs,
      rankText: lastRankText || undefined,
      includeUrl: true,
    });
    void triggerShare(btn, shareTextNoUrl, source, challengeUrl, fullClipboardText);
  };

  dom.btnShareClear.addEventListener('click', () => {
    shareRunSummary(dom.btnShareClear, 'stage_clear', dom.inputClearCallsign);
  });

  dom.btnShareOver.addEventListener('click', () => {
    shareRunSummary(dom.btnShareOver, 'game_over', dom.inputOverCallsign);
  });
  dom.btnStartStage.addEventListener('click', () => {
    closeAllModals();
    setPauseIcon(false);
    engine.startCurrentStage();
  });

  dom.btnOpenMap.addEventListener('click', () => openHub('stages'));
  dom.btnOpenUpgrades.addEventListener('click', () => openHub('upgrades'));
  dom.btnStages.addEventListener('click', () => openHub('stages'));
  dom.btnHangar.addEventListener('click', () => openHub('upgrades'));
  dom.btnOverMap.addEventListener('click', () => openHub('stages'));
  dom.btnOverUpgrades.addEventListener('click', () => openHub('upgrades'));
  dom.btnClearUpgrades.addEventListener('click', () => openHub('upgrades'));

  dom.tabStages.addEventListener('click', () => setHubTab('stages'));
  dom.tabUpgrades.addEventListener('click', () => setHubTab('upgrades'));
  dom.tabStats.addEventListener('click', () => setHubTab('stats'));

  dom.btnPlayDaily.addEventListener('click', () => {
    const daily = buildDailyChallengeStage(getTodayDateKey(), store.data.highestUnlocked);
    engine.loadStage(daily, false);
    showIntro(daily);
  });

  dom.btnCloseHub.addEventListener('click', () => {
    dom.hubModal.classList.remove('active');
    if (engine.hasStarted && !engine.isGameOver && !engine.isStageCleared && !engine.isPerkDraftOpen) {
      engine.isPaused = false;
      setPauseIcon(false);
    } else if (!engine.hasStarted) {
      if (hubReturnToTitle) showTitle();
      else showIntro(engine.stage);
    }
  });

  dom.btnUnlockAll.addEventListener('click', () => {
    if (!isDevMode) return;
    store.toggleUnlockAll();
    renderHub();
  });

  dom.btnToggleHaptics.addEventListener('click', () => {
    const next = !store.data.hapticsEnabled;
    haptics.enabled = next;
    store.setHapticsEnabled(next);
    if (next) haptics.light();
    renderHub();
  });

  dom.btnNextStage.addEventListener('click', () => {
    const nextId = Math.min(STAGES.length, engine.stage.id + 1);
    engine.loadStage(nextId, false);
    showIntro(engine.stage);
  });

  dom.btnEndless.addEventListener('click', () => {
    closeAllModals();
    setPauseIcon(false);
    engine.continueEndless();
  });

  dom.btnReplayClear.addEventListener('click', () => {
    closeAllModals();
    setPauseIcon(false);
    engine.resetRunState(true);
  });

  dom.btnRetry.addEventListener('click', () => {
    closeAllModals();
    setPauseIcon(false);
    engine.resetRunState(true);
  });

  const toggleSpeed = () => {
    const spd = engine.toggleSpeed();
    dom.btnSpeed.textContent = `${spd}x`;
    dom.btnSpeedDock.textContent = `${spd}x`;
  };
  dom.btnSpeed.addEventListener('click', toggleSpeed);
  dom.btnSpeedDock.addEventListener('click', toggleSpeed);

  dom.btnSound.addEventListener('click', () => {
    audio.init();
    audio.enabled = !audio.enabled;
    store.setSoundEnabled(audio.enabled);
    setSoundIcon();
  });

  const syncPauseModal = (paused: boolean) => {
    setPauseIcon(paused);
    if (paused && engine.hasStarted && !engine.isGameOver && !engine.isStageCleared && !engine.isPerkDraftOpen) {
      dom.pauseStageSub.textContent = engine.stage.isDaily
        ? `${engine.stage.name} • Landings: ${engine.landings}/${engine.stage.targetLandings}`
        : `Stage ${engine.stage.id}: ${engine.stage.name} • Landings: ${engine.landings}/${engine.stage.targetLandings}`;
      dom.pauseModal.classList.add('active');
    } else {
      dom.pauseModal.classList.remove('active');
    }
  };

  dom.btnPause.addEventListener('click', () => {
    const paused = engine.togglePause();
    syncPauseModal(paused);
  });

  dom.btnResumePause.addEventListener('click', () => {
    if (engine.isPaused) {
      const paused = engine.togglePause();
      syncPauseModal(paused);
    }
  });

  dom.btnRestartPause.addEventListener('click', () => {
    closeAllModals();
    setPauseIcon(false);
    engine.resetRunState(true);
  });

  dom.btnPauseMap.addEventListener('click', () => openHub('stages'));

  dom.btnSlowmo.addEventListener('click', () => {
    engine.toggleSlowMo();
  });

  dom.btnOrbit.addEventListener('click', () => {
    engine.orbitSelectedOrNearest();
  });

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  dom.btnStrips.addEventListener('click', () => {
    dom.desktopSidebar.classList.toggle('collapsed');
    engine.resize();
  });

  dom.btnFullscreen.addEventListener('click', toggleFullscreen);

  // Desktop keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.code === 'Space') {
      e.preventDefault();
      engine.toggleSlowMo();
    } else if (e.key === 'o' || e.key === 'O') {
      engine.orbitSelectedOrNearest();
    } else if (e.key === 'p' || e.key === 'P') {
      const paused = engine.togglePause();
      syncPauseModal(paused);
    } else if (e.key === 's' || e.key === 'S') {
      toggleSpeed();
    } else if (e.key === 'f' || e.key === 'F') {
      toggleFullscreen();
    }
  });

  // Native Android hardware Back button & background auto-pause (Play Store UX compliance)
  if (Capacitor.isNativePlatform()) {
    let lastBackPress = 0;

    void App.addListener('appStateChange', ({ isActive }) => {
      if (
        !isActive &&
        engine.hasStarted &&
        !engine.isPaused &&
        !engine.isGameOver &&
        !engine.isStageCleared &&
        !engine.isPerkDraftOpen
      ) {
        engine.isPaused = true;
        syncPauseModal(true);
      }
    });

    void App.addListener('backButton', () => {
      if (dom.hubModal.classList.contains('active')) {
        dom.btnCloseHub.click();
        return;
      }
      if (dom.pauseModal.classList.contains('active')) {
        dom.btnResumePause.click();
        return;
      }
      if (dom.clearModal.classList.contains('active') || dom.gameoverModal.classList.contains('active')) {
        openHub('stages');
        return;
      }
      if (dom.perkModal.classList.contains('active')) {
        return;
      }
      if (engine.hasStarted && !engine.isPaused && !engine.isGameOver && !engine.isStageCleared) {
        engine.isPaused = true;
        syncPauseModal(true);
        return;
      }
      const now = Date.now();
      if (now - lastBackPress < 1800) {
        void App.exitApp();
      } else {
        lastBackPress = now;
        engine.showBanner('Press Back again to exit Runway Control', 'info');
      }
    });
  }

  // ---- Title screen ----
  dom.btnTitlePlay.addEventListener('click', () => {
    audio.init();
    const nextId = Math.min(STAGES.length, Math.max(1, store.data.highestUnlocked));
    engine.loadStage(nextId, false);
    showIntro(engine.stage);
  });
  dom.btnTitleDaily.addEventListener('click', () => {
    audio.init();
    const daily = buildDailyChallengeStage(getTodayDateKey(), store.data.highestUnlocked);
    engine.loadStage(daily, false);
    showIntro(daily);
  });
  dom.btnTitleRanks.addEventListener('click', () => openHub('ranks', true));

  // ---- Pause menu utilities (Sound / Share live here on phones) ----
  dom.btnPauseSound.addEventListener('click', () => dom.btnSound.click());
  dom.btnPauseShare.addEventListener('click', () => {
    void triggerShare(
      dom.btnPauseShare,
      '✈️ Play Runway Control — free air traffic control game in your browser:',
      'pause'
    );
  });

  // ---- Desktop sidebar: today's top 5 ----
  dom.btnSideRanks.addEventListener('click', () => openHub('ranks'));
  void loadSideBoard();
  window.setInterval(() => {
    if (!document.hidden) void loadSideBoard();
  }, 120000);
  dom.btnStrips.addEventListener('click', () => void loadSideBoard());

  // ---- Browser tab hidden -> auto-pause mid-shift ----
  document.addEventListener('visibilitychange', () => {
    if (
      document.hidden &&
      engine.hasStarted &&
      !engine.isPaused &&
      !engine.isGameOver &&
      !engine.isStageCleared &&
      !engine.isPerkDraftOpen
    ) {
      engine.isPaused = true;
      syncPauseModal(true);
    }
  });

  // ---- Install as app (PWA) ----
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;
  if (!Capacitor.isNativePlatform() && !isStandalone) {
    let deferredPrompt: (Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }) | null =
      null;
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPrompt = e as typeof deferredPrompt;
      dom.btnInstall.hidden = false;
    });
    window.addEventListener('appinstalled', () => {
      dom.btnInstall.hidden = true;
      deferredPrompt = null;
      const gtagFn = (window as unknown as { gtag?: (...args: unknown[]) => void }).gtag;
      gtagFn?.('event', 'pwa_installed');
    });
    dom.btnInstall.addEventListener('click', async () => {
      if (!deferredPrompt) return;
      await deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      deferredPrompt = null;
      dom.btnInstall.hidden = true;
    });
    const ua = navigator.userAgent;
    const isIOS = /iPhone|iPad|iPod/.test(ua) || (ua.includes('Mac') && 'ontouchend' in document);
    if (isIOS) dom.iosInstallHint.hidden = false;
  }

  if (
    'serviceWorker' in navigator &&
    !Capacitor.isNativePlatform() &&
    (location.protocol === 'https:' || location.hostname === 'localhost')
  ) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // If arriving via a friend's challenge link, open that shift directly
  if (activeChallenge?.mode === 'daily' && activeChallenge.dailyDateKey) {
    const daily = buildDailyChallengeStage(
      activeChallenge.dailyDateKey,
      store.data.highestUnlocked
    );
    engine.loadStage(daily, false);
    showIntro(daily);
  } else if (
    activeChallenge?.mode === 'stage' &&
    activeChallenge.stageId &&
    (activeChallenge.stageId <= store.data.highestUnlocked || store.data.unlockAllDev)
  ) {
    engine.loadStage(activeChallenge.stageId, false);
    showIntro(engine.stage);
  } else {
    // Load the player's furthest unlocked stage behind the title screen
    engine.loadStage(Math.min(STAGES.length, Math.max(1, store.data.highestUnlocked)), false);
    showTitle();
    if (activeChallenge?.mode === 'stage' && activeChallenge.stageId) {
      engine.showBanner(
        `Challenge: unlock Stage ${activeChallenge.stageId} to beat ${activeChallenge.targetScore.toLocaleString()} pts`,
        'info'
      );
    }
  }
}

void bootstrap();
