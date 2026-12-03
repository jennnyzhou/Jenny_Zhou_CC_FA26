// let synth;
// let delay;
// let filter;
// let fft;

// // --- the garden ---
// // the screen is split into columns, each one a note of a pentatonic scale
// // (any notes you mix will sound good together). left = low, right = high.
// let SCALE = [0, 2, 4, 7, 9];  // major pentatonic, in semitones
// let N = 15;                   // number of columns / notes (3 octaves)
// let PAL = [335, 320, 300, 285, 270, 250, 235, 220, 205, 190, 175, 160, 145, 120, 60]; // one pastel hue per column
// let heldCol = -1;             // which note is sounding right now (-1 = none)
// let heldFlower = null;        // the flower that's growing while you hold

// // --- visual state ---
// let flowers = [];      // flowers with stems, they bloom, sway, then fade
// let orbs = [];         // glossy pearls that float up
// let bits = [];         // tiny dots and 0/1 digits
// let ripples = [];      // soft rings (and echoes!)
// let stipple = [];      // fixed speckle dots that fill the central bloom
// let smoothVals = [];   // smoothed FFT values so nothing flickers
// let level = 0;         // overall loudness, 0-1
// let spin = 0;          // slow rotation of the bloom
// let started = false;   // true after the first click (audio needs a gesture)
// let BANDS = 160;
// let ECHO_TIME = 0.3;
// let ECHO_WET = 0.35;   // a gentle echo that is always on
// let LIFE = 500;        // frames a flower lives after you let go (~8 seconds)

// function setup() {
//   createCanvas(windowWidth, windowHeight);
//   colorMode(HSB, 360, 100, 100, 1);
//   textFont("Helvetica Neue, Helvetica, Arial, sans-serif");

//   delay = new Tone.FeedbackDelay();
//   delay.set({
//   delayTime: ECHO_TIME,
//   feedback: 0.4,
//   wet: ECHO_WET,
// });

//   // delay.set({
//   //   delayTime: 0.3,   // seconds between echoes, or a note length like "8n"
//   //   feedback: 0.4,    // 0-1: how many echoes (keep below 1)
//   //   wet: 0.5,         // 0-1: echo vs. original sound
//   // });
//   // maxDelay (longest delayTime allowed, default 1) only works inside new Tone.FeedbackDelay({ maxDelay: 2 })

//   filter = new Tone.Filter().toDestination();
//   filter.set({
//     type: "lowpass",
//     frequency: 1000,
//     Q: 1,
//   });

//   // filter.set({
//   //   type: "lowpass",   // "lowpass", "highpass", "bandpass", "notch", "lowshelf", "highshelf", "peaking", "allpass"
//   //   frequency: 1000,   // cutoff in Hz
//   //   Q: 1,              // resonance: higher = sharper peak at the cutoff
//   //   rolloff: -12,      // how steep the cut is: -12, -24, -48 or -96 (dB per octave)
//   //   gain: 0,           // dB, only for "lowshelf", "highshelf" and "peaking"
//   // });

//   delay.connect(filter);

//   synth = new Tone.PolySynth()
//   synth.volume.value = -10;
//   synth.set({
//     // oscillator: { type: "sine"},
//     oscillator: { type: "fatsquare", count:10, spread:20 },
//     envelope: { attack: 0.05, decay: 0.2, sustain: 0.5, release: 1.5 },
//   });

//   // synth.set({
//   //   detune: 0,             // cents (100 = one semitone)
//   //   portamento: 0,         // seconds to glide between pitches
//   //   oscillator: {
//   //     type: "triangle",    // "sine", "triangle", "square", "sawtooth"
//   //                          // or "fatsawtooth", "amsine", "fmsquare"...
//   //     count: 3,            // fat types only: how many stacked oscillators
//   //     spread: 20,          // fat types only: detune between them, in cents
//   //   },
//   //   envelope: {
//   //     attack: 0.05,        // seconds to fade in
//   //     decay: 0.2,          // seconds to drop to the sustain level
//   //     sustain: 0.5,        // 0-1: volume while the note is held
//   //     release: 1.5,        // seconds to fade out after release
//   //     attackCurve: "linear",   // "linear", "exponential", "sine", "cosine", "bounce", "ripple", "step"
//   //     releaseCurve: "exponential",
//   //   },
//   // });
//   // synth.maxPolyphony = 32;  // most notes at once (set directly, not in set())

