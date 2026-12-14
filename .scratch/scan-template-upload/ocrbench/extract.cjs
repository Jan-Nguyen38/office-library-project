const fs=require('fs'),path=require('path'),mammoth=require(path.resolve('node_modules/mammoth'));
const out=process.argv[2];const dir='public/templates';
(async()=>{for(const f of fs.readdirSync(dir).filter(f=>f.endsWith('.docx'))){
 const id=path.basename(f,'.docx');
 const html=(await mammoth.convertToHtml({path:path.join(dir,f)})).value;
 const txt=(await mammoth.extractRawText({path:path.join(dir,f)})).value.normalize('NFC');
 fs.writeFileSync(`${out}/gt/${id}.txt`,txt);
 fs.writeFileSync(`${out}/html/${id}.html`,`<!doctype html><meta charset=utf-8><style>body{width:170mm;margin:20mm;font:13pt "Times New Roman",serif;line-height:1.5;color:#000;background:#fff}table{border-collapse:collapse}td,th{border:1px solid #000;padding:4px}</style>${html}`);
 console.log(id, txt.length);
}})();
