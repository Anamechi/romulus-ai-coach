import { Layout } from "@/components/layout/Layout";
import { MetallicHero } from "@/components/home/editorial/MetallicHero";
import { AuthoritySection } from "@/components/home/editorial/AuthoritySection";
import { MethodSection } from "@/components/home/editorial/MethodSection";
import { BookSection } from "@/components/home/editorial/BookSection";
import { ClosingCTA } from "@/components/home/editorial/ClosingCTA";
import { HomeFAQ } from "@/components/home/editorial/HomeFAQ";
import { SEOHead } from "@/components/seo/SEOHead";
import { Helmet } from 'react-helmet-async';

const homepageFAQs = [
  {
    q: "Who is Dr. Deanna Romulus?",
    a: "Dr. Deanna Romulus is an EdD and MBA business systems strategist who works with service-based business owners to build automated revenue systems that produce consistent, predictable income.",
  },
  {
    q: "What is the DDS Framework?",
    a: "The DDS Framework is Dr. Romulus's three-phase methodology, Diagnose, Design, Scale, used to convert inconsistent revenue into a structural, repeatable income system before scaling marketing or team.",
  },
  {
    q: "Who does Dr. Romulus work with?",
    a: "She works with established service-based business owners who need to systematize operations, stabilize cash flow, and build an automation-ready business.",
  },
  {
    q: "What does Systems Before Scale mean?",
    a: "Systems Before Scale means installing the structural systems, offer architecture, delivery, cash flow, and automation, that allow a service business to grow predictably instead of relying on personal effort.",
  },
];

const homepageSchema = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Person",
      "@id": "https://drromulusmba.com/#person",
      "name": "Dr. Deanna Romulus",
      "url": "https://drromulusmba.com",
      "jobTitle": "Business Strategist and Systems Builder",
      "image": "https://drromulusmba.com/dr-deanna-romulus.jpg",
      "description": "Dr. Deanna Romulus, EdD, MBA, is a business strategist and systems builder who helps service-based business owners make revenue predictable through Revenue Architecture.",
      "hasCredential": [
        { "@type": "EducationalOccupationalCredential", "credentialCategory": "degree", "name": "EdD" },
        { "@type": "EducationalOccupationalCredential", "credentialCategory": "degree", "name": "MBA" }
      ],
      "knowsAbout": [
        "Business systems strategy",
        "Revenue architecture",
        "Service business automation",
        "Predictable revenue for service business owners",
        "Business strategy",
        "Offer architecture"
      ],
      "sameAs": [
        "https://www.instagram.com/dr.romulusmba/",
        "https://www.tiktok.com/@dr.romulusmba",
        "https://www.youtube.com/@Dr.DeannaRomulus",
        "https://www.facebook.com/profile.php?id=61571295316337",
        "https://www.threads.com/@dr.romulusmba",
        "https://x.com/DRomulusMBA",
        "https://www.pinterest.com/drromulusmba/",
        "https://www.linkedin.com/in/deannaromulusmba/",
        "https://bsky.app/profile/drromulusmba.bsky.social"
      ]
    },
    {
      "@type": "Organization",
      "@id": "https://drromulusmba.com/#organization",
      "name": "Dr. Deanna Romulus",
      "url": "https://drromulusmba.com",
      "logo": "https://assets.cdn.filesafe.space/FbsFen3DXEum7iMgKC4B/media/69fcc5bffb9074ae035393df.png",
      "founder": { "@id": "https://drromulusmba.com/#person" }
    },
    {
      "@type": "WebSite",
      "@id": "https://drromulusmba.com/#website",
      "url": "https://drromulusmba.com",
      "name": "Dr. Deanna Romulus",
      "publisher": { "@id": "https://drromulusmba.com/#organization" },
      "potentialAction": {
        "@type": "SearchAction",
        "target": "https://drromulusmba.com/blog?q={search_term_string}",
        "query-input": "required name=search_term_string"
      }
    },
    {
      "@type": "WebPage",
      "@id": "https://drromulusmba.com/#webpage",
      "url": "https://drromulusmba.com/",
      "name": "Dr. Deanna Romulus | Business Strategist and Revenue Architecture for Service Business Owners",
      "isPartOf": { "@id": "https://drromulusmba.com/#website" },
      "about": { "@id": "https://drromulusmba.com/#person" },
      "speakable": {
        "@type": "SpeakableSpecification",
        "cssSelector": [".speakable-summary", ".speakable-answer"]
      }
    },
    {
      "@type": "FAQPage",
      "@id": "https://drromulusmba.com/#faq",
      "mainEntity": homepageFAQs.map((f) => ({
        "@type": "Question",
        "name": f.q,
        "acceptedAnswer": { "@type": "Answer", "text": f.a }
      }))
    }
  ]
};

const Index = () => {
  return (
    <Layout>
      <SEOHead
        title="Dr. Deanna Romulus | Predictable Revenue for Service Business Owners"
        description="Steady revenue every month, not just good months. Revenue Architecture for service business owners whose revenue stopped matching what they are capable of."
        canonicalUrl="/"
        ogType="website"
        ogImage="https://drromulusmba.com/og-dr-deanna-romulus-2026.png"
        ogImageAlt="Dr. Deanna Romulus - Systems Before Scale"
      />
      <Helmet>
        <script type="application/ld+json">{JSON.stringify(homepageSchema)}</script>
      </Helmet>
      <MetallicHero />
      <AuthoritySection />
      <MethodSection />
      <BookSection />
      <HomeFAQ faqs={homepageFAQs} />
      <ClosingCTA />
    </Layout>
  );
};

export default Index;
