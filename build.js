const fs = require('fs'), d = __dirname + '/', r = f => fs.readFileSync(d + 'src/' + f, 'utf8');
const stage = require('esbuild').buildSync({ entryPoints: [d + 'src/stage.js'], bundle: true, minify: true, format: 'iife', globalName: 'Stage', write: false, target: 'safari16', legalComments: 'eof' }).outputFiles[0].text;
let html = r('template.html').replace('/*FONT*/', () => fs.readFileSync(d + 'node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2').toString('base64'));
for (const [k, v] of Object.entries({ CORE: r('core.js'), MUSIC: r('music.js'), AUTO: r('autochart.js'), STAGE: stage, APP: r('app.js') })) html = html.replace(`/*${k}*/`, () => v.replace(/<\/script/g, '<\\/script'));
fs.writeFileSync(d + 'index.html', html); console.log('index.html', html.length >> 10, 'KB');
