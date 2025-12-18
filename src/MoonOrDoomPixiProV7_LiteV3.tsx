import { useEffect, useRef, useState } from "react";
import {
  Application, Graphics, Text, TextStyle, Container,
  ParticleContainer, Sprite, Texture
} from "pixi.js";

/**
 * Moon or Doom — Pixi v7 LITE V4 (Aviator-like)
 * - Slow, smooth multiplier (exp growth) with heavy-tail crash
 * - Diagonal flight (time → X, multiplier → Y) + glowing curve
 * - Crash explosion + screen shake
 * - Mobile-friendly layout (from V3)
 * - Local leaderboard + Play Again modal
 */

type LBEntry = { name: string; score: number; at: number };

const LB_KEY = "ww_leaderboard_v3";
const loadLB = (): LBEntry[] => {
  try { return JSON.parse(localStorage.getItem(LB_KEY) || "[]"); } catch { return []; }
};
const saveLB = (rows: LBEntry[]) => localStorage.setItem(LB_KEY, JSON.stringify(rows.slice(0, 10)));

export default function MoonOrDoomPixiProV7_LiteV3(){
  const host = useRef<HTMLDivElement>(null);
  const [autoXUI, setAutoXUI] = useState(2.0);
  const autoXRef = useRef(2.0);
  const [leaderboard, setLeaderboard] = useState<LBEntry[]>(loadLB());

  useEffect(()=>{ autoXRef.current = autoXUI; }, [autoXUI]);

  useEffect(()=> {
    const app = new Application({
      background: "#050815",
      antialias: true,
      autoDensity: true,
      resizeTo: host.current!,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
    });
    host.current!.appendChild(app.view as unknown as Node);

    const W = () => app.renderer.width;
    const H = () => app.renderer.height;
    const clamp = (v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
    const isMobile = () => Math.min(W(), H()) <= 720;

    // ==== Background (starfield)
    const stars = new ParticleContainer(220, { position: true, alpha: true, scale: true });
    app.stage.addChild(stars);
    const starSprites: Sprite[] = [];
    for (let i=0;i<180;i++){
      const s = new Sprite(Texture.WHITE);
      s.tint = 0x9fb0c8; s.alpha = 0.06 + Math.random()*0.12; s.width = s.height = Math.random()<0.82 ? 1 : 2;
      s.position.set(Math.random()*W(), Math.random()*H());
      (s as any).vy = 0.05 + Math.random()*0.12;
      stars.addChild(s); starSprites.push(s);
    }

    const makeCardTex = (w=420,h=260, radius=16, top = "#0e1634", bottom="#0b122a")=>{
      const c = document.createElement("canvas"); c.width=w; c.height=h;
      const ctx = c.getContext("2d")!; const r = radius;
      const rr = () => { ctx.beginPath(); ctx.moveTo(r,0); ctx.arcTo(w,0,w,h,r); ctx.arcTo(w,h,0,h,r); ctx.arcTo(0,h,0,0,r); ctx.arcTo(0,0,w,0,r); ctx.closePath(); };
      const g = ctx.createLinearGradient(0,0,0,h); g.addColorStop(0, top); g.addColorStop(1, bottom);
      rr(); ctx.fillStyle=g; ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.08)"; ctx.lineWidth = 2; rr(); ctx.stroke();
      return Texture.from(c);
    };

    // ==== Dynamic font sizes
    const baseH = () => H();
    const bigFS   = () => Math.round((isMobile() ? 0.075 : 0.056) * baseH());
    const hudFS   = () => Math.max(12, Math.round((isMobile()? 0.020 : 0.014) * baseH()));
    const smallFS = () => Math.max(11, Math.round((isMobile()? 0.018 : 0.012) * baseH()));
    const btnFS   = () => Math.max(16, Math.round((isMobile()? 0.022 : 0.018) * baseH()));

    // ==== HUD
    const styleHUD   = new TextStyle({ fill: 0xdbeafe, fontSize: hudFS(),   fontFamily: "Inter, system-ui, Arial" });
    const styleSmall = new TextStyle({ fill: 0x9fb0c8, fontSize: smallFS(), fontFamily: "Inter, system-ui, Arial" });
    const styleBig   = new TextStyle({ fill: 0xe2fdff, fontSize: bigFS(),   fontWeight: "800", fontFamily: "Orbitron, Inter, system-ui, Arial" });
    const styleBtn   = new TextStyle({ fill: 0xffffff, fontSize: btnFS(),   fontWeight: "700", fontFamily: "Inter, system-ui, Arial" });
    const styleMono  = new TextStyle({ fill: 0xdbeafe, fontSize: 13, fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" });

    const title = new Text("Wealth Wars — Moon or Doom", styleHUD);
    const sessionLabel = new Text("Rounds left: 10", styleHUD);
    const balLabel = new Text("Balance: 100 WAR", styleHUD);
    const stakeLabel = new Text("Stake: 10 WAR", styleHUD);
    app.stage.addChild(title, sessionLabel, balLabel, stakeLabel);

    // ==== Play area & chart layer
    const panel = new Graphics();
    const grid = new Graphics();
    const curveGlow = new Graphics();
    const curveLine = new Graphics();
    app.stage.addChild(panel, grid, curveGlow, curveLine);

    const bigText = new Text("Stake & Launch", styleBig); bigText.anchor.set(0.5);
    const subText = new Text("Auto OFF • Target x2.00 • Crash hidden", styleSmall); subText.anchor.set(0.5,0);
    const payoutText = new Text("", styleSmall); payoutText.anchor.set(0.5,0);
    app.stage.addChild(bigText, subText, payoutText);

    const pbBG = new Graphics();
    const pbFG = new Graphics();
    app.stage.addChild(pbBG, pbFG);

    // ==== Rocket & particles
    const rocket = new Graphics();
    function drawRocket(){
      rocket.clear();
      rocket.beginFill(0xE1F0FF).drawRoundedRect(-12,-26,24,52,8).endFill();
      rocket.beginFill(0x9BB5FF).drawPolygon([-12,-26,0,-44,12,-26]).endFill();
      rocket.beginFill(0x60A5FA).drawPolygon([-12,10,-24,20,-6,18]).endFill();
      rocket.beginFill(0x60A5FA).drawPolygon([12,10,24,20,6,18]).endFill();
      rocket.beginFill(0x7dd3fc).drawCircle(0,-8,6).endFill();
    }
    drawRocket();
    rocket.visible = false;
    app.stage.addChild(rocket);

    const exhaust = new ParticleContainer(320, { scale:true, position:true, alpha:true });
    const bursts  = new ParticleContainer(420, { scale:true, position:true, alpha:true });
    app.stage.addChild(exhaust, bursts);
    const exhaustPool: Sprite[] = [], activeExhaust: Sprite[] = [];
    const burstPool: Sprite[] = [], activeBurst: Sprite[] = [];

    function spawnExhaust(x:number,y:number, dir:number){
      const s = exhaustPool.pop() || new Sprite(Texture.WHITE);
      s.tint = 0x7dd3fc; s.alpha = 0.9; s.width = s.height = 3 + Math.random()*3;
      const spread = 0.5;
      (s as any).vx = -Math.cos(dir)*(0.8 + Math.random()*0.5) + (Math.random()*2-1)*spread;
      (s as any).vy = -Math.sin(dir)*(0.8 + Math.random()*0.5) + (Math.random()*2-1)*spread;
      (s as any).life = 1.0;
      exhaust.addChild(s); activeExhaust.push(s);
      s.position.set(x - Math.cos(dir)*14, y - Math.sin(dir)*14);
    }
    function burst(color:number, n:number, atX:number, atY:number){
      const count = Math.min(n, 160 - activeBurst.length);
      for(let i=0;i<count;i++){
        const sp = burstPool.pop() || new Sprite(Texture.WHITE);
        sp.tint = color; sp.alpha = 1; sp.width = sp.height = 3 + Math.random()*5;
        (sp as any).vx = (Math.random()*2-1)*5; (sp as any).vy = (Math.random()*2-1)*5; (sp as any).life = 0.8;
        bursts.addChild(sp); activeBurst.push(sp);
        sp.position.set(atX + Math.random()*60-30, atY + Math.random()*60-30);
      }
    }
    const shock = new Graphics(); shock.visible = false; app.stage.addChild(shock);
    let shockLife = 0;
    function explodeAt(x:number,y:number){
      burst(0xf43f5e, 140, x, y);
      screenShake = 10;
      shock.clear(); shock.visible = true; shockLife = 1.0;
      shock.position.set(x,y);
    }

    // ==== Buttons
    function glossyTexture(hex = "#5eead4", radius = 14, w=180, h=72): Texture {
      const c = document.createElement("canvas"); c.width=w; c.height=h;
      const ctx = c.getContext("2d")!; const r = radius;
      ctx.beginPath(); ctx.moveTo(r,0); ctx.arcTo(w,0,w,h,r); ctx.arcTo(w,h,0,h,r); ctx.arcTo(0,h,0,0,r); ctx.arcTo(0,0,w,0,r); ctx.closePath();
      const grad = ctx.createLinearGradient(0,0,0,h);
      grad.addColorStop(0,"#ffffff22"); grad.addColorStop(0.5, hex + "aa"); grad.addColorStop(1,"#00000022");
      ctx.fillStyle = grad; ctx.fill(); ctx.strokeStyle = "#ffffff77"; ctx.lineWidth = 2; ctx.stroke();
      return Texture.from(c);
    }
    function makeButton(w:number,h:number,color:number,label:string, onClick:()=>void){
      const skin = new Sprite(glossyTexture("#"+color.toString(16).padStart(6,"0"),14, Math.max(180,w), Math.max(60,h)));
      skin.width = w; skin.height = h;
      const t = new Text(label, styleBtn); t.anchor.set(0.5); t.position.set(w/2, h/2+1);
      const hit = new Graphics().beginFill(0xffffff,0.001).drawRoundedRect(0,0,w,h,14).endFill();
      const wrap = new Container(); wrap.addChild(skin, t, hit);
      (wrap as any).enabled = true;
      wrap.eventMode = "static";
      wrap.cursor = "pointer";
      wrap.on("pointerdown", ()=>{ if((wrap as any).enabled!==false) onClick(); });
      (wrap as any).setLabel = (s:string)=>{ t.text = s; };
      (wrap as any).setEnabled = (en:boolean)=>{ wrap.alpha = en?1:0.45; (wrap as any).enabled = en; wrap.eventMode = en?"static":"none"; wrap.cursor = en?"pointer":"default"; };
      return wrap as Container & { setLabel:(s:string)=>void; setEnabled:(en:boolean)=>void };
    }

    // ==== Game state
    let state: "idle"|"rising"|"crash"|"settle"|"over" = "idle";
    let roundsLeft = 10, balance = 100, stake = 10, m = 1.0, C = 2.0;
    let autoOn = false;
    let roundStart = performance.now();
    let growthRate = 0.11;                     // ~ ln(2)/r ≈ 6–9s (tuned per round)
    const MAX_ROUND_SEC = 25;                  // hard cap for progress bar
    const MAX_M_DRAW = 20;                     // Y grid top (x20 shown)
    let timeElapsed = 0;                       // seconds since round start
    let screenShake = 0;                       // on crash

    // curve history
    const path: {x:number,y:number}[] = [];

    // UI Buttons
    const CTA    = makeButton(240,58,0x22c55e,"STAKE & LAUNCH", ()=> state==="idle"?startRound():cashOut());
    const chip1  = makeButton(100,56,0x60a5fa,"1 WAR", ()=> setStake(1));
    const chip5  = makeButton(100,56,0x60a5fa,"5 WAR", ()=> setStake(5));
    const chip10 = makeButton(100,56,0x60a5fa,"10 WAR",()=> setStake(10));
    const chip25 = makeButton(100,56,0x60a5fa,"25 WAR",()=> setStake(25));
    const autoBtn= makeButton(170,56,0x60a5fa,"AUTO OFF", ()=>{ autoOn=!autoOn; updateTexts(); });
    const autoTxt= new Text("Target x2.00", styleSmall);
    const ui = new Container(); ui.addChild(chip1, chip5, chip10, chip25, CTA, autoBtn, autoTxt);
    app.stage.addChild(ui);

    // ==== Sidebar Leaderboard
    const sidebar = new Container(); app.stage.addChild(sidebar);
    const sbCardSprite = new Sprite(makeCardTex(340, 440, 16, "#0f1a3e", "#0a122a"));
    const sbTitle = new Text("Leaderboard", new TextStyle({ fill: 0xffffff, fontFamily: "Inter, system-ui, Arial", fontSize: 18, fontWeight: "800" }));
    const sbHint  = new Text("Top 10 — best final balances", new TextStyle({ ...styleSmall, fontSize: 12 }));
    const sbRows: Text[] = [];
    sidebar.addChild(sbCardSprite, sbTitle, sbHint);
    function formatRow(rank:number, e:LBEntry){
      const d = new Date(e.at);
      const ds = `${String(d.getMonth()+1).padStart(2,"0")}/${String(d.getDate()).padStart(2,"0")} ${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`;
      return `${rank}. ${e.name.padEnd(6," ")}  ${String(e.score).padStart(4," ")} WAR   ${ds}`;
    }
    function refreshSidebar(rows: LBEntry[]){
      sbRows.forEach(t=> t.destroy()); sbRows.length = 0;
      const n = Math.min(10, rows.length);
      for (let i=0;i<n; i++){
        const t = new Text(formatRow(i+1, rows[i]), styleMono);
        t.position.set(16, 70 + i*32);
        sidebar.addChild(t); sbRows.push(t);
      }
    }
    refreshSidebar(leaderboard);

    // ==== Modal
    const modal = new Container(); modal.visible=false;
    const dim = new Graphics(); modal.addChild(dim);
    const cardTex = makeCardTex(420,260,16);
    const card = new Sprite(cardTex);
    const mTitle = new Text("Session Complete", new TextStyle({ fill:0xffffff, fontFamily:"Orbitron, Inter, Arial", fontSize:28, fontWeight:"800" }));
    const mInfo  = new Text("Rounds finished. Try again!", styleSmall);
    const mCTA   = makeButton(260,58,0x22c55e, "PLAY AGAIN", ()=> resetSession());
    const box    = new Container(); box.addChild(card, mTitle, mInfo, mCTA);
    modal.addChild(box);
    app.stage.addChild(modal);

    // ==== Distributions / helpers
    // Heavy-tail crash multiplier (Pareto-like): typical 1.2–3, rare 10+ / 50+
    function drawCrash(): number {
      const xm = 1.15;  // scale (min)
      const alpha = 2.1; // tail (smaller = fatter tail)
      const u = Math.random();
      const pareto = xm / Math.pow(1 - u, 1/alpha);
      return Math.max(1.03, Math.min(pareto, 1000));
    }
    // Slow exp growth like Aviator: m(t) = exp(r*t)
    function pickGrowthRate(): number {
      // ~0.08–0.12 per sec (x2 in ~6–9s, x5 ~ 15–20s)
      return 0.08 + Math.random()*0.04;
    }
    const setStake  = (v:number)=>{ stake = Math.min(v, balance); updateTexts(); };

    // chart geometry (diagonal aviator)
    let chart = { x: 0, y: 0, w: 0, h: 0 };

    function startRound(){
      if(state!=="idle"||roundsLeft<=0||balance<=0) return;
      const s = Math.min(stake, balance);
      balance -= s;
      m = 1;
      C = drawCrash();
      growthRate = pickGrowthRate();
      timeElapsed = 0;
      path.length = 0;
      curveGlow.clear(); curveLine.clear();
      state="rising"; roundStart=performance.now(); rocket.visible=true;
      CTA.setLabel("CASH OUT"); updateTexts();

      // start at bottom-left
      rocket.position.set(chart.x, chart.y + chart.h);
    }
    function cashOut(){
      if(state!=="rising") return;
      balance += Math.round(stake*m);
      burst(0x22c55e, 90, rocket.x, rocket.y);
      state="settle"; setTimeout(()=> endRound(true), 400);
    }
    function crash(){
      state="crash"; explodeAt(rocket.x, rocket.y);
      setTimeout(()=> endRound(false), 650);
    }
    function endRound(_win:boolean){
      roundsLeft = Math.max(0, roundsLeft-1);
      rocket.visible=false;
      state = roundsLeft>0 ? "idle" : "over";
      CTA.setLabel(state==="idle"?"STAKE & LAUNCH":"SESSION OVER");
      if(state==="over"){
        const rows = loadLB();
        rows.push({ name: "YOU", score: balance, at: Date.now() });
        rows.sort((a,b)=> b.score - a.score);
        saveLB(rows);
        setLeaderboard(rows.slice(0,10));
        showModal();
        refreshSidebar(rows);
      }
      updateTexts();
    }
    function resetSession(){
      roundsLeft=10; balance=100; stake=10; m=1; C=2;
      state="idle"; autoOn=false; rocket.visible=false; path.length = 0;
      curveGlow.clear(); curveLine.clear();
      CTA.setLabel("STAKE & LAUNCH"); (CTA as any).setEnabled(true);
      modal.visible=false;
      updateTexts(); layout();
    }

    // ==== Text updates
    function updateTexts(){
      sessionLabel.text = `Rounds left: ${roundsLeft}`;
      balLabel.text = `Balance: ${balance} WAR`;
      stakeLabel.text = `Stake: ${stake} WAR`;
      subText.text = `${autoOn ? "Auto ON" : "Auto OFF"} • Target x${autoXRef.current.toFixed(2)} • Crash hidden`;
      autoTxt.text   = `Target x${autoXRef.current.toFixed(2)}`;
    }

    // ==== Layout
    function layoutModal(){
      dim.clear().beginFill(0x000000,0.6).drawRect(0,0,W(),H()).endFill();
      card.position.set(-210,-130);
      mTitle.position.set(-180,-100);
      mInfo.position.set(-180,-60);
      mCTA.position.set(-130,40);
      box.position.set(W()/2, H()/2);
    }

    function layout(){
      // stars wrap
      for(const s of starSprites){
        s.y += (s as any).vy;
        if(s.y > H()){ s.y = -2; s.x = Math.random()*W(); }
      }

      // HUD
      title.style.fontSize = hudFS(); sessionLabel.style.fontSize = hudFS();
      title.position.set(16,12); sessionLabel.position.set(16,34);
      balLabel.style.fontSize = hudFS(); stakeLabel.style.fontSize = hudFS();
      balLabel.position.set(W()-260,12); stakeLabel.position.set(W()-260,34);

      // content width minus sidebar
      const sideW = isMobile()? 0 : 360;
      sidebar.visible = !isMobile();

      const usableW = Math.max(320, W() - sideW - 24);
      const pw = Math.min(usableW - 24, isMobile()? Math.max(320, W() - 24) : 900);
      const ph = isMobile()? Math.round(H()*0.34) : 300;
      const px = 16 + (usableW - pw);
      const py = H()*0.16;

      // panel
      panel.clear()
        .beginFill(isMobile()? 0x0b122a : 0xffffff, isMobile()? 0.55 : 0.06)
        .drawRoundedRect(px,py,pw,ph,18).endFill();

      // chart region (leave small inner margin)
      const mPad = isMobile()? 16 : 18;
      chart = { x: px + mPad, y: py + mPad, w: pw - mPad*2, h: ph - mPad*2 };

      // grid (x time, y multiplier)
      grid.clear();
      const xTicks = 6;
      for(let i=0;i<=xTicks;i++){
        const xx = chart.x + (i/xTicks) * chart.w;
        grid.lineStyle(1, 0x7dd3fc, 0.15).moveTo(xx, chart.y).lineTo(xx, chart.y + chart.h);
      }
      const yLabels = [1,1.2,1.5,2,3,5,10,20];
      yLabels.forEach(v=>{
        const t = clamp(Math.log(v)/Math.log(MAX_M_DRAW), 0, 1);
        const yy = chart.y + chart.h - t * chart.h;
        grid.lineStyle(1, 0x7dd3fc, 0.18).moveTo(chart.x, yy).lineTo(chart.x+chart.w, yy);
        const tl = new Text(`x${v}`, new TextStyle({ ...styleSmall, fontSize: smallFS() }));
        tl.anchor.set(1, 0.5); tl.position.set(chart.x - 6, yy);
        app.stage.addChild(tl); app.ticker.addOnce(()=> tl.destroy());
      });

      // texts
      bigText.style.fontSize = bigFS();
      bigText.position.set(px + pw/2, py + ph + 28);
      subText.style.fontSize = smallFS();
      subText.position.set(px + pw/2, bigText.y + 22);
      payoutText.style.fontSize = smallFS();
      payoutText.position.set(px + pw/2, bigText.y + 44);

      // progress bar
      const pbh = isMobile()? 14 : 12;
      const pby = py+ph+ (isMobile()? 66 : 74);
      pbBG.clear().beginFill(0xffffff,0.08).drawRoundedRect(px, pby, pw, pbh, pbh/2).endFill();
      pbFG.position.set(px, pby);

      // bottom row buttons (mobile two-rows, desktop single row)
      const gap= isMobile()? 10 : 12;
      const chipW= isMobile()? 112 : 100;
      const chipH= isMobile()? 64  : 56;

      const setSkinSize = (btn: Container & any, w:number, h:number) => {
        const skin = btn.children[0] as Sprite;
        skin.width = w; skin.height = h;
        const label = btn.children[1] as Text;
        label.style = new TextStyle({ ...styleBtn, fontSize: btnFS() });
        label.position.set(w/2, h/2+1);
      };
      [chip1,chip5,chip10,chip25].forEach(b=> setSkinSize(b, chipW, chipH));
      setSkinSize(CTA, 240, isMobile()? 64 : 58);
      setSkinSize(autoBtn, 170, isMobile()? 56 : 56);

      const rowY = py + ph + (isMobile()? 88 : 112);
      if (isMobile()) {
        const rowCx = px + pw/2;
        chip1.position.set(rowCx - chipW - gap/2, rowY);
        chip5.position.set(rowCx + gap/2,          rowY);
        chip10.position.set(rowCx - chipW - gap/2, rowY + chipH + gap);
        chip25.position.set(rowCx + gap/2,          rowY + chipH + gap);
        const ctaW = Math.min(480, Math.round(pw * 0.8));
        setSkinSize(CTA, ctaW, 64);
        CTA.position.set(rowCx - ctaW/2, rowY + (chipH + gap)*2 + 10);
        setSkinSize(autoBtn, 180, 56);
        autoBtn.position.set(rowCx - 90, CTA.y + 72 + 8);
        autoTxt.style.fontSize = smallFS();
        autoTxt.position.set(autoBtn.x + 16, autoBtn.y + 62);
      } else {
        chip1.position.set(px + pw/2 - (chipW*4 + gap*4 + 240 + 20 + 170)/2, rowY);
        chip5.position.set(chip1.x + chipW + gap, rowY);
        chip10.position.set(chip5.x + chipW + gap, rowY);
        chip25.position.set(chip10.x + chipW + gap, rowY);
        CTA.position.set(chip25.x + chipW + 20, rowY);
        autoBtn.position.set(CTA.x + 240 + 20, rowY);
        autoTxt.style.fontSize = smallFS();
        autoTxt.position.set(autoBtn.x + 16, autoBtn.y + 62);
      }

      // sidebar
      if (!isMobile()) {
        sidebar.position.set(px + pw + 16, Math.max(64, py));
        sbCardSprite.width = 360 - 16; sbCardSprite.height = 440;
        sbTitle.position.set(16, 16); sbHint.position.set(16, 40);
      }

      // adjust existing curve to new chart rect on resize
      if (path.length > 0) drawCurve();

      layoutModal();
    }

    // ==== Curve drawing (glow + line)
    function drawCurve(){
      curveGlow.clear();
      curveLine.clear();
      if (path.length < 2) return;

      // soft glow
      curveGlow.lineStyle(10, 0x7dd3fc, 0.12).moveTo(path[0].x, path[0].y);
      for (let i=1;i<path.length;i++) curveGlow.lineTo(path[i].x, path[i].y);

      // main line
      curveLine.lineStyle(4, 0x7dd3fc, 0.95).moveTo(path[0].x, path[0].y);
      for (let i=1;i<path.length;i++) curveLine.lineTo(path[i].x, path[i].y);
    }

    // ==== Ticker
    app.ticker.add((delta)=> {
      // particles
      for(let i=activeExhaust.length-1;i>=0;i--){
        const s:any = activeExhaust[i];
        s.x += s.vx*delta; s.y += s.vy*delta; s.alpha -= 0.02*delta;
        if((s.life-=0.016*delta) <= 0){ exhaust.removeChild(s); exhaustPool.push(s); activeExhaust.splice(i,1); }
      }
      for(let i=activeBurst.length-1;i>=0;i--){
        const s:any = activeBurst[i];
        s.x += s.vx*delta; s.y += s.vy*delta; s.alpha -= 0.02*delta;
        if((s.life-=0.016*delta) <= 0){ bursts.removeChild(s); burstPool.push(s); activeBurst.splice(i,1); }
      }
      // shockwave
      if(shock.visible){
        shockLife -= 0.03 * delta;
        const r = (1 - Math.max(0, shockLife)) * 120;
        shock.clear().lineStyle(6, 0xfca5a5, Math.max(0, shockLife)).drawCircle(0,0, r);
        if(shockLife <= 0){ shock.visible = false; shock.clear(); }
      }

      // flight
      if(state==="rising"){
        const dt = app.ticker.deltaMS/1000;
        timeElapsed += dt;
        m = Math.min(Math.exp(growthRate * timeElapsed), 1000);

        // translate (time, m) → (x,y) in chart rect
        const tMax = Math.max(8, Math.min(MAX_ROUND_SEC, Math.log(MAX_M_DRAW)/growthRate)); // ensure path fits
        const tx = clamp(timeElapsed / tMax, 0, 1);
        const ty = clamp(Math.log(m)/Math.log(MAX_M_DRAW), 0, 1);
        const x = chart.x + tx * chart.w;
        const y = chart.y + chart.h - ty * chart.h;

        // simple tilt toward motion direction
        const prev = path[path.length-1];
        const dx = prev ? (x - prev.x) : 1;
        const dy = prev ? (y - prev.y) : 0;
        const angle = Math.atan2(dy, dx);
        rocket.rotation = angle - Math.PI/2;
        rocket.position.set(x, y);
        if(Math.random()<0.9) spawnExhaust(x, y, angle);

        // push point & redraw curve
        if (path.length === 0 || (Math.abs(x - prev!.x) > 1.5 || Math.abs(y - prev!.y) > 1.5)) {
          path.push({ x, y });
          drawCurve();
        }

        // auto cashout & crash
        if(autoOn && m >= autoXRef.current) cashOut();
        if(m >= C) crash();
      }

      // HUD big line
      bigText.text =
        state==="idle"  ? "Stake & Launch" :
        state==="crash" ? "CRASH!" :
        state==="settle"? `Payout ${Math.round(stake*m)} WAR` :
                          `x${m.toFixed(2)}`;

      payoutText.text = state==="rising" ? `Potential payout: ${Math.round(stake*m)} WAR` : "";

      // progress
      if(state!=="idle" && state!=="over"){
        const el = (performance.now()-roundStart)/1000;
        const pct = clamp(el/MAX_ROUND_SEC, 0, 1);
        pbFG.clear().beginFill(0x7dd3fc).drawRoundedRect(0,0, (panel as any).width*pct, isMobile()? 14 : 12, (isMobile()? 14 : 12)/2).endFill();
      }

      // screen shake on crash
      if (screenShake > 0){
        const ox = (Math.random()*2-1) * screenShake;
        const oy = (Math.random()*2-1) * screenShake;
        app.stage.position.set(ox, oy);
        screenShake *= 0.88;
        if (screenShake < 0.5){ screenShake = 0; app.stage.position.set(0,0); }
      }
    });

    // keyboard
    const keyHandler = (e: KeyboardEvent) => {
      if(e.code==="Space") state==="idle"?startRound():cashOut();
      if(e.key==="a"||e.key==="A"){ autoOn=!autoOn; updateTexts(); }
      if(e.key==="1") setStake(1);
      if(e.key==="5") setStake(5);
      if(e.key==="0") setStake(10);
      if(e.key==="2") setStake(25);
    };
    window.addEventListener("keydown", keyHandler);

    function showModal(){ modal.visible=true; layout(); }

    // init
    layout(); updateTexts();

    return ()=> {
      window.removeEventListener("keydown", keyHandler);
      app.destroy(true, { children:true, texture:true, baseTexture:true });
    };
  }, []); // mount Pixi once

  const smallScreen = typeof window !== "undefined" ? window.innerWidth <= 720 : false;

  return (
    <div style={{ position:"relative", width:"100vw", height:"100vh" }}>
      <div
        ref={host}
        style={{
          position:"absolute",
          inset:0,
          padding: "env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)"
        }}
      />
      {/* Auto Target Slider */}
      <div style={{
        position:"absolute",
        right: 16,
        bottom: smallScreen ? 8 : 16,
        background:"rgba(3,10,24,0.7)",
        border:"1px solid rgba(255,255,255,0.12)",
        borderRadius:12,
        padding: smallScreen ? "12px 14px" : "10px 12px",
        color:"#dbeafe",
        fontFamily:"Inter, system-ui, Arial",
        width: smallScreen ? 300 : 280
      }}>
        <div style={{ fontSize:12, opacity:0.9, marginBottom:6 }}>
          Auto Target &nbsp;<strong>x{autoXUI.toFixed(2)}</strong>
        </div>
        <input
          type="range"
          min={1.1}
          max={50}
          step={0.1}
          value={autoXUI}
          onChange={(e)=> setAutoXUI(parseFloat(e.currentTarget.value))}
          style={{ width:"100%" }}
        />
        <div style={{ display:"flex", justifyContent:"space-between", fontSize:11, color:"#9fb0c8" }}>
          <span>x1.1</span><span>x5</span><span>x10</span><span>x20</span><span>x50</span>
        </div>
      </div>
    </div>
  );
}
