import { describe, expect, it } from "vitest";
import { limitHeight, ParticleField } from "./audio-themes";

describe("classroom particles", () => {
  it("keeps steady bounces under the matching limit and clears it for a louder class", () => {
    for (const [width, height] of [[1280, 410], [1440, 125], [320, 110], [320, 650], [3840, 1660]]) {
      for (const rate of [24, 60, 120]) {
        for (const level of [0, 10, 42, 58, 70, 82, 92, 100]) {
          const field = new ParticleField();
          const scale = field.resize(width, height)!;
          const mark = limitHeight(scale, level);
          expect(mark).toBeGreaterThanOrEqual(20);
          expect(mark).toBeLessThanOrEqual(height - 20);
          let high = 0;
          for (let i = 0; i < rate * 2; i++) {
            field.step(level, 1 / rate);
            for (const p of field.particles) high = Math.max(high, height - p.y + p.radius);
          }
          expect(high).toBeLessThanOrEqual(mark + 0.001);
          if (level >= 10) expect(high).toBeGreaterThan(limitHeight(scale, level - 5));
        }
      }
    }
  });

  it("leaves space between neighboring sprites when the room is quiet", () => {
    const field = new ParticleField();
    for (const [width, height] of [[1280, 395], [320, 490], [820, 120], [1366, 440]]) {
      field.resize(width, height);
      for (let i = 1; i < field.particles.length; i++) {
        const a = field.particles[i - 1];
        const b = field.particles[i];
        expect(b.x - a.x).toBeGreaterThan(a.radius + b.radius);
      }
    }
  });

  it("makes taps at the top of a tall display reach the closest particles", () => {
    const field = new ParticleField();
    field.resize(320, 1000);
    field.burst(0, 0);
    expect(field.step(0, 1 / 60)).toBe(true);
    expect(field.particles[0].y).toBeLessThan(1000 - field.particles[0].radius);
  });

  it("keeps every radius inside the playfield after bursts, frame stalls, rotation and height-only resizes", () => {
    const field = new ParticleField();
    let checked = 0;
    for (const [width, height] of [[1440, 520], [1440, 175], [280, 600], [320, 90], [3840, 2160]]) {
      field.resize(width, height);
      expect(field.particles.length).toBeGreaterThan(5);
      expect(field.particles.length).toBeLessThanOrEqual(42);
      for (let frame = 0; frame < 480; frame++) {
        if (frame % 60 === 0) field.burst(frame % width, height / 2);
        field.step(frame % 101, frame % 70 ? 1 / 60 : 3);
        for (const { x, y, radius } of field.particles) {
          if (!(radius > 0 && x >= radius && x <= width - radius && y >= radius && y <= height - radius)) {
            throw new Error(`Particle escaped ${width} by ${height} at ${x}, ${y}, radius ${radius}`);
          }
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(30_000);
  });

  it("sleeps in silence, responds to a burst, then settles again", () => {
    const field = new ParticleField();
    field.resize(1000, 350);
    expect(field.step(0, 1 / 60)).toBe(false);
    field.burst(500, 240);
    expect(field.step(0, 1 / 60)).toBe(true);
    for (let i = 0; i < 600; i++) field.step(0, 1 / 60);
    expect(field.step(0, 1 / 60)).toBe(false);
  });

  it("makes a louder room bounce higher across refresh rates", () => {
    for (const rate of [24, 60, 120]) {
      const heightAt = (level: number) => {
        const field = new ParticleField();
        field.resize(960, 440);
        let peak = 0;
        for (let i = 0; i < rate * 3; i++) {
          field.step(level, 1 / rate);
          for (const p of field.particles) peak = Math.max(peak, (440 - p.y - p.radius) / (440 - 2 * p.radius));
        }
        return peak;
      };
      expect(heightAt(20)).toBeLessThanOrEqual(0.201);
      expect(heightAt(90)).toBeGreaterThan(0.6);
    }
  });
});