//   synth.connect(delay)

//   // the FFT listens to the end of the chain (what we hear)
//   // and splits the sound into 2048 frequency bands, low to high
//   fft = new Tone.FFT(2048);
//   filter.connect(fft);

//   for (let i = 0; i < BANDS; i++) smoothVals[i] = 0;

//   // speckles that sit inside the central bloom (polar coords, so they follow its shape)
//   for (let i = 0; i < 700; i++) {
//     stipple.push({
//       a: random(TWO_PI),
//       r: sqrt(random()),
//       s: random(0.8, 2.4),
//       c: random() < 0.6 ? 0 : 1,
//     });
//   }
// }

// function windowResized() {
//   resizeCanvas(windowWidth, windowHeight);
// }

// function keyFreq(steps) {
//   return (261.63/2) * pow(2, steps / 12);
// }

// // which column is x in?
// function colAt(x) {
//   return constrain(floor((x / width) * N), 0, N - 1);
// }

// // the pitch of a column: pentatonic steps, climbing through octaves
// function noteFreq(col) {
//   return keyFreq(SCALE[col % SCALE.length] + 12 * floor(col / SCALE.length));
// }

// function colHue(col) {
//   return PAL[col % PAL.length];
// }

// function draw() {
//   // mouseY = brightness (filter cutoff): high up = open and bright, low down = soft and muffled
//   let bright = constrain(1 - mouseY / height, 0, 1);
//   let cutoff = 150 * pow(8000 / 150, bright);
//   filter.set({ frequency: cutoff });

//   // getValue() gives one number per band: how loud it is, in decibels
//   // -100 = silent, 0 = as loud as it gets
//   let values = fft.getValue();
//   let sum = 0;
//   for (let i = 0; i < BANDS; i++) {
//     let v = map(values[i], -100, 0, 0, 1, true);
//     smoothVals[i] = lerp(smoothVals[i], v, 0.3);
//     sum += smoothVals[i];
//   }
//   level = lerp(level, constrain((sum / BANDS) * 2.5, 0, 1), 0.2);

//   drawBackground(bright);
//   drawBloom();
//   drawRipples();
//   drawFlowers();
//   drawOrbs();
//   drawBits();
//   drawNotes();
//   drawMouse();
//   drawHint();
// }

// // misty gradient + slow drifting colour clouds (they shift from blue to pink as the sound gets brighter)
// function drawBackground(bright) {
//   let g = drawingContext.createLinearGradient(0, 0, 0, height);
//   g.addColorStop(0, "#e8f4fc");
//   g.addColorStop(0.5, "#f9f1fa");
//   g.addColorStop(1, "#edf9f1");
//   drawingContext.fillStyle = g;
//   drawingContext.fillRect(0, 0, width, height);

//   noStroke();
//   let t = frameCount * 0.004;
//   let big = min(width, height) * 0.5 + level * 80;
//   for (let b = 0; b < 5; b++) {
//     let x = width * noise(b * 10, t);
//     let y = height * noise(b * 10 + 100, t);
//     let h = (map(bright, 0, 1, 200, 330) + b * 35) % 360;
//     for (let k = 3; k > 0; k--) {
//       fill(h, 28, 100, 0.07 + level * 0.03);
//       circle(x, y, big * (0.5 + 0.35 * k));
//     }
//   }
// }

// // how far out the blob goes at angle a: the FFT shapes the edge
// function blobR(a, baseR, amp) {
//   a = ((a % TWO_PI) + TWO_PI) % TWO_PI;
//   let t = abs(a / PI - 1); // 0 at the bottom (low notes) up to 1 at the top
//   let f = t * (BANDS - 1);
//   let i0 = floor(f);
//   let i1 = min(i0 + 1, BANDS - 1);
//   let v = lerp(smoothVals[i0], smoothVals[i1], f - i0);
//   return baseR + v * amp + sin(a * 5 + spin * 3) * baseR * 0.07;
// }

