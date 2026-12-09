# PulseLab — Webcam, Mic & Motion Sensor Playground

An interactive, privacy-first browser playground that turns real-time physical movement, voice/sound, and device tilt/shake into continuous 60 fps visuals, selectable reactive characters, optional Web Audio synth tones, and an arcade mini-game.

## Privacy Guarantee (100% On-Device)
- **Zero uploads:** No video frames, audio samples, or motion readings are ever sent to any server (`app.py` only serves static HTML/CSS/JS).
- **Zero storage:** No `MediaRecorder`, `localStorage`, `sessionStorage`, cookies, or IndexedDB are used.
- **Ephemeral RAM only:** Webcam frames are downsampled to a 64×48 grid in memory and overwritten every animation tick (~16 ms) solely to measure pixel motion.
- **Immediate release:** Toggling any sensor **OFF** or clicking **Turn All Off** calls `MediaStreamTrack.stop()` immediately so hardware camera/mic lights turn off.

## Interactive Modes
1. **Mirror Companion (3 Selectable Characters):**
   - **Mirror Bot (`1`):** Articulated robot whose head, eyes, and arms track camera motion, mouth equalizer dances to mic frequencies, and body tilts with phone orientation.
   - **Star Circle (`2`):** Glowing circular cosmic star orb with audio-reactive starburst rays, orbiting comet hands that track camera motion, and a voice-reactive singing mouth.
   - **Echo Elephant (`3`):** Expressive cyber-elephant whose big ears flap to voice/motion, articulated trunk mirrors camera movement and curls up on beats/shakes while spraying sparkle droplets.
2. **Light & Sound Show:** Camera motion emits velocity-driven particles, microphone pitch & beats shift colors and radial spectrums, and tilting bends particle gravity.
3. **Catch & Pulse Game:** Steer the shield with tilt, camera motion, or pointer; clap/shout (or press `Space`) to fire a Sonic Pulse that shatters hazards and magnetizes orbs.

## Virtual Fallbacks
If a sensor is missing (e.g., no gyroscope on a laptop) or permission is denied, every sensor offers a one-click **Virtual Fallback**:
- **Virtual Camera:** Track mouse/touch motion on the stage or enable *Auto-Wave*.
- **Virtual Mic:** Animated voice/frequency wave with *Clap / Pulse* button (`Space`).
- **Virtual Tilt Pad:** Drag the 2D tilt pad or use `Arrow` / `WASD` keys + *Shake!* button.

## Running Locally
```bash
pip install -r requirements.txt
python app.py
```
Then open `http://127.0.0.1:5000` in Chrome, Edge, Firefox, or Safari.

To test on a mobile phone over local Wi-Fi (browsers require HTTPS for camera/mic/motion APIs on non-localhost origins):
```bash
python app.py --ssl
```
(Requires `cryptography` or `pyopenssl` if using Flask's `adhoc` SSL context.)
