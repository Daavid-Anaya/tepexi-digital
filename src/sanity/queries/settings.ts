import { defineQuery } from 'next-sanity'
import { OG_IMAGE_SUFFIX } from '@/lib/constants'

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
    "ogImageUrl": seoDefaults.ogImage.asset->url + "${OG_IMAGE_SUFFIX}",
    "ogImageAlt": seoDefaults.ogImage.alt
  }
}`)
