/**
 * PulseLab Ephemeral Sensor Manager
 * ---------------------------------
 * Processes Webcam, Microphone, and Device Motion purely in volatile RAM.
 * Zero recording, zero localStorage/cookies, zero network uploads.
 */

class SensorManager {
    constructor({ videoEl, overlayCanvasEl, onStateChange }) {
        this.videoEl = videoEl;
        this.overlayCanvasEl = overlayCanvasEl;
        this.overlayCtx = overlayCanvasEl ? overlayCanvasEl.getContext("2d") : null;
        this.onStateChange = onStateChange || (() => {});

        // Offscreen 64x48 motion analysis buffer (overwritten every frame)
        this.procW = 64;
        this.procH = 48;
        this.procCanvas = document.createElement("canvas");
        this.procCanvas.width = this.procW;
        this.procCanvas.height = this.procH;
        this.procCtx = this.procCanvas.getContext("2d", { willReadFrequently: true });
        this.prevLuma = new Uint8Array(this.procW * this.procH);
        this.hasPrevFrame = false;

        // Live hardware handles
        this.camStream = null;
        this.micStream = null;
        this.audioCtx = null;
        this.micSource = null;
        this.analyser = null;
        this.freqData = null;
        this.timeData = null;
        this.avgEnergy = 0.05;

        // Motion listeners & watchdog
        this._boundOrientation = this._handleOrientation.bind(this);
        this._boundMotion = this._handleDeviceMotion.bind(this);
        this._motionWatchdog = null;
        this._receivedMotionData = false;
        this._lastAccelMag = 0;

        // Virtual simulator inputs
        this.simPointer = { x: 0.5, y: 0.5, vx: 0, vy: 0, energy: 0, active: false };
        this.simAutoWave = false;
        this.simClapEnv = 0;
        this.simShakeEnv = 0;
        this.simTiltTarget = { x: 0, y: 0 };
        this.keysDown = new Set();

        // Unified ephemeral state exposed to visualizers at 60fps
        this.state = {
            camera: {
                mode: "off", // 'off' | 'live' | 'simulated' | 'denied'
                message: "",
                isError: false,
                showPreview: true,
                sensitivity: 1.2,
                motionEnergy: 0,
                motionX: 0.5,
                motionY: 0.5,
                velocityX: 0,
                velocityY: 0,
                brightness: 0,
                hotspots: [] // Up to 16 active grid cells {x, y, strength}, replaced each frame
            },
            mic: {
                mode: "off", // 'off' | 'live' | 'simulated' | 'denied'
                message: "",
                isError: false,
                sensitivity: 1.2,
                volume: 0,
                db: -60,
                bass: 0,
                mid: 0,
                treble: 0,
                pitchHz: 0,
                beat: false,
                beatIntensity: 0,
                bands: new Float32Array(16)
            },
            motion: {
                mode: "off", // 'off' | 'live' | 'simulated' | 'unavailable' | 'denied'
                message: "",
                isError: false,
                tiltX: 0,
                tiltY: 0,
                rawBeta: 0,
                rawGamma: 0,
                rawAlpha: 0,
                zeroBeta: 0,
                zeroGamma: 0,
                accelMag: 0,
                shake: false,
                shakeIntensity: 0
            }
        };
    }

    hasAnyActive() {
        const s = this.state;
        return (
            s.camera.mode === "live" || s.camera.mode === "simulated" ||
            s.mic.mode === "live" || s.mic.mode === "simulated" ||
            s.motion.mode === "live" || s.motion.mode === "simulated"
        );
    }

    notify() {
        this.onStateChange(this.state);
    }

