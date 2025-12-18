// src/MoonOrDoomVertical.tsx
import { useEffect, useRef, useState } from "react";
import {
  Application, Graphics, Text, TextStyle, Container,
  ParticleContainer, Sprite, Texture
} from "pixi.js";

/**
 * Wealth Wars — Moon or Doom (Vertical)
 * - Rocket flies vertically (Aviator-style)
 * - Phone-first responsive layout
 * - Auto cash-out slider, chips, CTA
 * - Parallax starfield, exhaust & crash FX
 * - 10-round session + local leaderboard (top-10)
 */

type LBEntry = { name: string; score: number; at: number };
const LB_KEY = "ww_leaderboard_vrt";

const loadLB = (): LBEntry[] => {
  try { return JSON.parse(localStorage.getItem(LB_KEY) || "[]"); } catch { return []; }
};
const saveLB = (rows: LBEntry[]) => localStorage.setItem(LB_KEY, JSON.stringify(rows.slice(0,10)));

const isMobile = () => window.matchMedia("(max-width: 768px)").matches;

export default function MoonOrDoomVertical(){
  const host = useRef<HTMLDivElement>(null);
  const [autoXUI, setAutoXUI] = useState(2.0);
  const autoXRef = useRef(2.0);
  const [leaderboard, setLeaderboard] = useState<LBEntry[]>(loadLB());

  useEffect(()=>{ autoXRef.current = autoXUI; }, [autoXUI]);

  useEffect(() => {
    const app = new Application({
      background: "#050815",
      antialias: true,
      autoDensity: true,
      resizeTo: host.current!,
      backgroundAlpha: 1
    });

    // attach canvas (cast to hush Vercel's Node typing)
    host.current!.appendChild(app.view as unknown as Node);

    // helpers
    const W = () => app.renderer.width;
    const H = () => app.renderer.height;
    const clamp = (v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));

    const unit = () => Math.min(W(), H());
    const bigFS   = () => Math.min(isMobile()? 36 : 56, Math.round(unit()* (isMobile()? 0.060: 0.050)));
    const hudFS   = () => Math.max(12, Math.round(unit()* (isMobile()? 0.024: 0.018)));
    const smallFS = () => Math.max(11, Math.round(unit()* (isMobile()? 0.020: 0.014)));
    const btnFS   = () => Math.max(14, Math.round(unit()* (isMobile()? 0.022: 0.018)));

    // ---------- Parallax starfield ----------
    const starsFar  = new ParticleContainer(180, { position:true, alpha:true, scale:true });
    const starsNear = new ParticleContainer(110, { position:true, alpha:true, scale:true });
    app.stage.addChild(starsFar, starsNear);
    const allStars: Sprite[] = [];

    function spawnStars(pc: ParticleContainer, n:number, alphaMin:number, alphaMax:number, vy:number){
      for(let i=0;i<n;i++){
        const s = new Sprite(Texture.WHITE);
        s.tint = 0x9fb0c8;
        s.alpha = alphaMin + Math.random()*(alphaMax-alphaMin);
        s.width = s.height = Math.random()<0.8 ? 1 : 2;
        s.position.set(Math.random()*W(), Math.random()*H());
        (s as any).vy = vy*(0.75+Math.random()*0.5);
        pc.addChild(s);
        allStars.push(s);
      }
    }
    spawnStars(starsFar, 150, 0.05, 0.12, 0.08);
    spawnStars(starsNear,  90, 0.10, 0.20, 0.22);

    // ---------- Styles ----------
    const styleHUD   = new TextStyle({ fill: 0xdbeafe, fontSize: hudFS(), fontFamily: "Inter, system-ui, Arial" });
    const styleSmall = new TextStyle({ fill: 0x9fb0c8, fontSize: smallFS(), fontFamily: "Inter, system-ui, Arial" });
    const styleBig   = new TextStyle({ fill: 0xe2fdff, fontSize: bigFS(), fontWeight:"800", fontFamily: "Outfit, Orbitron, Inter, system-ui, Arial" });
    const styleBtn   = new TextStyle({ fill: 0xffffff, fontSize: btnFS(), fontWeight:"700", fontFamily: "Inter, system-ui, Arial" });
    const styleMono  = new TextStyle({ fill: 0xdbeafe, fontSize: 12, fontFamily: "ui-monospace, Menlo, Consolas, monospace" });

    // ---------- HUD ----------
    const title = new Text("Wealth Wars — Moon or Doom", styleHUD);
    const sessionLabel = new Text("", styleHUD);
    const balLabel = new Text("", styleHUD);
    const stakeLabel = new Text("", styleHUD);
    app.stage.addChild(title, sessionLabel, balLabel, stakeLabel);

    // ---------- Lane panel (tall) ----------
    const panel = new Graphics();
    const grid  = new Graphics();
    app.stage.addChild(panel, grid);

    // ---------- Headline / info / progress ----------
    const bigText = new Text("Stake & Launch", styleBig); bigText.anchor.set(0.5);
    const subText = new Text("", styleSmall); subText.anchor.set(0.5,0);
    const payoutText = new Text("", styleSmall); payoutText.anchor.set(0.5,0);
    const pbBG = new Graphics();
    const pbFG = new Graphics();
    app.stage.addChild(bigText, subText, payoutText, pbBG, pbFG);

    // ---------- Rocket (RIGHT-facing; we rotate to UP) ----------
    const rocket = new Graphics(); app.stage.addChild(rocket);
    function drawRocketRight(){
      rocket.clear();
      rocket.beginFill(0xE1F0FF).drawRoundedRect(-26,-12,52,24,8).endFill();
      rocket.beginFill(0x9BB5FF).drawPolygon([26,-12, 44,0, 26,12]).endFill();
      rocket.beginFill(0x60A5FA).drawPolygon([10,12, 20,24, 18,6]).endFill();
      rocket.beginFill(0x60A5FA).drawPolygon([10,-12, 20,-24, 18,-6]).endFill();
      rocket.beginFill(0x7dd3fc).drawCircle(0,0,6).endFill();
    }
    drawRocketRight();
    rocket.visible = false;

    // Exhaust & burst particles
    const exhaust = new ParticleContainer(320, { scale:true, position:true, alpha:true });
    const bursts  = new ParticleContainer(400, { scale:true, position:true, alpha:true });
    app.stage.addChild(exhaust, bursts);
    const exhaustPool: Sprite[] = [], activeExhaust: Sprite[] = [];
    const burstPool: Sprite[] = [], activeBurst: Sprite[] = [];

    function spawnExhaust(x:number, y:number){
      const s = exhaustPool.pop() || new Sprite(Texture.WHITE);
      s.tint = 0x7dd3fc; s.alpha = 0.95;
      s.width = s.height = 2 + Math.random()*3;
      (s as any).vx = (Math.random()*2-1)*0.25;
      (s as any).vy = 0.7 + Math.random()*0.5;  // trail downward since rocket goes up
      (s as any).life = 0.9;
      s.position.set(x + (Math.random()*8-4), y + 18 + Math.random()*6);
      exhaust.addChild(s); activeExhaust.push(s);
    }
    function burst(color:number, n:number, atX:number, atY:number){
      const count = Math.min(n, 180 - activeBurst.length);
      for(let i=0;i<count;i++){
        const sp = burstPool.pop() || new Sprite(Texture.WHITE);
        sp.tint = color; sp.alpha = 1;
        sp.width = sp.height = 3 + Math.random()*4;
        (sp as any).vx = (Math.random()*2-1)*5;
        (sp as any).vy = (Math.random()*2-1)*5;
        (sp as any).life = 0.8;
        sp.position.set(atX + Math.random()*50-25, atY + Math.random()*50-25);
        bursts.addChild(sp); activeBurst.push(sp);
      }
    }
    const shock = new Graphics(); shock.visible = false; app.stage.addChild(shock);
    let shockLife = 0;
    function explodeAt(x:number,y:number){
      burst(0xf43f5e, 140, x, y);
      shock.position.set(x,y);
      shockLife = 1.0; shock.visible = true;
    }

    // ---------- Glossy button skins (canvas) ----------
    function glossyTexture(hex = "#5eead4", radius = 14, w=180, h=60): Texture {
      const c = document.createElement("canvas"); c.width=w; c.height=h;
      const ctx = c.getContext("2d")!; const r = radius;
      ctx.beginPath();
      ctx.moveTo(r,0); ctx.arcTo(w,0,w,h,r); ctx.arcTo(w,h,0,h,r);
      ctx.arcTo(0,h,0,0,r); ctx.arcTo(0,0,w,0,r); ctx.closePath();
      const grad = ctx.createLinearGradient(0,0,0,h);
      grad.addColorStop(0,"#ffffff22");
      grad.addColorStop(0.4, hex + "aa");
      grad.addColorStop(1,"#00000022");
      ctx.fillStyle = grad; ctx.fill();
      ctx.strokeStyle = "#ffffff77"; ctx.lineWidth = 2; ctx.stroke();
      return Texture.from(c);
    }
    function makeButton(w:number,h:number,color:number,label:string, onClick:()=>void){
      const skin = new Sprite(glossyTexture("#"+color.toString(16).padStart(6,"0"),14, Math.max(160,w), Math.max(50,h)));
      skin.width = w; skin.height = h;
      const t = new Text(label, styleBtn); t.anchor.set(0.5); t.position.set(w/2, h/2+1);
      const hit = new Graphics().beginFill(0xffffff,0.001).drawRoundedRect(0,0,w,h,14).endFill();
      const wrap = new Container(); wrap.addChild(skin, t, hit);
      (wrap as any).eventMode = "static"; (wrap as any).cursor = "pointer";
      wrap.on("pointertap", ()=>{ if((wrap as any).enabled!==false) onClick(); });
      (wrap as any).setLabel = (s:string)=>{ t.text = s; };
      (wrap as any).setEnabled = (en:boolean)=>{ wrap.alpha = en?1:0.45; (wrap as any).enabled = en; (wrap as any).eventMode = en? "static" : "none"; };
      (wrap as any).setSkinSize = (ww:number,hh:number)=>{ skin.width=ww; skin.height=hh; t.position.set(ww/2,hh/2+1); hit.clear().beginFill(0xffffff,0.001).drawRoundedRect(0,0,ww,hh,14).endFill(); };
      return wrap as Container & { setLabel:(s:string)=>void; setEnabled:(en:boolean)=>void; setSkinSize:(w:number,h:number)=>void };
    }

    // ---------- Game state ----------
    let state: "idle"|"rising"|"crash"|"settle"|"over" = "idle";
    let roundsLeft = 10, balance = 100, stake = 10;
    let m = 1.0;      // current multiplier
    let C = 2.0;      // hidden crash multiplier
    let roundStart = performance.now();
    const MAX_ROUND_SEC = 12;

    // UI
    const CTA    = makeButton(240,58,0x22c55e,"STAKE & LAUNCH", ()=> state==="idle"?startRound():cashOut());
    const chip1  = makeButton(100,54,0x60a5fa,"1 WAR",  ()=> setStake(1));
    const chip5  = makeButton(100,54,0x60a5fa,"5 WAR",  ()=> setStake(5));
    const chip10 = makeButton(100,54,0x60a5fa,"10 WAR", ()=> setStake(10));
    const chip25 = makeButton(100,54,0x60a5fa,"25 WAR", ()=> setStake(25));
    const autoBtn= makeButton(170,54,0x60a5fa,"AUTO OFF", ()=>{ autoOn=!autoOn; updateTexts(); });
    const autoTxt= new Text("", styleSmall);
    const ui = new Container();
    ui.addChild(chip1, chip5, chip10, chip25, CTA, autoBtn, autoTxt);
    app.stage.addChild(ui);

    // Leaderboard (right on desktop, bottom on mobile)
    const sidebar = new Container(); app.stage.addChild(sidebar);
    const sbCard = new Graphics(); sidebar.addChild(sbCard);
    const sbTitle = new Text("Leaderboard", new TextStyle({ fill:0xffffff, fontSize: isMobile()? 16:18, fontWeight:"800", fontFamily:"Inter, system-ui, Arial" }));
    const sbHint  = new Text("Top 10 — best final balances", styleSmall);
    sidebar.addChild(sbTitle, sbHint);
    const sbRows: Text[] = [];
    function rowFmt(rank:number, e:LBEntry){
      const d = new Date(e.at);
      const ds = `${String(d.getMonth()+1).padStart(2,"0")}/${String(d.getDate()).padStart(2,"0")} ${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`;
      return `${rank}. ${e.name.padEnd(6," ")}  ${String(e.score).padStart(4," ")} WAR   ${ds}`;
    }
    function refreshLB(rows: LBEntry[]){
      sbRows.forEach(t=>t.destroy());
      sbRows.length=0;
      for(let i=0;i<Math.min(10, rows.length); i++){
        const t = new Text(rowFmt(i+1, rows[i]), styleMono);
        sidebar.addChild(t); sbRows.push(t);
      }
    }
    refreshLB(leaderboard);

    // Modal
    const modal = new Container(); modal.visible=false;
    const dim = new Graphics(); modal.addChild(dim);
    const card = new Graphics(); modal.addChild(card);
    const mTitle = new Text("Session Complete", new TextStyle({ fill:0xffffff, fontWeight:"800", fontSize: isMobile()? 22:28, fontFamily:"Outfit, Orbitron, Inter, Arial" }));
    const mInfo  = new Text("Rounds finished. Try again!", styleSmall);
    const mCTA   = makeButton(260,58,0x22c55e,"PLAY AGAIN", ()=> resetSession());
    const mBox   = new Container(); mBox.addChild(mTitle, mInfo, mCTA); modal.addChild(mBox);
    app.stage.addChild(modal);

    // RNG & growth (slower, stays in air longer; heavy tail for rare big runs)
    const drawCrash = ()=> {
      const p = Math.random();
      // 75% in 1.05-2.5, 20% up to ~5, 5% can go high
      return p<0.75 ? 1.05 + Math.random()*1.45
           : p<0.95 ? 2.5 + Math.random()*2.5
                    : 5 + Math.pow(Math.random(), -0.7); // fat tail
    };
    const setStake = (v:number)=>{ stake = Math.min(v, balance); updateTexts(); };

    // Multiplier grows log-ish over time (slow at start, can ramp)
    function stepMultiplier(dt:number){
      // base growth slows as m increases; capped at 1000x for sanity
      const speed = 0.6; // lower = slower growth → longer air time
      const accel = 0.85;
      m = Math.min( m * Math.exp(speed * (1/(1+Math.log(1+m))) * dt) + dt*0.02*accel, 1000 );
    }

    // vertical lane geometry
    const lane = { x: 0, yTop: 0, yBottom: 0, height: 0 };

    let autoOn = false;

    function startRound(){
      if(state!=="idle"||roundsLeft<=0||balance<=0) return;
      const s = Math.min(stake, balance);
      balance -= s; m=1; C = drawCrash();
      state="rising"; rocket.visible=true; roundStart = performance.now();
      (CTA as any).setLabel("CASH OUT");
      updateTexts();
      // start at bottom
      rocket.position.set(lane.x, lane.yBottom);
      // point UP (right-facing sprite rotated -90°)
      rocket.rotation = -Math.PI/2;
    }
    function cashOut(){
      if(state!=="rising") return;
      balance += Math.round(stake * m);
      burst(0x22c55e, 100, rocket.x, rocket.y);
      state="settle";
      setTimeout(()=> endRound(true), 450);
    }
    function crash(){
      state="crash"; explodeAt(rocket.x, rocket.y);
      setTimeout(()=> endRound(false), 650);
    }
    function endRound(_win:boolean){
      roundsLeft = Math.max(0, roundsLeft-1);
      rocket.visible=false;
      state = roundsLeft>0 ? "idle" : "over";
      (CTA as any).setLabel(state==="idle" ? "STAKE & LAUNCH" : "SESSION OVER");
      if(state==="over"){
        const rows = loadLB();
        rows.push({ name: "YOU", score: balance, at: Date.now() });
        rows.sort((a,b)=> b.score - a.score);
        saveLB(rows);
        setLeaderboard(rows.slice(0,10));
        refreshLB(rows);
        showModal();
      }
      updateTexts();
    }
    function resetSession(){
      roundsLeft=10; balance=100; stake=10; m=1; C=2;
      state="idle"; autoOn=false; rocket.visible=false;
      (CTA as any).setLabel("STAKE & LAUNCH"); (CTA as any).setEnabled(true);
      modal.visible=false; updateTexts(); layout();
    }

    function updateTexts(){
      title.style.fontSize = hudFS();
      sessionLabel.style.fontSize = hudFS();
      balLabel.style.fontSize = hudFS();
      stakeLabel.style.fontSize = hudFS();
      bigText.style.fontSize = bigFS();
      (CTA as any).children?.forEach((ch: any)=>{
        if (ch instanceof Text) ch.style.fontSize = btnFS();
      });

      sessionLabel.text = `Rounds left: ${roundsLeft}`;
      balLabel.text = `Balance: ${balance} WAR`;
      stakeLabel.text = `Stake: ${stake} WAR`;
      subText.text = `${autoOn ? "Auto ON" : "Auto OFF"} • Target x${autoXRef.current.toFixed(2)} • Crash hidden`;
      autoTxt.text   = `Target x${autoXRef.current.toFixed(2)}`;
    }

    function layoutModal(){
      dim.clear().beginFill(0x000000, 0.6).drawRect(0,0,W(),H()).endFill();
      card.clear().beginFill(0x0b122a, 1).lineStyle(2, 0xffffff, 0.08, 0)
        .drawRoundedRect(-210, -120, 420, 240, 16).endFill();
      mTitle.position.set(-180, -85);
      mInfo.position.set(-180, -50);
      mCTA.position.set(-130, 30);
      mBox.position.set(W()/2, H()/2);
    }
    function showModal(){ modal.visible=true; layout(); }

    function layout(){
      // parallax stars
      for(const s of allStars){
        s.y += (s as any).vy;
        if(s.y > H()){ s.y = -2; s.x = Math.random()*W(); }
      }

      // HUD positions
      title.position.set(16,12);
      sessionLabel.position.set(16, 12 + hudFS() + 6);
      balLabel.position.set(W()-260, 12);
      stakeLabel.position.set(W()-260, 12 + hudFS() + 6);

      // panel sizing (tall lane)
      const topPad = isMobile()? 64 : 80;
      const bottomPad = isMobile()? 170 : 160;
      const sideGap = isMobile()? 12 : 16;

      const sideW = isMobile()? Math.min(W()-sideGap*2, 420) : 340;
      const usableW = Math.max(640, W() - (isMobile()? 0 : sideW + sideGap*2));
      const pw = Math.min(usableW - sideGap*2, 900);
      const ph = Math.round(H() - topPad - bottomPad);
      const px = sideGap + (usableW - pw)/2;
      const py = topPad;

      panel.clear().beginFill(0xffffff, 0.06).drawRoundedRect(px,py,pw,ph,18).endFill();

      // grid (vertical flight): draw horizontal lines for multipliers
      grid.clear();
      const labels = [1,1.5,2,3,5,10];
      const labelStyle = new TextStyle({ fill:0x9fb0c8, fontSize: smallFS(), fontFamily: "Inter, system-ui, Arial" });
      const yTop = py + 18, yBottom = py + ph - 18;
      lane.x = px + pw/2;
      lane.yTop = yTop;
      lane.yBottom = yBottom;
      lane.height = yBottom - yTop;

      const steps = 6;
      for(let i=0;i<=steps;i++){
        const t = i/steps;
        const y = yBottom - t*lane.height;
        grid.lineStyle(1.5, 0xffffff, 0.12).moveTo(px+18, y).lineTo(px+pw-18, y);
      }
      // labels on the right
      labels.forEach(val=>{
        const t = clamp(Math.log(val)/Math.log(10), 0, 1);
        const y = yBottom - t * lane.height;
        const tl = new Text(`x${val}`, labelStyle);
        tl.anchor.set(0,0.5);
        tl.position.set(px + pw - 48, y);
        app.stage.addChild(tl); app.ticker.addOnce(()=> tl.destroy());
      });

      // big headline & infos
      bigText.position.set(px + pw/2, yBottom + 22);
      subText.position.set(px + pw/2, bigText.y + (isMobile()? 18 : 20));
      payoutText.position.set(px + pw/2, subText.y + (isMobile()? 14 : 16));

      // progress bar
      const pbh = 12;
      const pby = payoutText.y + (isMobile()? 16 : 18);
      pbBG.clear().beginFill(0xffffff,0.10).drawRoundedRect(px, pby, pw, pbh, pbh/2).endFill();
      pbFG.position.set(px, pby);

      // buttons row(s)
      const gap = isMobile()? 10 : 12;
      const chipW = isMobile()? 96 : 100;
      const chipH = isMobile()? 50 : 54;

      const rowY = pby + (isMobile()? 36 : 50);
      const cx = px + pw/2;

      chip1.position.set(cx - chipW - gap/2, rowY);
      chip5.position.set(cx + gap/2,          rowY);

      chip10.position.set(cx - chipW - gap/2, rowY + chipH + gap);
      chip25.position.set(cx + gap/2,          rowY + chipH + gap);

      // CTA & Auto to follow
      const ctaW = Math.min(360, Math.round(pw*0.75));
      (CTA as any).setSkinSize(ctaW, isMobile()? 54 : 58);
      CTA.position.set(cx - ctaW/2, chip10.y + chipH + 10);

      (autoBtn as any).setSkinSize(170, isMobile()? 52 : 54);
      autoBtn.position.set(cx - 85, CTA.y + (isMobile()? 62 : 64));
      autoTxt.position.set(autoBtn.x + 16, autoBtn.y + (isMobile()? 52 : 56));

      // sidebar: right on desktop, bottom card on mobile
      if(!isMobile()){
        sidebar.position.set(px + pw + sideGap, Math.max(64, py));
        sbCard.clear().beginFill(0x0b122a, 1).lineStyle(2, 0xffffff, 0.08).drawRoundedRect(0,0, sideW, 440, 16).endFill();
        sbTitle.position.set(16, 14);
        sbHint.position.set(16, 40);
        sbRows.forEach((t,i)=> t.position.set(16, 70 + i*30) );
      } else {
        const sbW = Math.min(W() - sideGap*2, 460);
        const sbX = (W()-sbW)/2;
        const sbY = autoBtn.y + 92;
        sidebar.position.set(sbX, sbY);
        sbCard.clear().beginFill(0x0b122a, 1).lineStyle(2, 0xffffff, 0.08).drawRoundedRect(0,0, sbW, 280, 16).endFill();
        sbTitle.position.set(16, 12);
        sbHint.position.set(16, 36);
        sbRows.forEach((t,i)=> t.position.set(16, 60 + i*22) );
      }

      layoutModal();
    }

    // --------- Ticker ---------
    app.ticker.add((delta)=>{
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
        shock.clear().lineStyle(6, 0xfca5a5, Math.max(0, shockLife)).drawCircle(0,0,r);
        if(shockLife <= 0){ shock.visible = false; shock.clear(); }
      }

      // flight
      if(state==="rising"){
        const dt = app.ticker.deltaMS / 1000;
        stepMultiplier(dt);

        // Map multiplier to vertical progress using crash C:
        // progress = log(m) / log(C), clamped [0..1]
        const tFrac = clamp(Math.log(m)/Math.log(C), 0, 1);
        const y = lane.yBottom - tFrac * lane.height;
        rocket.position.set(lane.x, y);
        // rotate to UP (already done on start), keep little jiggle
        rocket.rotation = -Math.PI/2 + (Math.sin(performance.now()*0.006)*0.03);

        if(Math.random()<0.70) spawnExhaust(rocket.x, rocket.y);

        // auto-cash
        if(autoOn && m >= autoXRef.current) cashOut();
        // crash?
        if(m >= C) crash();
      }

      // labels
      bigText.text =
        state==="idle"  ? "Stake & Launch" :
        state==="crash" ? "CRASH!" :
        state==="settle"? `Payout ${Math.round(stake*m)} WAR` :
                          `x${m.toFixed(2)}`;

      payoutText.text = state==="rising" ? `Potential payout: ${Math.round(stake*m)} WAR` : "";

      // progress percent of round duration
      if(state!=="idle" && state!=="over"){
        const el = (performance.now()-roundStart)/1000;
        const pct = clamp(el/MAX_ROUND_SEC, 0, 1);
        const width = W() - 24; // redraw each frame with layout’s px/pw set in pbFG.position
        pbFG.clear().beginFill(0x7dd3fc).drawRoundedRect(0,0, Math.max(4, width*pct), 12, 6).endFill();
      }
    });

    // keyboard shortcuts
    const keyHandler = (e: KeyboardEvent) => {
      if(e.code==="Space") state==="idle"?startRound():cashOut();
      if(e.key==="a"||e.key==="A"){ autoOn=!autoOn; updateTexts(); }
      if(e.key==="1") setStake(1);
      if(e.key==="5") setStake(5);
      if(e.key==="0") setStake(10);
      if(e.key==="2") setStake(25);
    };
    window.addEventListener("keydown", keyHandler);

    // init
    updateTexts(); layout();

    // cleanup
    return ()=> {
      window.removeEventListener("keydown", keyHandler);
      app.destroy(true, { children:true, texture:true, baseTexture:true });
    };
  }, []); // mount once

  // HTML overlay: auto-cash slider (keeps pointer events)
  return (
    <div style={{ position:"relative", width:"100vw", height:"100vh" }}>
      <div ref={host} style={{ position:"absolute", inset:0 }} />
      <div style={{
        position:"absolute", right: isMobile()? 12:16, bottom: isMobile()? 12:16,
        background:"rgba(3,10,24,0.70)", border:"1px solid rgba(255,255,255,0.08)",
        borderRadius:12, padding:"10px 12px", color:"#dbeafe",
        width: isMobile()? 240 : 280, fontFamily:"Inter, system-ui, Arial",
        backdropFilter:"blur(2px)"
      }}>
        <div style={{ fontSize:12, opacity:0.9, marginBottom:6 }}>
          Auto Target &nbsp;<strong>x{autoXUI.toFixed(2)}</strong>
        </div>
        <input
          type="range"
          min={1.1} max={20} step={0.1}
          value={autoXUI}
          onChange={(e)=> setAutoXUI(parseFloat(e.currentTarget.value))}
          style={{ width:"100%" }}
        />
        <div style={{ display:"flex", justifyContent:"space-between", fontSize:11, color:"#9fb0c8" }}>
          <span>x1.1</span><span>x2</span><span>x5</span><span>x10</span><span>x20</span>
        </div>
      </div>
    </div>
  );
}
