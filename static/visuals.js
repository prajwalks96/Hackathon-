/**
 * PulseLab Visualizers & Local Synth FX
 * -------------------------------------
 * Renders 3 continuous 60fps reactive experiences driven by SensorManager:
 *   1. "robot"     - Mirror Companion with 3 selectable characters:
 *                    - "robot"    : Mirror Bot (arms/eyes mirror motion, mouth equalizer, gyro tilt)
 *                    - "star"     : Star Circle (glowing circular star orb, audio rays, orbiting comet hands)
 *                    - "elephant" : Echo Elephant (flapping ears, motion-tracking trunk, beat sparkle spray)
 *   2. "lightshow" - Reactive Light & Particle Synth (camera trail particles + audio spectrum + tilt gravity)
 *   3. "game"      - Sensor Catch & Pulse Arcade Game (steer by tilt/camera/pointer, clap/shake to pulse)
 */

class LocalSynthFX {
    constructor() {
        this.enabled = false;
        this.ctx = null;
        this.scale = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];
        this.lastNoteAt = 0;
    }

    setEnabled(val) {
        this.enabled = Boolean(val);
        if (this.enabled && !this.ctx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (AudioCtx) this.ctx = new AudioCtx();
        }
        if (this.enabled && this.ctx && this.ctx.state === "suspended") {
            this.ctx.resume().catch(() => {});
        }
    }

    playTone(freq = 440, duration = 0.14, type = "sine", gainPeak = 0.08) {
        if (!this.enabled || !this.ctx) return;
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + duration + 0.02);
    }

    playPentatonicFromY(normY, nowMs) {
        if (!this.enabled || nowMs - this.lastNoteAt < 140) return;
        this.lastNoteAt = nowMs;
        const idx = Math.max(0, Math.min(this.scale.length - 1, Math.floor((1 - normY) * this.scale.length)));
        this.playTone(this.scale[idx], 0.16, "triangle", 0.05);
    }

    playPulse() {
        this.playTone(196, 0.22, "sawtooth", 0.06);
        setTimeout(() => this.playTone(523.25, 0.18, "sine", 0.06), 45);
    }

    playCatch(combo) {
        const idx = Math.min(this.scale.length - 1, combo % this.scale.length);
        this.playTone(this.scale[idx] * 1.25, 0.13, "sine", 0.07);
    }

    playHit() {
        this.playTone(110, 0.25, "square", 0.06);
    }
}

function drawRoundedRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
}

class PlaygroundRenderer {
    constructor(canvas, synth) {
        this.canvas = canvas;
        this.ctx = canvas.getContext("2d");
        this.synth = synth;
        this.mode = "robot"; // 'robot' | 'lightshow' | 'game'
        this.character = "robot"; // 'robot' | 'star' | 'elephant'
        this.w = 800;
        this.h = 500;

        // Lightshow particles & shockwaves
        this.particles = [];
        this.waves = [];
        this.hueShift = 195;

        // Shared smooth character kinematics
        this.charState = {
            tilt: 0,
            lookX: 0,
            lookY: 0,
            happyTimer: 0
        };

        // Robot arm kinematics
        this.bot = {
            leftArmAngle: 0.4,
            rightArmAngle: -0.4
        };

        // Star Circle kinematics
        this.star = {
            spin: 0,
            leftOrbAngle: Math.PI * 0.8,
            rightOrbAngle: Math.PI * 0.2
        };

        // Elephant kinematics & trunk spray
        this.elephant = {
            earFlap: 0,
            trunkX: 0,
            trunkCurl: 0.25,
            spray: []
        };

        // Game state (ephemeral, session memory only)
        this.game = {
            playerX: 0.5,
            playerY: 0.78,
            score: 0,
            combo: 0,
            best: 0,
            orbs: [],
            hazards: [],
            pulses: [],
            spawnTimer: 0,
            hitFlash: 0,
            pulseCooldown: 0
        };

        this._resize();
        window.addEventListener("resize", () => this._resize());
    }

    setMode(newMode) {
        this.mode = newMode;
    }

    setCharacter(newChar) {
        if (["robot", "star", "elephant"].includes(newChar)) {
            this.character = newChar;
        }
    }

    resetGame() {
        this.game.score = 0;
        this.game.combo = 0;
        this.game.orbs = [];
        this.game.hazards = [];
        this.game.pulses = [];
        this.game.hitFlash = 0;
    }

    triggerGamePulse() {
        if (this.mode !== "game" || this.game.pulseCooldown > 0) return;
        this.game.pulses.push({
            x: this.game.playerX * this.w,
            y: this.game.playerY * this.h,
            r: 22,
            maxR: Math.min(this.w, this.h) * 0.44,
            alpha: 1
        });
        this.game.pulseCooldown = 20;
        this.synth.playPulse();
    }