// // the sound as a soft pink bloom with speckles, haloed dots inside and a ring of beads around it
// function drawBloom() {
//   let cx = width / 2;
//   let cy = height * 0.5;
//   let baseR = min(width, height) * 0.15 + level * 20 + sin(frameCount * 0.03) * 4;
//   let amp = min(width, height) * 0.22;
//   spin += 0.003 + level * 0.015;

//   push();
//   translate(cx, cy);
//   rotate(spin * 0.5);

//   // outer blob with a blurry pink glow
//   drawingContext.shadowBlur = 40;
//   drawingContext.shadowColor = "rgba(255, 170, 215, 0.55)";
//   fill(340, 22, 100, 0.55);
//   stroke(225, 45, 85, 0.9);
//   strokeWeight(1.5);
//   beginShape();
//   for (let k = 0; k < 120; k++) {
//     let a = (k / 120) * TWO_PI;
//     let r = blobR(a, baseR, amp);
//     vertex(cos(a) * r, sin(a) * r);
//   }
//   endShape(CLOSE);
//   drawingContext.shadowBlur = 0;

//   // inner lavender blob
//   fill(265, 18, 100, 0.5);
//   stroke(0, 0, 100, 0.7);
//   strokeWeight(1);
//   beginShape();
//   for (let k = 0; k < 120; k++) {
//     let a = (k / 120) * TWO_PI;
//     let r = blobR(a, baseR, amp) * 0.55;
//     vertex(cos(a) * r, sin(a) * r);
//   }
//   endShape(CLOSE);

//   // speckles (blue and pink, like a risograph / halftone print)
//   noStroke();
//   for (let d of stipple) {
//     let r = d.r * blobR(d.a, baseR, amp) * 0.97;
//     if (d.c === 0) fill(225, 45, 80, 0.7);
//     else fill(345, 45, 95, 0.7);
//     circle(cos(d.a) * r, sin(d.a) * r, d.s);
//   }

//   // haloed dots inside
//   for (let k = 0; k < 5; k++) {
//     let a = (k / 5) * TWO_PI + spin;
//     let r = baseR * 0.45;
//     let d = 14 + level * 30;
//     fill(0, 0, 100, 0.6);
//     stroke(225, 40, 85, 0.8);
//     strokeWeight(1);
//     circle(cos(a) * r, sin(a) * r, d);
//     noStroke();
//     fill(210, 30, 100, 0.6);
//     circle(cos(a) * r, sin(a) * r, d * 0.55);
//   }

//   // ring of beads that swell with the sound, turning the other way
//   rotate(-spin * 1.5);
//   let beads = 28;
//   for (let k = 0; k < beads; k++) {
//     let a = (k / beads) * TWO_PI;
//     let idx = floor(abs((k / beads) * 2 - 1) * 60);
//     let v = smoothVals[idx];
//     let R = min(width, height) * 0.36 + 20 * v;
//     let d = 8 + v * 30;
//     let h = (k * 13 + frameCount * 0.2) % 360;
//     fill(0, 0, 100, 0.65);
//     stroke(h, 40, 90, 0.8);
//     strokeWeight(1);
//     circle(cos(a) * R, sin(a) * R, d);
//     noStroke();
//     fill(h, 35, 100, 0.7);
//     circle(cos(a) * R, sin(a) * R, d * 0.5);
//   }
//   pop();
// }

// function drawRipples() {
//   noFill();
//   for (let k = ripples.length - 1; k >= 0; k--) {
//     let r = ripples[k];
//     r.r += 3 + level * 4;
//     r.a -= 0.01;
//     if (r.a <= 0) {
//       ripples.splice(k, 1);
//       continue;
//     }
//     stroke(r.hue, 40, 95, r.a);
//     strokeWeight(1 + 2 * r.a);
//     circle(r.x, r.y, r.r * 2);
//   }
// }

