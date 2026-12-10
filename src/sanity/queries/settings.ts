import { defineQuery } from 'next-sanity'

export const settingsQuery = defineQuery(`*[_type == "settings"][0] {
  siteName,
  siteDescription,
  "heroImageUrl": heroImage.asset->url,
  heroTitle,
  heroSubtitle,
  contactEmail,
  contactPhone,
  address,
  socialLinks[] { platform, url },
  "seoDefaults": {
    "metaTitle": seoDefaults.metaTitle,
    "metaDescription": seoDefaults.metaDescription,
    "ogImageUrl": seoDefaults.ogImage.asset->url + "?w=1200&h=630&fit=crop&crop=center&fm=jpg&q=80",
    "ogImageAlt": seoDefaults.ogImage.alt
  }
}`)
