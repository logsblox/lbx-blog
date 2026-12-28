# Logsblox blog

Static site for the Logsblox blog. It is meant for Cloudflare Pages project `lbx-blog` and the later public URL [https://blog.logsblox.com](https://blog.logsblox.com).

This repository does not use Hashnode.

## Local preview

Needs Node.js 22 or newer. There are no package dependencies.

```sh
npm run dev
```

Then open [http://127.0.0.1:4173/](http://127.0.0.1:4173/). The home page is `/` and the placeholder post is `/posts/hello-logsblox/`.

To preview the production build output:

```sh
npm run build
npm run preview
```

`npm run build` copies `public/` into `dist/`.

## Deploy

GitHub Actions on `main` builds the site and runs Direct Upload:

```sh
npx wrangler pages deploy dist --project-name lbx-blog --branch main --commit-dirty=true
```

The workflow reads these repository secrets:

- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`

If those secrets are missing, the workflow stays in place and deploy cannot run yet. Do not put secret values in this repository.

The Pages project must already exist, or the first successful Wrangler deploy must be allowed to create `lbx-blog`. Custom domain `blog.logsblox.com` and DNS are separate steps. DNS belongs in `logsblox/lbx-infra` as a DNS-only CNAME `blog` → `lbx-blog.pages.dev` with the Cloudflare proxy off. Do not apply that DNS change from this repository.
