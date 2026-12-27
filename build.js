const fs = require('fs'), d = __dirname + '/', r = f => fs.readFileSync(d + 'src/' + f, 'utf8');
fs.writeFileSync(d + 'index.html', r('template.html').replace('/*CORE*/', () => r('core.js')).replace('/*APP*/', () => r('app.js')));