// // flowers grow on a stem while held, then sway and slowly fade
// function drawFlowers() {
//   for (let k = flowers.length - 1; k >= 0; k--) {
//     let f = flowers[k];
//     if (f.held) f.age = min(f.age + 1 / LIFE, 0.2);
//     else f.age += 1 / LIFE;
//     if (f.age >= 1) {
//       if (f === heldFlower) heldFlower = null;
//       flowers.splice(k, 1);
//       continue;
//     }
//     f.rot += f.spinV;
//     let bloom = 1 - pow(1 - min(f.age * 8, 1), 3);
//     let alpha = f.age < 0.7 ? 1 : map(f.age, 0.7, 1, 1, 0, true);
//     let sway = sin(frameCount * 0.02 + f.seed) * 8;
//     let fx = f.x + sway;
//     let fy = f.y;

//     // stem
//     let x1 = f.x;
//     let y1 = height + 10;
//     let cx1 = f.x - 30 + sway * 0.3;
//     let cy1 = lerp(height, fy, 0.35);
//     let cx2 = f.x + 30 + sway * 0.7;
//     let cy2 = lerp(height, fy, 0.7);
//     noFill();
//     stroke(140, 30, 82, 0.7 * alpha * bloom);
//     strokeWeight(2);
//     bezier(x1, y1, cx1, cy1, cx2, cy2, fx, fy);

//     // leaf
//     let lx = bezierPoint(x1, cx1, cx2, fx, 0.55);
//     let ly = bezierPoint(y1, cy1, cy2, fy, 0.55);
//     push();
//     translate(lx, ly);
//     rotate(-0.5);
//     noStroke();
//     fill(135, 30, 95, 0.6 * alpha * bloom);
//     ellipse(12, 0, 26, 10);
//     pop();

//     // petals: back layer, then a lighter front layer turned half a step
//     let s = f.size * bloom * (f.held ? 1 + level * 0.15 : 1);
//     push();
//     translate(fx, fy);
//     rotate(f.rot);
//     for (let layer = 0; layer < 2; layer++) {
//       for (let p = 0; p < f.petals; p++) {
//         push();
//         rotate((TWO_PI / f.petals) * (p + layer * 0.5));
//         if (layer === 0) {
//           fill(f.hue, 30, 100, 0.5 * alpha);
//           stroke(f.hue, 45, 95, 0.8 * alpha);
//           strokeWeight(1);
//           ellipse(s * 0.5, 0, s, s * 0.45);
//         } else {
//           fill(f.hue, 15, 100, 0.55 * alpha);
//           noStroke();
//           ellipse(s * 0.38, 0, s * 0.7, s * 0.3);
//         }
//         pop();
//       }
//     }
//     noStroke();
//     fill(50, 55, 100, alpha);
//     circle(0, 0, s * 0.22);
//     fill(0, 0, 100, 0.8 * alpha);
//     circle(-s * 0.03, -s * 0.03, s * 0.08);
//     pop();
//   }
// }

// // a glossy pearl: base colour, lighter top, white highlight
// function drawOrb(x, y, r, h, a) {
//   noStroke();
//   fill(h, 50, 85, a * 0.75);
//   circle(x, y, r * 2);
//   fill(h, 25, 100, a * 0.8);
//   circle(x - r * 0.1, y - r * 0.15, r * 1.5);
//   fill(0, 0, 100, a * 0.9);
//   ellipse(x - r * 0.3, y - r * 0.5, r * 0.6, r * 0.35);
// }

// function drawOrbs() {
//   for (let k = orbs.length - 1; k >= 0; k--) {
//     let o = orbs[k];
//     o.life -= 0.004;
//     o.x += o.vx + sin(frameCount * 0.03 + o.seed) * 0.3;
//     o.y += o.vy;
//     if (o.life <= 0 || o.y < -60) {
//       orbs.splice(k, 1);
//       continue;
//     }
//     drawOrb(o.x, o.y, o.r, o.hue, min(1, o.life * 2));
//   }
// }

