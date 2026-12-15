import { useEffect, useRef, useState } from "react";
import { limitHeight, ParticleField, type BounceScale } from "@/lib/audio-themes";
import { THEMES, type ThemeId } from "@/lib/voice-meter-settings";
import spriteSheet from "@/assets/classroom.webp";

interface CanvasVisualizerProps {
  theme: ThemeId;
  volumeLevel: number;
  isPaused: boolean;
  disableInteractions: boolean;
  limit?: number;
}

export default function CanvasVisualizer({
  theme, volumeLevel, isPaused, disableInteractions, limit,
}: CanvasVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [bounce, setBounce] = useState<BounceScale>();
  const active = useRef({ volumeLevel, isPaused });
  const controls = useRef<{ wake: () => void; burst: (x: number, y: number) => void }>();
  const interactive = !isPaused && !disableInteractions;

  useEffect(() => {
    active.current = { volumeLevel, isPaused };
    controls.current?.wake();
  }, [volumeLevel, isPaused]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const context = canvas.getContext("2d");
    if (!context) return;
    const field = new ParticleField();
    const sheet = new Image();
    const row = THEMES.findIndex((item) => item.id === theme);
    const maxRotation = theme === "balls" ? Math.PI / 6 : Math.PI / 30;
    let width = 0;
    let height = 0;
    let lastFrame = 0;
    let frame: number | null = null;

    const draw = () => {
      context.clearRect(0, 0, width, height);
      if (!sheet.naturalWidth) return;
      const size = sheet.naturalWidth / 6;
      context.fillStyle = "rgba(20, 61, 86, .16)";
      context.beginPath();
      for (const p of field.particles) {
        const shadow = p.radius * (0.28 + 0.45 * p.y / height);
        context.moveTo(p.x + shadow, height - 4);
        context.ellipse(p.x, height - 4, shadow, 3, 0, 0, 2 * Math.PI);
      }
      context.fill();
      for (const p of field.particles) {
        context.save();
        context.translate(p.x, p.y);
        const lean = Math.min(0.5, Math.max(-0.5, p.vx / 280));
        context.rotate((p.tilt + lean) * maxRotation);
        context.drawImage(sheet, p.sprite * size, row * size, size, size,
          -p.radius, -p.radius, 2 * p.radius, 2 * p.radius);
        context.restore();
      }
    };

    const animate = (time: number) => {
      frame = null;
      if (document.hidden || active.current.isPaused) return;
      const elapsed = lastFrame ? (time - lastFrame) / 1000 : 1 / 60;
      lastFrame = time;
      const moving = field.step(active.current.volumeLevel, elapsed);
      draw();
      if (moving) frame = requestAnimationFrame(animate);
    };

    const wake = () => {
      if (active.current.isPaused || document.hidden) {
        if (frame !== null) cancelAnimationFrame(frame);
        frame = null;
      } else if (frame === null && width && height && sheet.naturalWidth) {
        lastFrame = 0;
        frame = requestAnimationFrame(animate);
      }
    };

    const resize = () => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!w || !h) return;
      const scale = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(3_000_000 / (w * h)));
      const pixelsWide = Math.round(w * scale);
      const pixelsHigh = Math.round(h * scale);
      if (w === width && h === height && canvas.width === pixelsWide && canvas.height === pixelsHigh) return;
      width = w;
      height = h;
      canvas.width = pixelsWide;
      canvas.height = pixelsHigh;
      context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
      setBounce(field.resize(width, height));
      draw();
      wake();
    };

    controls.current = {
      wake,
      burst: (x, y) => {
        field.burst(x, y);
        wake();
      },
    };
    sheet.onload = () => { draw(); wake(); };
    sheet.src = spriteSheet;
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", wake);
    return () => {
      controls.current = undefined;
      sheet.onload = null;
      observer.disconnect();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", wake);
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [theme]);

  return (
    <>
      <canvas
        ref={canvasRef}
        className="particle-canvas"
        tabIndex={interactive ? 0 : -1}
        role={interactive ? "button" : "img"}
        aria-label={interactive ? "Bounce the classroom particles" : "Classroom volume visualizer"}
        onClick={(event) => {
          if (!interactive) return;
          const rect = event.currentTarget.getBoundingClientRect();
          controls.current?.burst(event.clientX - rect.left, event.clientY - rect.top);
        }}
        onKeyDown={(event) => {
          if (!interactive || event.repeat || (event.key !== "Enter" && event.key !== " ")) return;
          event.preventDefault();
          const canvas = event.currentTarget;
          controls.current?.burst(canvas.clientWidth / 2, canvas.clientHeight * 0.75);
        }}
      />
      {bounce && limit !== undefined && !isPaused && (
        <div className="limit-line" style={{ bottom: limitHeight(bounce, limit) }} aria-hidden="true">
          <span>{limit}%</span>
        </div>
      )}
    </>
  );
}
