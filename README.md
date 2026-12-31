# A Midnight Letter — New Year 2027

An interactive, mobile-first 3D New Year greeting experience built with **Three.js (PBR)**, procedural textures, a 35-second musical reveal, and a strict **12:00 AM IST** time lock.

## Features

- **Personalized Greeting:** Opens with a white liquid-morphism name prompt and addresses the letter directly to the visitor (`Dear [Name],`), signed by **Vinay**. Supports pre-filled share links via `?name=Name`.
- **Strict 12:00 AM IST Lock:** Locked until **January 1, 2027 at 00:00:00 IST (UTC+05:30)** with a live countdown HUD, gentle shake feedback if tapped early, and zero preview bypasses.
- **Physically Based 3D Envelope & Materials (Three.js r160):**
  - **Envelope:** Pointed-arch white pearl stationery with embossed diagonal gold-foil geometric architecture.
  - **Satin Ribbon & Bow:** Sculpted organically with pinched silk pleats and bias-cut flowing tails using `CatmullRomCurve3`, rendered with `MeshPhysicalMaterial` (`anisotropy`, `sheen`, and a procedural woven silk twill `normalMap`).
  - **2027 Wax Seal:** Rendered with `MeshPhysicalMaterial` featuring glossy `clearcoat`, organic `roughnessMap`, warm amber subsurface depth, and a 3D `displacementMap` for the stamped `2027` emblem.
  - **Lighting:** Procedural HDRI studio environment generated via `PMREMGenerator` paired with `PCFSoftShadowMap` directional shadows.
- **5-Second Opening Choreography & 35s Audio:**
  1. Tapping the unlocked seal triggers a smooth 1.8s audio fade-in (`new-year-music.mp3`) that plays for **35 seconds** and fades out automatically, with a **Sound: On/Off** toggle.
  2. The `2027` wax seal slowly dissolves into drifting golden dust particles.
  3. Satin bow loops unfurl, swallowtail tails uncurl, and ribbons fade away smoothly.
  4. Front pocket wings open to reveal the curved ivory letter, which glides forward and crossfades into a floral-curved card with line-by-line text reveal.
- **Mobile Optimized:** Adaptive GPU profile automatically trims shadow resolution, pixel ratio, and double-pass transmission overhead on mobile browsers (Android Chrome & iOS Safari) for smooth 60fps performance.

## Project Structure

```text
├── index.html          # Page markup, SVG botanical backdrop & floral letter sheet
├── style.css           # Mobile-first layout, white liquid-morphism modal & typography
├── script.js           # Three.js r160 PBR scene, 35s audio controller & 5s animation
├── new-year-music.mp3  # Background audio played upon opening (auto-stops at 35s)
└── README.md           # Documentation