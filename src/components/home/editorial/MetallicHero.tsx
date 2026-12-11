import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import "./MetallicHero.css";

const BOOK_URL = "https://drromulusmba.com/book";
const RAS_PATH = "/revenue-architecture-session";
// Her real book (transparent 3D render of the published cover). Never a drawn or generated book.
const BOOK_IMG = "/hero/systems-before-scale-book.webp";

export const MetallicHero = () => {
  const [pre, setPre] = useState(true);
  const rootRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLElement>(null);
  const l1 = useRef<HTMLSpanElement>(null);
  const l2 = useRef<HTMLSpanElement>(null);
  const pt = useRef<HTMLImageElement>(null);
  const glow = useRef<HTMLDivElement>(null);
  const rule = useRef<HTMLDivElement>(null);
  const sl = useRef<HTMLDivElement>(null);
  const sr = useRef<HTMLDivElement>(null);

  // Intro fade once the portrait is ready (with a safety timeout).
  useEffect(() => {
    const go = () => setPre(false);
    const img = pt.current;
    let t1: number | undefined;
    if (img?.complete) t1 = window.setTimeout(go, 60);
    else img?.addEventListener("load", () => window.setTimeout(go, 60), { once: true });
    const t2 = window.setTimeout(go, 1500);
    return () => { window.clearTimeout(t1); window.clearTimeout(t2); };
  }, []);

  // Reveal sections on scroll.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.add("on"); io.unobserve(e.target); }
      }),
      { threshold: 0.18 },
    );
    root.querySelectorAll(".mh-reveal").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  // Scroll-linked motion: transform and opacity only.
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    let ticking = false;
    const frame = () => {
      ticking = false;
      const hero = heroRef.current;
      if (!hero) return;
      const r = hero.getBoundingClientRect();
      const stageH = window.innerHeight - 80;
      const travel = Math.max(r.height - stageH, 1);
      const p = Math.min(Math.max(-r.top / travel, 0), 1);
      const e = p * p * (3 - 2 * p);
      const w = window.innerWidth;
      if (l1.current) { l1.current.style.transform = `translate3d(${-e * w * 0.18}px,${-e * 40}px,0)`; l1.current.style.opacity = String(1 - e * 0.55); }
      if (l2.current) { l2.current.style.transform = `translate3d(${e * w * 0.18}px,${-e * 20}px,0)`; l2.current.style.opacity = String(1 - e * 0.55); }
      if (pt.current) pt.current.style.transform = `scale(${1 + e * 0.05})`;
      if (glow.current) { glow.current.style.transform = `translate(-50%,${38 - e * 14}%) scale(${1 + e * 0.25})`; glow.current.style.opacity = String(0.9 + e * 0.1); }
      if (rule.current) rule.current.style.transform = `scaleX(${Math.min(1, e * 1.6)})`;
      if (sl.current) sl.current.style.transform = `translateY(${-e * 24}px)`;
      if (sr.current) sr.current.style.transform = `translateY(${-e * 24}px)`;
    };
    const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(frame); } };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", frame);
    frame();
    return () => { window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", frame); };
  }, []);

  return (
    <div ref={rootRef} className={`mh${pre ? " pre" : ""}`}>
      <section ref={heroRef} className="mh-hero" aria-label="Dr. Deanna Romulus">
        <div className="mh-stage">
          <div className="mh-glow" ref={glow} />
          <h1 className="mh-name" aria-label="Deanna Romulus">
            <span className="l1" ref={l1} aria-hidden="true">DEANNA</span>
            <span className="l2" ref={l2} aria-hidden="true">ROMULUS</span>
          </h1>
          <img
            className="mh-portrait"
            ref={pt}
            src="/hero/dr-deanna-navy-suit.webp"
            alt="Dr. Deanna Romulus in a navy suit, smiling"
            width={1086}
            height={1346}
            {...({ fetchpriority: "high" } as Record<string, string>)}
          />
          <div className="mh-rule" ref={rule} />
          <div className="mh-side l" ref={sl}>
            <p className="speakable-summary">
              Because your revenue lives in your head instead of a system, <span className="k">Revenue Architecture</span> makes income predictable.
            </p>
            <div className="ctas">
              <Link className="mh-btn main" to={RAS_PATH}>Book the Revenue Architecture Session</Link>
            </div>
            <a className="mh-book-m" href={BOOK_URL}>
              <img src={BOOK_IMG} alt="" width={494} height={640} loading="eager" />
              <span>Get the book: <em>Systems Before Scale&trade;</em></span>
            </a>
          </div>
          <div className="mh-side r" ref={sr}>
            <div className="mh-r-text">
              <p>Business strategist, author of Systems Before Scale&trade;, creator of the DDS Framework&trade;.</p>
              <div className="ctas">
                <a className="mh-btn line" href={BOOK_URL}>Get the book</a>
              </div>
            </div>
            <a className="mh-book" href={BOOK_URL} aria-label="Get the book: Systems Before Scale">
              <img src={BOOK_IMG} alt="Systems Before Scale book by Dr. Deanna Romulus" width={494} height={640} loading="eager" />
            </a>
          </div>
          <div className="mh-grain" />
        </div>
      </section>

      <section className="mh-band" id="ras">
        <div className="mh-wrap mh-reveal">
          <h2>You had a great month.<br /><em>Can you repeat it on purpose?</em></h2>
          <p className="mh-lead">
            Most service business owners cannot say why their best month happened. That is not a discipline problem. It is a structure problem, and structure can be diagnosed.
          </p>
        </div>
      </section>

      <section className="mh-band cream">
        <div className="mh-wrap mh-reveal">
          <h2>Four systems run every business.<br /><em>One of yours is leaking.</em></h2>
          <div className="mh-sys">
            <div><b>Lead Generation</b><small>Strangers become qualified leads.</small></div>
            <div><b>Sales</b><small>Qualified leads become paying clients.</small></div>
            <div><b>Delivery</b><small>Clients get the result, every time.</small></div>
            <div><b>Retention</b><small>Clients stay, return and refer.</small></div>
          </div>
          <p className="mh-note">Not in that order. Which one to fix first is what the session finds.</p>
        </div>
      </section>
    </div>
  );
};
