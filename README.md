# Logsblox blog

Static site for the Logsblox blog. Public URLs are [https://logsblox.com/blog](https://logsblox.com/blog) and posts under `/blog`.

This repository is the content source. The marketing Pages project in `logsblox/lbx-saas` copies the built site into its output under `/blog`. Posts stay in this static site. They are not React SPA routes.

## Local preview

Needs Node.js 22 or newer. There are no package dependencies.

```sh
npm run dev
```

Then open [http://127.0.0.1:4173/blog/](http://127.0.0.1:4173/blog/). The home page is `/blog/` and the placeholder post is `/blog/hello-logsblox/`.

To preview the production build output:

```sh
npm run build
npm run preview
```

`npm run build` copies `public/` into `dist/`. Asset links are relative so they keep working when the site is mounted at `/blog`.

## Publish

GitHub Actions in this repository builds the site. `lbx-saas` copies that build into the marketing Pages output:

```sh
# in lbx-saas, after the marketing Vite build
# clone or reuse lbx-blog, then:
npm run build
# copy lbx-blog/dist into the marketing dist/blog directory
```

Canonical URLs:

- Home: `https://logsblox.com/blog`
- Placeholder post: `https://logsblox.com/blog/hello-logsblox`

Do not put Cloudflare secret values in this repository. Marketing deploys use the existing `lbx-saas` Pages workflow.
