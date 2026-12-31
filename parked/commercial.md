# Commercial section (removed Dec 30, 2026, to come back once there are commercials)

`index-with-commercial.html` is the full page as it was. To put the section back in `public/index.html`:

1. Add to both menus (header and phone menu), after Films: `<a href="#commercial">Commercial</a>`
2. Add after the Films section: `<section class="page" data-view="commercial" hidden><div class="in"><h2>Commercial</h2>...</div></section>`
3. Four-item menu sizes: `.top nav a` 13px on desktop, `clamp(9.5px,2.85vw,13px)` on phones, and the same clamp inside `--rh`
4. Mention commercials in `og:description` again and use a link preview image that lists all four (`share-logo-with-commercial.png`, saved under a new file name in `public/`)
