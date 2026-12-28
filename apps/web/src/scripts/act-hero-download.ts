import { PLATFORM_DOWNLOADS } from "../data/acts";
import { SITE } from "../data/site";
import {
  BASALT_EASE,
  ensureGsapPlugins,
  scheduleScrollRefresh,
} from "../lib/motion";
import { detectVisitorOS } from "../lib/theme";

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
      if (!hero) return;

      const scrubbed: gsap.core.Tween[] = [];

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

      scheduleScrollRefresh();

      return () => {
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
