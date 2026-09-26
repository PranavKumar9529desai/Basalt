import { useEffect, useRef } from "react";
import * as THREE from "three";

interface ThreeBackgroundProps {
  theme: string;
}

export function ThreeBackground({ theme }: ThreeBackgroundProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    // 1. Scene setup
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(55, mount.clientWidth / mount.clientHeight, 0.1, 1000);
    camera.position.z = 5;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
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
      // ── CELESTIAL SPACE & MOON (Inspired by Images 1 & 2) ───────────────────
      // Generate procedural lunar crater texture
      const canvas = document.createElement("canvas");
      canvas.width = 512;
      canvas.height = 256;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#8a8d91";
      ctx.fillRect(0, 0, 512, 256);

      // Random craters
      for (let i = 0; i < 400; i++) {
        const x = Math.random() * 512;
        const y = Math.random() * 256;
        const r = Math.random() * 12 + 2;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(40, 42, 45, 0.4)";
        ctx.fill();

        ctx.beginPath();
        ctx.arc(x - 1, y - 1, r * 0.7, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(180, 185, 190, 0.3)";
        ctx.fill();
      }

      const moonTexture = new THREE.CanvasTexture(canvas);
      moonTexture.wrapS = THREE.RepeatWrapping;
      moonTexture.wrapT = THREE.ClampToEdgeWrapping;

      // Lunar surface at the bottom / foreground
      const moonGeo = new THREE.SphereGeometry(3.5, 64, 64);
      const moonMat = new THREE.MeshStandardMaterial({
        map: moonTexture,
        roughness: 0.9,
        metalness: 0.1,
      });
      const moon = new THREE.Mesh(moonGeo, moonMat);
      moon.position.set(0, -3.8, 1);
      moon.rotation.x = 0.3;
      sceneGroup.add(moon);

      // Starfield
      const starGeo = new THREE.BufferGeometry();
      const starCount = 1200;
      const starPositions = new Float32Array(starCount * 3);
      for (let i = 0; i < starCount * 3; i += 3) {
        starPositions[i] = (Math.random() - 0.5) * 40;
        starPositions[i + 1] = (Math.random() - 0.5) * 40;
        starPositions[i + 2] = -Math.random() * 30 - 2;
      }
      starGeo.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
      const starMat = new THREE.PointsMaterial({
        color: 0xffffff,
        size: 0.06,
        transparent: true,
        opacity: 0.8,
      });
      const stars = new THREE.Points(starGeo, starMat);
      sceneGroup.add(stars);

      // Earth in distant background
      const earthCanvas = document.createElement("canvas");
      earthCanvas.width = 128;
      earthCanvas.height = 128;
      const eCtx = earthCanvas.getContext("2d")!;
      const eGrad = eCtx.createRadialGradient(64, 64, 10, 64, 64, 60);
      eGrad.addColorStop(0, "#4a90e2");
      eGrad.addColorStop(0.6, "#1a365d");
      eGrad.addColorStop(1, "rgba(0,0,0,0)");
      eCtx.fillStyle = eGrad;
      eCtx.fillRect(0, 0, 128, 128);

      const earthTex = new THREE.CanvasTexture(earthCanvas);
      const earthGeo = new THREE.SphereGeometry(0.8, 32, 32);
      const earthMat = new THREE.MeshBasicMaterial({ map: earthTex, transparent: true });
      const earth = new THREE.Mesh(earthGeo, earthMat);
      earth.position.set(-2, 1.2, -6);
      sceneGroup.add(earth);

      // Lighting
      const sunLight = new THREE.DirectionalLight(0xfff8e7, 1.8);
      sunLight.position.set(5, 4, 3);
      scene.add(sunLight);

      const ambientLight = new THREE.AmbientLight(0x222233, 0.4);
      scene.add(ambientLight);

      updateFn = (time: number) => {
        moon.rotation.y = time * 0.02;
        earth.rotation.y = time * 0.05;
        stars.rotation.y = time * 0.002;
      };
    } else if (theme === "mountains") {
      // ── MISTY MOUNTAIN HORIZON (Inspired by Image 0) ────────────────────────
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
            const peak = Math.sin(x * 0.8 + m * 2) * 1.2 + Math.cos(x * 1.5) * 0.6;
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
      const fogCount = 200;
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
        size: 0.35,
        transparent: true,
        opacity: 0.25,
      });
      const fog = new THREE.Points(fogGeo, fogMat);
      sceneGroup.add(fog);

      updateFn = (_time: number) => {
        const positions = fogGeo.attributes.position.array as Float32Array;
        for (let i = 0; i < fogCount * 3; i += 3) {
          positions[i] += 0.005;
          if (positions[i] > 10) positions[i] = -10;
        }
        fogGeo.attributes.position.needsUpdate = true;
      };
    } else if (theme === "aurora") {
      // ── CYBERPUNK AURORA PARTICLE WAVE ──────────────────────────────────────
      const rows = 40;
      const cols = 80;
      const count = rows * cols;
      const geo = new THREE.BufferGeometry();
      const positions = new Float32Array(count * 3);
      const colors = new Float32Array(count * 3);

      const col1 = new THREE.Color("#00f2fe");
      const col2 = new THREE.Color("#4facfe");
      const col3 = new THREE.Color("#6b11ff");

      let idx = 0;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          positions[idx * 3] = (c - cols / 2) * 0.18;
          positions[idx * 3 + 1] = 0;
          positions[idx * 3 + 2] = (r - rows / 2) * 0.18 - 2;

          const lerpVal = c / cols;
          const pointColor = lerpVal < 0.5 ? col1.clone().lerp(col2, lerpVal * 2) : col2.clone().lerp(col3, (lerpVal - 0.5) * 2);
          colors[idx * 3] = pointColor.r;
          colors[idx * 3 + 1] = pointColor.g;
          colors[idx * 3 + 2] = pointColor.b;
          idx++;
        }
      }

      geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));

      const mat = new THREE.PointsMaterial({
        size: 0.08,
        vertexColors: true,
        transparent: true,
        opacity: 0.8,
      });

      const wave = new THREE.Points(geo, mat);
      wave.rotation.x = 0.9;
      wave.position.y = -1;
      sceneGroup.add(wave);

      updateFn = (time: number) => {
        const pos = geo.attributes.position.array as Float32Array;
        let i = 0;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const waveY = Math.sin(c * 0.2 + time * 1.5) * 0.4 + Math.cos(r * 0.25 + time) * 0.3;
            pos[i * 3 + 1] = waveY;
            i++;
          }
        }
        geo.attributes.position.needsUpdate = true;
      };
    } else {
      // ── MINIMAL ZEN STUDIO ──────────────────────────────────────────────────
      const moteCount = 150;
      const moteGeo = new THREE.BufferGeometry();
      const motePos = new Float32Array(moteCount * 3);
      for (let i = 0; i < moteCount * 3; i += 3) {
        motePos[i] = (Math.random() - 0.5) * 12;
        motePos[i + 1] = (Math.random() - 0.5) * 8;
        motePos[i + 2] = (Math.random() - 0.5) * 6;
      }
      moteGeo.setAttribute("position", new THREE.BufferAttribute(motePos, 3));
      const moteMat = new THREE.PointsMaterial({
        color: 0xe2b714,
        size: 0.06,
        transparent: true,
        opacity: 0.4,
      });
      const motes = new THREE.Points(moteGeo, moteMat);
      sceneGroup.add(motes);

      updateFn = (time: number) => {
        const pos = moteGeo.attributes.position.array as Float32Array;
        for (let i = 0; i < moteCount * 3; i += 3) {
          pos[i + 1] += Math.sin(time + pos[i]) * 0.003;
        }
        moteGeo.attributes.position.needsUpdate = true;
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

    // Animation loop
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
    animate();

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("resize", onResize);
      renderer.dispose();
      if (mount.contains(renderer.domElement)) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, [theme]);

  return <div ref={mountRef} className="absolute inset-0 pointer-events-none z-0" />;
}
