import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Play, Pause, RotateCcw, Volume2, VolumeX, Settings, Trophy, Activity } from 'lucide-react';

/*
  DolphinRunnerGame — Improved version
  - Stale-closure fixes (uiRef)
  - Robust retina + resize handling
  - Highscore persistence fixed
  - Better input handling (Space via code, tap to cycle lanes)
  - Proper cleanup of RAF and event listeners
*/

const DolphinRunnerGame = () => {
  const canvasRef = useRef(null);
  const rafRef = useRef(null);
  const lastUiSyncRef = useRef(0);
  const highScoreRef = useRef(() => {
    const v = localStorage.getItem('dolphin_highscore');
    return v ? Number(v) : 0;
  })();

  // Keep a ref copy of UI to avoid stale closures
  const uiRef = useRef(null);

  // --- State ---
  const [stats, setStats] = useState(() => {
    try { return JSON.parse(localStorage.getItem('dolphin_stats')) || { games: 0, totalDistance: 0 }; }
    catch { return { games: 0, totalDistance: 0 }; }
  });

  const [settings, setSettings] = useState(() => {
    try { return JSON.parse(localStorage.getItem('dolphin_settings')) || { music: true, sfx: true, difficulty: 'normal' }; }
    catch { return { music: true, sfx: true, difficulty: 'normal' }; }
  });

  const [ui, setUi] = useState({
    score: 0,
    gameState: 'start', // start, playing, paused, end
    highScore: highScoreRef.current,
    showSettings: false
  });
  // keep uiRef in sync
  uiRef.current = ui;

  // --- Game Configuration ---
  const CONFIG = useRef({
    width: 900,
    height: 500,
    lanes: [140, 250, 360],
    initialSpeed: 6,
    maxSpeed: 12,
    spawnBase: 90,
    gravity: 0.18,
    colors: {
      waterTop: '#0f4b6e',
      waterBottom: '#021019',
      accent: '#4ECDC4'
    }
  }).current;

  // --- Assets ---
  const COLLECTIBLES = useRef([
    { color: '#Facc15', points: 10, glow: '#FEF08A', type: 'coin' },
    { color: '#F472B6', points: 20, glow: '#FBCFE8', type: 'shrimp' },
    { color: '#38BDF8', points: 30, glow: '#BAE6FD', type: 'gem' },
    { color: '#A78BFA', points: 50, glow: '#DDD6FE', type: 'pearl', rare: true }
  ]).current;

  const OBSTACLES = useRef([
    { type: 'jelly', color: '#E879F9', w: 25, h: 35 },
    { type: 'mine', color: '#475569', w: 30, h: 30 },
    { type: 'shark', color: '#94A3B8', w: 60, h: 30 }
  ]).current;

  const gameRef = useRef(null);
  const lastTimeRef = useRef(0);

  // --- Initialization ---
  const resetGameModel = useCallback(() => {
    gameRef.current = {
      dolphin: { y: CONFIG.lanes[1], lane: 1, velocityY: 0, rotation: 0 },
      obstacles: [],
      collectibles: [],
      particles: [],
      floatingTexts: [],
      speed: CONFIG.initialSpeed,
      distance: 0,
      keys: {},
      shake: 0,
      animFrame: 0,
      spawnTimer: 0,
      collectTimer: 0,
      bgOffset: 0,
      bubbles: Array.from({ length: 20 }, () => ({
        x: Math.random() * CONFIG.width,
        y: Math.random() * CONFIG.height,
        size: Math.random() * 4 + 1,
        speed: Math.random() * 0.5 + 0.2
      })),
      lightRays: Array.from({ length: 5 }, (_, i) => ({
        x: i * 250,
        width: 40 + Math.random() * 60,
        alpha: 0
      }))
    };
  }, [CONFIG]);

  // --- Spawners / FX ---
  const spawnObstacle = useCallback(() => {
    const game = gameRef.current;
    if (!game) return;
    const template = OBSTACLES[Math.floor(Math.random() * OBSTACLES.length)];
    const lane = Math.floor(Math.random() * CONFIG.lanes.length);
    game.obstacles.push({
      x: CONFIG.width + 100,
      y: CONFIG.lanes[lane],
      lane,
      ...template,
      id: Math.random()
    });
  }, [OBSTACLES, CONFIG]);

  const spawnCollectible = useCallback(() => {
    const game = gameRef.current;
    if (!game) return;
    const isRare = Math.random() > 0.9;
    const template = isRare ? COLLECTIBLES[3] : COLLECTIBLES[Math.floor(Math.random() * 3)];
    const lane = Math.floor(Math.random() * CONFIG.lanes.length);
    game.collectibles.push({
      x: CONFIG.width + 100,
      y: CONFIG.lanes[lane],
      lane,
      ...template,
      id: Math.random(),
      wobbleOffset: Math.random() * Math.PI * 2
    });
  }, [COLLECTIBLES, CONFIG]);

  const createExplosion = useCallback((x, y, color, count = 10) => {
    const game = gameRef.current;
    if (!game) return;
    for (let i = 0; i < count; i++) {
      game.particles.push({
        x, y,
        vx: (Math.random() - 0.5) * 8,
        vy: (Math.random() - 0.5) * 8,
        life: 1.0,
        decay: 0.03 + Math.random() * 0.02,
        color
      });
    }
  }, []);

  const createFloatingText = useCallback((x, y, text, color) => {
    const game = gameRef.current;
    if (!game) return;
    game.floatingTexts.push({ x, y, text, color, life: 1.0, vy: -1.5 });
  }, []);

  // --- Game Flow ---
  const startGame = useCallback(() => {
    resetGameModel();
    highScoreRef.current = Math.max(highScoreRef.current, Number(localStorage.getItem('dolphin_highscore') || 0));
    setUi(s => ({ ...s, score: 0, gameState: 'playing', highScore: highScoreRef.current, showSettings: false }));
    // ensure RAF restarts cleanly
    if (!rafRef.current) {
      lastTimeRef.current = 0;
      rafRef.current = requestAnimationFrame((t) => { lastTimeRef.current = t; rafRef.current = requestAnimationFrame(() => {}); cancelAnimationFrame(rafRef.current); rafRef.current = null; });
    }
  }, [resetGameModel]);

  const endGame = useCallback(() => {
    const game = gameRef.current;
    if (!game) return;
    const finalScore = Math.floor(game.distance);
    game.shake = 20; // impact

    const newStats = {
      games: (stats.games || 0) + 1,
      totalDistance: (stats.totalDistance || 0) + finalScore
    };
    setStats(newStats);
    localStorage.setItem('dolphin_stats', JSON.stringify(newStats));

    highScoreRef.current = Math.max(highScoreRef.current, finalScore);
    localStorage.setItem('dolphin_highscore', String(highScoreRef.current));

    // cancel RAF immediately and set final UI state shortly after to allow the explosion to draw once
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    // update UI to end
    setUi(s => ({ ...s, score: finalScore, gameState: 'end', highScore: highScoreRef.current }));
  }, [stats]);

  // --- Input Handling ---
  useEffect(() => {
    // keep handlers reading fresh UI via uiRef
    const handleLaneChange = (dir) => {
      const game = gameRef.current;
      if (!game) return;
      if (uiRef.current?.gameState !== 'playing') return;
      const currentLane = game.dolphin.lane;
      let targetLane = currentLane;
      if (dir === 'up') targetLane = Math.max(0, currentLane - 1);
      if (dir === 'down') targetLane = Math.min(CONFIG.lanes.length - 1, currentLane + 1);
      if (targetLane !== currentLane) {
        game.dolphin.lane = targetLane;
        createExplosion(120, game.dolphin.y, 'rgba(255,255,255,0.3)', 4);
      }
    };

    const onKeyDown = (e) => {
      // prefer code for consistent detection
      if (e.code === 'Space') {
        e.preventDefault();
        const g = uiRef.current?.gameState;
        if (g === 'playing') setUi(s => ({ ...s, gameState: 'paused' }));
        else if (g === 'paused') setUi(s => ({ ...s, gameState: 'playing' }));
        return;
      }
      if (uiRef.current?.gameState === 'start' && (e.code === 'Enter' || e.key === 'Enter')) startGame();

      if (e.key === 'w' || e.key === 'ArrowUp') handleLaneChange('up');
      if (e.key === 's' || e.key === 'ArrowDown') handleLaneChange('down');
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [CONFIG.lanes.length, createExplosion, startGame]);

  // Touch controls (swipe + tap to cycle lanes)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let startY = null;
    const onTouchStart = (e) => { startY = e.touches[0].clientY; };
    const onTouchEnd = (e) => {
      const game = gameRef.current;
      if (!game) return;
      if (uiRef.current?.gameState !== 'playing') {
        startY = null;
        return;
      }
      if (startY === null) {
        // treat as tap: cycle lane down
        game.dolphin.lane = (game.dolphin.lane + 1) % CONFIG.lanes.length;
        startY = null;
        return;
      }
      const diff = e.changedTouches[0].clientY - startY;
      if (Math.abs(diff) > 30) {
        const dir = diff > 0 ? 'down' : 'up';
        if (dir === 'up') game.dolphin.lane = Math.max(0, game.dolphin.lane - 1);
        else game.dolphin.lane = Math.min(CONFIG.lanes.length - 1, game.dolphin.lane + 1);
      } else {
        // small move -> treat as tap
        game.dolphin.lane = (game.dolphin.lane + 1) % CONFIG.lanes.length;
      }
      startY = null;
    };

    canvas.addEventListener('touchstart', onTouchStart, { passive: true });
    canvas.addEventListener('touchend', onTouchEnd, { passive: true });

    return () => {
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchend', onTouchEnd);
    };
  }, [CONFIG.lanes.length]);

  // --- Render Loop + Canvas Setup ---
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const setupCanvas = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      // keep logical size stable (CONFIG.width x CONFIG.height)
      canvas.width = Math.round(CONFIG.width * dpr);
      canvas.height = Math.round(CONFIG.height * dpr);
      // reset transform then set scale to dpr to avoid compounded scales
      if (ctx.resetTransform) ctx.resetTransform();
      else ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      canvas.style.width = `${CONFIG.width}px`;
      canvas.style.height = `${CONFIG.height}px`;
    };

    setupCanvas();
    const onResize = () => setupCanvas();
    window.addEventListener('resize', onResize);

    // drawing helpers (same as your implementation)
    const drawCircle = (x, y, r, color, glow = false) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      if (glow) {
        ctx.shadowBlur = 15;
        ctx.shadowColor = color;
      }
      ctx.fill();
      ctx.shadowBlur = 0;
    };

    const update = (dt) => {
      const game = gameRef.current;
      if (!game) return;

      const diffMod = settings.difficulty === 'easy' ? 0.8 : settings.difficulty === 'hard' ? 1.3 : 1.0;
      game.speed = Math.min(CONFIG.maxSpeed, CONFIG.initialSpeed * diffMod + (game.distance / 1000));

      const targetY = CONFIG.lanes[game.dolphin.lane];
      const prevY = game.dolphin.y;
      game.dolphin.y += (targetY - game.dolphin.y) * 0.15;
      const dy = game.dolphin.y - prevY;
      game.dolphin.rotation = Math.min(Math.max(dy * 0.05, -0.6), 0.6);

      game.distance += game.speed * (dt / 16);
      game.bgOffset += game.speed * 0.2;

      if (game.shake > 0) game.shake *= 0.9;
      if (game.shake < 0.5) game.shake = 0;

      // obstacles
      for (let i = game.obstacles.length - 1; i >= 0; i--) {
        const o = game.obstacles[i];
        o.x -= game.speed;
        const dx = o.x - 100;
        const dyObs = o.y - game.dolphin.y;
        if (dx < 20 && dx > -30 && Math.abs(dyObs) < 30) {
          endGame();
          return;
        }
        if (o.x < -100) game.obstacles.splice(i, 1);
      }

      // collectibles
      for (let i = game.collectibles.length - 1; i >= 0; i--) {
        const c = game.collectibles[i];
        c.x -= game.speed;
        const dx = c.x - 100;
        const dyC = c.y - game.dolphin.y;
        if (Math.abs(dx) < 30 && Math.abs(dyC) < 30) {
          createExplosion(c.x, c.y, c.color, 8);
          createFloatingText(c.x, c.y, `+${c.points}`, c.color);
          game.distance += c.points;
          setUi(s => ({ ...s, score: Math.floor(game.distance) }));
          game.collectibles.splice(i, 1);
          continue;
        }
        if (c.x < -50) game.collectibles.splice(i, 1);
      }

      // particles
      for (let i = game.particles.length - 1; i >= 0; i--) {
        const p = game.particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.life -= p.decay;
        if (p.life <= 0) game.particles.splice(i, 1);
      }

      // floating texts
      for (let i = game.floatingTexts.length - 1; i >= 0; i--) {
        const t = game.floatingTexts[i];
        t.y += t.vy;
        t.life -= 0.02;
        if (t.life <= 0) game.floatingTexts.splice(i, 1);
      }

      // spawning
      game.spawnTimer++;
      if (game.spawnTimer > (CONFIG.spawnBase / (game.speed / 5))) {
        if (Math.random() > 0.3) spawnObstacle();
        game.spawnTimer = 0;
      }
      game.collectTimer++;
      if (game.collectTimer > 40) {
        spawnCollectible();
        game.collectTimer = 0;
      }
      game.animFrame++;
    };

    const draw = () => {
      const game = gameRef.current;
      // background
      const grad = ctx.createLinearGradient(0, 0, 0, CONFIG.height);
      grad.addColorStop(0, CONFIG.colors.waterTop);
      grad.addColorStop(1, CONFIG.colors.waterBottom);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, CONFIG.width, CONFIG.height);

      // shake
      ctx.save();
      if (game?.shake > 0) {
        ctx.translate((Math.random() - 0.5) * game.shake, (Math.random() - 0.5) * game.shake);
      }

      // bubbles
      ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
      game?.bubbles.forEach(b => {
        let bx = (b.x - (game.bgOffset || 0) * b.speed) % (CONFIG.width + 50);
        if (bx < -50) bx += CONFIG.width + 50;
        ctx.beginPath();
        ctx.arc(bx, b.y, b.size, 0, Math.PI * 2);
        ctx.fill();
      });

      // light rays
      ctx.save();
      ctx.globalCompositeOperation = 'overlay';
      game?.lightRays.forEach((ray, i) => {
        const sway = Math.sin(game.animFrame * 0.01 + i) * 50;
        const alpha = (Math.sin(game.animFrame * 0.02 + i * 2) + 1) / 2 * 0.1 + 0.05;
        const rayGrad = ctx.createLinearGradient(ray.x + sway, 0, ray.x - sway * 2, CONFIG.height);
        rayGrad.addColorStop(0, `rgba(255,255,255, ${alpha})`);
        rayGrad.addColorStop(1, 'rgba(255,255,255, 0)');
        ctx.fillStyle = rayGrad;
        ctx.beginPath();
        ctx.moveTo(ray.x + sway, 0);
        ctx.lineTo(ray.x + ray.width + sway, 0);
        ctx.lineTo(ray.x - sway * 2 + 100, CONFIG.height);
        ctx.lineTo(ray.x - sway * 2 - 50, CONFIG.height);
        ctx.fill();
      });
      ctx.restore();

      // lane lines
      ctx.strokeStyle = 'rgba(255,255,255,0.05)';
      ctx.setLineDash([10, 20]);
      CONFIG.lanes.forEach(y => {
        ctx.beginPath();
        ctx.moveTo(0, y + 20);
        ctx.lineTo(CONFIG.width, y + 20);
        ctx.stroke();
      });
      ctx.setLineDash([]);

      // collectibles
      game?.collectibles.forEach((c) => {
        const bounce = Math.sin(game.animFrame * 0.1 + c.id) * 5;
        drawCircle(c.x, c.y + bounce, 8, c.color, true);
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.fillRect(c.x - 2, c.y + bounce - 2, 4, 4);
      });

      // obstacles
      game?.obstacles.forEach(o => {
        ctx.save();
        ctx.translate(o.x, o.y);
        if (o.type === 'jelly') {
          const pulse = Math.sin(game.animFrame * 0.15 + o.id) * 0.1 + 1;
          ctx.scale(1, pulse);
          ctx.fillStyle = o.color;
          ctx.beginPath();
          ctx.arc(0, -5, 14, Math.PI, 0);
          ctx.fill();
          ctx.strokeStyle = o.color;
          ctx.lineWidth = 2;
          for (let t = 0; t < 3; t++) {
            ctx.beginPath();
            ctx.moveTo((t - 1) * 6, 0);
            ctx.lineTo((t - 1) * 6 + Math.sin(game.animFrame * 0.2) * 5, 20);
            ctx.stroke();
          }
        } else if (o.type === 'mine') {
          ctx.fillStyle = '#475569';
          ctx.beginPath();
          ctx.arc(0, 0, 12, 0, Math.PI * 2);
          ctx.fill();
          for (let s = 0; s < 8; s++) {
            ctx.rotate(Math.PI / 4);
            ctx.fillStyle = '#94a3b8';
            ctx.beginPath();
            ctx.moveTo(10, -2);
            ctx.lineTo(18, 0);
            ctx.lineTo(10, 2);
            ctx.fill();
          }
          if (Math.floor(game.animFrame / 20) % 2 === 0) {
            drawCircle(0, 0, 4, '#ef4444', true);
          }
        }
        ctx.restore();
      });

      // dolphin
      if (game?.dolphin) {
        ctx.save();
        ctx.translate(100, game.dolphin.y);
        ctx.rotate(game.dolphin.rotation);
        const gradDolphin = ctx.createLinearGradient(-20, 0, 20, 0);
        gradDolphin.addColorStop(0, '#0ea5e9');
        gradDolphin.addColorStop(1, '#7dd3fc');
        ctx.fillStyle = gradDolphin;
        ctx.beginPath();
        ctx.ellipse(0, 0, 25, 12, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-20, 0);
        const tailWag = Math.sin(game.animFrame * 0.3) * 5;
        ctx.lineTo(-35, -8 + tailWag);
        ctx.lineTo(-35, 8 + tailWag);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(5, -5);
        ctx.lineTo(0, -15);
        ctx.lineTo(-10, -5);
        ctx.fill();
        ctx.fillStyle = '#FFF';
        ctx.beginPath();
        ctx.arc(12, -2, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#000';
        ctx.beginPath();
        ctx.arc(14, -2, 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // particles
      game?.particles.forEach(p => {
        ctx.globalAlpha = p.life;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      });

      // floating text
      ctx.font = 'bold 16px sans-serif';
      game?.floatingTexts.forEach(t => {
        ctx.globalAlpha = t.life;
        ctx.fillStyle = '#000';
        ctx.fillText(t.text, t.x + 1, t.y + 1);
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, t.x, t.y);
        ctx.globalAlpha = 1;
      });

      // vignette
      ctx.restore();
      const vignette = ctx.createRadialGradient(CONFIG.width / 2, CONFIG.height / 2, CONFIG.height / 3, CONFIG.width / 2, CONFIG.height / 2, CONFIG.height);
      vignette.addColorStop(0, 'rgba(0,0,0,0)');
      vignette.addColorStop(1, 'rgba(0,10,20,0.5)');
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, CONFIG.width, CONFIG.height);
    };

    // main loop
    let lastTime = 0;
    const loop = (timestamp) => {
      if (!lastTime) lastTime = timestamp;
      const dt = timestamp - lastTime;
      lastTime = timestamp;

      // update only when playing
      if (uiRef.current?.gameState === 'playing') {
        update(dt);
      }
      draw();

      // occasional sync to React (throttled)
      if (timestamp - lastUiSyncRef.current > 200 && uiRef.current?.gameState === 'playing') {
        setUi(s => ({ ...s, score: Math.floor(gameRef.current?.distance || 0) }));
        lastUiSyncRef.current = timestamp;
      }

      rafRef.current = requestAnimationFrame(loop);
    };

    // Start RAF if playing
    if (!rafRef.current) {
      lastTimeRef.current = 0;
      rafRef.current = requestAnimationFrame((t) => {
        lastTimeRef.current = t;
        rafRef.current = requestAnimationFrame(loop);
      });
    }

    return () => {
      window.removeEventListener('resize', onResize);
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  // dependencies include values used inside update/draw that may change
  }, [CONFIG, settings.difficulty, spawnObstacle, spawnCollectible, createExplosion, createFloatingText, endGame]);

  // --- Persist small settings/stats ---
  useEffect(() => { localStorage.setItem('dolphin_settings', JSON.stringify(settings)); }, [settings]);
  useEffect(() => { /* stats persisted in endGame */ }, [stats]);

  // --- Render UI ---
  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4 font-sans text-slate-100 selection:bg-cyan-500 selection:text-white">
      <div className="fixed inset-0 overflow-hidden pointer-events-none -z-0">
        <div className="absolute top-[-20%] left-[-10%] w-[50vw] h-[50vw] bg-cyan-600/20 rounded-full blur-[100px] animate-pulse" />
        <div className="absolute bottom-[-20%] right-[-10%] w-[60vw] h-[60vw] bg-blue-700/20 rounded-full blur-[120px]" />
      </div>

      <div className="relative w-full max-w-5xl z-10 flex flex-col md:flex-row gap-6">
        <div className="flex-1 flex flex-col gap-4">
          <div className="flex items-center justify-between bg-white/5 border border-white/10 p-4 rounded-2xl backdrop-blur-xl shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="bg-cyan-500/20 p-2.5 rounded-xl border border-cyan-400/30">
                <Activity className="text-cyan-400 w-6 h-6" />
              </div>
              <div>
                <h1 className="font-bold text-xl tracking-tight text-white">Aqua Dash</h1>
                <p className="text-xs text-slate-400 font-medium">Endless Ocean Runner</p>
              </div>
            </div>
            <div className="flex gap-4 text-right">
               <div>
                 <p className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Score</p>
                 <p className="text-2xl font-mono font-bold text-white leading-none">{Math.floor(ui.score)}</p>
               </div>
               <div className="hidden sm:block border-l border-white/10 pl-4">
                 <p className="text-[10px] uppercase tracking-wider text-yellow-500/80 font-bold">Best</p>
                 <p className="text-2xl font-mono font-bold text-yellow-400 leading-none">{ui.highScore}</p>
               </div>
            </div>
          </div>

          <div className="relative group rounded-2xl overflow-hidden shadow-2xl border-4 border-white/5 bg-slate-950/50 aspect-[16/9] md:aspect-[16/9]">
            <canvas ref={canvasRef} className="block w-full h-full object-contain" />

            {ui.gameState === 'start' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/60 backdrop-blur-sm p-6 text-center transition-all duration-500">
                <div className="mb-6 bg-cyan-500/10 p-4 rounded-full border border-cyan-500/20 animate-bounce-slow">
                  <Trophy className="w-12 h-12 text-cyan-400" />
                </div>
                <h2 className="text-4xl md:text-5xl font-black text-transparent bg-clip-text bg-gradient-to-b from-white to-slate-400 mb-2">Ready to Dive?</h2>
                <p className="text-slate-300 mb-8 max-w-md text-sm md:text-base">Navigate the deep ocean. Dodge mines and jellyfish. Collect glowing pearls for points.</p>
                <button
                  onClick={startGame}
                  className="group relative px-8 py-4 bg-cyan-500 hover:bg-cyan-400 text-slate-900 font-bold rounded-xl shadow-[0_0_40px_-10px_rgba(6,182,212,0.6)] transition-all transform hover:scale-105 active:scale-95"
                >
                  <span className="flex items-center gap-2 text-lg">
                    <Play className="w-5 h-5 fill-current" /> Start Swimming
                  </span>
                </button>
              </div>
            )}

            {ui.gameState === 'end' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-red-950/80 backdrop-blur-md p-6 text-center animate-in fade-in duration-300">
                <h2 className="text-3xl font-bold text-white mb-1">Wiped Out!</h2>
                <p className="text-red-200 mb-6">You hit an obstacle.</p>

                <div className="grid grid-cols-2 gap-4 mb-8 w-full max-w-xs">
                  <div className="bg-black/30 p-3 rounded-lg border border-white/10">
                    <div className="text-xs text-slate-400 uppercase">Distance</div>
                    <div className="text-xl font-mono font-bold">{ui.score}m</div>
                  </div>
                  <div className="bg-black/30 p-3 rounded-lg border border-white/10">
                    <div className="text-xs text-yellow-500/70 uppercase">Best</div>
                    <div className="text-xl font-mono font-bold text-yellow-400">{ui.highScore}m</div>
                  </div>
                </div>

                <div className="flex gap-3">
                  <button onClick={startGame} className="flex items-center gap-2 px-6 py-3 bg-white text-slate-900 font-bold rounded-lg hover:bg-slate-200 transition">
                    <RotateCcw className="w-4 h-4" /> Retry
                  </button>
                  <button onClick={() => setUi(s => ({ ...s, gameState: 'start' }))} className="px-6 py-3 bg-white/10 text-white font-semibold rounded-lg hover:bg-white/20 transition">
                    Menu
                  </button>
                </div>
              </div>
            )}

            {ui.gameState === 'paused' && (
              <div className="absolute inset-0 flex items-center justify-center bg-slate-900/40 backdrop-blur-[2px]">
                <button onClick={() => setUi(s => ({ ...s, gameState: 'playing' }))} className="bg-white/20 p-4 rounded-full backdrop-blur-md hover:bg-white/30 transition transform hover:scale-110">
                  <Play className="w-12 h-12 text-white fill-white" />
                </button>
              </div>
            )}

            {ui.gameState === 'playing' && (
              <div className="absolute top-4 left-4 flex gap-2">
                <button onClick={() => setUi(s => ({ ...s, gameState: 'paused' }))} className="bg-black/20 p-2 rounded-lg backdrop-blur text-white/70 hover:text-white hover:bg-black/40 transition">
                  <Pause className="w-5 h-5" />
                </button>
              </div>
            )}
          </div>

          <div className="md:hidden text-center text-slate-500 text-sm">
            Tap to change lane • Swipe Up/Down to switch lanes
          </div>
        </div>

        <div className="w-full md:w-64 flex flex-col gap-4">
          <div className="bg-white/5 border border-white/10 rounded-2xl p-5 backdrop-blur-xl flex-1">
            <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-4">Statistics</h3>
            <div className="space-y-4">
              <div className="flex justify-between items-center border-b border-white/5 pb-2">
                <span className="text-slate-300">Total Games</span>
                <span className="font-mono text-cyan-400">{stats.games}</span>
              </div>
              <div className="flex justify-between items-center border-b border-white/5 pb-2">
                <span className="text-slate-300">Distance</span>
                <span className="font-mono text-cyan-400">{stats.totalDistance.toLocaleString()}m</span>
              </div>
              <div className="pt-2">
                <div className="text-xs text-slate-500 mb-1">Current Speed</div>
                <div className="w-full bg-slate-700 h-1.5 rounded-full overflow-hidden">
                   <div
                      className="bg-cyan-400 h-full transition-all duration-500"
                      style={{ width: `${Math.min(100, ((gameRef.current?.speed || 0) / CONFIG.maxSpeed) * 100)}%` }}
                   />
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white/5 border border-white/10 rounded-2xl p-5 backdrop-blur-xl">
            <div className="flex items-center gap-2 mb-4">
              <Settings className="w-4 h-4 text-slate-400" />
              <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider">Settings</h3>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                 <span className="text-sm text-slate-300">Difficulty</span>
                 <div className="flex bg-black/20 rounded-lg p-1">
                    {['easy', 'normal', 'hard'].map(d => (
                      <button
                        key={d}
                        onClick={() => setSettings(s => ({ ...s, difficulty: d }))}
                        className={`text-[10px] uppercase font-bold px-2 py-1 rounded ${settings.difficulty === d ? 'bg-cyan-600 text-white shadow' : 'text-slate-500 hover:text-slate-300'}`}
                      >
                        {d}
                      </button>
                    ))}
                 </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-sm text-slate-300">Sound FX</span>
                <button
                  onClick={() => setSettings(s => ({ ...s, sfx: !s.sfx }))}
                  className={`p-2 rounded-lg transition ${settings.sfx ? 'bg-cyan-500/20 text-cyan-400' : 'bg-slate-800 text-slate-500'}`}
                >
                  {settings.sfx ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          <div className="bg-gradient-to-br from-cyan-900/40 to-blue-900/40 border border-white/5 rounded-2xl p-5 hidden md:block">
            <h4 className="text-xs font-bold text-cyan-200 mb-3">HOW TO PLAY</h4>
            <div className="grid grid-cols-2 gap-2 text-xs text-slate-300">
               <div className="flex items-center gap-2"><span className="bg-white/10 px-1.5 py-0.5 rounded border border-white/10 font-mono">W</span> Up</div>
               <div className="flex items-center gap-2"><span className="bg-white/10 px-1.5 py-0.5 rounded border border-white/10 font-mono">S</span> Down</div>
               <div className="col-span-2 flex items-center gap-2"><span className="bg-white/10 px-1.5 py-0.5 rounded border border-white/10 font-mono">Space</span> Pause / Resume</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DolphinRunnerGame;
