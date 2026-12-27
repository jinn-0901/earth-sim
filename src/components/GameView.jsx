import { useEffect, useRef } from "react";
import { GameWorld } from "../engine/GameWorld";

export default function GameView({ city, district, onStatus, onWorldReady }) {
  const canvasRef = useRef(null);
  const worldRef = useRef(null);

  useEffect(() => {
    const world = new GameWorld(canvasRef.current, onStatus);
    worldRef.current = world;
    onWorldReady?.(world);
    const resize = () => world.resize();
    window.addEventListener("resize", resize);
    const keyDown = (event) => {
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)) event.preventDefault();
      world.keys[event.code] = true;
      if (event.code === "KeyE" && !event.repeat) world.toggleVehicle();
    };
    const keyUp = (event) => { world.keys[event.code] = false; };
    window.addEventListener("keydown", keyDown);
    window.addEventListener("keyup", keyUp);
    return () => {
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      world.destroy();
      worldRef.current = null;
    };
  }, [onStatus, onWorldReady]);

  useEffect(() => {
    worldRef.current?.setLocation(city, district);
  }, [city, district]);

  const hold = (code, value) => (event) => {
    event.preventDefault();
    if (worldRef.current) worldRef.current.keys[code] = value;
  };

  const dragRef = useRef(null);
  const onPointerDown = (event) => {
    if (event.target.closest(".touch-controls")) return;
    dragRef.current = { x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event) => {
    if (!dragRef.current || !worldRef.current) return;
    const dx = event.clientX - dragRef.current.x;
    const dy = event.clientY - dragRef.current.y;
    dragRef.current = { x: event.clientX, y: event.clientY };
    worldRef.current.cameraYaw -= dx * 0.006;
    worldRef.current.cameraPitch = Math.max(-0.05, Math.min(0.85, worldRef.current.cameraPitch + dy * 0.004));
  };
  const onPointerUp = () => { dragRef.current = null; };

  return (
    <div className="game-view" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
      <canvas ref={canvasRef} className="game-canvas" aria-label="3D 도시 탐험 화면" />
      <div className="touch-controls">
        <div className="touch-pad">
          <button onPointerDown={hold("KeyW", true)} onPointerUp={hold("KeyW", false)} onPointerLeave={hold("KeyW", false)}>▲</button>
          <div><button onPointerDown={hold("KeyA", true)} onPointerUp={hold("KeyA", false)} onPointerLeave={hold("KeyA", false)}>◀</button><button onPointerDown={hold("KeyS", true)} onPointerUp={hold("KeyS", false)} onPointerLeave={hold("KeyS", false)}>▼</button><button onPointerDown={hold("KeyD", true)} onPointerUp={hold("KeyD", false)} onPointerLeave={hold("KeyD", false)}>▶</button></div>
        </div>
        <button className="touch-action" onClick={() => worldRef.current?.toggleVehicle()}>차량 탑승</button>
      </div>
    </div>
  );
}
