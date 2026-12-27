import { PLATFORM_DOWNLOADS } from "../data/acts";
import { SITE } from "../data/site";
import { BASALT_EASE, BASALT_UI_EASE, ensureGsapPlugins } from "../lib/motion";
import { detectVisitorOS } from "../lib/theme";

function initDownloadControls(): void {
  const os = detectVisitorOS();
  const platform = PLATFORM_DOWNLOADS.find((item) => item.id === os) ?? PLATFORM_DOWNLOADS[0];

  document.querySelectorAll<HTMLElement>("[data-os-download-label]").forEach((label) => {
    label.textContent = `Download for ${platform.label}`;
  });

  document.querySelectorAll<HTMLElement>("[data-detected-os-label]").forEach((label) => {
    label.textContent = platform.label;
  });

  document.querySelectorAll<HTMLElement>("[data-detected-os-name]").forEach((label) => {
    label.textContent = `Download for ${platform.label}`;
  });

  document.querySelectorAll<HTMLElement>("[data-detected-os-detail]").forEach((detail) => {
    detail.textContent = platform.detail;
  });

  document.querySelectorAll<HTMLAnchorElement>("[data-os-download-primary]").forEach((anchor) => {
    anchor.href = platform.href;
  });

  document.querySelectorAll<HTMLElement>("[data-platform-card]").forEach((card) => {
    const detected = card.dataset.platformCard === platform.id;
    card.dataset.detected = detected ? "true" : "false";
    if (detected) card.setAttribute("aria-current", "true");
    else card.removeAttribute("aria-current");
  });

  const copyButton = document.querySelector<HTMLButtonElement>("[data-copy-install]");
  if (!copyButton) return;

  const copyLabel =
    copyButton.querySelector<HTMLElement>("[data-copy-install-label]") ?? copyButton;
  let resetTimer: number | undefined;

  const showCopied = () => {
    copyLabel.textContent = "Copied";
    copyButton.dataset.copied = "true";
    if (resetTimer !== undefined) window.clearTimeout(resetTimer);
    resetTimer = window.setTimeout(() => {
      copyLabel.textContent = "Copy";
      delete copyButton.dataset.copied;
      resetTimer = undefined;
    }, 1800);
  };

  const fallbackCopy = (text: string) => {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    try {
      document.execCommand("copy");
    } catch {
      // Clipboard write is best-effort in restricted environments.
    }
    textarea.remove();
  };

  copyButton.addEventListener("click", () => {
    const command = SITE.installCommand;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(command)
        .then(showCopied)
        .catch(() => {
          fallbackCopy(command);
          showCopied();
        });
      return;
    }
    fallbackCopy(command);
    showCopied();
  });
}

function initMotion(): void {
  const { gsap, SplitText } = ensureGsapPlugins();
  const mm = gsap.matchMedia();

  mm.add("(prefers-reduced-motion: no-preference)", () => {
    const title = document.querySelector<HTMLElement>(".act-hero__title");
    const eyebrow = document.querySelector<HTMLElement>(".act-hero__eyebrow");
    const subtitle = document.querySelector<HTMLElement>(".act-hero__subtitle");
    const actions = document.querySelector<HTMLElement>(".act-hero__actions");
    const telemetry = document.querySelector<HTMLElement>(".act-hero__telemetry");
    const stage = document.querySelector<HTMLElement>(".act-hero__stage");

    const rest = [eyebrow, subtitle, actions, telemetry, stage].filter(
      (element): element is HTMLElement => element instanceof HTMLElement,
    );

    let split: ReturnType<typeof SplitText.create> | null = null;
    let introStarted = false;

    const revealRest = () => {
      if (rest.length === 0) return;
      gsap.from(rest, {
        y: 16,
        opacity: 0,
        duration: 0.5,
        stagger: 0.06,
        ease: BASALT_UI_EASE,
        clearProps: "opacity,transform",
      });
    };

    if (title) {
      split = SplitText.create(title, {
        type: "lines",
        mask: "lines",
        autoSplit: true,
        onSplit: (self) => {
          if (introStarted) return;
          introStarted = true;
          if (self.lines.length === 0) {
            revealRest();
            return;
          }
          return gsap.from(self.lines, {
            yPercent: 110,
            duration: 0.45,
            stagger: 0.06,
            ease: BASALT_EASE,
            onComplete: revealRest,
          });
        },
      });
    } else {
      revealRest();
    }

    const downloadBlock = document.querySelector<HTMLElement>("[data-download-block]");
    let downloadTween: gsap.core.Tween | null = null;
    if (downloadBlock) {
      downloadTween = gsap.fromTo(
        downloadBlock,
        { y: 18, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.42,
          ease: BASALT_UI_EASE,
          scrollTrigger: {
            trigger: downloadBlock,
            start: "top 85%",
            once: true,
          },
        },
      );
    }

    return () => {
      if (split) split.revert();
      if (downloadTween) {
        downloadTween.scrollTrigger?.kill();
        downloadTween.kill();
      }
    };
  });

  mm.add("(prefers-reduced-motion: no-preference) and (min-width: 900px)", () => {
    const frame = document.querySelector<HTMLElement>("[data-hero-frame]");
    const hero = document.querySelector<HTMLElement>(".act-hero");
    if (!frame || !hero) return;

    const tween = gsap.fromTo(
      frame,
      { rotateX: 6.5, scale: 0.975, transformOrigin: "50% 0%" },
      {
        rotateX: 0,
        scale: 1,
        ease: "none",
        scrollTrigger: {
          trigger: hero,
          start: "top top",
          end: "bottom top",
          scrub: 0.4,
          pin: false,
        },
      },
    );

    return () => {
      tween.scrollTrigger?.kill();
      tween.kill();
    };
  });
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
