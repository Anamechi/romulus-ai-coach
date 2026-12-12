import { Helmet } from 'react-helmet-async';

const BASE_URL = "https://drromulusmba.com";
const SITE_NAME = "Dr. Deanna Romulus";

// Organization Schema - for site-wide use
export function OrganizationSchema() {
  const schema = {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${BASE_URL}/#organization`,
    "name": SITE_NAME,
    "url": BASE_URL,
    "logo": `https://assets.cdn.filesafe.space/FbsFen3DXEum7iMgKC4B/media/69fcc5bffb9074ae035393df.png`,
    "description": "Revenue Architecture: business strategy and systems that make revenue predictable for service-based business owners, by Dr. Deanna Romulus",
    "founder": {
      "@type": "Person",
      "name": "Dr. Deanna Romulus",
      "jobTitle": "Business Strategist and Systems Builder"
    },
    "sameAs": [
      "https://www.linkedin.com/in/deannaromulusmba/"
    ],
    "contactPoint": {
      "@type": "ContactPoint",
      "contactType": "customer service",
      "url": `${BASE_URL}/contact`
    }
  };

  return (
    <Helmet>
      <script type="application/ld+json">{JSON.stringify(schema)}</script>
    </Helmet>
  );
}

// WebSite Schema - for homepage
export function WebSiteSchema() {
  const schema = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${BASE_URL}/#website`,
    "name": SITE_NAME,
    "url": BASE_URL,
    "description": "Business strategy, systems, and Revenue Architecture that make revenue predictable for service-based business owners",
    "publisher": {
      "@type": "Organization",
      "@id": `${BASE_URL}/#organization`,
      "name": SITE_NAME
    },
    "potentialAction": {
      "@type": "SearchAction",
      "target": `${BASE_URL}/blog?search={search_term_string}`,
      "query-input": "required name=search_term_string"
    }
  };

  return (
    <Helmet>
      <script type="application/ld+json">{JSON.stringify(schema)}</script>
    </Helmet>
  );
}

// Article Schema
interface ArticleSchemaProps {
  title: string;
  description: string;
  slug: string;
  imageUrl?: string;
  publishedAt?: string;
  updatedAt?: string;
  author?: {
    name: string;
    credentials?: string;
    bio?: string;
  };
  speakableSummary?: string;
}

export function ArticleSchema({
  title,
  description,
  slug,
  imageUrl,
  publishedAt,
  updatedAt,
  author,
  speakableSummary,
}: ArticleSchemaProps) {
  const articleSchema = {
    "@context": "https://schema.org",
    "@type": "Article",
    "headline": title,
    "description": description,
    "image": imageUrl,
    "datePublished": publishedAt,
    "dateModified": updatedAt || publishedAt,
    "author": author ? {
      "@type": "Person",
      "name": author.name,
      "jobTitle": author.credentials,
      "description": author.bio
    } : {
      "@type": "Person",
      "name": "Dr. Deanna Romulus"
    },
    "publisher": {
      "@type": "Organization",
      "name": SITE_NAME,
      "logo": {
        "@type": "ImageObject",
        "url": `https://assets.cdn.filesafe.space/FbsFen3DXEum7iMgKC4B/media/69fcc5bffb9074ae035393df.png`
      }
    },
    "mainEntityOfPage": {
      "@type": "WebPage",
      "@id": `${BASE_URL}/blog/${slug}`
    }
  };

  // Enhanced speakable schema with URL, class selectors, and xpath
  const speakableSchema = speakableSummary ? {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": `${BASE_URL}/blog/${slug}`,
    "speakable": {
      "@type": "SpeakableSpecification",
      "cssSelector": [".speakable-content", ".speakable-summary"],
      "xpath": [
        "/html/body//div[contains(@class,'speakable-content')]",
        "/html/body//div[contains(@class,'speakable-summary')]"
      ]
    }
  } : null;

  return (
    <Helmet>
      <script type="application/ld+json">{JSON.stringify(articleSchema)}</script>
      {speakableSchema && (
        <script type="application/ld+json">{JSON.stringify(speakableSchema)}</script>
      )}
    </Helmet>
  );
}

// FAQ Page Schema
interface FAQItem {
  question: string;
  answer: string;
}

interface FAQSchemaProps {
  faqs: FAQItem[];
}

export function FAQSchema({ faqs }: FAQSchemaProps) {
  const schema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "mainEntity": faqs.map(faq => ({
      "@type": "Question",
      "name": faq.question,
      "acceptedAnswer": {
        "@type": "Answer",
        "text": faq.answer
      }
    }))
  };

  return (
    <Helmet>
      <script type="application/ld+json">{JSON.stringify(schema)}</script>
    </Helmet>
  );
}