    _resize() {
        const rect = this.canvas.parentElement.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.w = Math.max(300, Math.floor(rect.width));
        this.h = Math.max(260, Math.floor(rect.height));
        this.canvas.width = Math.floor(this.w * dpr);
        this.canvas.height = Math.floor(this.h * dpr);
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    render(sensorState, nowMs) {
        const ctx = this.ctx;
        ctx.clearRect(0, 0, this.w, this.h);

        if (this.mode === "robot") {
            this._renderCharacterMode(ctx, sensorState, nowMs);
        } else if (this.mode === "lightshow") {
            this._renderLightshow(ctx, sensorState, nowMs);
        } else {
            this._renderGame(ctx, sensorState, nowMs);
        }
    }

    // ==================== MODE 1: MIRROR COMPANIONS ====================
    _renderCharacterMode(ctx, s, nowMs) {
        this._updateCharacterKinematics(s, nowMs);

        const gridPalette = {
            robot: "56, 189, 248",
            star: "250, 204, 21",
            elephant: "168, 85, 247"
        };
        this._renderMirrorBackdrop(ctx, s, nowMs, gridPalette[this.character] || "56, 189, 248");

        const renderers = {
            robot: this._drawRobotCharacter,
            star: this._drawStarCharacter,
            elephant: this._drawElephantCharacter
        };
        const drawFn = renderers[this.character] || this._drawRobotCharacter;
        drawFn.call(this, ctx, s, nowMs);
    }

    _updateCharacterKinematics(s, nowMs) {
        const cam = s.camera;
        const mic = s.mic;
        const mot = s.motion;

        const targetTilt = mot.tiltX * 0.42 + (cam.motionX - 0.5) * cam.motionEnergy * 0.25;
        this.charState.tilt += (targetTilt - this.charState.tilt) * 0.16;

        const targetLookX = cam.mode !== "off" ? (cam.motionX - 0.5) * 2 : mot.tiltX;
        const targetLookY = cam.mode !== "off" ? (cam.motionY - 0.5) * 2 : mot.tiltY;
        this.charState.lookX += (targetLookX - this.charState.lookX) * 0.18;
        this.charState.lookY += (targetLookY - this.charState.lookY) * 0.18;

        if (mic.beat || mot.shake) {
            this.charState.happyTimer = 28;
            const waveHue = this.character === "star" ? 45 : mic.beat ? 290 : 190;
            this.waves.push({ x: this.w * 0.5, y: this.h * 0.48, r: 45, alpha: 0.9, hue: waveHue });
            if (mic.beat) this.synth.playPentatonicFromY(cam.motionY, nowMs);
        }
        if (this.charState.happyTimer > 0) this.charState.happyTimer--;
    }

    _renderMirrorBackdrop(ctx, s, nowMs, gridRgb) {
        const cam = s.camera;
        const mic = s.mic;
        const mot = s.motion;
        const w = this.w;
        const h = this.h;

        // Reactive horizon grid tilted with device orientation
        ctx.save();
        ctx.translate(w * 0.5, h * 0.55);
        ctx.rotate(mot.tiltX * 0.14);
        const gridY = h * 0.22 + mot.tiltY * 26;
        ctx.strokeStyle = `rgba(${gridRgb}, ${0.12 + mic.bass * 0.22})`;
        ctx.lineWidth = 1;
        for (let i = -8; i <= 8; i++) {
            ctx.beginPath();
            ctx.moveTo(i * 45, gridY);
            ctx.lineTo(i * 130, h * 0.7);
            ctx.stroke();
        }
        for (let r = 0; r < 6; r++) {
            const yLine = gridY + Math.pow(r / 5, 1.5) * (h * 0.45);
            ctx.beginPath();
            ctx.moveTo(-w, yLine);
            ctx.lineTo(w, yLine);
            ctx.stroke();
        }
        ctx.restore();

        // Camera motion hotspot aura
        if (cam.mode !== "off" && cam.hotspots.length > 0) {
            for (const sp of cam.hotspots) {
                const sx = sp.x * w;
                const sy = sp.y * h;
                const rad = 18 + sp.strength * 34;
                const grad = ctx.createRadialGradient(sx, sy, 2, sx, sy, rad);
                grad.addColorStop(0, `rgba(16, 185, 129, ${0.35 * sp.strength})`);
                grad.addColorStop(1, "rgba(16, 185, 129, 0)");
                ctx.fillStyle = grad;
                ctx.beginPath();
                ctx.arc(sx, sy, rad, 0, Math.PI * 2);
                ctx.fill();
            }
            if (cam.motionEnergy > 0.35) {
                this.synth.playPentatonicFromY(cam.motionY, nowMs);
            }
        }

        // Expanding beat/shake waves
        for (let i = this.waves.length - 1; i >= 0; i--) {
            const wv = this.waves[i];
            wv.r += 7;
            wv.alpha *= 0.93;
            ctx.strokeStyle = `hsla(${wv.hue}, 90%, 65%, ${wv.alpha})`;
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(wv.x, wv.y, wv.r, 0, Math.PI * 2);
            ctx.stroke();
            if (wv.alpha < 0.03) this.waves.splice(i, 1);
        }
    }

    _drawTrackingEyes(ctx, leftX, rightX, eyeY, lookX, lookY, isHyped, treble, baseColor, hypedColor, radius = 9) {
        const eyeOffsetX = lookX * 12;
        const eyeOffsetY = lookY * 6;
        const activeColor = isHyped ? hypedColor : baseColor;

        ctx.strokeStyle = activeColor;
        ctx.fillStyle = activeColor;
        ctx.lineWidth = 4;
        ctx.lineCap = "round";

        for (const side of [leftX, rightX]) {
            const ex = side + eyeOffsetX;
            const ey = eyeY + eyeOffsetY;
            if (isHyped) {
                ctx.beginPath();
                ctx.arc(ex, ey + 4, radius + 1, Math.PI * 1.1, Math.PI * 1.9);
                ctx.stroke();
            } else {
                ctx.beginPath();
                ctx.arc(ex, ey, radius + treble * 3, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = "#ffffff";
                ctx.beginPath();
                ctx.arc(ex + radius * 0.32, ey - radius * 0.32, Math.max(2.2, radius * 0.3), 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = activeColor;
            }
        }
    }

    // -------------------- CHARACTER 1: MIRROR BOT --------------------
    _drawRobotCharacter(ctx, s, nowMs) {
        const cam = s.camera;
        const mic = s.mic;
        const mot = s.motion;
        const scale = Math.min(this.w / 560, this.h / 430, 1.25);
        const bobY = Math.sin(nowMs * 0.004) * (6 + mic.bass * 12) + mot.tiltY * 18;
        const shakeX = (Math.random() - 0.5) * mot.shakeIntensity * 18;
        const shakeY = (Math.random() - 0.5) * mot.shakeIntensity * 18;

        ctx.save();
        ctx.translate(this.w * 0.5 + mot.tiltX * 36 + shakeX, this.h * 0.52 + bobY + shakeY);
        ctx.scale(scale, scale);
        ctx.rotate(this.charState.tilt);

        // Hover thruster glow
        const thrustSize = 36 + mic.volume * 34 + cam.motionEnergy * 18;
        const thrustGrad = ctx.createRadialGradient(0, 118, 4, 0, 118, thrustSize);
        thrustGrad.addColorStop(0, "rgba(56, 189, 248, 0.85)");
        thrustGrad.addColorStop(0.5, "rgba(168, 85, 247, 0.35)");
        thrustGrad.addColorStop(1, "rgba(56, 189, 248, 0)");
        ctx.fillStyle = thrustGrad;
        ctx.beginPath();
        ctx.arc(0, 118, thrustSize, 0, Math.PI * 2);
        ctx.fill();

        // Articulated Arms
        const targetLeft = cam.mode !== "off"
            ? -0.25 - (1 - cam.motionY) * 1.45 * (cam.motionX < 0.55 ? 1 : 0.45) - cam.motionEnergy * 0.4
            : -0.35 - mic.volume * 0.9;
        const targetRight = cam.mode !== "off"
            ? 0.25 + (1 - cam.motionY) * 1.45 * (cam.motionX > 0.45 ? 1 : 0.45) + cam.motionEnergy * 0.4
            : 0.35 + mic.volume * 0.9;

        this.bot.leftArmAngle += (targetLeft - this.bot.leftArmAngle) * 0.2;
        this.bot.rightArmAngle += (targetRight - this.bot.rightArmAngle) * 0.2;

        this._drawBotArm(ctx, -74, 10, this.bot.leftArmAngle, cam.motionEnergy + mic.volume);
        this._drawBotArm(ctx, 74, 10, this.bot.rightArmAngle, cam.motionEnergy + mic.volume);

        // Torso
        drawRoundedRect(ctx, -64, -12, 128, 116, 26);
        const bodyGrad = ctx.createLinearGradient(-64, -12, 64, 104);
        bodyGrad.addColorStop(0, "#1e293b");
        bodyGrad.addColorStop(1, "#0f172a");
        ctx.fillStyle = bodyGrad;
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = "#38bdf8";
        ctx.stroke();

        // Chest Core Reactor
        const coreR = 20 + mic.bass * 12 + cam.motionEnergy * 8;
        const coreGrad = ctx.createRadialGradient(0, 44, 2, 0, 44, coreR + 10);
        coreGrad.addColorStop(0, "#f0abfc");
        coreGrad.addColorStop(0.5, "#38bdf8");
        coreGrad.addColorStop(1, "rgba(56, 189, 248, 0)");
        ctx.fillStyle = coreGrad;
        ctx.beginPath();
        ctx.arc(0, 44, coreR + 10, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#090e1a";
        ctx.beginPath();
        ctx.arc(0, 44, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#a855f7";
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = mic.beat ? "#f472b6" : "#38bdf8";
        ctx.beginPath();
        ctx.arc(0, 44, 7 + mic.volume * 8, 0, Math.PI * 2);
        ctx.fill();

        // Neck
        ctx.fillStyle = "#334155";
        ctx.fillRect(-16, -28, 32, 18);

        // Head
        ctx.save();
        ctx.translate(this.charState.lookX * 10, -82 + this.charState.lookY * 6);
        ctx.rotate(this.charState.lookX * 0.1);

        // Antenna
        ctx.strokeStyle = "#64748b";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(0, -48);
        ctx.lineTo(0, -70);
        ctx.stroke();
        const antGlow = 6 + cam.motionEnergy * 7 + mic.beatIntensity * 8;
        ctx.fillStyle = cam.motionEnergy > 0.25 ? "#10b981" : "#38bdf8";
        ctx.beginPath();
        ctx.arc(0, -74, antGlow, 0, Math.PI * 2);
        ctx.fill();

        // Head shell
        drawRoundedRect(ctx, -78, -50, 156, 98, 28);
        ctx.fillStyle = "#1e293b";
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = cam.motionEnergy > 0.3 ? "#10b981" : "#38bdf8";
        ctx.stroke();

        // Visor Screen
        drawRoundedRect(ctx, -62, -36, 124, 70, 18);
        ctx.fillStyle = "#050914";
        ctx.fill();

        // Eyes
        const isHyped = this.charState.happyTimer > 0 || cam.motionEnergy > 0.55;
        this._drawTrackingEyes(ctx, -28, 28, -12, this.charState.lookX, this.charState.lookY, isHyped, mic.treble, "#38bdf8", "#f472b6", 9);

        // Voice Equalizer Mouth
        const barCount = 12;
        const mouthW = 84;
        const barW = mouthW / barCount;
        for (let i = 0; i < barCount; i++) {
            const bandVal = mic.mode !== "off"
                ? mic.bands[Math.min(15, i)]
                : 0.08 + 0.05 * Math.sin(nowMs * 0.005 + i * 0.6);
            const bh = 3 + bandVal * 22;
            ctx.fillStyle = bandVal > 0.55 ? "#f472b6" : "#10b981";
            drawRoundedRect(ctx, -mouthW / 2 + i * barW + 1.5, 16 - bh / 2, barW - 3, bh, 2);
            ctx.fill();
        }

        ctx.restore();
        ctx.restore();
    }

    _drawBotArm(ctx, x, y, angle, energy) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);

        ctx.fillStyle = "#334155";
        ctx.beginPath();
        ctx.arc(0, 0, 10, 0, Math.PI * 2);
        ctx.fill();

        drawRoundedRect(ctx, -8, 0, 16, 62, 8);
        ctx.fillStyle = "#1e293b";
        ctx.fill();
        ctx.strokeStyle = energy > 0.35 ? "#10b981" : "#38bdf8";
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = energy > 0.35 ? "#34d399" : "#38bdf8";
        ctx.beginPath();
        ctx.arc(0, 66, 9 + energy * 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
    }

    // -------------------- CHARACTER 2: STAR CIRCLE --------------------
    _drawStarCharacter(ctx, s, nowMs) {
        const cam = s.camera;
        const mic = s.mic;
        const mot = s.motion;
        const scale = Math.min(this.w / 540, this.h / 420, 1.25);
        const bobY = Math.sin(nowMs * 0.0036) * (7 + mic.bass * 12) + mot.tiltY * 18;
        const shakeX = (Math.random() - 0.5) * mot.shakeIntensity * 18;
        const shakeY = (Math.random() - 0.5) * mot.shakeIntensity * 18;
        const isHyped = this.charState.happyTimer > 0 || cam.motionEnergy > 0.55;

        this.star.spin += 0.008 + mic.volume * 0.025 + cam.motionEnergy * 0.03;

        ctx.save();
        ctx.translate(this.w * 0.5 + mot.tiltX * 38 + shakeX, this.h * 0.5 + bobY + shakeY);
        ctx.scale(scale, scale);
        ctx.rotate(this.charState.tilt * 0.75);

        const bodyR = 74 + mic.bass * 9;

        // Soft Cosmic Halo behind the Star Circle
        const haloR = bodyR + 62 + mic.volume * 34 + cam.motionEnergy * 24;
        const haloGrad = ctx.createRadialGradient(0, 0, bodyR * 0.5, 0, 0, haloR);
        haloGrad.addColorStop(0, "rgba(250, 204, 21, 0.55)");
        haloGrad.addColorStop(0.5, "rgba(244, 114, 182, 0.22)");
        haloGrad.addColorStop(1, "rgba(250, 204, 21, 0)");
        ctx.fillStyle = haloGrad;
        ctx.beginPath();
        ctx.arc(0, 0, haloR, 0, Math.PI * 2);
        ctx.fill();

        // Outer Audio-Reactive Starburst Rays (12 points around the circle)
        const rayCount = 12;
        ctx.save();
        ctx.rotate(this.star.spin);
        ctx.beginPath();
        for (let i = 0; i < rayCount * 2; i++) {
            const ang = (i / (rayCount * 2)) * Math.PI * 2;
            const isTip = i % 2 === 0;
            const bandVal = mic.mode !== "off"
                ? mic.bands[(i >> 1) % 16]
                : 0.12 + 0.08 * Math.sin(nowMs * 0.004 + i);
            const r = isTip
                ? bodyR + 30 + bandVal * 44 + cam.motionEnergy * 20
                : bodyR + 6 + bandVal * 10;
            const px = Math.cos(ang) * r;
            const py = Math.sin(ang) * r;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.closePath();
        const starGrad = ctx.createRadialGradient(0, 0, bodyR * 0.7, 0, 0, bodyR + 75);
        starGrad.addColorStop(0, "#fde047");
        starGrad.addColorStop(0.7, "#f59e0b");
        starGrad.addColorStop(1, isHyped ? "#f472b6" : "#fb7185");
        ctx.fillStyle = starGrad;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "rgba(254, 240, 138, 0.85)";
        ctx.stroke();
        ctx.restore();

        // Orbiting Mini Star-Hands (reach toward camera motion)
        const targetLeftOrb = Math.PI + (cam.mode !== "off" ? (cam.motionY - 0.5) * 1.1 : mic.volume * 0.5);
        const targetRightOrb = cam.mode !== "off" ? (0.5 - cam.motionY) * 1.1 : -mic.volume * 0.5;
        this.star.leftOrbAngle += (targetLeftOrb - this.star.leftOrbAngle) * 0.18;
        this.star.rightOrbAngle += (targetRightOrb - this.star.rightOrbAngle) * 0.18;

        this._drawStarMiniOrb(ctx, this.star.leftOrbAngle, bodyR + 54, 13 + mic.treble * 6, nowMs);
        this._drawStarMiniOrb(ctx, this.star.rightOrbAngle, bodyR + 54, 13 + mic.treble * 6, nowMs + 900);

        // Main Glowing Circle Body
        const coreGrad = ctx.createRadialGradient(-20, -24, 10, 0, 0, bodyR);
        coreGrad.addColorStop(0, "#fef9c3");
        coreGrad.addColorStop(0.45, "#facc15");
        coreGrad.addColorStop(1, "#ea580c");
        ctx.fillStyle = coreGrad;
        ctx.beginPath();
        ctx.arc(0, 0, bodyR, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = isHyped ? "#f472b6" : "#fef08a";
        ctx.stroke();

        // Inner Star Ring Accent
        ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, bodyR - 10, -this.star.spin, Math.PI * 2 - this.star.spin);
        ctx.stroke();
        ctx.setLineDash([]);

        // Rosy Cheeks (glow brighter with voice volume)
        const cheekAlpha = 0.28 + mic.volume * 0.55;
        ctx.fillStyle = `rgba(244, 63, 94, ${cheekAlpha})`;
        for (const cx of [-34, 34]) {
            ctx.beginPath();
            ctx.ellipse(cx + this.charState.lookX * 6, 12 + this.charState.lookY * 4, 11, 7, 0, 0, Math.PI * 2);
            ctx.fill();
        }

        // Expressive Tracking Eyes
        this._drawTrackingEyes(
            ctx, -24, 24, -12,
            this.charState.lookX, this.charState.lookY,
            isHyped, mic.treble, "#1e1b4b", "#be123c", 9.5
        );

        // Singing / Smiling Mouth reacting to Mic Volume
        const mx = this.charState.lookX * 8;
        const my = 18 + this.charState.lookY * 5;
        const openH = 4 + mic.volume * 20;
        ctx.fillStyle = "#7c2d12";
        ctx.strokeStyle = "#7c2d12";
        ctx.lineWidth = 3.5;
        ctx.lineCap = "round";
        if (mic.volume > 0.12 || isHyped) {
            ctx.beginPath();
            ctx.ellipse(mx, my + 4, 16 + mic.mid * 6, openH, 0, 0, Math.PI);
            ctx.fill();
            ctx.fillStyle = "#fb7185";
            ctx.beginPath();
            ctx.ellipse(mx, my + 4 + openH * 0.45, 8, Math.max(2, openH * 0.35), 0, 0, Math.PI);
            ctx.fill();
        } else {
            ctx.beginPath();
            ctx.arc(mx, my, 14, 0.15 * Math.PI, 0.85 * Math.PI);
            ctx.stroke();
        }

        ctx.restore();
    }

    _drawStarMiniOrb(ctx, angle, dist, radius, nowMs) {
        const ox = Math.cos(angle) * dist;
        const oy = Math.sin(angle) * dist;
        ctx.save();
        ctx.translate(ox, oy);
        ctx.rotate(nowMs * 0.004);
        ctx.fillStyle = "#fef08a";
        ctx.shadowColor = "#facc15";
        ctx.shadowBlur = 12;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2;
            const r = i % 2 === 0 ? radius : radius * 0.46;
            if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
            else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
    }

    // -------------------- CHARACTER 3: ECHO ELEPHANT --------------------
    _drawElephantCharacter(ctx, s, nowMs) {
        const cam = s.camera;
        const mic = s.mic;
        const mot = s.motion;
        const scale = Math.min(this.w / 580, this.h / 440, 1.2);
        const bobY = Math.sin(nowMs * 0.0038) * (5 + mic.bass * 11) + mot.tiltY * 16;
        const shakeX = (Math.random() - 0.5) * mot.shakeIntensity * 18;
        const shakeY = (Math.random() - 0.5) * mot.shakeIntensity * 18;
        const isHyped = this.charState.happyTimer > 0 || cam.motionEnergy > 0.55;

        // Smooth ear flap & trunk kinematics
        const targetFlap = 0.08 + mic.volume * 0.48 + cam.motionEnergy * 0.25 + (isHyped ? 0.18 : 0);
        this.elephant.earFlap += (targetFlap - this.elephant.earFlap) * 0.22;

        const targetTrunkX = cam.mode !== "off" ? (cam.motionX - 0.5) * 110 : mot.tiltX * 55;
        const targetTrunkCurl = isHyped
            ? -0.95
            : cam.mode !== "off"
                ? (cam.motionY - 0.55) * 1.4
                : 0.25 - mic.volume * 0.9;
        this.elephant.trunkX += (targetTrunkX - this.elephant.trunkX) * 0.18;
        this.elephant.trunkCurl += (targetTrunkCurl - this.elephant.trunkCurl) * 0.18;

        ctx.save();
        ctx.translate(this.w * 0.5 + mot.tiltX * 36 + shakeX, this.h * 0.53 + bobY + shakeY);
        ctx.scale(scale, scale);
        ctx.rotate(this.charState.tilt * 0.8);

        // Cute swaying tail
        const tailWag = Math.sin(nowMs * 0.008 + mic.volume * 4) * 0.25;
        ctx.save();
        ctx.translate(64, 72);
        ctx.rotate(tailWag);
        ctx.strokeStyle = "#64748b";
        ctx.lineWidth = 6;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(26, -8, 32, 18);
        ctx.stroke();
        ctx.fillStyle = "#38bdf8";
        ctx.beginPath();
        ctx.arc(32, 20, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Rounded Body & Feet
        const bodySquash = 1 + mic.bass * 0.06;
        ctx.save();
        ctx.scale(bodySquash, 1 / bodySquash);
        drawRoundedRect(ctx, -64, 18, 128, 92, 42);
        const bodyGrad = ctx.createLinearGradient(0, 18, 0, 110);
        bodyGrad.addColorStop(0, "#64748b");
        bodyGrad.addColorStop(1, "#334155");
        ctx.fillStyle = bodyGrad;
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = "#94a3b8";
        ctx.stroke();

        // Feet
        for (const fx of [-36, 36]) {
            drawRoundedRect(ctx, fx - 20, 90, 40, 28, 14);
            ctx.fillStyle = "#475569";
            ctx.fill();
            ctx.strokeStyle = "#94a3b8";
            ctx.stroke();
        }

        // Belly Sound-Pulse Badge
        ctx.fillStyle = "rgba(15, 23, 42, 0.7)";
        ctx.beginPath();
        ctx.arc(0, 62, 24 + mic.volume * 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = isHyped ? "#f472b6" : "#38bdf8";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();

        // Big Flapping Ears (left & right)
        this._drawElephantEar(ctx, -56, -42, -1, this.elephant.earFlap, mic.volume, isHyped);
        this._drawElephantEar(ctx, 56, -42, 1, this.elephant.earFlap, mic.volume, isHyped);

        // Head
        ctx.save();
        ctx.translate(this.charState.lookX * 8, -46 + this.charState.lookY * 5);

        const headGrad = ctx.createRadialGradient(-16, -24, 12, 0, 0, 74);
        headGrad.addColorStop(0, "#94a3b8");
        headGrad.addColorStop(1, "#475569");
        ctx.fillStyle = headGrad;
        ctx.beginPath();
        ctx.arc(0, 0, 66, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = "#cbd5e1";
        ctx.stroke();

        // Forehead Cyber Gem (glows with voice/motion)
        const gemR = 7 + mic.beatIntensity * 5 + cam.motionEnergy * 4;
        ctx.fillStyle = isHyped ? "#f472b6" : "#38bdf8";
        ctx.shadowColor = isHyped ? "#f472b6" : "#38bdf8";
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(0, -38, gemR, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;

        // Eyes
        this._drawTrackingEyes(
            ctx, -26, 26, -10,
            this.charState.lookX, this.charState.lookY,
            isHyped, mic.treble, "#0f172a", "#f472b6", 8.5
        );

        // Ivory Tusks
        for (const side of [-1, 1]) {
            ctx.fillStyle = "#fefce8";
            ctx.strokeStyle = "#fde68a";
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(side * 18, 22);
            ctx.quadraticCurveTo(side * 36, 40, side * 44, 24);
            ctx.quadraticCurveTo(side * 30, 28, side * 22, 16);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        }

        // Articulated Multi-Segment Trunk
        const segCount = 6;
        let tipX = 0;
        let tipY = 12;
        const pts = [{ x: tipX, y: tipY }];
        for (let i = 1; i <= segCount; i++) {
            const t = i / segCount;
            const bendX = this.elephant.trunkX * Math.pow(t, 1.35);
            const curlY = 12 + t * 72 + this.elephant.trunkCurl * Math.pow(t, 1.6) * 52;
            tipX = bendX;
            tipY = curlY;
            pts.push({ x: tipX, y: tipY });
        }

        for (let i = 0; i < pts.length - 1; i++) {
            const p1 = pts[i];
            const p2 = pts[i + 1];
            ctx.strokeStyle = "#64748b";
            ctx.lineWidth = 22 - i * 2.2;
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.stroke();

            ctx.strokeStyle = "rgba(203, 213, 225, 0.35)";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(p2.x, p2.y, (19 - i * 2) * 0.45, 0, Math.PI);
            ctx.stroke();
        }

        // Trunk tip highlight
        ctx.fillStyle = isHyped ? "#f472b6" : "#38bdf8";
        ctx.beginPath();
        ctx.arc(tipX, tipY, 6 + mic.volume * 3, 0, Math.PI * 2);
        ctx.fill();

        // Spawn celebratory sparkle droplets from trunk tip on beats, shakes, or fast motion
        if ((mic.beat || mot.shake || (cam.motionEnergy > 0.5 && Math.random() < 0.4)) && this.elephant.spray.length < 70) {
            const count = mic.beat || mot.shake ? 12 : 2;
            for (let i = 0; i < count; i++) {
                const ang = -Math.PI * 0.5 + (Math.random() - 0.5) * 1.4 + this.elephant.trunkX * 0.008;
                const spd = 2.6 + Math.random() * 4.2;
                this.elephant.spray.push({
                    x: tipX,
                    y: tipY,
                    vx: Math.cos(ang) * spd,
                    vy: Math.sin(ang) * spd - 1.2,
                    r: 3 + Math.random() * 4,
                    hue: mic.beat ? 310 : 195 + Math.random() * 40,
                    life: 1.0
                });
            }
        }

        // Update & draw trunk spray particles
        for (let i = this.elephant.spray.length - 1; i >= 0; i--) {
            const sp = this.elephant.spray[i];
            sp.vy += 0.14;
            sp.x += sp.vx;
            sp.y += sp.vy;
            sp.life -= 0.024;
            if (sp.life <= 0) {
                this.elephant.spray.splice(i, 1);
                continue;
            }
            ctx.fillStyle = `hsla(${sp.hue}, 95%, 68%, ${sp.life})`;
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, sp.r * sp.life, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.restore(); // head
        ctx.restore(); // elephant
    }

    _drawElephantEar(ctx, x, y, dir, flap, volume, isHyped) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(dir * flap);

        // Outer ear
        ctx.fillStyle = "#475569";
        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(dir * 38, 12, 46, 58, dir * 0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Inner glowing ear membrane
        ctx.fillStyle = isHyped
            ? `rgba(244, 114, 182, ${0.45 + volume * 0.35})`
            : `rgba(56, 189, 248, ${0.28 + volume * 0.4})`;
        ctx.beginPath();
        ctx.ellipse(dir * 36, 14, 28, 38, dir * 0.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
    }

    // ==================== MODE 2: REACTIVE LIGHT & PARTICLE SYNTH ====================
    _renderLightshow(ctx, s, nowMs) {
        const cam = s.camera;
        const mic = s.mic;
        const mot = s.motion;
        const w = this.w;
        const h = this.h;

        const targetHue = mic.pitchHz > 0
            ? 180 + Math.min(160, (mic.pitchHz / 1200) * 160)
            : 195 + Math.sin(nowMs * 0.0008) * 35;
        this.hueShift += (targetHue - this.hueShift) * 0.08;

        ctx.fillStyle = "rgba(5, 8, 17, 0.22)";
        ctx.fillRect(0, 0, w, h);

        if (cam.mode !== "off" && cam.hotspots.length > 0) {
            for (const sp of cam.hotspots) {
                if (this.particles.length < 260 && Math.random() < 0.35 + sp.strength * 0.65) {
                    this.particles.push({
                        x: sp.x * w + (Math.random() - 0.5) * 18,
                        y: sp.y * h + (Math.random() - 0.5) * 18,
                        vx: cam.velocityX * 3.2 + (Math.random() - 0.5) * 2.4,
                        vy: cam.velocityY * 3.2 + (Math.random() - 0.5) * 2.4,
                        size: 2.5 + sp.strength * 6 + mic.bass * 3,
                        hue: (this.hueShift + Math.random() * 50) % 360,
                        life: 1.0
                    });
                }
            }
            if (cam.motionEnergy > 0.4) {
                this.synth.playPentatonicFromY(cam.motionY, nowMs);
            }
        } else if (mic.volume > 0.16 && this.particles.length < 220) {
            const count = Math.ceil(mic.volume * 4);
            for (let i = 0; i < count; i++) {
                const ang = Math.random() * Math.PI * 2;
                const spd = 1.5 + mic.bass * 5;
                this.particles.push({
                    x: w * 0.5,
                    y: h * 0.5,
                    vx: Math.cos(ang) * spd,
                    vy: Math.sin(ang) * spd,
                    size: 2 + mic.volume * 6,
                    hue: (this.hueShift + i * 18) % 360,
                    life: 1.0
                });
            }
        }

        if (mic.beat || mot.shake) {
            const burstCount = mot.shake ? 28 : 16;
            for (let i = 0; i < burstCount && this.particles.length < 300; i++) {
                const ang = (i / burstCount) * Math.PI * 2 + Math.random() * 0.2;
                const spd = 3.5 + Math.random() * 5.5;
                this.particles.push({
                    x: cam.mode !== "off" ? cam.motionX * w : w * 0.5,
                    y: cam.mode !== "off" ? cam.motionY * h : h * 0.5,
                    vx: Math.cos(ang) * spd,
                    vy: Math.sin(ang) * spd,
                    size: 4 + Math.random() * 5,
                    hue: (this.hueShift + 90 + Math.random() * 60) % 360,
                    life: 1.0
                });
            }
            this.waves.push({
                x: w * 0.5,
                y: h * 0.5,
                r: 40,
                alpha: 0.95,
                hue: this.hueShift
            });
            if (mic.beat) this.synth.playPentatonicFromY(0.3, nowMs);
        }

        const gx = mot.tiltX * 0.38;
        const gy = mot.tiltY * 0.38;

        for (let i = this.particles.length - 1; i >= 0; i--) {
            const p = this.particles[i];
            p.vx = p.vx * 0.97 + gx;
            p.vy = p.vy * 0.97 + gy;
            p.x += p.vx;
            p.y += p.vy;
            p.life -= 0.014;

            if (p.life <= 0 || p.x < -30 || p.x > w + 30 || p.y < -30 || p.y > h + 30) {
                this.particles.splice(i, 1);
                continue;
            }

            ctx.fillStyle = `hsla(${p.hue}, 95%, 65%, ${p.life})`;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
            ctx.fill();
        }

        // Central Audio Spectrum Ring
        const cx = w * 0.5 + mot.tiltX * 28;
        const cy = h * 0.5 + mot.tiltY * 28;
        const baseR = Math.min(w, h) * 0.17 + mic.bass * 24;
        const ringBars = 48;

        ctx.save();
        ctx.translate(cx, cy);
        for (let i = 0; i < ringBars; i++) {
            const bandIdx = i % 16;
            const val = mic.mode !== "off"
                ? mic.bands[bandIdx]
                : 0.08 + 0.06 * Math.sin(nowMs * 0.003 + i * 0.4);
            const ang = (i / ringBars) * Math.PI * 2 + nowMs * 0.0004;
            const len = 8 + val * 74 + cam.motionEnergy * 18;
            const x1 = Math.cos(ang) * baseR;
            const y1 = Math.sin(ang) * baseR;
            const x2 = Math.cos(ang) * (baseR + len);
            const y2 = Math.sin(ang) * (baseR + len);

            ctx.strokeStyle = `hsla(${(this.hueShift + i * 4) % 360}, 95%, 65%, ${0.4 + val * 0.6})`;
            ctx.lineWidth = 3.5;
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
        }
        ctx.restore();

        for (let i = this.waves.length - 1; i >= 0; i--) {
            const wv = this.waves[i];
            wv.r += 8;
            wv.alpha *= 0.92;
            ctx.strokeStyle = `hsla(${wv.hue}, 95%, 70%, ${wv.alpha})`;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(wv.x, wv.y, wv.r, 0, Math.PI * 2);
            ctx.stroke();
            if (wv.alpha < 0.03) this.waves.splice(i, 1);
        }
    }

    // ==================== MODE 3: SENSOR CATCH & PULSE GAME ====================
    _renderGame(ctx, s, nowMs) {
        const cam = s.camera;
        const mic = s.mic;
        const mot = s.motion;
        const g = this.game;
        const w = this.w;
        const h = this.h;

        if (g.pulseCooldown > 0) g.pulseCooldown--;
        if (g.hitFlash > 0) g.hitFlash -= 0.06;

        let targetX = g.playerX;
        let targetY = g.playerY;
        let steerSource = "Pointer / Keys";

        if (mot.mode !== "off" && cam.mode !== "off") {
            targetX = Math.max(0.06, Math.min(0.94, 0.5 + mot.tiltX * 0.45 * 0.55 + (cam.motionX - 0.5) * 0.55));
            targetY = Math.max(0.12, Math.min(0.9, 0.55 + mot.tiltY * 0.35 * 0.55 + (cam.motionY - 0.5) * 0.55));
            steerSource = "Tilt + Camera";
        } else if (mot.mode !== "off") {
            targetX = Math.max(0.06, Math.min(0.94, 0.5 + mot.tiltX * 0.46));
            targetY = Math.max(0.12, Math.min(0.9, 0.68 + mot.tiltY * 0.28));
            steerSource = mot.mode === "live" ? "Gyro Tilt" : "Virtual Tilt Pad";
        } else if (cam.mode !== "off") {
            targetX = Math.max(0.06, Math.min(0.94, cam.motionX));
            targetY = Math.max(0.12, Math.min(0.9, cam.motionY));
            steerSource = cam.mode === "live" ? "Camera Motion" : "Virtual Camera";
        }

        g.playerX += (targetX - g.playerX) * 0.24;
        g.playerY += (targetY - g.playerY) * 0.24;

        if ((mic.beat || mot.shake) && g.pulseCooldown === 0) {
            this.triggerGamePulse();
        }

        g.spawnTimer++;
        if (g.spawnTimer % 28 === 0) {
            const isGold = Math.random() < 0.2;
            g.orbs.push({
                x: 0.08 + Math.random() * 0.84,
                y: -0.05,
                vy: 0.0045 + Math.random() * 0.0035,
                r: isGold ? 15 : 12,
                gold: isGold
            });
        }
        if (g.spawnTimer % 54 === 0) {
            g.hazards.push({
                x: 0.08 + Math.random() * 0.84,
                y: -0.05,
                vy: 0.005 + Math.random() * 0.004,
                r: 15,
                rot: Math.random() * Math.PI
            });
        }

        const px = g.playerX * w;
        const py = g.playerY * h;
        const playerR = 24 + mic.volume * 10;

        if (g.hitFlash > 0) {
            ctx.fillStyle = `rgba(239, 68, 68, ${g.hitFlash * 0.35})`;
            ctx.fillRect(0, 0, w, h);
        }

        for (let i = g.pulses.length - 1; i >= 0; i--) {
            const pulse = g.pulses[i];
            pulse.r += 10;
            pulse.alpha = Math.max(0, 1 - pulse.r / pulse.maxR);

            ctx.strokeStyle = `rgba(168, 85, 247, ${pulse.alpha})`;
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.arc(pulse.x, pulse.y, pulse.r, 0, Math.PI * 2);
            ctx.stroke();

            if (pulse.r >= pulse.maxR) {
                g.pulses.splice(i, 1);
            }
        }

        for (let i = g.orbs.length - 1; i >= 0; i--) {
            const orb = g.orbs[i];
            orb.x = Math.max(0.04, Math.min(0.96, orb.x + mot.tiltX * 0.002));
            orb.y += orb.vy;

            let ox = orb.x * w;
            let oy = orb.y * h;

            if (g.pulses.length > 0) {
                const dx = px - ox;
                const dy = py - oy;
                const dist = Math.hypot(dx, dy);
                if (dist < 220 && dist > 1) {
                    orb.x += (dx / dist) * 0.012;
                    orb.y += (dy / dist) * 0.012;
                    ox = orb.x * w;
                    oy = orb.y * h;
                }
            }

            ctx.fillStyle = orb.gold ? "#fbbf24" : "#38bdf8";
            ctx.shadowColor = orb.gold ? "#fbbf24" : "#38bdf8";
            ctx.shadowBlur = 14;
            ctx.beginPath();
            ctx.arc(ox, oy, orb.r, 0, Math.PI * 2);
            ctx.fill();
            ctx.shadowBlur = 0;

            if (Math.hypot(px - ox, py - oy) < playerR + orb.r) {
                g.combo++;
                const pts = (orb.gold ? 25 : 10) * Math.min(5, Math.max(1, Math.floor(g.combo / 3) + 1));
                g.score += pts;
                if (g.score > g.best) g.best = g.score;
                this.synth.playCatch(g.combo);
                g.orbs.splice(i, 1);
                continue;
            }

            if (orb.y > 1.08) g.orbs.splice(i, 1);
        }

        for (let i = g.hazards.length - 1; i >= 0; i--) {
            const hz = g.hazards[i];
            hz.y += hz.vy;
            hz.rot += 0.06;
            const hx = hz.x * w;
            const hy = hz.y * h;

            let shattered = false;
            for (const pulse of g.pulses) {
                if (Math.hypot(hx - pulse.x, hy - pulse.y) < pulse.r + hz.r) {
                    shattered = true;
                    break;
                }
            }
            if (shattered) {
                g.score += 15;
                if (g.score > g.best) g.best = g.score;
                g.hazards.splice(i, 1);
                continue;
            }

            ctx.save();
            ctx.translate(hx, hy);
            ctx.rotate(hz.rot);
            ctx.fillStyle = "#ef4444";
            ctx.strokeStyle = "#fca5a5";
            ctx.lineWidth = 2;
            drawRoundedRect(ctx, -hz.r, -hz.r, hz.r * 2, hz.r * 2, 4);
            ctx.fill();
            ctx.stroke();
            ctx.restore();

            if (Math.hypot(px - hx, py - hy) < playerR + hz.r - 4) {
                g.combo = 0;
                g.score = Math.max(0, g.score - 15);
                g.hitFlash = 1.0;
                this.synth.playHit();
                g.hazards.splice(i, 1);
                continue;
            }

            if (hz.y > 1.08) g.hazards.splice(i, 1);
        }

        const auraGrad = ctx.createRadialGradient(px, py, 4, px, py, playerR + 18);
        auraGrad.addColorStop(0, "rgba(16, 185, 129, 0.95)");
        auraGrad.addColorStop(0.6, "rgba(56, 189, 248, 0.45)");
        auraGrad.addColorStop(1, "rgba(56, 189, 248, 0)");
        ctx.fillStyle = auraGrad;
        ctx.beginPath();
        ctx.arc(px, py, playerR + 18, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#10b981";
        ctx.strokeStyle = "#ecfdf5";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(px, py, playerR * 0.65, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
        drawRoundedRect(ctx, 14, 14, 248, 56, 12);
        ctx.fill();
        ctx.strokeStyle = "rgba(148, 163, 184, 0.25)";
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = "#f8fafc";
        ctx.font = "bold 16px ui-monospace, monospace";
        ctx.fillText(`SCORE: ${g.score}`, 26, 36);
        ctx.fillStyle = "#38bdf8";
        ctx.font = "600 12px ui-monospace, monospace";
        ctx.fillText(`COMBO x${Math.min(5, Math.max(1, Math.floor(g.combo / 3) + 1))}  ·  BEST ${g.best}`, 26, 56);

        ctx.fillStyle = "#94a3b8";
        ctx.font = "600 11px system-ui, sans-serif";
        ctx.fillText(`Steer: ${steerSource} · Clap/Space = Pulse`, 14, 88);
    }
}
