import { useEffect, useRef } from "react";
import * as THREE from "three";

interface ThreeBackgroundProps {
  theme: string;
}

export function ThreeBackground({ theme }: ThreeBackgroundProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (theme === "none" || !theme) return;
    const mount = mountRef.current;
    if (!mount) return;

    // 1. Scene setup
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      55,
      mount.clientWidth / mount.clientHeight,
      0.1,
      1000,
    );
    camera.position.z = 5;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    mount.appendChild(renderer.domElement);

    // Dynamic objects container
    const sceneGroup = new THREE.Group();
    scene.add(sceneGroup);

    // Mouse tracking for parallax
    let mouseX = 0;
    let mouseY = 0;
    let targetX = 0;
    let targetY = 0;

    const onMouseMove = (e: MouseEvent) => {
      const halfW = window.innerWidth / 2;
      const halfH = window.innerHeight / 2;
      mouseX = (e.clientX - halfW) / halfW;
      mouseY = (e.clientY - halfH) / halfH;
    };
    window.addEventListener("mousemove", onMouseMove);

    // Setup Theme Objects
    let updateFn: (time: number) => void = () => {};

    if (theme === "celestial") {
      // ── CELESTIAL HORIZON & MOON ───────────────────────────────────────────
      // Generate organic lunar surface texture
      const canvas = document.createElement("canvas");
      canvas.width = 1024;
      canvas.height = 512;
      const ctx = canvas.getContext("2d")!;

      const grad = ctx.createLinearGradient(0, 0, 0, 512);
      grad.addColorStop(0, "#70757d");
      grad.addColorStop(0.5, "#9398a1");
      grad.addColorStop(1, "#666b73");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 1024, 512);

      // Multi-scale soft craters with rim lighting (no spiderweb radial convergence)
      for (let i = 0; i < 280; i++) {
        const x = Math.random() * 1024;
        const y = Math.random() * 512;
        const r = Math.random() * 14 + 3;

        const cGrad = ctx.createRadialGradient(
          x - r * 0.25,
          y - r * 0.25,
          0,
          x,
          y,
          r,
        );
        cGrad.addColorStop(0, "rgba(42, 45, 50, 0.5)");
        cGrad.addColorStop(0.7, "rgba(55, 58, 64, 0.3)");
        cGrad.addColorStop(1, "rgba(70, 74, 82, 0)");
        ctx.fillStyle = cGrad;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "rgba(220, 226, 235, 0.22)";
        ctx.lineWidth = Math.max(1, r * 0.12);
        ctx.beginPath();
        ctx.arc(x, y, r, Math.PI * 0.75, Math.PI * 1.75);
        ctx.stroke();
      }

      const moonTexture = new THREE.CanvasTexture(canvas);
      moonTexture.wrapS = THREE.RepeatWrapping;
      moonTexture.wrapT = THREE.ClampToEdgeWrapping;

      // Lunar surface at the bottom horizon
      // Equator-aligned orientation: rotate Z so the pole is not facing the camera,
      // which completely eliminates UV polar convergence pinching.
      const moonGeo = new THREE.SphereGeometry(3.6, 96, 96);
      const moonMat = new THREE.MeshStandardMaterial({
        map: moonTexture,
        roughness: 0.85,
        metalness: 0.05,
      });
      const moon = new THREE.Mesh(moonGeo, moonMat);
      moon.position.set(0, -3.9, 0.8);
      moon.rotation.z = Math.PI / 2;
      sceneGroup.add(moon);

      // Starfield with depth
      const starGeo = new THREE.BufferGeometry();
      const starCount = 1400;
      const starPositions = new Float32Array(starCount * 3);
      for (let i = 0; i < starCount * 3; i += 3) {
        starPositions[i] = (Math.random() - 0.5) * 44;
        starPositions[i + 1] = (Math.random() - 0.5) * 44;
        starPositions[i + 2] = -Math.random() * 30 - 2;
      }
      starGeo.setAttribute(
        "position",
        new THREE.BufferAttribute(starPositions, 3),
      );
      const starMat = new THREE.PointsMaterial({
        color: 0xffffff,
        size: 0.055,
        transparent: true,
        opacity: 0.85,
      });
      const stars = new THREE.Points(starGeo, starMat);
      sceneGroup.add(stars);

      // Distant planet / Earth in deep background
      const earthCanvas = document.createElement("canvas");
      earthCanvas.width = 128;
      earthCanvas.height = 128;
      const eCtx = earthCanvas.getContext("2d")!;
      const eGrad = eCtx.createRadialGradient(58, 58, 8, 64, 64, 56);
      eGrad.addColorStop(0, "#5ea2ef");
      eGrad.addColorStop(0.5, "#2a5ba8");
      eGrad.addColorStop(0.85, "#152a4d");
      eGrad.addColorStop(1, "rgba(0,0,0,0)");
      eCtx.fillStyle = eGrad;
      eCtx.fillRect(0, 0, 128, 128);

      const earthTex = new THREE.CanvasTexture(earthCanvas);
      const earthGeo = new THREE.SphereGeometry(0.7, 32, 32);
      const earthMat = new THREE.MeshBasicMaterial({
        map: earthTex,
        transparent: true,
      });
      const earth = new THREE.Mesh(earthGeo, earthMat);
      earth.position.set(-2.2, 1.4, -6);
      sceneGroup.add(earth);

      // Sun & Ambient Lighting
      const sunLight = new THREE.DirectionalLight(0xfff5e6, 2.0);
      sunLight.position.set(4, 5, 3);
      scene.add(sunLight);

      const ambientLight = new THREE.AmbientLight(0x222633, 0.45);
      scene.add(ambientLight);

      updateFn = (time: number) => {
        moon.rotation.x = time * 0.015;
        earth.rotation.y = time * 0.04;
        stars.rotation.y = time * 0.0015;
      };
    } else if (theme === "mountains") {
      // ── MISTY MOUNTAIN HORIZON ─────────────────────────────────────────────
      const mountainCount = 3;
      const mountainMeshes: THREE.Mesh[] = [];

      for (let m = 0; m < mountainCount; m++) {
        const segs = 60;
        const geo = new THREE.PlaneGeometry(16, 6, segs, 1);
        const pos = geo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const y = pos.getY(i);
          if (y > 0) {
            const x = pos.getX(i);
            const peak =
              Math.sin(x * 0.8 + m * 2) * 1.2 + Math.cos(x * 1.5) * 0.6;
            pos.setY(i, y + Math.max(0, peak));
          }
        }
        geo.computeVertexNormals();

        const shade = 0.05 + m * 0.05;
        const mat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(shade, shade * 1.2, shade * 1.4),
          wireframe: false,
          transparent: true,
          opacity: 0.85 - m * 0.15,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(0, -1.5 - m * 0.6, -m * 2.5);
        sceneGroup.add(mesh);
        mountainMeshes.push(mesh);
      }

      // Drifting fog particles
      const fogCount = 180;
      const fogGeo = new THREE.BufferGeometry();
      const fogPos = new Float32Array(fogCount * 3);
      for (let i = 0; i < fogCount * 3; i += 3) {
        fogPos[i] = (Math.random() - 0.5) * 20;
        fogPos[i + 1] = (Math.random() - 0.5) * 4 - 1;
        fogPos[i + 2] = -Math.random() * 8;
      }
      fogGeo.setAttribute("position", new THREE.BufferAttribute(fogPos, 3));
      const fogMat = new THREE.PointsMaterial({
        color: 0xaaccdd,
        size: 0.32,
        transparent: true,
        opacity: 0.25,
      });
      const fog = new THREE.Points(fogGeo, fogMat);
      sceneGroup.add(fog);

      updateFn = (_time: number) => {
        const positions = fogGeo.attributes.position.array as Float32Array;
        for (let i = 0; i < fogCount * 3; i += 3) {
          positions[i] += 0.004;
          if (positions[i] > 10) positions[i] = -10;
        }
        fogGeo.attributes.position.needsUpdate = true;
      };
    }

    // Resize handler
    const onResize = () => {
      if (!mount) return;
      camera.aspect = mount.clientWidth / mount.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(mount.clientWidth, mount.clientHeight);
    };
    window.addEventListener("resize", onResize);

    // Animation loop with visibility throttling
    let animId: number;
    let clock = new THREE.Clock();

    const animate = () => {
      animId = requestAnimationFrame(animate);
      const delta = clock.getElapsedTime();

      // Smooth parallax easing
      targetX += (mouseX - targetX) * 0.05;
      targetY += (mouseY - targetY) * 0.05;
      sceneGroup.rotation.y = targetX * 0.15;
      sceneGroup.rotation.x = -targetY * 0.1;

      updateFn(delta);
      renderer.render(scene, camera);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        cancelAnimationFrame(animId);
      } else {
        clock.start();
        animate();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    animate();

    return () => {
      cancelAnimationFrame(animId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("resize", onResize);
      renderer.dispose();
      if (mount.contains(renderer.domElement)) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, [theme]);

  if (theme === "none" || !theme) return null;

  return (
    <div ref={mountRef} className="absolute inset-0 pointer-events-none z-0" />
  );
}
