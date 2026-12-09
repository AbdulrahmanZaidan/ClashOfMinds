// Usage (from Back-End): npm i --no-save sharp qrcode jsqr && node database/charades/build.js
//   SITE_URL=https://your-site  (default https://www.clashofminds.net) — the QR codes point here.
//   CHARADES_SRC=<folder>       optional: folder with the designed word cards <dir>/<points>/<n>.png.
//   Without it, existing cards in Front-End/public/wala are reused; categories with "generate": true
//   (or a missing card) get a card rendered from the word text.
// Builds "ولا كلمة" (charades) assets: word cards + QR question cards + seed JSON.
const sharp=require('sharp'),QR=require('qrcode'),jsQR=require('jsqr'),fs=require('fs'),path=require('path');
const SRC=process.env.CHARADES_SRC||'';
const HERE=__dirname, REPO=path.join(HERE,'..','..','..');
const PUB=REPO+'/Front-End/public/wala', SEED=REPO+'/Back-End/database/seed-data';
const BASE=process.env.SITE_URL||'https://www.clashofminds.net';
const W=JSON.parse(fs.readFileSync(path.join(HERE,'words.json'),'utf8'));
const BOX={left:1027,top:867,w:399,h:384};
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;');
async function wordCard(text){
  const blank=await sharp(path.join(HERE,'template-word.png')).composite([{input:{create:{width:1300,height:600,channels:4,background:{r:243,g:233,b:223,alpha:1}}},left:374,top:800}]).png().toBuffer();
  const size=Math.min(230,Math.floor(1250/(text.length*0.62)));
  const svg=Buffer.from(`<svg width="2048" height="2048" xmlns="http://www.w3.org/2000/svg"><text x="1024" y="${1080+size*0.35}" text-anchor="middle" font-family="Segoe UI Black, Arial Black, sans-serif" font-weight="900" font-size="${size}" fill="#F3E9DF" stroke="#4F2B11" stroke-width="${Math.round(size/9)}" paint-order="stroke" stroke-linejoin="round">${esc(text)}</text></svg>`);
  return sharp(blank).composite([{input:svg}]).png().toBuffer();
}
async function qrCard(url){
  const size=BOX.h-24;
  const qr=await QR.toBuffer(url,{errorCorrectionLevel:'H',margin:0,width:size,color:{dark:'#000000',light:'#FFFFFF'}});
  const logo=await sharp(path.join(HERE,'logo.png')).resize(Math.round(size*0.26)).toBuffer();
  const lm=await sharp(logo).metadata();
  const qrl=await sharp(qr).composite([{input:logo,left:Math.round((size-lm.width)/2),top:Math.round((size-lm.height)/2)}]).png().toBuffer();
  const out=await sharp(path.join(HERE,'template-question.png')).composite([
    {input:{create:{width:BOX.w,height:BOX.h,channels:4,background:'#ffffff'}},left:BOX.left,top:BOX.top},
    {input:qrl,left:BOX.left+Math.round((BOX.w-size)/2),top:BOX.top+12}]).png().toBuffer();
  return sharp(out).resize(1600).jpeg({quality:84,mozjpeg:true}).toBuffer();
}
(async()=>{
  let total=0;
  for(const [slug,c] of Object.entries(W)){
    fs.mkdirSync(PUB+'/'+slug,{recursive:true});
    const questions=[];
    for(const pts of ['200','400','600']){
      const list=c.tiers[pts];
      for(let i=0;i<list.length;i++){
        if(!list[i]) continue; // skipped duplicate
        const [ar,en]=list[i]; const n=i+1;
        const id=`${pts}-${n}`;
        const srcCard=SRC&&`${SRC}/${c.dir}/${pts}/${n}.png`, oldCard=`${PUB}/${slug}/${id}.jpg`;
        const wordBuf=c.generate?await wordCard(en):(srcCard&&fs.existsSync(srcCard))?fs.readFileSync(srcCard):fs.existsSync(oldCard)?fs.readFileSync(oldCard):await wordCard(ar);
        await sharp(wordBuf).resize(820).jpeg({quality:80,mozjpeg:true}).toFile(`${PUB}/${slug}/${id}.jpg`);
        const url=`${BASE}/wala/${slug}/${id}.jpg`;
        const q=await qrCard(url);
        fs.writeFileSync(`${PUB}/${slug}/q-${id}.jpg`,q);
        // verify the QR decodes to the right URL
        const {data,info}=await sharp(q).ensureAlpha().raw().toBuffer({resolveWithObject:true});
        const d=jsQR(new Uint8ClampedArray(data),info.width,info.height);
        if(!d||d.data!==url) throw new Error('QR verify failed '+slug+' '+id);
        const k=questions.length+1;
        questions.push({points:+pts,
          q_ar:`ولا كلمة: شخص واحد فقط من الفريق يمسح الباركود ويمثّل الكلمة لفريقه بدون أي كلام`,
          q_en:`Charades card ${k}: only one teammate scans the QR code and acts out the word without speaking`,
          a_ar:ar,a_en:en,q_image:`/wala/${slug}/q-${id}.jpg`,a_image:`/wala/${slug}/${id}.jpg`});
        total++;
      }
    }
    const cover=await wordCard('ولا كلمة');
    await sharp(cover).resize(600).jpeg({quality:85}).toFile(`${PUB}/${slug}/cover.jpg`);
    const data={slug,section:'wala',type:'charades',name_ar:c.name_ar,name_en:c.name_en,
      description_ar:'شخص واحد من الفريق يمسح الباركود ويشوف الكلمة، ويمثّلها لفريقه بالحركات والإشارات بدون كلام. سهل 30 ثانية، متوسط 45 ثانية، صعب 60 ثانية.',
      description_en:'One teammate scans the QR code to see the word and acts it out with gestures only, no talking. Easy 30s, medium 45s, hard 60s.',
      image:`/wala/${slug}/cover.jpg`,questions};
    fs.writeFileSync(`${SEED}/${slug}.json`,JSON.stringify(data,null,2)+'\n');
    console.log(slug,questions.length);
  }
  console.log('total',total,'QR verified');
})().catch(e=>{console.error(e);process.exit(1)});
