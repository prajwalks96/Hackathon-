/**
 * PulseLab Main Controller
 * Connects UI controls, character switching, fallback interactions, live meters, and the 60fps loop.
 */
(() => {
    const $ = (id) => document.getElementById(id);

    // Build 16 mini spectrum bars inside Microphone card
    const micSpectrumEl = $("mic-spectrum-mini");
    const micBars = [];
    for (let i = 0; i < 16; i++) {
        const bar = document.createElement("div");
        bar.className = "spectrum-bar";
        micSpectrumEl.appendChild(bar);
        micBars.push(bar);
    }

    const synth = new LocalSynthFX();
    const renderer = new PlaygroundRenderer($("stage-canvas"), synth);

    const sensors = new SensorManager({
        videoEl: $("cam-video"),
        overlayCanvasEl: $("cam-overlay"),
        onStateChange: syncUI
    });

    // ==================== UI STATE SYNC ====================
    function applyPillState(pillEl, label, mode) {
        pillEl.classList.remove("is-off", "is-live", "is-sim", "is-denied");
        if (mode === "live") {
            pillEl.classList.add("is-live");
            pillEl.innerHTML = `<span class="dot"></span>${label}: LIVE`;
        } else if (mode === "simulated") {
            pillEl.classList.add("is-sim");
            pillEl.innerHTML = `<span class="dot"></span>${label}: VIRTUAL`;
        } else if (mode === "denied" || mode === "unavailable") {
            pillEl.classList.add("is-denied");
            pillEl.innerHTML = `<span class="dot"></span>${label}: BLOCKED`;
        } else {
            pillEl.classList.add("is-off");
            pillEl.innerHTML = `<span class="dot"></span>${label}: OFF`;
        }
    }

    function applyCardState(cardEl, badgeEl, toggleEl, msgEl, sensorState, simBtnEl, simTextOn, simTextOff) {
        const { mode, message, isError } = sensorState;
        cardEl.classList.remove("is-live", "is-sim");
        badgeEl.classList.remove("badge-off", "badge-live", "badge-sim", "badge-denied");

        if (mode === "live") {
            cardEl.classList.add("is-live");
            badgeEl.classList.add("badge-live");
            badgeEl.textContent = "LIVE HARDWARE";
            toggleEl.checked = true;
            simBtnEl.textContent = simTextOff;
        } else if (mode === "simulated") {
            cardEl.classList.add("is-sim");
            badgeEl.classList.add("badge-sim");
            badgeEl.textContent = "VIRTUAL FALLBACK";
            toggleEl.checked = true;
            simBtnEl.textContent = simTextOn;
        } else if (mode === "denied" || mode === "unavailable") {
            badgeEl.classList.add("badge-denied");
            badgeEl.textContent = mode === "denied" ? "PERMISSION DENIED" : "UNAVAILABLE";
            toggleEl.checked = false;
            simBtnEl.textContent = simTextOff;
        } else {
            badgeEl.classList.add("badge-off");
            badgeEl.textContent = "OFF";
            toggleEl.checked = false;
            simBtnEl.textContent = simTextOff;
        }

        if (message) {
            msgEl.textContent = message;
            msgEl.classList.remove("is-hidden", "is-error");
            if (isError) msgEl.classList.add("is-error");
        } else {
            msgEl.classList.add("is-hidden");
        }
    }

    function syncUI(s) {
        applyPillState($("top-cam-pill"), "Cam", s.camera.mode);
        applyPillState($("top-mic-pill"), "Mic", s.mic.mode);
        applyPillState($("top-motion-pill"), "Motion", s.motion.mode);

        applyCardState(
            $("card-camera"), $("cam-badge"), $("toggle-camera"), $("cam-msg"),
            s.camera, $("btn-cam-sim"), "⏹ Stop Virtual Camera", "🖱️ Use Virtual Camera (Pointer)"
        );
        applyCardState(
            $("card-mic"), $("mic-badge"), $("toggle-mic"), $("mic-msg"),
            s.mic, $("btn-mic-sim"), "⏹ Stop Virtual Mic", "🎵 Use Virtual Mic (Voice Synth)"
        );
        applyCardState(
            $("card-motion"), $("motion-badge"), $("toggle-motion"), $("motion-msg"),
            s.motion, $("btn-motion-sim"), "⏹ Stop Virtual Tilt", "🕹️ Use Virtual Tilt Pad"
        );

        // PiP visibility
        const showPip = s.camera.mode === "live" && s.camera.showPreview;
        $("cam-pip").classList.toggle("is-hidden", !showPip);

        // Auto-wave toggle visible only in virtual camera mode
        $("cam-autowave-wrap").classList.toggle("is-hidden", s.camera.mode !== "simulated");

        // Onboarding & Kill Switch
        const anyActive = sensors.hasAnyActive();
        $("stage-onboarding").classList.toggle("is-hidden", anyActive);
        $("btn-stop-all").disabled = !anyActive;

        // Stage hint
        const activeHints = [];
        if (s.camera.mode === "live") activeHints.push("Wave in front of camera");
        if (s.camera.mode === "simulated") activeHints.push("Move pointer over stage");
        if (s.mic.mode === "live") activeHints.push("Speak or clap");
        if (s.mic.mode === "simulated") activeHints.push("Space = Clap pulse");
        if (s.motion.mode === "live") activeHints.push("Tilt or shake device");
        if (s.motion.mode === "simulated") activeHints.push("Drag Tilt Pad or Arrow/WASD keys");
        $("stage-hint").textContent = activeHints.length
            ? activeHints.join(" · ")
            : "Activate any sensor or launch Virtual Demo";
    }

    // ==================== SENSOR TOGGLES & FALLBACKS ====================
    $("toggle-camera").addEventListener("change", (e) => {
        if (e.target.checked) sensors.startCamera();
        else sensors.stopCamera();
    });

    $("toggle-mic").addEventListener("change", (e) => {
        if (e.target.checked) sensors.startMic();
        else sensors.stopMic();
    });

    $("toggle-motion").addEventListener("change", (e) => {
        if (e.target.checked) sensors.startMotion();
        else sensors.stopMotion();
    });

    $("btn-cam-sim").addEventListener("click", () => {
        if (sensors.state.camera.mode === "simulated") sensors.stopCamera();
        else sensors.startSimulatedCamera();
    });

    $("btn-mic-sim").addEventListener("click", () => {
        if (sensors.state.mic.mode === "simulated") sensors.stopMic();
        else sensors.startSimulatedMic();
    });

    $("btn-motion-sim").addEventListener("click", () => {
        if (sensors.state.motion.mode === "simulated") sensors.stopMotion();
        else sensors.startSimulatedMotion();
    });

    // Quick onboarding & Master controls
    $("btn-quick-cam").addEventListener("click", () => sensors.startCamera());
    $("btn-quick-mic").addEventListener("click", () => sensors.startMic());
    $("btn-quick-motion").addEventListener("click", () => sensors.startMotion());

    function launchVirtualDemo() {
        sensors.startSimulatedCamera();
        sensors.simAutoWave = true;
        $("toggle-cam-autowave").checked = true;
        sensors.startSimulatedMic();
        sensors.startSimulatedMotion();
    }

    $("btn-quick-virtual").addEventListener("click", launchVirtualDemo);
    $("btn-sim-all").addEventListener("click", launchVirtualDemo);
    $("btn-stop-all").addEventListener("click", () => sensors.stopAll());

    // Sensitivity, preview, calibration & impulse triggers
    $("cam-sensitivity").addEventListener("input", (e) => {
        sensors.state.camera.sensitivity = parseFloat(e.target.value);
    });
    $("mic-sensitivity").addEventListener("input", (e) => {
        sensors.state.mic.sensitivity = parseFloat(e.target.value);
    });
    $("toggle-cam-preview").addEventListener("change", (e) => {
        sensors.state.camera.showPreview = e.target.checked;
        syncUI(sensors.state);
    });
    $("toggle-cam-autowave").addEventListener("change", (e) => {
        sensors.simAutoWave = e.target.checked;
    });
    $("toggle-soundfx").addEventListener("change", (e) => {
        synth.setEnabled(e.target.checked);
    });

    $("btn-sim-clap").addEventListener("click", () => {
        sensors.triggerSimClap();
        renderer.triggerGamePulse();
    });
    $("btn-sim-shake").addEventListener("click", () => {
        sensors.triggerSimShake();
        renderer.triggerGamePulse();
    });
    $("btn-motion-zero").addEventListener("click", () => sensors.calibrateMotionZero());

    // ==================== MODE TABS, CHARACTER SWITCHER & GAME CONTROLS ====================
    $("mode-tabs").addEventListener("click", (e) => {
        const btn = e.target.closest(".mode-tab");
        if (!btn) return;
        const mode = btn.dataset.mode;
        document.querySelectorAll(".mode-tab").forEach((t) => {
            const active = t === btn;
            t.classList.toggle("is-active", active);
            t.setAttribute("aria-selected", active ? "true" : "false");
        });
        renderer.setMode(mode);
        $("character-bar").classList.toggle("is-hidden", mode !== "robot");
        $("game-controls").classList.toggle("is-hidden", mode !== "game");
    });

    function selectCharacter(charId) {
        renderer.setCharacter(charId);
        document.querySelectorAll(".character-chip").forEach((chip) => {
            const active = chip.dataset.character === charId;
            chip.classList.toggle("is-active", active);
            chip.setAttribute("aria-pressed", active ? "true" : "false");
        });
    }

    $("character-tabs").addEventListener("click", (e) => {
        const chip = e.target.closest(".character-chip");
        if (!chip) return;
        selectCharacter(chip.dataset.character);
    });

    $("btn-game-pulse").addEventListener("click", () => {
        sensors.triggerSimClap();
        renderer.triggerGamePulse();
    });
    $("btn-game-restart").addEventListener("click", () => renderer.resetGame());

    // ==================== STAGE POINTER & TILT PAD INTERACTION ====================
    const stageCanvas = $("stage-canvas");
    function handleStagePointer(clientX, clientY) {
        const rect = stageCanvas.getBoundingClientRect();
        const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        const ny = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));

        if (sensors.state.camera.mode === "simulated") {
            if (sensors.simAutoWave) {
                sensors.simAutoWave = false;
                $("toggle-cam-autowave").checked = false;
            }
            sensors.pushPointerMotion(nx, ny);
        } else if (
            renderer.mode === "game" &&
            sensors.state.camera.mode === "off" &&
            sensors.state.motion.mode === "off"
        ) {
            renderer.game.playerX = nx;
            renderer.game.playerY = ny;
        }
    }

    stageCanvas.addEventListener("pointermove", (e) => handleStagePointer(e.clientX, e.clientY));
    stageCanvas.addEventListener("pointerdown", (e) => {
        handleStagePointer(e.clientX, e.clientY);
        if (renderer.mode === "game") renderer.triggerGamePulse();
    });

    // Interactive Virtual Tilt Pad
    const tiltPad = $("tilt-bubble-pad");
    let draggingTilt = false;

    function updateTiltFromPad(clientX, clientY) {
        if (sensors.state.motion.mode !== "simulated") {
            sensors.startSimulatedMotion();
        }
        const rect = tiltPad.getBoundingClientRect();
        const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
        const ny = ((clientY - rect.top) / rect.height) * 2 - 1;
        sensors.setVirtualTilt(nx, ny);
    }

    tiltPad.addEventListener("pointerdown", (e) => {
        draggingTilt = true;
        tiltPad.setPointerCapture(e.pointerId);
        updateTiltFromPad(e.clientX, e.clientY);
    });
    tiltPad.addEventListener("pointermove", (e) => {
        if (draggingTilt) updateTiltFromPad(e.clientX, e.clientY);
    });
    tiltPad.addEventListener("pointerup", () => { draggingTilt = false; });
    tiltPad.addEventListener("pointercancel", () => { draggingTilt = false; });
    tiltPad.addEventListener("dblclick", () => sensors.setVirtualTilt(0, 0));

    // Keyboard shortcuts (Arrows/WASD for Tilt, Space for Clap/Pulse, 1/2/3 for characters)
    window.addEventListener("keydown", (e) => {
        if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) {
            if (document.activeElement === document.body || document.activeElement.tagName === "BUTTON") {
                e.preventDefault();
            }
        }
        sensors.keysDown.add(e.code);
        if (e.code === "Space" && !e.repeat) {
            if (sensors.state.mic.mode !== "off") sensors.triggerSimClap();
            renderer.triggerGamePulse();
        }
        if (renderer.mode === "robot" && !e.repeat) {
            if (e.key === "1") selectCharacter("robot");
            else if (e.key === "2") selectCharacter("star");
            else if (e.key === "3") selectCharacter("elephant");
        }
    });
    window.addEventListener("keyup", (e) => {
        sensors.keysDown.delete(e.code);
    });

    // ==================== PRIVACY MODAL ====================
    const modal = $("privacy-modal");
    $("btn-privacy-info").addEventListener("click", () => modal.classList.remove("is-hidden"));
    $("btn-close-privacy").addEventListener("click", () => modal.classList.add("is-hidden"));
    $("btn-ok-privacy").addEventListener("click", () => modal.classList.add("is-hidden"));
    modal.addEventListener("click", (e) => {
        if (e.target === modal) modal.classList.add("is-hidden");
    });

    // Cleanly release hardware tracks if tab closes
    window.addEventListener("beforeunload", () => sensors.stopAll());

    // ==================== 60FPS ANIMATION LOOP ====================
    const camMeterEl = $("cam-meter");
    const camReadoutEl = $("cam-readout");
    const micReadoutEl = $("mic-readout");
    const motionReadoutEl = $("motion-readout");
    const tiltDotEl = $("tilt-bubble-dot");

    const teleCamEnergy = $("tele-cam-energy");
    const teleCamPos = $("tele-cam-pos");
    const teleMicLevel = $("tele-mic-level");
    const teleTilt = $("tele-tilt");
    const teleShake = $("tele-shake");

    function updateTelemetryDOM(s) {
        const camPct = Math.round(s.camera.motionEnergy * 100);
        camMeterEl.style.width = `${camPct}%`;
        camReadoutEl.textContent = s.camera.mode === "off" || s.camera.mode === "denied"
            ? "Idle"
            : `${camPct}% motion`;

        for (let i = 0; i < 16; i++) {
            const val = s.mic.bands[i];
            micBars[i].style.height = `${Math.max(10, Math.round(val * 100))}%`;
        }
        micReadoutEl.textContent = s.mic.mode === "off" || s.mic.mode === "denied"
            ? "Idle"
            : `${s.mic.db} dB`;

        const degX = Math.round(s.motion.tiltX * 45);
        const degY = Math.round(s.motion.tiltY * 45);
        tiltDotEl.style.left = `${50 + s.motion.tiltX * 38}%`;
        tiltDotEl.style.top = `${50 + s.motion.tiltY * 38}%`;
        motionReadoutEl.textContent = s.motion.mode === "off" || s.motion.mode === "denied"
            ? "Idle"
            : `X:${degX}° Y:${degY}°`;

        // Telemetry Strip
        teleCamEnergy.textContent = `${camPct}%`;
        teleCamPos.textContent = `${s.camera.motionX.toFixed(2)}, ${s.camera.motionY.toFixed(2)}`;
        teleMicLevel.textContent = s.mic.pitchHz > 0
            ? `${s.mic.db} dB · ${s.mic.pitchHz} Hz`
            : `${s.mic.db} dB · -- Hz`;
        teleTilt.textContent = `${degX}°, ${degY}°`;
        teleShake.textContent = `${Math.round(s.motion.shakeIntensity * 100)}%`;
    }

    function tick(nowMs) {
        sensors.update(nowMs);
        renderer.render(sensors.state, nowMs);
        updateTelemetryDOM(sensors.state);
        requestAnimationFrame(tick);
    }

    syncUI(sensors.state);
    requestAnimationFrame(tick);
})();
