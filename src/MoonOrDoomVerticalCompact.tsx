import React, { useEffect, useRef, useState } from "react";
import * as PIXI from "pixi.js";

/**
 * MoonOrDoomVerticalCompact — FULL PATCH + PNG/SVG SPRITES
 * - Aviator runway neon + haze + center dashes + speed streaks
 * - Real plane/rocket sprite (PNG/SVG) with fallback
 * - Optional runway texture overlay with additive blend
 */

type LeaderboardEntry = {
  name: string;
  finalBalance: number;
  bestMultiplier: number;
  endedAt: number;
};

const WIDTH = 480;
const HEIGHT = 820;

const ROUND_COUNT = 10;
const START_BALANCE = 100;

// Aviator-like pacing: x2 in ~6–8s, long rounds up to ~25s
const GROWTH_RATE = 0.11;
const MIN_FLIGHT_SEC = 4;
const MAX_ROUND_SEC = 25;

const STAR_COUNT = 140;
const BURST_PARTICLES = 100;
const LANE_PADDING = 22;
const EXHAUST_MAX = 25;

const STORAGE_KEY_LB = "cws-leaderboard-v2";
const STORAGE_KEY_NAME = "cws-nickname";
const STORAGE_KEY_MUTE = "cws-mute";

// -------- ASSET PATHS (put these in public/assets) --------
const ASSETS = {
  plane: "/assets/rocket.svg",           // ✅ rocket svg
  flame: "/assets/plane_flame.svg",      // optional
  runwayTex: "/assets/runway.svg",       // optional overlay texture
};

