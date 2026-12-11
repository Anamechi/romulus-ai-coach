import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import navyEditorial from "@/assets/dr-romulus-navy-editorial.webp";
import navyAvatar from "@/assets/dr-romulus-navy-avatar-portrait.webp";
import "./editorial-hero.css";

export const EditorialHero = () => (
  <section className="editorial-hero">
    <div className="editorial-hero__inner">
      <div className="editorial-hero__stage">
        <h1 className="editorial-hero__name" aria-label="Dr. Deanna Romulus">
          <span className="editorial-hero__given-name" aria-hidden="true">Deanna</span>
          <span aria-hidden="true">Romulus</span>
        </h1>
        <picture className="editorial-hero__photo editorial-hero__photo--field">
          <source media="(max-width: 639px)" srcSet={navyAvatar} width={760} height={1013} />
          <img
            src={navyEditorial}
            width={1440}
            height={810}
            alt="Dr. Deanna Romulus in a navy suit and cream blouse"
            fetchPriority="high"
          />
        </picture>
        <picture className="editorial-hero__photo editorial-hero__photo--overlap" aria-hidden="true">
          <source media="(max-width: 639px)" srcSet={navyAvatar} />
          <img src={navyEditorial} width={1440} height={810} alt="" />
        </picture>
      </div>

      <div className="editorial-hero__intro">
        <div>
          <p className="editorial-hero__eyebrow">Dr. Deanna Romulus, Ed.D., MBA</p>
          <h2 className="editorial-hero__headline">Systems Before Scale™</h2>
          <p className="editorial-hero__role">Business systems strategist for service business owners</p>
        </div>
        <div className="editorial-hero__summary">
          <p className="speakable-summary">
            Dr. Deanna Romulus works with service business owners to build systems for consistent,
            predictable revenue through the DDS Framework™ of Diagnose, Design, and Scale.
          </p>
          <div className="editorial-hero__actions">
            <Button asChild size="lg" className="rounded-none">
              <Link to="/revenue-architecture-session">Work With Me</Link>
            </Button>
            <Button asChild variant="outline" size="lg" className="rounded-none">
              <a href="https://checklist.drromulusmba.com/" target="_blank" rel="noopener noreferrer">
                Get the Checklist
              </a>
            </Button>
          </div>
        </div>
      </div>
    </div>
  </section>
);
