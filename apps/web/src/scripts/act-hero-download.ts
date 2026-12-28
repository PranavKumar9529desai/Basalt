import { PLATFORM_DOWNLOADS } from "../data/acts";
import { SITE } from "../data/site";
import {
  BASALT_EASE,
  ensureGsapPlugins,
  scheduleScrollRefresh,
} from "../lib/motion";
import { detectVisitorOS } from "../lib/theme";

const HERO_FRAME_COUNT = 20;
const HERO_FRAME_PREFIX = "/studio/hero-seq/f";

function heroFrameSource(index: number): string {
  return `${HERO_FRAME_PREFIX}${String(index).padStart(2, "0")}.webp`;
}

function initDownloadControls(): void {
  const os = detectVisitorOS();
  const platform =
    PLATFORM_DOWNLOADS.find((item) => item.id === os) ?? PLATFORM_DOWNLOADS[0];

  document
    .querySelectorAll<HTMLElement>("[data-os-download-label]")
    .forEach((label) => {
      label.textContent = `Download for ${platform.label}`;
    });

  document
    .querySelectorAll<HTMLAnchorElement>("[data-os-download-primary]")
    .forEach((anchor) => {
      anchor.href = platform.href;
    });

  document
    .querySelectorAll<HTMLElement>("[data-platform-link]")
    .forEach((link) => {
      const detected = link.dataset.platformLink === platform.id;
      link.dataset.detected = detected ? "true" : "false";
      if (detected) link.setAttribute("aria-current", "true");
      else link.removeAttribute("aria-current");
    });

  const copyButton = document.querySelector<HTMLButtonElement>(
    "[data-copy-install]",
  );
  if (!copyButton) return;

  const copyLabel =
    copyButton.querySelector<HTMLElement>("[data-copy-install-label]") ??
    copyButton;
  let resetTimer: number | undefined;

  const setFeedback = (text: string, copied: boolean) => {
    copyLabel.textContent = text;
    if (copied) copyButton.dataset.copied = "true";
    else delete copyButton.dataset.copied;
    if (resetTimer !== undefined) window.clearTimeout(resetTimer);
    resetTimer = window.setTimeout(() => {
      copyLabel.textContent = "Copy";
      delete copyButton.dataset.copied;
      resetTimer = undefined;
    }, 1800);
  };

  const fallbackSelectCommand = () => {
    const codeEl = copyButton
      .closest(".act-download__install")
      ?.querySelector<HTMLElement>("code");
    if (codeEl && window.getSelection) {
      const range = document.createRange();
      range.selectNodeContents(codeEl);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
    setFeedback("Press ⌘C", false);
  };

  copyButton.addEventListener("click", () => {
    const command = SITE.installCommand;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(command)
        .then(() => setFeedback("Copied", true))
        .catch(fallbackSelectCommand);
      return;
    }
    fallbackSelectCommand();
  });
}