// RNG
function mulberry32(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Crash dist — tuned for mostly low/mid runs, rare big ones
function drawCrash(rng: () => number) {
  const u = rng();
  if (u < 0.15) return 1.1 + rng() * 0.3;          // quick busts
  if (u < 0.65) return 1.4 + rng() * 1.8;          // bulk 1.4–3.2
  if (u < 0.93) return 3.0 + rng() * 5.0;          // 3–8
  return 8.0 + rng() * 25.0;                       // rare 8–33+
}

const fmt = (x: number, d = 2) => x.toFixed(d);

export default function MoonOrDoomVerticalCompact() {
  const [balanceUI, setBalanceUI] = useState(START_BALANCE);
  const [stakeUI, setStakeUI] = useState(10);
  const [roundsLeftUI, setRoundsLeftUI] = useState(ROUND_COUNT);
  const [stateUI, setStateUI] = useState<
    "idle" | "rising" | "crashed" | "sessionOver"
  >("idle");

  const [nickname, setNickname] = useState<string>(
    () => localStorage.getItem(STORAGE_KEY_NAME) || ""
  );
  const [askingName, setAskingName] = useState(
    !localStorage.getItem(STORAGE_KEY_NAME)
  );

  const [mute, setMute] = useState<boolean>(
    () => localStorage.getItem(STORAGE_KEY_MUTE) === "1"
  );
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_LB);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // Pixi refs
  const hostRef = useRef<HTMLDivElement | null>(null);
  const appRef = useRef<PIXI.Application | null>(null);

  const laneRef = useRef<PIXI.Container | null>(null);
  const hudRef = useRef<PIXI.Container | null>(null);
  const btnRef = useRef<PIXI.Container | null>(null);

  const balanceTextRef = useRef<PIXI.Text | null>(null);
  const stakeTextRef = useRef<PIXI.Text | null>(null);
  const roundsTextRef = useRef<PIXI.Text | null>(null);
  const bigTextRef = useRef<PIXI.Text | null>(null);
  const bigSubTextRef = useRef<PIXI.Text | null>(null);

  const progressBarRef = useRef<PIXI.Graphics | null>(null);
  const gridLinesRef = useRef<PIXI.Graphics[]>([]);

  const starContainerRef = useRef<PIXI.ParticleContainer | null>(null);
  const exhaustPoolRef = useRef<PIXI.Sprite[]>([]);
  const exhaustActiveRef = useRef<PIXI.Sprite[]>([]);
  const burstPoolRef = useRef<PIXI.Sprite[]>([]);
  const burstActiveRef = useRef<PIXI.Sprite[]>([]);

  // Loaded textures
  const texturesRef = useRef<{
    plane?: PIXI.Texture;
    flame?: PIXI.Texture;
    runwayTex?: PIXI.Texture;
  }>({});

  const engineRef = useRef({
    state: "idle" as "idle" | "rising" | "crashed" | "sessionOver",
    roundsLeft: ROUND_COUNT,
    balance: START_BALANCE,
    stake: 10,
    m: 1,
    crashAt: 2.0,
    t: 0,
    sessionBestM: 1,
    seed: Date.now() >>> 0,
    rng: mulberry32(Date.now() >>> 0),
  });

  useEffect(() => {
    if (stakeUI > balanceUI) setStakeUI(Math.max(1, balanceUI));
  }, [balanceUI]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_MUTE, mute ? "1" : "0");
  }, [mute]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_LB, JSON.stringify(leaderboard));
    if (hudRef.current) refreshLeaderboardTexts(hudRef.current);
  }, [leaderboard]);

  // -------- PIXI INIT ONCE --------
  useEffect(() => {
    if (!hostRef.current) return;

    const app = new PIXI.Application({
      width: WIDTH,
      height: HEIGHT,
      backgroundAlpha: 0,
      antialias: true,
      resolution: window.devicePixelRatio || 1,
      autoDensity: true,
    });
    appRef.current = app;
    hostRef.current.appendChild(app.view as any);

    const stage = app.stage;
    const lane = new PIXI.Container();
    const hud = new PIXI.Container();
    stage.addChild(lane, hud);
    laneRef.current = lane;
    hudRef.current = hud;

    // Load assets THEN build scene
    (async () => {
      try {
        const [plane, flame, runwayTex] = await Promise.all([
          PIXI.Assets.load(ASSETS.plane).catch(() => undefined),
          PIXI.Assets.load(ASSETS.flame).catch(() => undefined),
          PIXI.Assets.load(ASSETS.runwayTex).catch(() => undefined),
        ]);
        if (plane) texturesRef.current.plane = plane;
        if (flame) texturesRef.current.flame = flame;
        if (runwayTex) texturesRef.current.runwayTex = runwayTex;
      } catch {
        // ignore load failures -> fallback shapes
      }

      buildStars(app, lane);
      buildLane(lane); // runway + optional texture overlay
      buildRocket(lane); // sprite rocket/plane if available
      buildHUD(hud);
      buildButton(hud);
      layout(app);
    })();

    const onResize = () => layout(app);
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);

    app.ticker.add((delta) => tick(app, delta / 60));

    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
      app.destroy(true, { children: true, texture: true, baseTexture: true });
      appRef.current = null;
    };
  }, []);

  // -------- Sync labels --------
  useEffect(() => {
    balanceTextRef.current &&
      (balanceTextRef.current.text = `BAL: ${fmt(balanceUI, 0)} WAR`);
  }, [balanceUI]);

  useEffect(() => {
    stakeTextRef.current &&
      (stakeTextRef.current.text = `STAKE: ${fmt(stakeUI, 0)} WAR`);
    engineRef.current.stake = stakeUI;
  }, [stakeUI]);

  useEffect(() => {
    roundsTextRef.current &&
      (roundsTextRef.current.text = `ROUNDS: ${roundsLeftUI}`);
  }, [roundsLeftUI]);

  useEffect(() => updateButtonVisual(), [stateUI, stakeUI, balanceUI]);

  // -------- UI helpers --------
  const setStakeClamped = (v: number) => {
    const nv = Math.max(1, Math.min(balanceUI, Math.round(v)));
    setStakeUI(nv);
    engineRef.current.stake = nv;
  };

  const confirmName = () => {
    const name = nickname.trim().slice(0, 12) || "YOU";
    setNickname(name);
    setAskingName(false);
    localStorage.setItem(STORAGE_KEY_NAME, name);
  };

  // -------- Engine actions --------
  const onPressButton = () => {
    const eng = engineRef.current;

    if (eng.state === "idle" || eng.state === "crashed") {
      if (eng.roundsLeft <= 0) return;
      if (eng.stake > eng.balance) return;
      startRound();
    } else if (eng.state === "rising") {
      cashOut();
    } else if (eng.state === "sessionOver") {
      resetSession();
    }
  };

  function startRound() {
    const eng = engineRef.current;
    eng.state = "rising";
    eng.t = 0;
    eng.m = 1;
    eng.seed = (Date.now() + Math.floor(Math.random() * 9999)) >>> 0;
    eng.rng = mulberry32(eng.seed);
    eng.crashAt = drawCrash(eng.rng);

    setStateUI("rising");
    if (bigTextRef.current) bigTextRef.current.text = "x1.00";
    playSfx("launch");
    setBigSub("HOLD TO MOON…");
  }

  function cashOut() {
    const eng = engineRef.current;
    if (eng.state !== "rising") return;

    eng.state = "crashed";
    eng.t = 0;

    const payout = eng.stake * eng.m;
    eng.balance += payout;
    eng.sessionBestM = Math.max(eng.sessionBestM, eng.m);

    eng.roundsLeft -= 1;

    setBalanceUI(Math.round(eng.balance));
    setRoundsLeftUI(eng.roundsLeft);

    playSfx("cashout");
    spawnBurst(false);

    if (eng.roundsLeft <= 0) {
      eng.state = "sessionOver";
      setStateUI("sessionOver");
      setBigSub(`CASHED OUT: +${fmt(payout, 0)} WAR`);
      endSession();
      return;
    }

    setStateUI("crashed");
    setBigSub(`CASHED OUT: +${fmt(payout, 0)} WAR`);
  }

  function crash() {
    const eng = engineRef.current;
    eng.state = "crashed";
    eng.balance -= eng.stake;
    eng.roundsLeft -= 1;

    setBalanceUI(Math.round(eng.balance));
    setRoundsLeftUI(eng.roundsLeft);

    playSfx("crash");
    spawnBurst(true);

    if (eng.roundsLeft <= 0) {
      eng.state = "sessionOver";
      setStateUI("sessionOver");
      setBigSub("SESSION OVER");
      endSession();
      return;
    }

    setStateUI("crashed");
    setBigSub("DOOMED ☠");
  }

	function endSession() {
	  const eng = engineRef.current;
	  eng.state = "sessionOver";

	  const name = (nickname || "YOU").trim().slice(0, 12);
	  const entry: LeaderboardEntry = {
		name,
		finalBalance: Math.round(eng.balance),
		bestMultiplier: eng.sessionBestM,
		endedAt: Date.now(),
	  };

	  setLeaderboard((prev) => {
		const next = [...prev, entry] // ✅ ora entry viene usata
		  .sort((a, b) => b.finalBalance - a.finalBalance)
		  .slice(0, 10);
		return next;
	  });

	  setBigSub("SESSION OVER");
	  setStateUI("sessionOver");
	}

  function resetSession() {
    const eng = engineRef.current;
    eng.state = "idle";
    eng.roundsLeft = ROUND_COUNT;
    eng.balance = START_BALANCE;
    eng.stake = 10;
    eng.m = 1;
    eng.t = 0;
    eng.sessionBestM = 1;

    setRoundsLeftUI(ROUND_COUNT);
    setBalanceUI(START_BALANCE);
    setStakeUI(10);
    setStateUI("idle");
    if (bigTextRef.current) bigTextRef.current.text = "x1.00";
    setBigSub("READY?");
  }

  function setBigSub(t: string) {
    bigSubTextRef.current && (bigSubTextRef.current.text = t);
  }

  // -------- Tick --------
  function tick(app: PIXI.Application, dt: number) {
    const eng = engineRef.current;
    const lane = laneRef.current;
    if (!lane) return;

    scrollStars(dt);
    scrollLane(dt);

    // tiny camera zoom in rising (aviator vibe)
    (lane as any).scale.set(eng.state === "rising" ? 1.01 : 1.0);

    if (eng.state === "rising") {
      eng.t += dt;
      // Slower, smoother exponential growth like Aviator
      eng.m = Math.min(Math.exp(GROWTH_RATE * eng.t), 500);
      eng.sessionBestM = Math.max(eng.sessionBestM, eng.m);

      // Update Pixi multiplier label directly
      if (bigTextRef.current) {
        bigTextRef.current.text = `x${fmt(eng.m, 2)}`;
      }
      updateProgress(eng.t / MAX_ROUND_SEC, eng.m, eng.crashAt);

      const risk = Math.min(1, eng.m / eng.crashAt);
      lane.x =
        risk > 0.85 ? Math.sin(app.ticker.lastTime / 45) * 2 * risk : 0;

      const rocket = (lane as any).rocket as PIXI.Container | undefined;
      if (rocket)
        rocket.rotation = Math.sin(app.ticker.lastTime / 180) * 0.03;

      if (
        eng.t >= MIN_FLIGHT_SEC &&
        (eng.m >= eng.crashAt || eng.t >= MAX_ROUND_SEC)
      ) {
        crash();
        return;
      }

      spawnExhaust(dt, eng.m);
    }
  }

  // -------- Builders --------
  function buildStars(app: PIXI.Application, lane: PIXI.Container) {
    const stars = new PIXI.ParticleContainer(STAR_COUNT, {
      position: true,
      alpha: true,
      scale: true,
    });
    starContainerRef.current = stars;
    lane.addChild(stars);

    for (let i = 0; i < STAR_COUNT; i++) {
      const g = new PIXI.Graphics();
      g.beginFill(0xffffff, 1);
      g.drawCircle(0, 0, 1.5);
      g.endFill();
      const tex = app.renderer.generateTexture(g);

      const s = new PIXI.Sprite(tex);
      s.x = Math.random() * WIDTH;
      s.y = Math.random() * HEIGHT;
      s.alpha = 0.2 + Math.random() * 0.6;
      s.scale.set(0.5 + Math.random() * 1.2);
      (s as any).vy = 15 + Math.random() * 40;
      stars.addChild(s);
    }
  }

  function buildLane(lane: PIXI.Container) {
    const bg = new PIXI.Graphics();
    bg.beginFill(0x05060a, 0.95);
    bg.drawRoundedRect(
      0,
      0,
      WIDTH - LANE_PADDING * 2,
      HEIGHT * 0.78,
      18
    );
    bg.endFill();
    bg.x = LANE_PADDING;
    bg.y = LANE_PADDING;
    lane.addChild(bg);

    const runway = new PIXI.Container();
    runway.x = bg.x;
    runway.y = bg.y;
    lane.addChild(runway);

    const hPanel = bg.height;
    const wPanel = bg.width;

    const vanishY = hPanel * 0.10;
    const vanishX = wPanel * 0.5;
    const leftBottom = wPanel * 0.16;
    const rightBottom = wPanel * 0.84;

    // haze bands
    const hazeBands = 12;
    for (let i = 0; i < hazeBands; i++) {
      const t = i / hazeBands;
      const band = new PIXI.Graphics();
      const a = 0.06 + t * 0.20;
      band.beginFill(0x000000, a);
      band.drawRect(
        0,
        vanishY + t * (hPanel - vanishY),
        wPanel,
        (hPanel - vanishY) / hazeBands + 2
      );
      band.endFill();
      runway.addChild(band);
    }

    // rails glow + core
    const railsGlow = new PIXI.Graphics();
    railsGlow.lineStyle(8, 0x3b7cff, 0.18);
    railsGlow.moveTo(leftBottom, hPanel);
    railsGlow.lineTo(vanishX - 10, vanishY);
    railsGlow.moveTo(rightBottom, hPanel);
    railsGlow.lineTo(vanishX + 10, vanishY);
    runway.addChild(railsGlow);

    const railsCore = new PIXI.Graphics();
    railsCore.lineStyle(2, 0x7db1ff, 0.95);
    railsCore.moveTo(leftBottom, hPanel);
    railsCore.lineTo(vanishX - 10, vanishY);
    railsCore.moveTo(rightBottom, hPanel);
    railsCore.lineTo(vanishX + 10, vanishY);
    runway.addChild(railsCore);

    // Optional runway texture overlay (PNG/SVG)
    const tex = texturesRef.current.runwayTex;
    if (tex) {
      const overlay = new PIXI.Sprite(tex);
      overlay.width = wPanel;
      overlay.height = hPanel;
      overlay.alpha = 0.22;
      overlay.blendMode = PIXI.BLEND_MODES.ADD;
      runway.addChild(overlay);
      (runway as any).runwayOverlay = overlay;
    }

    // perspective segments
    const segCount = 22;
    const segs: PIXI.Graphics[] = [];
    for (let i = 0; i < segCount; i++) {
      const g = new PIXI.Graphics();
      runway.addChild(g);
      segs.push(g);
    }
    gridLinesRef.current = segs;

    // center dashes
    const dashCount = 14;
    const dashes: PIXI.Graphics[] = [];
    for (let i = 0; i < dashCount; i++) {
      const g = new PIXI.Graphics();
      runway.addChild(g);
      dashes.push(g);
    }
    (runway as any).dashLines = dashes;

    // speed streaks
    const streaks: PIXI.Graphics[] = [];
    const streakCount = 16;
    for (let i = 0; i < streakCount; i++) {
      const s = new PIXI.Graphics();
      runway.addChild(s);
      streaks.push(s);
    }
    (runway as any).streaks = streaks;

    (runway as any).scrollT = 0;
    (runway as any).speedEase = 0;

    (lane as any).gridContainer = runway;
    (lane as any).runwayParams = {
      hPanel,
      wPanel,
      vanishY,
      vanishX,
      leftBottom,
      rightBottom,
    };
  }

  // ✅ sprite rocket/plane with fallback
  function buildRocket(lane: PIXI.Container) {
    const rocket = new PIXI.Container();

    try {
      // Prefer sprite assets directly from public/assets
      const sprite = PIXI.Sprite.from(ASSETS.plane);
      sprite.anchor.set(0.5);
      sprite.scale.set(0.55);
      rocket.addChild(sprite);

      // Optional flame sprite
      const flameSprite = PIXI.Sprite.from(ASSETS.flame);
      flameSprite.anchor.set(0.5, 0);
      flameSprite.y = sprite.height * 0.35;
      flameSprite.scale.set(0.5);
      flameSprite.alpha = 0.9;
      flameSprite.blendMode = PIXI.BLEND_MODES.ADD;
      (rocket as any).flame = flameSprite;
      rocket.addChild(flameSprite);
    } catch {
      // Fallback vector rocket if assets fail to load
      const body = new PIXI.Graphics();
      body.beginFill(0xffffff);
      body.drawRoundedRect(-10, -40, 20, 60, 8);
      body.endFill();
      const nose = new PIXI.Graphics();
      nose.beginFill(0xff4d4d);
      nose.drawPolygon([0, -58, 12, -36, -12, -36]);
      nose.endFill();
      rocket.addChild(body, nose);
    }

    rocket.x = WIDTH / 2;
    rocket.y = HEIGHT * 0.52;
    rocket.scale.set(1.0);

    lane.addChild(rocket);
    (lane as any).rocket = rocket;
  }

  function buildHUD(hud: PIXI.Container) {
    const txtStyle = new PIXI.TextStyle({
      fill: 0xffffff,
      fontFamily: "system-ui, -apple-system, Segoe UI, Roboto",
      fontSize: 14,
      fontWeight: "600",
      letterSpacing: 1,
    });

    const roundsT = new PIXI.Text(`ROUNDS: ${ROUND_COUNT}`, txtStyle);
    roundsT.x = 18;
    roundsT.y = 12;

    const balT = new PIXI.Text(`BAL: ${START_BALANCE} WAR`, txtStyle);
    balT.x = 18;
    balT.y = 32;

    const stakeT = new PIXI.Text(`STAKE: ${stakeUI} WAR`, txtStyle);
    stakeT.x = 18;
    stakeT.y = 52;

    roundsTextRef.current = roundsT;
    balanceTextRef.current = balT;
    stakeTextRef.current = stakeT;

    const bigStyle = new PIXI.TextStyle({
      fill: 0xffffff,
      fontSize: 56,
      fontWeight: "800",
      letterSpacing: 2,
      dropShadow: true,
      dropShadowBlur: 6,
      dropShadowDistance: 0,
      dropShadowAlpha: 0.6,
    });
    const bigT = new PIXI.Text("x1.00", bigStyle);
    bigT.anchor.set(0.5);
    bigTextRef.current = bigT;

    const subStyle = new PIXI.TextStyle({
      fill: 0x9db7ff,
      fontSize: 14,
      fontWeight: "700",
      letterSpacing: 1.2,
    });
    const subT = new PIXI.Text("READY?", subStyle);
    subT.anchor.set(0.5);
    bigSubTextRef.current = subT;

    hud.addChild(roundsT, balT, stakeT, bigT, subT);

    const pb = new PIXI.Graphics();
    progressBarRef.current = pb;
    hud.addChild(pb);

    const lbTitle = new PIXI.Text("TOP RUNS", {
      fill: 0xffffff,
      fontSize: 12,
      fontWeight: "800",
      letterSpacing: 1.4,
    });
    lbTitle.x = WIDTH - 120;
    lbTitle.y = 12;
    hud.addChild(lbTitle);

    (hud as any).lbLines = [];
    refreshLeaderboardTexts(hud);
  }

  function refreshLeaderboardTexts(hud: PIXI.Container) {
    const lines: PIXI.Text[] = (hud as any).lbLines;
    lines.forEach((l) => hud.removeChild(l));
    lines.length = 0;

    const style = new PIXI.TextStyle({
      fill: 0xcfe2ff,
      fontSize: 11,
      fontWeight: "600",
    });

    leaderboard.forEach((e, i) => {
      const t = new PIXI.Text(
        `${i + 1}. ${e.name}  ${fmt(e.finalBalance, 0)} WAR  (x${fmt(
          e.bestMultiplier,
          2
        )})`,
        style
      );
      t.x = WIDTH - 220;
      t.y = 30 + i * 14;
      hud.addChild(t);
      lines.push(t);
    });
  }

  function buildButton(hud: PIXI.Container) {
    const btn = new PIXI.Container();
    btn.interactive = true;
    btn.cursor = "pointer";
    btn.on("pointertap", onPressButton);

    const bg = new PIXI.Graphics();
    bg.beginFill(0x2a7bff);
    bg.drawRoundedRect(0, 0, 220, 56, 16);
    bg.endFill();

    const label = new PIXI.Text("STAKE & LAUNCH", {
      fill: 0xffffff,
      fontSize: 16,
      fontWeight: "800",
      letterSpacing: 1,
    });
    label.anchor.set(0.5);
    label.x = 110;
    label.y = 28;

    btn.addChild(bg, label);
    hud.addChild(btn);
    btnRef.current = btn;
    (btn as any).bg = bg;
    (btn as any).label = label;
  }

  function layout(app: PIXI.Application) {
    const w = hostRef.current?.clientWidth || WIDTH;
    const h = hostRef.current?.clientHeight || HEIGHT;

    app.renderer.resize(w, h);
    const hud = hudRef.current;
    if (!hud) return;

    bigTextRef.current &&
      ((bigTextRef.current.x = w / 2), (bigTextRef.current.y = h * 0.34));
    bigSubTextRef.current &&
      ((bigSubTextRef.current.x = w / 2),
      (bigSubTextRef.current.y = h * 0.4));

    updateProgress(0, 1, 5);

    if (btnRef.current) {
      btnRef.current.x = w / 2 - 110;
      btnRef.current.y = h - 78;
    }

    refreshLeaderboardTexts(hud);
  }

  // -------- Visual updates --------
  function updateButtonVisual() {
    const btn = btnRef.current as any;
    if (!btn) return;
    const bg: PIXI.Graphics = btn.bg;
    const label: PIXI.Text = btn.label;

    const disabled =
      (stateUI === "idle" || stateUI === "crashed") && stakeUI > balanceUI;

    bg.clear();
    if (disabled) bg.beginFill(0x3a3a3a);
    else if (stateUI === "rising") bg.beginFill(0x19d18b);
    else if (stateUI === "sessionOver") bg.beginFill(0xffb000);
    else bg.beginFill(0x2a7bff);

    bg.drawRoundedRect(0, 0, 220, 56, 16);
    bg.endFill();

    if (stateUI === "rising") label.text = "CASH OUT";
    else if (stateUI === "sessionOver") label.text = "NEW SESSION";
    else label.text = disabled ? "INSUFFICIENT BAL" : "STAKE & LAUNCH";

    btn.interactive = !disabled;
    btn.alpha = disabled ? 0.7 : 1;
  }

  function updateProgress(p: number, _m: number, _crashAt: number) {
    const pb = progressBarRef.current;
    if (!pb || !appRef.current) return;

    const w = appRef.current.renderer.width;
    // Purely time-based fraction (no info about crash timing)
    const frac = Math.max(0, Math.min(1, p));
    // Small decorative jitter so it feels alive but non-informative
    const jitter = 0.03 * Math.sin(performance.now() / 250);
    const pc = Math.max(0, Math.min(1, frac + jitter));

    const barW = 220;
    const barH = 8;
    const x = w / 2 - barW / 2;
    const y = (bigSubTextRef.current?.y || 0) + 18;

    // Color based only on elapsed time, not on actual risk
    const color =
      frac < 0.5 ? 0x19d18b : frac < 0.8 ? 0xffd24a : 0xff5a5a;

    pb.clear();
    pb.beginFill(0x1a1a2a, 0.9);
    pb.drawRoundedRect(x, y, barW, barH, 4);
    pb.endFill();

    pb.beginFill(color, 0.95);
    pb.drawRoundedRect(x, y, barW * pc, barH, 4);
    pb.endFill();
  }

  function scrollStars(dt: number) {
    const stars = starContainerRef.current;
    if (!stars || !appRef.current) return;
    const h = appRef.current.renderer.height;
    const w = appRef.current.renderer.width;

    stars.children.forEach((c: any) => {
      c.y += c.vy * dt;
      if (c.y > h + 4) {
        c.y = -4;
        c.x = Math.random() * w;
      }
    });
  }

  // ✅✅ FIX TS7053: use runwayAny for custom props
  function scrollLane(dt: number) {
    const laneAny = laneRef.current as any;
    const runway: PIXI.Container | undefined = laneAny?.gridContainer;
    const params = laneAny?.runwayParams;
    if (!runway || !params) return;

    const runwayAny = runway as any; // <-- single cast here

    const {
      hPanel,
      vanishY,
      vanishX,
      leftBottom,
      rightBottom,
    }: {
      hPanel: number;
      vanishY: number;
      vanishX: number;
      leftBottom: number;
      rightBottom: number;
    } = params;

    const rising = engineRef.current.state === "rising";

    const targetSpeed = rising ? 1.6 : 0.55;
    runwayAny.speedEase = runwayAny.speedEase ?? 0;
    runwayAny.speedEase +=
      (targetSpeed - runwayAny.speedEase) * Math.min(1, dt * 3.5);

    runwayAny.scrollT = (runwayAny.scrollT || 0) + runwayAny.speedEase * dt;
    const t = runwayAny.scrollT as number;

    const segs = gridLinesRef.current;
    const dashes: PIXI.Graphics[] = runwayAny.dashLines || [];
    const streaks: PIXI.Graphics[] = runwayAny.streaks || [];

    for (let i = 0; i < segs.length; i++) {
      const g = segs[i];
      g.clear();
      const z = ((i / segs.length) + (t % 1)) % 1;
      const p = z * z;

      const y = vanishY + p * (hPanel - vanishY);
      const leftX = vanishX + (leftBottom - vanishX) * p;
      const rightX = vanishX + (rightBottom - vanishX) * p;

      const alpha = 0.1 + 0.9 * p;

      g.lineStyle(6, 0x2d5bff, alpha * 0.18);
      g.moveTo(leftX, y);
      g.lineTo(rightX, y);

      g.lineStyle(2, 0x7ea8ff, alpha);
      g.moveTo(leftX, y);
      g.lineTo(rightX, y);
    }

    for (let i = 0; i < dashes.length; i++) {
      const g = dashes[i];
      g.clear();
      const z = ((i / dashes.length) + ((t * 1.25) % 1)) % 1;
      const p = z * z;

      const y = vanishY + p * (hPanel - vanishY);
      const width = 6 + p * 16;
      const len = 10 + p * 34;
      const alpha = 0.08 + 0.85 * p;

      g.beginFill(0x9fc2ff, alpha);
      g.drawRoundedRect(vanishX - width / 2, y - len / 2, width, len, 4);
      g.endFill();
    }

    for (let i = 0; i < streaks.length; i++) {
      const s = streaks[i];
      s.clear();
      if (!rising) continue;

      const rz = ((i / streaks.length) + ((t * 0.9) % 1)) % 1;
      const p = rz * rz;
      const y = vanishY + p * (hPanel - vanishY);
      const leftX = vanishX + (leftBottom - vanishX) * p;
      const rightX = vanishX + (rightBottom - vanishX) * p;
      const x =
        leftX + (rightX - leftX) * (((i * 37) % 100) / 100);
      const h = 26 + p * 90;
      const a = 0.03 + p * 0.1;

      s.lineStyle(2, 0xffffff, a);
      s.moveTo(x, y - h * 0.5);
      s.lineTo(x, y + h * 0.5);
    }

    const overlay: PIXI.Sprite | undefined = runwayAny.runwayOverlay;
    if (overlay) overlay.alpha = rising ? 0.28 : 0.18;
  }

  // -------- Particles --------
  function spawnExhaust(dt: number, m: number) {
    const laneAny = laneRef.current as any;
    const rocket: PIXI.Container | undefined = laneAny?.rocket;
    if (!rocket) return;

    const flame: PIXI.Sprite | undefined = (rocket as any).flame;
    if (flame) {
      flame.alpha = 0.6 + Math.random() * 0.4;
      flame.scale.y = 0.45 + Math.random() * 0.25;
    }

    if (exhaustActiveRef.current.length > EXHAUST_MAX) {
      exhaustActiveRef.current.splice(
        0,
        exhaustActiveRef.current.length - EXHAUST_MAX
      );
    }

    const rate = 8 + Math.min(22, m * 2);
    const toSpawn = Math.floor(rate * dt);

    for (let i = 0; i < toSpawn; i++) {
      const s = getExhaustSprite();
      s.x = rocket.x + (Math.random() * 12 - 6);
      s.y = rocket.y + 36 + Math.random() * 6;
      s.alpha = 0.6 + Math.random() * 0.3;
      s.scale.set(0.4 + Math.random() * 0.4);
      (s as any).vy = 140 + Math.random() * 80;
      exhaustActiveRef.current.push(s);
      laneAny.addChild(s);
    }

    for (let j = exhaustActiveRef.current.length - 1; j >= 0; j--) {
      const p = exhaustActiveRef.current[j] as any;
      p.y += p.vy * dt;
      p.alpha -= 1.2 * dt;
      if (p.alpha <= 0) {
        exhaustActiveRef.current.splice(j, 1);
        p.parent?.removeChild(p);
        exhaustPoolRef.current.push(p);
      }
    }
  }

  function spawnBurst(isCrash = false) {
    const lane = laneRef.current;
    const rocket = (lane as any)?.rocket as PIXI.Container;
    if (!lane || !rocket) return;

    const lowEnd = (navigator.hardwareConcurrency || 4) <= 4;
    const n = lowEnd
      ? Math.floor(BURST_PARTICLES * 0.6)
      : BURST_PARTICLES;

    for (let i = 0; i < n; i++) {
      const s = getBurstSprite();
      s.x = rocket.x;
      s.y = rocket.y;
      const ang = Math.random() * Math.PI * 2;
      const spd = (isCrash ? 220 : 160) + Math.random() * 220;
      (s as any).vx = Math.cos(ang) * spd;
      (s as any).vy = Math.sin(ang) * spd;
      s.alpha = 0.9;
      s.scale.set(0.6 + Math.random() * 0.7);
      burstActiveRef.current.push(s);
      lane.addChild(s);
    }
  }

  function getExhaustSprite() {
    const pool = exhaustPoolRef.current;
    if (pool.length) return pool.pop()!;
    const g = new PIXI.Graphics();
    g.beginFill(0x9db7ff);
    g.drawCircle(0, 0, 3);
    g.endFill();
    const tex = appRef.current!.renderer.generateTexture(g);
    return new PIXI.Sprite(tex);
  }

  function getBurstSprite() {
    const pool = burstPoolRef.current;
    if (pool.length) return pool.pop()!;
    const g = new PIXI.Graphics();
    g.beginFill(0xffffff);
    g.drawCircle(0, 0, 2.5);
    g.endFill();
    const tex = appRef.current!.renderer.generateTexture(g);
    return new PIXI.Sprite(tex);
  }

  function playSfx(_name: "launch" | "cashout" | "crash") {
    if (mute) return;
  }

  // -------- React UI --------
  return (
    <div
      style={{
        width: "100%",
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        position: "relative",
      }}
    >
      {/* Pixi canvas: full viewport height */}
      <div
        ref={hostRef}
        style={{
          width: "100%",
          height: "100vh",
          overflow: "hidden",
          background: "radial-gradient(ellipse at bottom, #0b0b15, #000)",
          touchAction: "none",
        }}
      />

      {/* Stake / SFX bar BELOW the game (scroll if needed) */}
      <div
        style={{
          padding: 12,
          background: "rgba(8,10,20,0.85)",
          border: "1px solid rgba(255,255,255,0.08)",
          borderRadius: 14,
          backdropFilter: "blur(6px)",
          color: "white",
          fontFamily: "system-ui, -apple-system, Segoe UI, Roboto",
          margin: "8px 12px 16px",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            marginBottom: 8,
          }}
        >
          <div style={{ fontWeight: 800, letterSpacing: 1 }}>STAKE</div>
          <div style={{ opacity: 0.9 }}>
            {fmt(stakeUI, 0)} / {fmt(balanceUI, 0)} WAR
          </div>
        </div>

        <input
          type="range"
          min={1}
          max={Math.max(1, balanceUI)}
          step={1}
          value={stakeUI}
          onChange={(e) => setStakeClamped(Number(e.target.value))}
          style={{ width: "100%" }}
          disabled={stateUI === "rising"}
        />

        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <button
            style={quickBtnStyle}
            onClick={() => setStakeClamped(stakeUI / 2)}
            disabled={stateUI === "rising"}
          >
            ½
          </button>
          <button
            style={quickBtnStyle}
            onClick={() => setStakeClamped(stakeUI * 2)}
            disabled={stateUI === "rising"}
          >
            2×
          </button>
          <button
            style={quickBtnStyle}
            onClick={() => setStakeClamped(balanceUI)}
            disabled={stateUI === "rising"}
          >
            MAX
          </button>

          <div style={{ flex: 1 }} />

          <button
            style={{
              ...quickBtnStyle,
              background: mute ? "#333" : "#1b2a55",
            }}
            onClick={() => setMute((m) => !m)}
          >
            {mute ? "🔇 MUTE" : "🔊 SFX"}
          </button>
        </div>
      </div>

      {/* Name modal stays on top of everything when active */}
      {askingName && (
        <div style={modalWrap}>
          <div style={modalCard}>
            <div style={{ fontWeight: 900, fontSize: 18, marginBottom: 8 }}>
              Choose your pilot name
            </div>
            <input
              placeholder="YOUR NAME"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              style={modalInput}
              maxLength={12}
            />
            <button style={modalBtn} onClick={confirmName}>
              CONFIRM
            </button>
            <div
              style={{ opacity: 0.7, fontSize: 12, marginTop: 6 }}
            >
              You can change it later clearing localStorage.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Styles
const quickBtnStyle: React.CSSProperties = {
  border: "none",
  borderRadius: 10,
  padding: "8px 10px",
  fontWeight: 800,
  letterSpacing: 1,
  background: "#182247",
  color: "white",
  cursor: "pointer",
};

const modalWrap: React.CSSProperties = {
  position: "absolute",
  inset: 0,
  background: "rgba(0,0,0,0.6)",
  display: "grid",
  placeItems: "center",
};

const modalCard: React.CSSProperties = {
  background: "#0b1020",
  border: "1px solid rgba(255,255,255,0.1)",
  padding: 18,
  borderRadius: 14,
  width: "min(360px, 90vw)",
  color: "white",
  fontFamily: "system-ui, -apple-system, Segoe UI, Roboto",
};

const modalInput: React.CSSProperties = {
  width: "100%",
  padding: "10px 12px",
  borderRadius: 10,
  border: "1px solid rgba(255,255,255,0.15)",
  background: "#050814",
  color: "white",
  fontSize: 14,
  fontWeight: 700,
  letterSpacing: 1,
};

const modalBtn: React.CSSProperties = {
  marginTop: 10,
  width: "100%",
  padding: "10px 12px",
  borderRadius: 10,
  border: "none",
  background: "#2a7bff",
  color: "white",
  fontWeight: 900,
  letterSpacing: 1.2,
  cursor: "pointer",
};
