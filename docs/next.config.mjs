import nextra from 'nextra'

const withNextra = nextra({
  search: {
    codeblocks: false
  }
})

// Served as a static site; on GitHub Pages under /<repo>, set by the build.
const basePath = process.env.DOCS_BASE_PATH ?? ''
const siteUrl = process.env.DOCS_SITE_URL ?? 'http://localhost:3000'

export default withNextra({
  reactStrictMode: true,
  output: 'export',
  trailingSlash: true,
  basePath,
  images: { unoptimized: true },
  env: { NEXT_PUBLIC_BASE_PATH: basePath, NEXT_PUBLIC_SITE_URL: siteUrl }
})
