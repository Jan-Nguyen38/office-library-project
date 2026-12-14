// tesseract.js with Vietnamese model, one reused worker (as the README recommends)
const fs = require('fs'), path = require('path');
const { createWorker } = require('tesseract.js');
const root = process.argv[2];
(async () => {
  const worker = await createWorker('vie');
  const out = path.join(root, 'out', 'tesseractjs_vie');
  fs.mkdirSync(out, { recursive: true });
  for (const f of fs.readdirSync(path.join(root, 'img')).sort()) {
    const [id, variant] = f.split('.');
    const t0 = Date.now();
    const { data } = await worker.recognize(path.join(root, 'img', f));
    fs.writeFileSync(path.join(out, `${id}.${variant}.txt`), data.text);
    fs.writeFileSync(path.join(out, `${id}.${variant}.time`), String((Date.now() - t0) / 1000));
    console.log('done', f, data.confidence);
  }
  await worker.terminate();
})();
