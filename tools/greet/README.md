# Festival greeting cards
`list.mjs` - festivals, wishes and dates · `page.js` + `art.js` - the painter · `make.mjs [id ...]` - makes `out/<id>.jpg` (card) and `out/<id>-n.jpg` (notification picture); needs Playwright and the fonts named inside.
Saved copies of pictures in `img/` never refresh on phones: a changed picture needs a new id.
After changing `list.mjs`: `node tools/greet/json.mjs` (writes `greetings.json` and the list inside `js/greetings.js`).