// Single FAQ Schema (for detail pages)
interface SingleFAQSchemaProps {
  question: string;
  answer: string;
  slug: string;
  speakableAnswer?: string;
}

export function SingleFAQSchema({ question, answer, slug, speakableAnswer }: SingleFAQSchemaProps) {
  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "mainEntity": [{
      "@type": "Question",
      "name": question,
      "acceptedAnswer": {
        "@type": "Answer",
        "text": answer
      }
    }]
  };

  // Enhanced speakable schema with URL, class selectors, and xpath
  const speakableSchema = speakableAnswer ? {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": `${BASE_URL}/faq/${slug}`,
    "speakable": {
      "@type": "SpeakableSpecification",
      "cssSelector": [".speakable-answer"],
      "xpath": ["/html/body//div[contains(@class,'speakable-answer')]"]
    }
  } : null;

  return (
    <Helmet>
      <script type="application/ld+json">{JSON.stringify(faqSchema)}</script>
      {speakableSchema && (
        <script type="application/ld+json">{JSON.stringify(speakableSchema)}</script>
      )}
    </Helmet>
  );
}

// Breadcrumb Schema
interface BreadcrumbItem {
  name: string;
  url: string;
}

interface BreadcrumbSchemaProps {
  items: BreadcrumbItem[];
}

export function BreadcrumbSchema({ items }: BreadcrumbSchemaProps) {
  const schema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": items.map((item, index) => ({
      "@type": "ListItem",
      "position": index + 1,
      "name": item.name,
      "item": item.url.startsWith('http') ? item.url : `${BASE_URL}${item.url}`
    }))
  };

  return (
    <Helmet>
      <script type="application/ld+json">{JSON.stringify(schema)}</script>
    </Helmet>
  );
}

// Service/Course Schema
interface ServiceSchemaProps {
  name: string;
  description: string;
  url: string;
  provider?: string;
}

export function ServiceSchema({ name, description, url, provider = SITE_NAME }: ServiceSchemaProps) {
  const schema = {
    "@context": "https://schema.org",
    "@type": "Service",
    "name": name,
    "description": description,
    "url": url.startsWith('http') ? url : `${BASE_URL}${url}`,
    "provider": {
      "@type": "Organization",
      "name": provider
    }
  };

  return (
    <Helmet>
      <script type="application/ld+json">{JSON.stringify(schema)}</script>
    </Helmet>
  );
}

// Person Schema (for About page)
export function PersonSchema() {
  const schema = {
    "@context": "https://schema.org",
    "@type": "Person",
    "@id": `${BASE_URL}/#person`,
    "name": "Dr. Deanna Romulus, MBA",
    "jobTitle": [
      "Business Strategist",
      "Systems Builder",
      "Revenue Architect",
      "Certified AI Consultant"
    ],
    "description": "Dr. Deanna Romulus, EdD, MBA, is a business strategist and systems builder who helps service-based business owners make revenue predictable through Revenue Architecture.",
    "url": `${BASE_URL}/about`,
    "image": `${BASE_URL}/dr-deanna-romulus.jpg`,
    "knowsAbout": [
      "Revenue Architecture",
      "Predictable revenue for service business owners",
      "Business strategy",
      "Business systems",
      "Lead generation systems",
      "Sales systems",
      "Client retention systems",
      "Business automation",
      "AI implementation for service businesses"
    ],
    "hasCredential": [
      {
        "@type": "EducationalOccupationalCredential",
        "credentialCategory": "Doctorate",
        "name": "Doctor of Education (EdD) in Educational Leadership"
      },
      {
        "@type": "EducationalOccupationalCredential",
        "credentialCategory": "Master's Degree",
        "name": "International Master of Business Administration (MBA)"
      },
      {
        "@type": "EducationalOccupationalCredential",
        "credentialCategory": "Certificate",
        "name": "Adult Organizational Development"
      },
      {
        "@type": "EducationalOccupationalCredential",
        "credentialCategory": "Bachelor's Degree",
        "name": "Bachelor of Science in Fashion Design and Marketing"
      }
    ],
    "alumniOf": [
      {
        "@type": "EducationalOrganization",
        "name": "University of Phoenix"
      },
      {
        "@type": "EducationalOrganization",
        "name": "Keller Graduate School of Management"
      }
    ],
    "hasOccupation": {
      "@type": "Occupation",
      "name": "Business Consultant",
      "occupationLocation": {
        "@type": "Country",
        "name": "United States"
      },
      "description": "Business strategy and systems that make revenue predictable for service-based business owners"
    },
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
    ],
    "worksFor": {
      "@type": "Organization",
      "@id": `${BASE_URL}/#organization`,
      "name": SITE_NAME
    }
  };

  return (
    <Helmet>
      <script type="application/ld+json">{JSON.stringify(schema)}</script>
    </Helmet>
  );
}