// // small dots (with thin outlines) and green 0 / 1 digits
// function drawBits() {
//   textAlign(CENTER, CENTER);
//   for (let k = bits.length - 1; k >= 0; k--) {
//     let b = bits[k];
//     b.vy -= 0.005;
//     b.vx *= 0.97;
//     b.vy *= 0.98;
//     b.x += b.vx;
//     b.y += b.vy;
//     b.life -= 0.01;
//     if (b.life <= 0) {
//       bits.splice(k, 1);
//       continue;
//     }
//     if (b.digit) {
//       noStroke();
//       fill(140, 55, 65, b.life);
//       textSize(14);
//       text(b.digit, b.x, b.y);
//     } else {
//       fill(b.hue, 30, 100, b.life * 0.8);
//       stroke(b.hue, 50, 85, b.life);
//       strokeWeight(1);
//       circle(b.x, b.y, b.size);
//     }
//   }
// }

// // a row of little beads along the bottom, one per note: the one under your pointer lights up
// function drawNotes() {
//   let hover = colAt(mouseX);
//   for (let c = 0; c < N; c++) {
//     let x = ((c + 0.5) * width) / N;
//     let y = height - 52;
//     let h = colHue(c);
//     let isHover = c === hover;
//     let isHeld = c === heldCol;
//     let d = isHeld ? 22 + level * 10 : isHover ? 14 : 7;

//     if (isHeld) {
//       noStroke();
//       for (let s = 1; s > 0.3; s -= 0.25) {
//         fill(h, 35, 100, 0.12);
//         circle(x, y, 120 * s + 30);
//       }
//     }
//     fill(0, 0, 100, 0.7);
//     stroke(h, 40, 90, 0.9);
//     strokeWeight(1);
//     circle(x, y, d);
//     noStroke();
//     fill(h, 35, 100, isHover || isHeld ? 0.8 : 0.5);
//     circle(x, y, d * 0.5);
//   }
// }

// // a pearl follows the pointer, coloured by the note under it
// function drawMouse() {
//   let h = colHue(colAt(mouseX));
//   let r = 10 + (heldCol >= 0 ? 6 + level * 10 : 0);
//   noFill();
//   stroke(h, 30, 100, 0.6);
//   strokeWeight(1.5);
//   circle(mouseX, mouseY, r * 2.6);
//   drawOrb(mouseX, mouseY, r, h, 1);
// }

// function drawHint() {
//   noStroke();
//   textAlign(CENTER, CENTER);
//   if (!started) {
//     textSize(26);
//     fill(235, 30, 55, 0.8);
//     text("click and hold to plant a flower", width / 2, height * 0.5);
//   }
//   textSize(13);
//   fill(235, 25, 60, 0.6);
//   text("left / right = note    up / down = brightness    drag = play a melody", width / 2, height - 22);
// }

// // plant a flower at the pointer, with a pearl, some dots and digits, and a ring that echoes
// function plant(col) {
//   let x = mouseX;
//   let y = mouseY;
//   let hue = colHue(col);

//   heldFlower = {
//     x: x,
//     y: y,
//     hue: hue,
//     size: random(70, 110),
//     petals: floor(random(5, 8)),
//     rot: random(TWO_PI),
//     spinV: random(-0.01, 0.01),
//     seed: random(100),
//     age: 0,
//     held: true,
//   };
//   flowers.push(heldFlower);

//   orbs.push({
//     x: x,
//     y: y,
//     r: random(12, 26),
//     vx: random(-0.4, 0.4),
//     vy: random(-1.2, -0.4),
//     hue: random() < 0.5 ? hue : 205,
//     seed: random(100),
//     life: 1,
//   });

//   for (let n = 0; n < 18; n++) {
//     let a = random(TWO_PI);
//     let speed = random(0.5, 2.5);
//     bits.push({
//       x: x,
//       y: y,
//       vx: cos(a) * speed,
//       vy: sin(a) * speed,
//       life: 1,
//       hue: (hue + random(-20, 20) + 360) % 360,
//       size: random(4, 12),
//       digit: random() < 0.35 ? (random() < 0.5 ? "0" : "1") : null,
//     });
//   }

//   ripples.push({ x: x, y: y, r: 0, hue: hue, a: 0.9 });
//   for (let n = 1; n <= 3; n++) {
//     setTimeout(() => {
//       ripples.push({ x: x, y: y, r: 0, hue: hue, a: 0.9 * pow(0.6, n) * (0.3 + ECHO_WET) });
//     }, ECHO_TIME * 1000 * n);
//   }
// }

