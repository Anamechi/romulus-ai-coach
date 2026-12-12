import { Button } from "@/components/ui/button";
import { BlueprintGrid } from "./BlueprintGrid";
import workWithMeImage from "@/assets/dr-deanna-navy-suit-standing.webp";

export const ClosingCTA = () => {
  return (
    <section className="relative overflow-hidden" style={{ backgroundColor: "#E6B840" }}>
      <BlueprintGrid color="#1A1A2E" opacity={0.12} size={48} />
      <div className="container mx-auto px-6 lg:px-12 py-24 lg:py-36 relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-16 items-center max-w-6xl mx-auto">
        <div className="w-full max-w-md mx-auto lg:max-w-none">
          <img
            src={workWithMeImage}
            alt="Dr. Deanna Romulus, EdD, MBA, standing in her office in a navy suit"
            width={1200}
            height={1800}
            loading="lazy"
            className="w-full aspect-[4/5] lg:aspect-[2/3] object-cover object-top"
            style={{ border: "2px solid #1A1A2E" }}
          />
        </div>
        <div className="max-w-3xl mx-auto text-center lg:text-left">
          <p
            className="uppercase mb-6"
            style={{
              color: "#1A1A2E",
              letterSpacing: "0.3em",
              fontSize: "0.75rem",
            }}
          >
            Next Step
          </p>
          <div
            className="h-px w-16 mx-auto lg:mx-0 mb-10"
            style={{ backgroundColor: "#1A1A2E" }}
            aria-hidden="true"
          />
          <h2
            className="font-normal leading-[1.15] mb-12"
            style={{
              color: "#1A1A2E",
              fontSize: "clamp(2rem, 4vw, 3rem)",
              letterSpacing: "-0.005em",
            }}
          >
            If your business feels harder than it should, it is not you. It is the structure<span style={{ color: "#1A1A2E" }}>.</span>
          </h2>
          <div className="flex flex-col sm:flex-row gap-4 justify-center lg:justify-start">
            <Button
              asChild
              size="lg"
              className="rounded-none h-auto px-8 py-4 text-base"
              style={{ backgroundColor: "#1A1A2E", color: "#E6B840", border: "2px solid #1A1A2E" }}
            >
              <a href="https://checklist.drromulusmba.com/" target="_blank" rel="noopener noreferrer">
                Get the Checklist
              </a>
            </Button>
            <Button
              asChild
              size="lg"
              className="rounded-none h-auto px-8 py-4 text-base"
              style={{ backgroundColor: "transparent", color: "#1A1A2E", border: "2px solid #1A1A2E" }}
            >
              <a href="/revenue-architecture-session">Work With Me</a>
            </Button>
          </div>
        </div>
        </div>
      </div>
    </section>
  );
};