function initMotion(): void {
  const { gsap, SplitText } = ensureGsapPlugins();
  const mm = gsap.matchMedia();

  mm.add("(prefers-reduced-motion: no-preference)", () => {
    const title = document.querySelector<HTMLElement>(".act-hero__title");
    const fadeItems = gsap.utils.toArray<HTMLElement>("[data-hero-fade]");
    const stage = document.querySelector<HTMLElement>("[data-hero-stage]");
    const trustPillars =
      gsap.utils.toArray<HTMLElement>("[data-trust-pillar]");
    const downloadCta = document.querySelector<HTMLElement>(
      "[data-download-cta]",
    );

    const activeTweens: gsap.core.Animation[] = [];
    let split: ReturnType<typeof SplitText.create> | null = null;
    let introStarted = false;

    const runHeroIntro = (lines?: Element[]) => {
      const tl = gsap.timeline({ defaults: { ease: BASALT_EASE } });

      if (lines && lines.length > 0) {
        tl.from(lines, {
          yPercent: 105,
          duration: 0.7,
          stagger: 0.08,
          clearProps: "transform",
        });
      }

      if (fadeItems.length > 0) {
        tl.from(
          fadeItems,
          {
            y: 22,
            opacity: 0,
            duration: 0.65,
            stagger: 0.08,
            clearProps: "opacity,transform",
          },
          lines && lines.length > 0 ? 0.14 : 0,
        );
      }

      if (stage) {
        tl.from(
          stage,
          {
            y: 28,
            scale: 0.96,
            opacity: 0,
            duration: 0.85,
            clearProps: "opacity,transform",
          },
          lines && lines.length > 0 ? 0.22 : 0.08,
        );
      }

      activeTweens.push(tl);
    };

    if (title) {
      split = SplitText.create(title, {
        type: "lines",
        mask: "lines",
        autoSplit: true,
        onSplit: (self) => {
          if (introStarted) return;
          introStarted = true;
          runHeroIntro(self.lines);
        },
      });
    } else {
      runHeroIntro();
    }

    const jumpedToDownload = () =>
      window.location.hash === "#download";

    const revealElementsImmediately = (targets: HTMLElement[]) => {
      if (targets.length === 0) return;
      gsap.set(targets, { y: 0, opacity: 1, clearProps: "opacity,transform" });
    };

    const isInOrAboveViewport = (el: HTMLElement) =>
      el.getBoundingClientRect().top < window.innerHeight * 0.94;

    if (trustPillars.length > 0) {
      const trustTrigger = trustPillars[0].closest<HTMLElement>(".act-trust") ?? trustPillars[0];
      if (jumpedToDownload() || isInOrAboveViewport(trustTrigger)) {
        revealElementsImmediately(trustPillars);
      } else {
        const tween = gsap.fromTo(
          trustPillars,
          { y: 24, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.65,
            stagger: 0.1,
            ease: BASALT_EASE,
            clearProps: "opacity,transform",
            scrollTrigger: {
              trigger: trustTrigger,
              start: "top 88%",
              once: true,
            },
          },
        );
        activeTweens.push(tween);
      }
    }

    if (downloadCta) {
      if (jumpedToDownload() || isInOrAboveViewport(downloadCta)) {
        revealElementsImmediately([downloadCta]);
      } else {
        const tween = gsap.fromTo(
          downloadCta,
          { y: 24, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.72,
            ease: BASALT_EASE,
            clearProps: "opacity,transform",
            scrollTrigger: {
              trigger: downloadCta,
              start: "top 88%",
              once: true,
            },
          },
        );
        activeTweens.push(tween);
      }
    }

    const onHashChange = () => {
      if (!jumpedToDownload()) return;
      activeTweens.forEach((anim) => {
        if (anim.scrollTrigger) {
          anim.scrollTrigger.kill();
          anim.kill();
        }
      });
      revealElementsImmediately(trustPillars);
      if (downloadCta) revealElementsImmediately([downloadCta]);
    };

    window.addEventListener("hashchange", onHashChange);
    scheduleScrollRefresh();

    return () => {
      window.removeEventListener("hashchange", onHashChange);
      if (split) split.revert();
      activeTweens.forEach((anim) => {
        anim.scrollTrigger?.kill();
        anim.kill();
      });
    };
  });

  mm.add(
    "(prefers-reduced-motion: no-preference) and (min-width: 900px)",
    () => {
      const hero = document.querySelector<HTMLElement>(".act-hero");
      const frame = document.querySelector<HTMLElement>("[data-hero-frame]");
      const header = document.querySelector<HTMLElement>("[data-hero-header]");
      const backdrop = document.querySelector<HTMLElement>(".act-hero__backdrop");
      const canvas = backdrop?.querySelector<HTMLCanvasElement>("[data-hero-canvas]");
      const context = canvas?.getContext("2d") ?? null;
      if (!hero) return;

      const scrubbed: gsap.core.Tween[] = [];
      const disposers: Array<() => void> = [];

      if (frame) {
        const frameTween = gsap.fromTo(
          frame,
          { scale: 0.94, y: 20, rotateX: 10, transformOrigin: "50% 15%" },
          {
            scale: 1,
            y: 0,
            rotateX: 0,
            ease: "none",
            scrollTrigger: {
              trigger: hero,
              start: "top top",
              end: "45% top",
              scrub: 0.6,
              invalidateOnRefresh: true,
            },
          },
        );
        scrubbed.push(frameTween);
      }

      if (header) {
        const headerTween = gsap.fromTo(
          header,
          { y: 0, opacity: 1 },
          {
            y: -20,
            opacity: 0.45,
            ease: "none",
            scrollTrigger: {
              trigger: hero,
              start: "top top",
              end: "55% top",
              scrub: 0.6,
              invalidateOnRefresh: true,
            },
          },
        );
        scrubbed.push(headerTween);
      }

      if (canvas && backdrop && context) {
        const frames: Array<HTMLImageElement | undefined> = new Array(HERO_FRAME_COUNT);
        let currentFrame = 0;
        let started = false;
        let disposed = false;

        const drawCover = (img: HTMLImageElement): boolean => {
          const rect = canvas.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return false;
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const width = Math.max(1, Math.round(rect.width * dpr));
          const height = Math.max(1, Math.round(rect.height * dpr));
          if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
          }
          const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight);
          const drawWidth = img.naturalWidth * scale;
          const drawHeight = img.naturalHeight * scale;
          const offsetX = (width - drawWidth) / 2;
          const offsetY = (height - drawHeight) / 2;
          context.clearRect(0, 0, width, height);
          context.drawImage(img, offsetX, offsetY, drawWidth, drawHeight);
          return true;
        };

        const paintCurrent = (): boolean => {
          const img = frames[currentFrame] ?? frames[0];
          if (!img) return false;
          return drawCover(img);
        };

        const renderFrame = (index: number) => {
          currentFrame = Math.max(0, Math.min(HERO_FRAME_COUNT - 1, index));
          paintCurrent();
        };

        const revealCanvas = () => {
          if (disposed || !started) return;
          if (!paintCurrent()) return;
          canvas.dataset.ready = "true";
          backdrop.dataset.canvasReady = "true";
        };

        for (let index = 0; index < HERO_FRAME_COUNT; index += 1) {
          const img = new Image();
          img.decoding = "async";
          img.onload = () => {
            if (disposed) return;
            frames[index] = img;
            if (!started) {
              if (index !== 0) return;
              started = true;
              revealCanvas();
              return;
            }
            if (index === currentFrame) revealCanvas();
          };
          img.onerror = () => {};
          img.src = heroFrameSource(index);
        }

        const resizeObserver =
          typeof ResizeObserver !== "undefined" ? new ResizeObserver(revealCanvas) : null;
        resizeObserver?.observe(canvas);
        window.addEventListener("resize", revealCanvas);

        disposers.push(() => {
          disposed = true;
          resizeObserver?.disconnect();
          window.removeEventListener("resize", revealCanvas);
          delete canvas.dataset.ready;
          delete backdrop.dataset.canvasReady;
          context.clearRect(0, 0, canvas.width, canvas.height);
        });

        const seq = { frame: 0 };
        const sequenceTween = gsap.to(seq, {
          frame: HERO_FRAME_COUNT - 1,
          snap: "frame",
          ease: "none",
          scrollTrigger: {
            trigger: hero,
            start: "top top",
            end: "55% top",
            scrub: 0.5,
            invalidateOnRefresh: true,
          },
          onUpdate: () => renderFrame(Math.round(seq.frame)),
        });
        scrubbed.push(sequenceTween);
      }

      scheduleScrollRefresh();

      return () => {
        disposers.forEach((dispose) => dispose());
        scrubbed.forEach((tween) => {
          tween.scrollTrigger?.kill();
          tween.kill();
        });
      };
    },
  );
}

function init(): void {
  initDownloadControls();
  initMotion();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
  init();
}