    // ==================== CAMERA ====================
    async startCamera() {
        this.stopCamera(false);
        const cam = this.state.camera;

        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            cam.mode = "denied";
            cam.isError = true;
            cam.message = "Camera API requires HTTPS or localhost. Use Virtual Camera below to test right away.";
            this.notify();
            return false;
        }

        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: "user", width: { ideal: 320 }, height: { ideal: 240 } },
                audio: false
            });
            this.camStream = stream;
            this.videoEl.srcObject = stream;
            await this.videoEl.play();
            this.hasPrevFrame = false;
            cam.mode = "live";
            cam.isError = false;
            cam.message = "";
            this.notify();
            return true;
        } catch (err) {
            cam.mode = "denied";
            cam.isError = true;
            cam.message = err && err.name === "NotAllowedError"
                ? "Camera permission denied. Click 'Use Virtual Camera' below to play using your mouse or touch."
                : "No camera available or in use by another app. Try 'Use Virtual Camera' below.";
            this.notify();
            return false;
        }
    }

    startSimulatedCamera() {
        this.stopCamera(false);
        const cam = this.state.camera;
        cam.mode = "simulated";
        cam.isError = false;
        cam.message = "Virtual Camera active: move your mouse/finger across the stage or enable Auto-Wave.";
        this.notify();
    }

    stopCamera(shouldNotify = true) {
        if (this.camStream) {
            this.camStream.getTracks().forEach((t) => t.stop());
            this.camStream = null;
        }
        if (this.videoEl) {
            this.videoEl.srcObject = null;
        }
        this.prevLuma.fill(0);
        this.hasPrevFrame = false;
        if (this.overlayCtx && this.overlayCanvasEl) {
            this.overlayCtx.clearRect(0, 0, this.overlayCanvasEl.width, this.overlayCanvasEl.height);
        }

        const cam = this.state.camera;
        cam.mode = "off";
        cam.message = "";
        cam.isError = false;
        cam.motionEnergy = 0;
        cam.velocityX = 0;
        cam.velocityY = 0;
        cam.hotspots = [];
        if (shouldNotify) this.notify();
    }

    // ==================== MICROPHONE ====================
    async startMic() {
        this.stopMic(false);
        const mic = this.state.mic;

        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            mic.mode = "denied";
            mic.isError = true;
            mic.message = "Microphone API requires HTTPS or localhost. Try Virtual Mic below.";
            this.notify();
            return false;
        }

        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
                video: false
            });
            const AudioContextCls = window.AudioContext || window.webkitAudioContext;
            if (!this.audioCtx) {
                this.audioCtx = new AudioContextCls();
            }
            if (this.audioCtx.state === "suspended") {
                await this.audioCtx.resume();
            }

            this.micStream = stream;
            this.micSource = this.audioCtx.createMediaStreamSource(stream);
            this.analyser = this.audioCtx.createAnalyser();
            this.analyser.fftSize = 256;
            this.analyser.smoothingTimeConstant = 0.76;
            // Connect ONLY to analyser (never to destination) to prevent speaker feedback
            this.micSource.connect(this.analyser);

            this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
            this.timeData = new Uint8Array(this.analyser.fftSize);
            this.avgEnergy = 0.05;

            mic.mode = "live";
            mic.isError = false;
            mic.message = "";
            this.notify();
            return true;
        } catch (err) {
            mic.mode = "denied";
            mic.isError = true;
            mic.message = err && err.name === "NotAllowedError"
                ? "Microphone permission denied. Click 'Use Virtual Mic' below to simulate voice & claps."
                : "No microphone found. Click 'Use Virtual Mic' below to simulate voice & claps.";
            this.notify();
            return false;
        }
    }

    startSimulatedMic() {
        this.stopMic(false);
        const mic = this.state.mic;
        mic.mode = "simulated";
        mic.isError = false;
        mic.message = "Virtual Mic active: generating voice waves—click 'Clap / Pulse' or press Space for beats.";
        this.notify();
    }

    stopMic(shouldNotify = true) {
        if (this.micSource) {
            try { this.micSource.disconnect(); } catch (_) {}
            this.micSource = null;
        }
        if (this.micStream) {
            this.micStream.getTracks().forEach((t) => t.stop());
            this.micStream = null;
        }
        this.analyser = null;

        const mic = this.state.mic;
        mic.mode = "off";
        mic.message = "";
        mic.isError = false;
        mic.volume = 0;
        mic.db = -60;
        mic.bass = 0;
        mic.mid = 0;
        mic.treble = 0;
        mic.pitchHz = 0;
        mic.beat = false;
        mic.beatIntensity = 0;
        mic.bands.fill(0);
        if (shouldNotify) this.notify();
    }

    triggerSimClap() {
        this.simClapEnv = 1.0;
        if (this.state.mic.mode === "off") {
            this.startSimulatedMic();
        }
    }

    // ==================== MOTION (GYRO & ACCEL) ====================
    async startMotion() {
        this.stopMotion(false);
        const mot = this.state.motion;

        const hasOrientation = typeof window.DeviceOrientationEvent !== "undefined";
        const hasMotion = typeof window.DeviceMotionEvent !== "undefined";

        if (!hasOrientation && !hasMotion) {
            mot.mode = "unavailable";
            mot.isError = false;
            mot.message = "No motion sensors detected in this browser. Switching you to Virtual Tilt Pad.";
            this.startSimulatedMotion(mot.message);
            return false;
        }

        // iOS 13+ explicit permission prompt must run directly from user gesture
        try {
            if (hasOrientation && typeof window.DeviceOrientationEvent.requestPermission === "function") {
                const res = await window.DeviceOrientationEvent.requestPermission();
                if (res !== "granted") {
                    mot.mode = "denied";
                    mot.isError = true;
                    mot.message = "Motion permission denied. Click 'Use Virtual Tilt Pad' below to tilt with mouse/keys.";
                    this.notify();
                    return false;
                }
            }
            if (hasMotion && typeof window.DeviceMotionEvent.requestPermission === "function") {
                await window.DeviceMotionEvent.requestPermission();
            }
        } catch (err) {
            mot.mode = "denied";
            mot.isError = true;
            mot.message = "Could not request motion sensors (HTTPS required on iOS). Try Virtual Tilt Pad below.";
            this.notify();
            return false;
        }

        this._receivedMotionData = false;
        window.addEventListener("deviceorientation", this._boundOrientation, true);
        window.addEventListener("devicemotion", this._boundMotion, true);

        mot.mode = "live";
        mot.isError = false;
        mot.message = "Listening for phone tilt & shake...";
        this.notify();

        // Many laptops define DeviceOrientationEvent but never emit readings
        this._motionWatchdog = setTimeout(() => {
            if (this.state.motion.mode === "live" && !this._receivedMotionData) {
                this.startSimulatedMotion(
                    "Desktop browser has no hardware gyroscope—auto-enabled Virtual Tilt Pad (drag pad or use Arrow/WASD keys)."
                );
            }
        }, 1200);

        return true;
    }

    startSimulatedMotion(customMsg = "") {
        this.stopMotion(false);
        const mot = this.state.motion;
        mot.mode = "simulated";
        mot.isError = false;
        mot.message = customMsg || "Virtual Tilt Pad active: drag the tilt pad, or use Arrow / WASD keys.";
        this.notify();
    }

    stopMotion(shouldNotify = true) {
        if (this._motionWatchdog) {
            clearTimeout(this._motionWatchdog);
            this._motionWatchdog = null;
        }
        window.removeEventListener("deviceorientation", this._boundOrientation, true);
        window.removeEventListener("devicemotion", this._boundMotion, true);

        const mot = this.state.motion;
        mot.mode = "off";
        mot.message = "";
        mot.isError = false;
        mot.tiltX = 0;
        mot.tiltY = 0;
        mot.accelMag = 0;
        mot.shake = false;
        mot.shakeIntensity = 0;
        this.simTiltTarget.x = 0;
        this.simTiltTarget.y = 0;
        if (shouldNotify) this.notify();
    }

    calibrateMotionZero() {
        const mot = this.state.motion;
        mot.zeroBeta = mot.rawBeta;
        mot.zeroGamma = mot.rawGamma;
        this.simTiltTarget.x = 0;
        this.simTiltTarget.y = 0;
    }

    triggerSimShake() {
        this.simShakeEnv = 1.0;
        if (this.state.motion.mode === "off") {
            this.startSimulatedMotion();
        }
    }

    setVirtualTilt(nx, ny) {
        this.simTiltTarget.x = Math.max(-1, Math.min(1, nx));
        this.simTiltTarget.y = Math.max(-1, Math.min(1, ny));
    }

    stopAll() {
        this.stopCamera(false);
        this.stopMic(false);
        this.stopMotion(false);
        this.notify();
    }

    // ==================== POINTER & KEY FALLBACKS ====================
    pushPointerMotion(nx, ny) {
        const dx = nx - this.simPointer.x;
        const dy = ny - this.simPointer.y;
        this.simPointer.vx = Math.max(-1, Math.min(1, dx * 14));
        this.simPointer.vy = Math.max(-1, Math.min(1, dy * 14));
        const dist = Math.hypot(dx, dy);
        this.simPointer.energy = Math.min(1, this.simPointer.energy + dist * 6.5);
        this.simPointer.x = Math.max(0, Math.min(1, nx));
        this.simPointer.y = Math.max(0, Math.min(1, ny));
        this.simPointer.active = true;
    }

    // ==================== EVENT HANDLERS ====================
    _handleOrientation(e) {
        if (e.beta === null && e.gamma === null) return;
        this._receivedMotionData = true;
        const mot = this.state.motion;
        if (mot.mode !== "live") return;

        mot.rawBeta = e.beta || 0;
        mot.rawGamma = e.gamma || 0;
        mot.rawAlpha = e.alpha || 0;
        if (mot.message && mot.message.startsWith("Listening")) {
            mot.message = "";
            this.notify();
        }

        const relGamma = mot.rawGamma - mot.zeroGamma;
        const relBeta = mot.rawBeta - mot.zeroBeta;
        const targetX = Math.max(-1, Math.min(1, relGamma / 42));
        const targetY = Math.max(-1, Math.min(1, relBeta / 42));
        mot.tiltX += (targetX - mot.tiltX) * 0.25;
        mot.tiltY += (targetY - mot.tiltY) * 0.25;
    }

    _handleDeviceMotion(e) {
        const acc = e.acceleration && e.acceleration.x !== null
            ? e.acceleration
            : e.accelerationIncludingGravity;
        if (!acc || (acc.x === null && acc.y === null && acc.z === null)) return;

        this._receivedMotionData = true;
        const mot = this.state.motion;
        if (mot.mode !== "live") return;

        const mag = Math.hypot(acc.x || 0, acc.y || 0, acc.z || 0);
        // Subtract ~9.81 gravity if fallback to accelerationIncludingGravity
        const hasLinear = e.acceleration && e.acceleration.x !== null;
        const linear = hasLinear ? mag : Math.abs(mag - 9.81);
        const norm = Math.min(1, linear / 18);
        const delta = Math.abs(norm - this._lastAccelMag);
        this._lastAccelMag = norm;

        mot.accelMag = mot.accelMag * 0.75 + norm * 0.25;
        if (norm > 0.42 || delta > 0.3) {
            mot.shake = true;
            mot.shakeIntensity = Math.min(1, Math.max(mot.shakeIntensity, norm));
        }
    }

    // ==================== PER-FRAME UPDATE ====================
    update(nowMs) {
        this._updateCamera(nowMs);
        this._updateMic(nowMs);
        this._updateMotion(nowMs);
    }

    _updateCamera(nowMs) {
        const cam = this.state.camera;
        if (cam.mode === "live" && this.videoEl && this.videoEl.readyState >= 2) {
            const w = this.procW;
            const h = this.procH;
            this.procCtx.drawImage(this.videoEl, 0, 0, w, h);
            const imgData = this.procCtx.getImageData(0, 0, w, h).data;

            const gridCols = 8;
            const gridRows = 6;
            const gridSums = new Float32Array(gridCols * gridRows);

            let totalDiff = 0;
            let weightedX = 0;
            let weightedY = 0;
            let totalLuma = 0;
            const threshold = 22 / cam.sensitivity;

            for (let y = 0; y < h; y++) {
                const gy = Math.min(gridRows - 1, Math.floor((y / h) * gridRows));
                for (let x = 0; x < w; x++) {
                    const idx = y * w + x;
                    const p = idx * 4;
                    const luma = imgData[p] * 0.299 + imgData[p + 1] * 0.587 + imgData[p + 2] * 0.114;
                    totalLuma += luma;

                    if (this.hasPrevFrame) {
                        const diff = Math.abs(luma - this.prevLuma[idx]);
                        if (diff > threshold) {
                            const strength = Math.min(1, (diff - threshold) / 90);
                            totalDiff += strength;
                            // Mirror X so waving right gives X -> 1
                            const mx = 1 - (x + 0.5) / w;
                            const my = (y + 0.5) / h;
                            weightedX += mx * strength;
                            weightedY += my * strength;

                            const gx = Math.min(gridCols - 1, Math.floor(mx * gridCols));
                            gridSums[gy * gridCols + gx] += strength;
                        }
                    }
                    this.prevLuma[idx] = luma;
                }
            }

            this.hasPrevFrame = true;
            cam.brightness = totalLuma / (w * h * 255);

            const rawEnergy = Math.min(1, (totalDiff / (w * h * 0.12)) * cam.sensitivity);
            cam.motionEnergy = cam.motionEnergy * 0.65 + rawEnergy * 0.35;

            if (totalDiff > 1.5) {
                const targetX = weightedX / totalDiff;
                const targetY = weightedY / totalDiff;
                cam.velocityX = cam.velocityX * 0.5 + (targetX - cam.motionX) * 6.0;
                cam.velocityY = cam.velocityY * 0.5 + (targetY - cam.motionY) * 6.0;
                cam.motionX += (targetX - cam.motionX) * 0.35;
                cam.motionY += (targetY - cam.motionY) * 0.35;
            } else {
                cam.velocityX *= 0.85;
                cam.velocityY *= 0.85;
            }

            // Build top hotspots (replaced every frame)
            const spots = [];
            const cellCount = (w / gridCols) * (h / gridRows);
            for (let gy = 0; gy < gridRows; gy++) {
                for (let gx = 0; gx < gridCols; gx++) {
                    const val = (gridSums[gy * gridCols + gx] / cellCount) * 2.2;
                    if (val > 0.08) {
                        spots.push({
                            x: (gx + 0.5) / gridCols,
                            y: (gy + 0.5) / gridRows,
                            strength: Math.min(1, val)
                        });
                    }
                }
            }
            spots.sort((a, b) => b.strength - a.strength);
            cam.hotspots = spots.slice(0, 12);

            // Draw mirrored motion overlay onto PiP canvas
            if (cam.showPreview && this.overlayCtx) {
                const ow = this.overlayCanvasEl.width;
                const oh = this.overlayCanvasEl.height;
                this.overlayCtx.clearRect(0, 0, ow, oh);
                for (const sp of cam.hotspots) {
                    const cw = ow / gridCols;
                    const ch = oh / gridRows;
                    this.overlayCtx.fillStyle = `rgba(16, 185, 129, ${0.18 + sp.strength * 0.35})`;
                    this.overlayCtx.strokeStyle = `rgba(56, 189, 248, ${0.4 + sp.strength * 0.5})`;
                    this.overlayCtx.lineWidth = 1.5;
                    const rx = sp.x * ow - cw * 0.5;
                    const ry = sp.y * oh - ch * 0.5;
                    this.overlayCtx.fillRect(rx, ry, cw, ch);
                    this.overlayCtx.strokeRect(rx, ry, cw, ch);
                }
                // Crosshair for centroid
                const cx = cam.motionX * ow;
                const cy = cam.motionY * oh;
                this.overlayCtx.beginPath();
                this.overlayCtx.arc(cx, cy, 5, 0, Math.PI * 2);
                this.overlayCtx.fillStyle = "#38bdf8";
                this.overlayCtx.fill();
            }
        } else if (cam.mode === "simulated") {
            const t = nowMs * 0.0022;
            if (this.simAutoWave) {
                const targetX = 0.5 + Math.sin(t) * 0.34;
                const targetY = 0.45 + Math.sin(t * 2) * 0.18;
                this.simPointer.vx = (targetX - cam.motionX) * 4;
                this.simPointer.vy = (targetY - cam.motionY) * 4;
                cam.motionX = targetX;
                cam.motionY = targetY;
                this.simPointer.energy = 0.55 + Math.sin(t * 3) * 0.2;
            } else {
                cam.motionX += (this.simPointer.x - cam.motionX) * 0.4;
                cam.motionY += (this.simPointer.y - cam.motionY) * 0.4;
                cam.velocityX = this.simPointer.vx;
                cam.velocityY = this.simPointer.vy;
                this.simPointer.vx *= 0.82;
                this.simPointer.vy *= 0.82;
            }

            cam.motionEnergy = Math.min(1, this.simPointer.energy * cam.sensitivity * 0.85);
            this.simPointer.energy *= 0.9;
            cam.brightness = 0.55;
            cam.hotspots = cam.motionEnergy > 0.04
                ? [{ x: cam.motionX, y: cam.motionY, strength: cam.motionEnergy }]
                : [];
        }
    }

    _updateMic(nowMs) {
        const mic = this.state.mic;
        mic.beat = false;

        if (mic.mode === "live" && this.analyser) {
            this.analyser.getByteTimeDomainData(this.timeData);
            this.analyser.getByteFrequencyData(this.freqData);

            // RMS volume
            let sumSq = 0;
            for (let i = 0; i < this.timeData.length; i++) {
                const v = (this.timeData[i] - 128) / 128;
                sumSq += v * v;
            }
            const rms = Math.sqrt(sumSq / this.timeData.length);
            const scaled = Math.min(1, rms * 3.4 * mic.sensitivity);
            mic.volume = mic.volume * 0.55 + scaled * 0.45;
            mic.db = Math.max(-60, Math.min(0, Math.round(20 * Math.log10(Math.max(rms, 0.001)))));

            // Bands & spectral centroid
            const bins = this.freqData.length; // 128
            let bassSum = 0, midSum = 0, trebSum = 0;
            let maxBinVal = 0, maxBinIdx = 0;

            for (let i = 0; i < bins; i++) {
                const val = this.freqData[i] / 255;
                if (i < 10) bassSum += val;
                else if (i < 42) midSum += val;
                else trebSum += val;

                if (val > maxBinVal && i > 1) {
                    maxBinVal = val;
                    maxBinIdx = i;
                }
            }

            mic.bass = Math.min(1, (bassSum / 10) * mic.sensitivity);
            mic.mid = Math.min(1, (midSum / 32) * mic.sensitivity);
            mic.treble = Math.min(1, (trebSum / Math.max(1, bins - 42)) * mic.sensitivity);

            // 16 condensed display bands
            const step = Math.floor(bins / 16);
            for (let b = 0; b < 16; b++) {
                let s = 0;
                for (let k = 0; k < step; k++) {
                    s += this.freqData[b * step + k] / 255;
                }
                mic.bands[b] = Math.min(1, (s / step) * mic.sensitivity);
            }

            const nyquist = (this.audioCtx ? this.audioCtx.sampleRate : 48000) / 2;
            mic.pitchHz = maxBinVal > 0.14 ? Math.round((maxBinIdx / bins) * nyquist) : 0;

            // Adaptive transient / clap detector
            const instantEnergy = mic.volume * 0.6 + mic.bass * 0.4;
            if (instantEnergy > this.avgEnergy * 1.65 && instantEnergy > 0.24) {
                mic.beat = true;
                mic.beatIntensity = 1.0;
            }
            this.avgEnergy = this.avgEnergy * 0.92 + instantEnergy * 0.08;
            mic.beatIntensity *= 0.88;
        } else if (mic.mode === "simulated") {
            const t = nowMs * 0.004;
            this.simClapEnv *= 0.88;
            if (this.simClapEnv > 0.82) {
                mic.beat = true;
                mic.beatIntensity = this.simClapEnv;
            } else {
                mic.beatIntensity *= 0.88;
            }

            const baseWave = (0.14 + 0.1 * Math.sin(t) + 0.06 * Math.sin(t * 2.7)) * mic.sensitivity;
            const total = Math.min(1, baseWave + this.simClapEnv * 0.85);
            mic.volume = total;
            mic.db = Math.round(-50 + total * 46);
            mic.bass = Math.min(1, total * 0.95);
            mic.mid = Math.min(1, total * 0.8 + 0.08 * Math.cos(t * 1.9));
            mic.treble = Math.min(1, this.simClapEnv * 0.9 + 0.12 * Math.abs(Math.sin(t * 3.1)));
            mic.pitchHz = Math.round(210 + Math.sin(t * 0.7) * 90 + this.simClapEnv * 420);

            for (let b = 0; b < 16; b++) {
                const shape = Math.exp(-Math.pow((b - 5) / 5.5, 2));
                const flutter = 0.75 + 0.25 * Math.sin(t * 2 + b * 0.8);
                mic.bands[b] = Math.min(1, (total * shape * flutter) + this.simClapEnv * 0.5);
            }
        }
    }

    _updateMotion(nowMs) {
        const mot = this.state.motion;
        if (mot.mode === "live") {
            mot.shake = false;
            mot.shakeIntensity *= 0.88;
        } else if (mot.mode === "simulated") {
            // Arrow / WASD steering
            let kx = 0, ky = 0;
            if (this.keysDown.has("ArrowLeft") || this.keysDown.has("KeyA")) kx -= 1;
            if (this.keysDown.has("ArrowRight") || this.keysDown.has("KeyD")) kx += 1;
            if (this.keysDown.has("ArrowUp") || this.keysDown.has("KeyW")) ky -= 1;
            if (this.keysDown.has("ArrowDown") || this.keysDown.has("KeyS")) ky += 1;

            if (kx !== 0 || ky !== 0) {
                this.simTiltTarget.x = Math.max(-1, Math.min(1, this.simTiltTarget.x + kx * 0.07));
                this.simTiltTarget.y = Math.max(-1, Math.min(1, this.simTiltTarget.y + ky * 0.07));
            }

            mot.tiltX += (this.simTiltTarget.x - mot.tiltX) * 0.22;
            mot.tiltY += (this.simTiltTarget.y - mot.tiltY) * 0.22;
            mot.rawGamma = mot.tiltX * 42;
            mot.rawBeta = mot.tiltY * 42;

            this.simShakeEnv *= 0.88;
            mot.shake = this.simShakeEnv > 0.84;
            mot.shakeIntensity = this.simShakeEnv;
            mot.accelMag = this.simShakeEnv;
        }
    }
}
