import { clamp } from "./voice-meter-settings";

interface Particle {
  x: number;
  y: number;
  radius: number;
  vx: number;
  vy: number;
  delay: number;
  scale: number;
  tilt: number;
  sprite: number;
}

export interface BounceScale {
  rest: number;
  travel: number;
}

const GUIDE_CLEARANCE = 24;

export function limitHeight(scale: BounceScale, level: number) {
  return scale.rest + scale.travel * (level / 100);
}

export class ParticleField {
  readonly particles: Particle[] = [];
  private width = 0;
  private height = 0;
  private travel = 0;

  resize(width: number, height: number) {
    if (width <= 0 || height <= 0) return;
    const diameter = Math.min(116, width / 6, height * 0.37);
    const count = clamp(Math.round(width / diameter), 7, 42);
    const spacing = width / count;
    const spriteSize = Math.min(diameter, spacing * 0.94);
    const rest = Math.max(GUIDE_CLEARANCE, spriteSize);
    this.travel = Math.max(0, height - rest - GUIDE_CLEARANCE);
    const reflow = count !== this.particles.length;

    this.particles.length = Math.min(count, this.particles.length);
    while (this.particles.length < count) {
      const index = this.particles.length;
      this.particles.push({
        x: 0, y: 0, radius: 0, vx: 0, vy: 0,
        delay: index * 0.11 % 0.52,
        scale: index % 5 === 2 ? 1 : 0.72 + Math.random() * 0.28,
        tilt: Math.random() - 0.5,
        sprite: index % 6,
      });
    }
    for (const [index, item] of this.particles.entries()) {
      const radius = spriteSize * item.scale / 2;
      const initial = item.radius === 0;
      const x = reflow ? (index + 0.5) * spacing : item.x * width / this.width;
      const fromFloor = initial ? 0 : (this.height - item.y - item.radius) / this.height;
      item.x = clamp(x, radius, width - radius);
      item.y = clamp(height - radius - fromFloor * height, radius, height - radius);
      item.radius = radius;
      if (!initial) {
        item.vy *= height / this.height;
        item.vx = reflow ? 0 : item.vx * width / this.width;
      }
    }
    this.width = width;
    this.height = height;
    return { rest, travel: this.travel };
  }

  step(level: number, elapsed: number) {
    const dt = clamp(elapsed, 0, 0.075);
    const gravity = 3.6 * this.height;
    const spacing = this.width / this.particles.length;
    const bouncing = level > 3;
    let moving = bouncing;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      const floor = this.height - p.radius;
      const home = clamp((i + 0.5) * spacing, p.radius, this.width - p.radius);
      const acceleration = (home - p.x) * 4 - p.vx * 2.9;
      p.vx += acceleration * dt;
      p.x += p.vx * dt;
      if (p.x < p.radius || p.x > this.width - p.radius) {
        p.x = clamp(p.x, p.radius, this.width - p.radius);
        p.vx *= -0.6;
      }

      if (p.y >= floor && p.vy >= 0) {
        p.delay -= dt;
        if (bouncing && p.delay <= 0) {
          const amplitude = p.scale === 1 ? 1 : 0.68 + Math.random() * 0.32;
          const lift = this.travel * (level / 100) * amplitude;
          p.vy = -Math.sqrt(2 * gravity * lift);
          p.vx += (Math.random() - 0.5) * spacing * 0.55;
        }
      }
      if (p.y < floor || p.vy < 0) {
        p.y += p.vy * dt + 0.5 * gravity * dt * dt;
        p.vy += gravity * dt;
        if (p.y >= floor) {
          p.y = floor;
          p.vy = 0;
          p.delay = Math.random() * 0.22;
        } else if (p.y <= p.radius) {
          p.y = p.radius;
          p.vy = Math.abs(p.vy) * 0.5;
        }
      }
      if (p.y < floor || Math.abs(p.vx) > 0.5 || Math.abs(home - p.x) > 0.5) moving = true;
    }
    return moving;
  }

  burst(x: number, y: number) {
    const range = Math.min(this.width * 0.55, 340);
    const impulse = this.height * 2.5;
    for (const p of this.particles) {
      const dx = p.x - x;
      const distance = Math.hypot(dx, (p.y - y) / this.height * range * 0.6);
      const strength = Math.max(0, 1 - distance / range);
      if (strength === 0) continue;
      p.vx += Math.sign(dx) * strength * range * 2;
      p.vy = -impulse * (0.5 + strength * 0.5);
      p.delay = 0;
    }
  }
}
