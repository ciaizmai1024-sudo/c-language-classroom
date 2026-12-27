// 萌宠舞台：一块 Canvas，造型全部由 petSprite.mjs 的纯代码画出来（无外部素材、无 Phaser）。
// 30FPS / 静态两种模式；标签页隐藏或用户暂停时不跑 RAF；组件卸载一定 cancelAnimationFrame。
import { useEffect, useRef, useState } from "react";
import { SCENE, drawPet, drawRoom } from "./petSprite.mjs";

export type PetPose =
  | "egg"
  | "idle"
  | "walk"
  | "eat"
  | "sleep"
  | "happy"
  | "sad"
  | "train"
  | "evolve";

interface PetCanvasProps {
  species: string;
  stage?: number;
  pose?: PetPose;
  facing?: 1 | -1;
  house?: string;
  showRoom?: boolean;
  mode?: "fps30" | "static";
  paused?: boolean;
  label?: string;
  width?: number;
}

function stageSize(width: number) {
  const c = Math.max(2, Math.floor(width / SCENE.w));
  return { cell: c, w: c * SCENE.w, h: c * SCENE.h };
}

export function PetCanvas({
  species,
  stage = 1,
  pose = "idle",
  facing = 1,
  house = "nest",
  showRoom = true,
  mode = "fps30",
  paused = false,
  label = "宠物",
  width = 384,
}: PetCanvasProps) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const look = useRef({ species, stage, pose, facing, house, showRoom });
  useEffect(() => {
    look.current = { species, stage, pose, facing, house, showRoom };
  }, [species, stage, pose, facing, house, showRoom]);
  const [hidden, setHidden] = useState(false);
  const size = stageSize(width);
  const frozen = hidden || paused;

  useEffect(() => {
    const canvasEl = canvas.current;
    const ctx = canvasEl?.getContext("2d");
    if (!canvasEl || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const { cell } = stageSize(width);
    canvasEl.width = cell * SCENE.w * dpr;
    canvasEl.height = cell * SCENE.h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;

    let tick = 0;
    const render = () => {
      const l = look.current;
      ctx.clearRect(0, 0, cell * SCENE.w, cell * SCENE.h);
      if (l.showRoom) drawRoom(ctx, { house: l.house, cell });
      drawPet(ctx, {
        species: l.species,
        stage: l.stage,
        pose: l.pose,
        facing: l.facing,
        frame: mode === "fps30" && !frozen ? tick : 0,
        cell,
        x: Math.round(SCENE.w / 2),
        y: SCENE.ground,
      });
    };

    render();
    if (mode !== "fps30" || frozen) return;

    let raf = 0;
    let prev = performance.now();
    let acc = 0;
    const STEP = 1000 / 30;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      acc += Math.min(250, now - prev);
      prev = now;
      if (acc < STEP) return;
      acc %= STEP;
      tick += 1;
      render();
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [mode, width, frozen, pose, species, stage, facing, house, showRoom]);

  useEffect(() => {
    const onChange = () => setHidden(document.hidden);
    onChange();
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);

  return (
    <div className="cw-stage">
      <canvas
        ref={canvas}
        className="cw-canvas"
        style={{ width: size.w, height: size.h }}
        aria-label={`${label}，当前状态 ${pose}${frozen ? "（动画已暂停）" : ""}`}
      />
      <p className="cw-stage-note muted">
        {frozen
          ? hidden
            ? "标签页隐藏，动画已暂停"
            : "动画已暂停"
          : mode === "static"
            ? "静态渲染（不跑动画循环）"
            : "30 FPS 动画"}
      </p>
    </div>
  );
}