// function startNote(col) {
//   Tone.start();
//   started = true;
//   heldCol = col;
//   synth.triggerAttack(noteFreq(col));
//   plant(col);
// }

// function stopNote() {
//   if (heldCol >= 0) {
//     synth.triggerRelease(noteFreq(heldCol));
//     heldCol = -1;
//   }
//   if (heldFlower) {
//     heldFlower.held = false;
//     heldFlower = null;
//   }
// }

// function mousePressed() {
//   startNote(colAt(mouseX));
// }

// // dragging across columns plays a melody and plants a flower in each one
// function mouseDragged() {
//   let c = colAt(mouseX);
//   if (heldCol >= 0 && c !== heldCol) {
//     stopNote();
//     startNote(c);
//   }
// }

// function mouseReleased() {
//   stopNote();
// }

// Hand-played dreamy synth
// ml5 handPose  -> controls the sound (pinch to play, x = note, y = brightness, two hands = echo)
// Tone.js       -> synth + filter + feedback delay
// FFT/Waveform  -> pastel orbs, halftone dots and a ring that breathe with the sound

// Simple version: ml5 handPose + Tone.js synth + FFT bars
// Index fingertip: left/right = note, up/down = filter cutoff
// Click once to start the sound.

let video;
let handPose;
let hands = [];

let synth;
let filter;
let delay;
let fft;

let audioOn = false;
let currentStep = -1; 

function preload() {
  handPose = ml5.handPose();
}

function setup() {
  createCanvas(windowWidth, windowHeight);


  video = createCapture(VIDEO);
  video.size(640, 480);
  video.hide();
  handPose.detectStart(video, gotHands);


  delay = new Tone.FeedbackDelay();
  delay.set({ delayTime: 0.1, feedback: 0.5, wet: 0.4 });

  filter = new Tone.Filter();
  filter.set({ type: "lowpass", frequency: 1000, Q: 5 });

  synth = new Tone.PolySynth();
  synth.volume.value = -10;
  synth.set({
    oscillator: { type: "fatsquare", count: 3, detune: 20 },
    envelope: { attack: 0.01, decay: 1, sustain: 0, release: 0.5 },
  });

  synth.connect(filter);
  filter.connect(delay);
  delay.toDestination();


  fft = new Tone.FFT(64);
  delay.connect(fft);
}

function gotHands(results) {
  hands = results;
}

function keyFreq(steps) {
  return (261.63 / 2) * pow(2, steps / 12);
}

function draw() {
  background(30);


  push();
  translate(width, 0);
  scale(-1, 1);
  image(video, 0, 0, 160, 120);
  pop();


  let values = fft.getValue();
  let barWidth = width / values.length;
  fill(255, 150, 200);
  noStroke();
  for (let i = 0; i < values.length; i++) {
    let h = map(values[i], -100, 0, 0, height, true);
    rect(i * barWidth, height - h, barWidth, h);
  }

  if (hands.length > 0) {
   
    let tip = hands[0].keypoints[8];
    let x = map(tip.x, 0, 640, width, 0);
    let y = map(tip.y, 0, 480, 0, height);

    fill(255);
    ellipse(x, y, 40);


    let cutoff = map(y, 0, height, 8000, 100, true);
    filter.set({ frequency: cutoff });

    
    let step = floor(map(x, 0, width, 0, 13, true));
    if (step != currentStep) {
      if (audioOn) {
        if (currentStep != -1) synth.triggerRelease(keyFreq(currentStep));
        synth.triggerAttack(keyFreq(step));
      }
      currentStep = step;
    }
  } else if (currentStep != -1) {

    if (audioOn) synth.triggerRelease(keyFreq(currentStep));
    currentStep = -1;
  }

  // fill(255);
  // textAlign(CENTER, CENTER);
  // if (!audioOn) {
  //   text("click to start sound", width / 2, height / 2);
  // } else if (hands.length == 0) {
  //   text("show hand to camera", width / 2, height / 2);
  // }
}

function mousePressed() {
  Tone.start();
  audioOn = true;
  currentStep = -1;
}