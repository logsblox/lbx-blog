# Logsblox blog

Static site for the Logsblox blog. Public URLs are [https://logsblox.com/blog](https://logsblox.com/blog) and posts under `/blog`.

This repository is the content source. The marketing Pages project in `logsblox/lbx-saas` copies the built site into its output under `/blog`. Posts stay in this static site. They are not React SPA routes.

## Local preview

Needs Node.js 22 or newer. There are no package dependencies.

```sh
npm run dev
```

Then open [http://127.0.0.1:4173/blog/](http://127.0.0.1:4173/blog/). The home page is `/blog/` and the first post is `/blog/connect-openclaw/`.

To preview the production build output:

```sh
npm run build
npm run preview
```

`npm run build` copies `public/` into `dist/`. Asset links are relative so they keep working when the site is mounted at `/blog`.

## Post thumbnails

Each post on the home page shows a thumbnail from that post's header image.

1. Put the header image in `public/assets/`, for example `public/assets/my-post-header.jpg`.
2. On the post page, use that file as the header image with a relative path such as `../assets/my-post-header.jpg`.
3. On `public/index.html`, add the same file to the post card:

```html
<a class="card card-with-thumb" href="my-post/">
  <img
    class="card-thumb"
    src="assets/my-post-header.jpg"
    alt="Short description of the image"
    width="2048"
    height="1365"
  />
  <div>
    <p class="meta">1 Jan 2027 · Guide</p>
    <h2>Post title</h2>
    <p>One-line summary.</p>
  </div>
</a>
```

Set `width` and `height` to the image's real pixel size so the list does not shift while the image loads. The home page crops the thumbnail with `object-fit: cover` and keeps the image's aspect ratio. On a narrow screen the thumbnail stacks above the title. On a wider screen it sits beside the text.

## Publish

A push to `main` builds the site. After merging a post, wait for that build to pass, then run the `lbx-saas` **Deploy blog** workflow. The post is not live until that run finishes.

```sh
gh workflow run deploy-blog.yml --repo logsblox/lbx-saas --ref main
```

That deploy checks out `lbx-saas` `main`, copies the blog commit whose build passed, and publishes the marketing Cloudflare Pages site. It does not deploy docs, database migrations, or Supabase functions.

Pull requests do not publish. Forks cannot start the deploy. This repository stores no token for `lbx-saas`.

If the `main` build is missing, still running, or did not pass, **Deploy blog** fails and does not publish that commit.

`lbx-saas` copies this repository during its own `main` deploy as well:

```sh
# in lbx-saas, after the marketing Vite build
# clone or reuse lbx-blog, then:
npm run build
# copy lbx-blog/dist into the marketing dist/blog directory
```

Canonical URLs:

- Home: `https://logsblox.com/blog`
- First post: `https://logsblox.com/blog/connect-openclaw`

The marketing build adds the new post to the published sitemap and drops posts that are no longer in this repository.

Do not put Cloudflare secret values in this repository. The marketing Pages deploy uses the Cloudflare secrets already stored in `lbx-saas`.
