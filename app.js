(() => {
 'use strict';
 const $ = s => document.querySelector(s), esc = x => String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const storage={get(k){try{return localStorage.getItem(k)}catch{return null}},set(k,v){try{localStorage.setItem(k,v)}catch{}}};
 const data=window.SITE_CONTENT;
 let lang=storage.get('xl-language')==='en'?'en':'zh',slide=0,featuredSlide=0,paused=matchMedia('(prefers-reduced-motion: reduce)').matches,hover=false,route='',galleryKey='',gallerySort='default',galleryJump=false,lightboxPhotoId='',timer,featuredTimer;
 const t=x=>typeof x==='object'&&x!==null?(x[lang]||x.zh||x.en||''):x||'';
 const tr=(z,e)=>lang==='zh'?z:e;
 const safeUrl=(u,image=false)=>{u=String(u||'');if(image&&/^data:image\/(jpeg|png|webp);base64,/i.test(u))return u;if(image&&/^assets\/[a-zA-Z0-9_./-]+$/.test(u)&&!u.includes('..'))return u;try{const n=new URL(u);return ['https:','http:'].includes(n.protocol)?n.href:''}catch{return ''}};
 async function requestJson(endpoint,options={},allowMissing=false){
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),8000);
  try{
   const response=await fetch(endpoint,{...options,signal:controller.signal});
   // Photo counters are created by the first vote.
   if(allowMissing&&response.status===404&&(await response.json()).error==='Key not found')return null;
   if(!response.ok)throw Error(`HTTP ${response.status}`);
   return await response.json();
  }finally{clearTimeout(timeout)}
 }
 // Keep the last verified Worker count separate from the new daily-unique series.
 const {visitorOrigin,previousVisitors}=data.stats;
 const countKey='xl-daily-visitor-total';
 const cachedCount=Number(storage.get(countKey));
 let dailyTotal=Number.isSafeInteger(cachedCount)&&cachedCount>0?cachedCount:0;
 let countConfirmed=false;
 function updateVisitors(){
  const el=$('#visits');
  if(location.origin!==visitorOrigin)return;
  el.hidden=false;
  const count=previousVisitors+dailyTotal;
  $('#visitor-label').textContent=tr('累计访客','Total visitors');
  $('#visit-count').textContent=count.toLocaleString(lang)+(countConfirmed?'':'+');
  el.title=countConfirmed
   ?tr(`含历史访客 ${previousVisitors}，此后按日去重累计`,`Includes ${previousVisitors} earlier visitors plus daily unique visitors since migration`)
   :tr('上次确认的累计访客数','Last confirmed visitor count');
 }
 async function countVisitor(){
  if(location.origin!==visitorOrigin)return;
  try{
   const result=await requestJson('https://cdn.busuanzi.cc/api.php',{
    method:'POST',credentials:'omit',referrerPolicy:'origin',
    body:JSON.stringify({url:visitorOrigin+'/',referrer:''})
   });
   const value=result.busuanzi_site_uv;
   if(!/^\d+$/.test(String(value))||!Number.isSafeInteger(Number(value)+previousVisitors))return;
   dailyTotal=Number(value);
   countConfirmed=true;
   storage.set(countKey,String(dailyTotal));
   updateVisitors();
  }catch{
   // Keep the last confirmed minimum visible on a slow or unavailable network.
  }
 }
 function updateFooter(){
  $('#footer-heading').textContent=tr('友情链接','Useful links');
  $('#lab-link').textContent=tr('大眼睛实验室','BIGEYE Laboratory');
  $('#thu-link').textContent=tr('清华大学','Tsinghua University');
  $('#back-top span').textContent=tr('回到顶部','Back to top');
  updateVisitors();
 }
 // A pair of atomic counters avoids overwriting concurrent votes with a read/modify/write.
 const likes={...data.stats.previousLikes};
 const likedKey=id=>'xl-photo-liked-'+id;
 const likedPhotos=new Set(data.photos.filter(p=>storage.get(likedKey(p.id))==='1').map(p=>p.id));
 const likeReads=new Map(),savingLikes=new Set();
 const canVote=location.origin===visitorOrigin;
 async function photoCounter(id,event,action='get'){
  const key='liuxiang_thu_gallery_v1_'+id+'_'+event;
  const url=data.stats.photoCounter+'/'+action+'/'+encodeURIComponent(key);
  const result=await requestJson(url,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'},action==='get');
  if(result===null&&action==='get')return 0;
  if(result.key!==key||!/^\d+$/.test(String(result.value))||!Number.isSafeInteger(+result.value))throw Error('Invalid counter response');
  return Number(result.value);
 }
 function updateLike(id){
  const liked=likedPhotos.has(id);
  document.querySelectorAll(`[data-like="${CSS.escape(id)}"]`).forEach(b=>{
   b.disabled=savingLikes.has(id);
   b.classList.toggle('liked',liked);
   b.setAttribute('aria-pressed',String(liked));
   b.setAttribute('aria-label',likeLabel(liked));
   b.querySelector('.heart').textContent=liked?'♥':'♡';
   b.querySelector('[data-like-count]').textContent=(likes[id]||0).toLocaleString();
  });
 }
 function applyCounts(id,counts){
  likes[id]=(data.stats.previousLikes[id]||0)+Math.max(0,counts.add-counts.remove);
  updateLike(id);
 }
 function readLike(id){
  if(!likeReads.has(id)){
   const pending=(async()=>{
    const add=await photoCounter(id,'add');
    const remove=add?await photoCounter(id,'remove'):0;
    const counts={add,remove};
    applyCounts(id,counts);
    return counts;
   })();
   likeReads.set(id,pending);
   pending.catch(()=>likeReads.delete(id));
  }
  return likeReads.get(id);
 }
 const buttonsLoaded=()=>[...document.querySelectorAll('#main [data-like]')].every(b=>likeReads.has(b.dataset.like));
 async function loadLikes(){
  if(!canVote)return;
  const current=galleryKey;
  const buttons=[...document.querySelectorAll('#main [data-like]')];
  async function next(){
   while(buttons.length&&route==='photography'&&current===galleryKey){
    const id=buttons.shift().dataset.like;
    try{await readLike(id)}catch{/* The archived total remains available. */}
   }
  }
  await Promise.all([next(),next(),next()]);
  if(route==='photography'&&current===galleryKey&&gallerySort==='likes'&&buttonsLoaded())render();
 }
 async function likePhoto(id){
  if(!canVote){toast(tr('请打开正式网站点赞','Open the live site to like photos'));return}
  if(savingLikes.has(id))return;
  savingLikes.add(id);
  updateLike(id);
  try{
   const counts=await readLike(id);
   const liked=!likedPhotos.has(id),event=liked?'add':'remove';
   counts[event]=await photoCounter(id,event,'hit');
   if(liked)likedPhotos.add(id);else likedPhotos.delete(id);
   storage.set(likedKey(id),liked?'1':'0');
   applyCounts(id,counts);
   toast(liked?tr('谢谢你的爱心','Thank you for the love'):tr('已取消爱心','Like removed'));
  }catch{
   likeReads.delete(id);
   toast(tr('暂时无法更新爱心，请稍后重试','Unable to update the like right now'));
  }finally{
   savingLikes.delete(id);
   updateLike(id);
  }
 }
 window.addEventListener('storage',e=>{
  if(!e.key?.startsWith('xl-photo-liked-'))return;
  const id=e.key.slice('xl-photo-liked-'.length);
  if(e.newValue==='1')likedPhotos.add(id);else likedPhotos.delete(id);
  likeReads.delete(id);
  updateLike(id);
  if(canVote&&route==='photography')readLike(id).catch(()=>{});
 });
 function link(u,label){
  const href=safeUrl(u);
  if(!href)return '';
  // Keep the arrow with the final word when a paper title wraps.
  const split=label.lastIndexOf(' ')+1;
  return `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label.slice(0,split))}<span class="link-end">${esc(label.slice(split))}</span></a>`;
 }
 const authorKey=()=>`<p class="author-key"><span><sup>*</sup> ${tr('同等贡献','Equal contribution')}</span><span><sup>†</sup> ${tr('通讯作者','Corresponding author')}</span></p>`;
 function authors(p){
  if(!p.authors.length)return '';
  const names=p.authors.map(a=>{
   const name=a.name==='Xiang Liu'?`<strong>${esc(a.name)}</strong>`:esc(a.name);
   // Project leads marked ‡ are also corresponding authors.
   const marks=(a.marks||'').replace('‡','†');
   return marks?`${name}<sup>${esc(marks)}</sup>`:name;
  });
  return `<div class="authors">${names.join(', ')}</div>`;
 }
 const arxivId=p=>String(p.arxiv||'').match(/arxiv\.org\/(?:abs|pdf)\/(\d{4}\.\d{4,5})/i)?.[1]||'';
 const arxivLabel=p=>arxivId(p)?'arXiv '+arxivId(p):'arXiv';
 const isRepo=p=>/^https:\/\/github\.com\//i.test(p.project);
 const links=p=>`${link(p.project,isRepo(p)?'Project repo':'Project page')}${link(p.arxiv,arxivLabel(p))}${p.openreview?link(p.openreview,'OpenReview'):''}`;
 const primary=p=>(isRepo(p)&&p.arxiv)||p.project||p.arxiv||p.openreview;
 const sortedPapers=()=>[...data.papers].sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||((a.order??0)-(b.order??0)));
 const heading=(n,z,e)=>`<div class="section-heading"><span class="num">${n}</span><h2>${tr(z,e)}</h2><span class="en">${e.toUpperCase()}</span></div>`;
 function paperStatus(p){
  const status=t(p.status).replace(/\barXiv\b(?!\s+\d)/g,arxivLabel(p));
  if(!status)return '';
  const [source,...venues]=status.split(' · ');
  const venue=venues.length?` · <strong>${esc(venues.join(' · '))}</strong>`:'';
  const workshops=p.workshops?.length?`<span class="workshop-venues">${p.workshops.map(w=>esc(w)).join(' · ')}</span>`:'';
  return `<div class="status">${esc(source)}${venue}${workshops}</div>`;
 }
 const certificateButton=h=>h.certificate?`<button class="certificate-button" data-certificate="${esc(safeUrl(h.certificate,true))}" data-caption="${esc(t(h.title))}" aria-label="${tr('查看证书：','View certificate: ')}${esc(t(h.title))}" aria-expanded="false"><span aria-hidden="true">▧</span><small>${tr('证书','CERT')}</small></button>`:h.certificatePending?`<button class="certificate-button" disabled title="${tr('证书待补充','Certificate to be added')}" aria-label="${tr('证书待补充：','Certificate to be added: ')}${esc(t(h.title))}"><span aria-hidden="true">▧</span><small>${tr('待补','SOON')}</small></button>`:'';

 const icon=body=>`<svg class="ui-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
 const icons={
  copy:icon('<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v9a1 1 0 0 0 1 1h1"/>'),
  prev:icon('<path d="m15 5-7 7 7 7"/>'),
  next:icon('<path d="m9 5 7 7-7 7"/>'),
  light:icon('<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>'),
  dark:icon('<path d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z"/>')
 };
 const copyControl=v=>`<span class="copy-control"><button class="copy-text" data-copy="${esc(v)}">${esc(v)}</button><button class="copy-icon" data-copy="${esc(v)}" aria-label="${tr('复制','Copy')} ${esc(v)}" title="${tr('复制','Copy')}">${icons.copy}</button></span>`;
 const cameraMarkup=p=>{const c=p.camera||{};return `<span class="camera-meta"><span>${esc(c.focal||'—')}</span><span>ISO ${esc(c.iso||'—')}</span><span>S ${esc(c.shutter||'—')}</span><span>${esc(c.aperture||'f/—')}</span></span>`};
 const likeLabel=liked=>liked?tr('取消这张照片的爱心','Remove like from this photograph'):tr('为这张照片点爱心','Like this photograph');
 const likeMarkup=p=>{const liked=likedPhotos.has(p.id);return `<button class="photo-like ${liked?'liked':''}" data-like="${esc(p.id)}" ${savingLikes.has(p.id)?'disabled':''} aria-label="${likeLabel(liked)}" aria-pressed="${liked}"><span class="heart" aria-hidden="true">${liked?'♥':'♡'}</span><span data-like-count="${esc(p.id)}">${Number(likes[p.id]||0).toLocaleString()}</span></button>`};
 const downloadLink=p=>`<a class="photo-download" href="${esc(safeUrl(p.src,true))}" download="${esc(p.year+'-'+p.id+'.jpg')}" aria-label="${tr('下载照片','Download photo')}">↓ <span>${tr('下载','Download')}</span></a>`;
 const resumeLinks=()=>`<div class="resume-downloads" aria-label="${tr('下载简历','Download CV')}"><a class="resume-button" href="assets/resume/xiang-liu-cv-zh.pdf" download="Xiang-Liu-CV-ZH.pdf" lang="zh-CN" aria-label="${tr('下载中文简历（PDF）','Download Chinese CV (PDF)')}"><span aria-hidden="true">↓</span><span>中文简历</span></a><a class="resume-button" href="assets/resume/xiang-liu-cv-en.pdf" download="Xiang-Liu-CV-EN.pdf" lang="en" aria-label="${tr('下载英文简历（PDF）','Download English CV (PDF)')}"><span aria-hidden="true">↓</span><span>English CV</span></a></div>`;
 function about(){const p=data.profile;slide=p.portraits.length?Math.min(slide,p.portraits.length-1):0;return `<section class="hero"><div><div class="eyebrow">WORLD MODELS · EMBODIED AI · PHOTOGRAPHY</div><h1>${esc(t(p.name))}${lang==='zh'?'<span>Xiang Liu</span>':''}</h1><p class="affiliation">${esc(t(p.affiliation))}</p><p class="degree">${esc(t(p.degree))}</p><p class="hero-copy">${esc(t(p.intro))}</p><div class="tags">${p.tags.map(x=>`<span class="tag">${esc(t(x))}</span>`).join('')}</div><dl class="contact-grid"><div><dt>${tr('电话','Phone')}</dt><dd>${copyControl(p.phone)}</dd></div><div><dt>${tr('微信','WeChat')}</dt><dd>${copyControl(p.wechat)}</dd></div><div><dt>${tr('出生','Born')}</dt><dd>${esc(p.birth)}</dd></div><div><dt>GitHub</dt><dd>${link(p.github,'LiuJuzi1')}</dd></div><div style="grid-column:1/-1"><dt>${tr('邮箱','Email')}</dt><dd>${copyControl(p.email)}</dd></div></dl></div><aside class="profile-media">${p.portraits.length?`<div class="portrait" aria-roledescription="carousel" aria-label="${tr('生活照片','Personal photos')}"><div class="portrait-frame"><img id="portrait-img" src="${esc(safeUrl(p.portraits[slide]||p.portraits[0],true))}" alt="${tr('刘翔的生活照片','A personal photograph of Xiang Liu')} ${slide+1}" fetchpriority="high"><span class="portrait-label">XIANG LIU / LIFE IN FRAMES</span><button class="slide-arrow prev" data-slide="-1" aria-label="${tr('上一张','Previous photo')}">${icons.prev}</button><button class="slide-arrow next" data-slide="1" aria-label="${tr('下一张','Next photo')}">${icons.next}</button></div><div class="slide-controls"><button data-slide="-1" aria-label="${tr('上一张','Previous photo')}">${icons.prev}</button>${p.portraits.map((_,i)=>`<button class="dot" data-index="${i}" aria-label="${tr('第','Photo ')}${i+1}${tr('张','')}" aria-pressed="${i===slide}"></button>`).join('')}<button data-slide="1" aria-label="${tr('下一张','Next photo')}">${icons.next}</button><button class="pause" id="slide-pause" aria-label="${tr('暂停自动播放','Pause slideshow')}">${paused?'▷':'Ⅱ'}</button></div></div>`:''}${resumeLinks()}</aside></section>
 <section class="section">${heading('01','个人经历','Experience')}<ol class="timeline">${data.experience.map(e=>`<li><div><strong>${esc(t(e.title))}</strong><div class="detail">${esc(t(e.detail))}</div></div><time>${esc(t(e.date))}</time></li>`).join('')}</ol></section>
 <section class="section">${heading('02','研究方向与导师','Research & Mentorship')}<p class="research-intro">${esc(t(p.research))}</p><div class="mentors">${data.mentors.map(m=>`<article class="mentor"><div class="role">${esc(t(m.role))}</div><h3>${link(m.url,t(m.name))}</h3><p>${esc(t(m.description))}</p></article>`).join('')}</div></section>
 <section class="section">${heading('03','部分荣誉与获奖','Honors & Awards')}<div class="honor-columns">${['graduate','undergraduate'].map((g,i)=>`<details class="honor-stage" ${i?'':'open'}><summary class="subheading">${i?tr('本科阶段','Undergraduate'):tr('硕士阶段','Graduate')}</summary><div class="honor-list">${data.honors[g].map(h=>`<article class="honor ${g==='undergraduate'?'honor-compact':''}"><time>${esc(h.date)}</time><div class="honor-copy"><strong>${esc(t(h.title))}</strong><p>${esc(t(h.detail))}</p>${h.team?`<p class="honor-team">${esc(t(h.team))}</p>`:''}</div>${certificateButton(h)}</article>`).join('')}</div></details>`).join('')}</div></section>
 <section class="section">${heading('04','论文列表','Publications')}${publications(false)}</section>`}
 function publications(detail){
  return authorKey()+sortedPapers().map((p,i)=>detail?paper(p):`<article class="citation ${p.pinned?'pinned':''}"><span class="index">${String(i+1).padStart(2,'0')}${p.pinned?'<span class="pin-star" aria-label="Pinned">★</span>':''}</span><div><h3>${link(primary(p),p.title)}</h3>${authors(p)}${paperStatus(p)}</div><div class="links">${links(p)}</div></article>`).join('');
 }
 function paper(p){return `<article class="paper-card ${p.pinned?'pinned':''}"><div class="paper-art">${p.pinned?'<span class="paper-pin" aria-label="Pinned">★</span>':''}${p.image?`<button data-lightbox="${esc(safeUrl(p.image,true))}" data-caption="${esc(p.title)}" aria-label="${tr('放大论文图片','Enlarge paper figure')}"><img src="${esc(safeUrl(p.image,true))}" alt="${esc(p.title)} — ${esc(t(p.figure))}" loading="lazy"></button><div class="figure-label">${esc(t(p.figure))}</div>`:`<div class="paper-monogram">${esc(p.title.split(':')[0])}</div><div class="figure-label">${tr('方法图待补充','FIGURE TO BE ADDED')}</div>`}</div><div class="paper-content"><h2>${link(primary(p),p.title)}</h2>${authors(p)}<p class="abstract">${esc(t(p.summary))}</p><div class="paper-meta">${paperStatus(p)}<div class="links">${links(p)}</div></div></div></article>`}
 function research(){return `<div class="page-heading"><div><div class="eyebrow">CHAPTER 02 / RESEARCH</div><h1>${tr('论文介绍','Research')}</h1></div></div>${publications(true)}`}
 const defaultPhotoSort=(a,b)=>Number(!!a.portrait)-Number(!!b.portrait)||(a.order??0)-(b.order??0)||a._contentIndex-b._contentIndex;
 function normalizePhotoNames(){const groups=new Map();for(const [index,p]of data.photos.entries()){const key=p.year+'|'+p.theme.zh;if(!groups.has(key))groups.set(key,[]);groups.get(key).push({...p,_contentIndex:index})}for(const photos of groups.values()){photos.sort(defaultPhotoSort);const sequences=new Map();for(const photo of photos){const match=String(photo.title?.zh||'').match(/^(.* · )\d+$/);if(!match)continue;const n=(sequences.get(match[1])||0)+1,sequential=' · '+String(n).padStart(2,'0');sequences.set(match[1],n);for(const key of ['zh','en']){if(typeof photo.title?.[key]==='string')photo.title[key]=photo.title[key].replace(/ · \d+$/,sequential);if(typeof photo.alt?.[key]==='string')photo.alt[key]=photo.alt[key].replace(/ · \d+$/,sequential)}}}}
 function photoGroups(){const map=new Map();for(const [index,p] of data.photos.entries()){const key=p.year+'|'+p.theme.zh;if(!map.has(key))map.set(key,{year:p.year,theme:p.theme,photos:[]});map.get(key).photos.push({...p,_contentIndex:index})}for(const group of map.values())group.photos.sort((a,b)=>gallerySort==='likes'?Number(likes[b.id]||0)-Number(likes[a.id]||0)||defaultPhotoSort(a,b):defaultPhotoSort(a,b));return [...map].sort((a,b)=>b[1].year.localeCompare(a[1].year)||(a[1].theme.zh==='西藏风光'?-1:b[1].theme.zh==='西藏风光'?1:0))}
 const photoSequence=()=>photoGroups().flatMap(([key,group])=>group.photos.map(photo=>({key,group,photo})));
 function hideLightboxArrows(){lightboxPhotoId='';const d=$('#lightbox');delete d.dataset.photoId;d.querySelectorAll('[data-lightbox-step]').forEach(b=>b.hidden=true)}
 function showPhotoLightbox(id){const sequence=photoSequence(),index=sequence.findIndex(item=>item.photo.id===id);if(index<0)return;const item=sequence[index],p=item.photo,d=$('#lightbox'),prev=sequence[(index-1+sequence.length)%sequence.length],next=sequence[(index+1)%sequence.length];lightboxPhotoId=p.id;d.dataset.photoId=p.id;d.querySelector('img').src=safeUrl(p.src,true);d.querySelector('img').alt=t(p.alt);d.querySelector('.lightbox-caption').innerHTML=`${cameraMarkup(p)}<span class="photo-name">${esc(t(p.title))}</span>${likeMarkup(p)}${downloadLink(p)}`;const arrows=d.querySelectorAll('[data-lightbox-step]');arrows.forEach(b=>b.hidden=false);arrows[0].setAttribute('aria-label',`${tr('上一张','Previous photo')}: ${t(prev.photo.title)}`);arrows[1].setAttribute('aria-label',`${tr('下一张','Next photo')}: ${t(next.photo.title)}`);if(item.key!==galleryKey){galleryKey=item.key;history.replaceState(null,'','#photography/'+encodeURIComponent(galleryKey));render();scheduleFeatured()}if(!d.open)d.showModal()}
 function stepPhotoLightbox(delta){const sequence=photoSequence(),index=sequence.findIndex(item=>item.photo.id===lightboxPhotoId);if(index<0||!sequence.length)return;showPhotoLightbox(sequence[(index+delta+sequence.length)%sequence.length].photo.id)}
 function showImageLightbox(src,caption){const d=$('#lightbox');hideLightboxArrows();d.querySelector('img').src=src;d.querySelector('img').alt=caption;d.querySelector('.lightbox-caption').innerHTML=`<span></span><span class="photo-name">${esc(caption)}</span><span></span>`;d.showModal()}
 const featuredPhotos=()=>data.photos.filter(p=>p.featured).sort((a,b)=>(a.featuredOrder??999)-(b.featuredOrder??999));
 const featuredPosition=(index,current,count)=>{let delta=(index-current+count)%count;if(delta>count/2)delta-=count;return delta===0?'current':delta===-1?'previous':delta===1?'next':delta<0?'before':'after'};
 function featuredCarousel(){const photos=featuredPhotos();if(!photos.length)return'';featuredSlide=(featuredSlide+photos.length)%photos.length;const p=photos[featuredSlide];return `<section class="featured-carousel" aria-label="${tr('置顶摄影作品轮播','Featured photography carousel')}"><div class="featured-heading"><span>${tr('精选作品','FEATURED WORKS')}</span><span>${String(featuredSlide+1).padStart(2,'0')} / ${String(photos.length).padStart(2,'0')}</span></div><figure class="featured-frame"><div class="featured-track">${photos.map((photo,i)=>`<button class="featured-card" data-featured-card="${i}" data-featured-position="${featuredPosition(i,featuredSlide,photos.length)}" ${i===featuredSlide?`data-lightbox="${esc(safeUrl(photo.src,true))}" data-caption="${esc(t(photo.title))}" data-photo-id="${esc(photo.id)}"`:''} aria-label="${i===featuredSlide?tr('放大当前精选作品','Enlarge current featured photograph'):i<featuredSlide?tr('查看上一张精选作品','Show previous featured photograph'):tr('查看下一张精选作品','Show next featured photograph')}"><img src="${esc(safeUrl(photo.src,true))}" alt="${esc(t(photo.alt))}" ${i===featuredSlide?'fetchpriority="high"':'loading="lazy"'}></button>`).join('')}</div><button class="featured-arrow featured-prev" data-featured-slide="-1" aria-label="${tr('上一张精选作品','Previous featured photograph')}">‹</button><button class="featured-arrow featured-next" data-featured-slide="1" aria-label="${tr('下一张精选作品','Next featured photograph')}">›</button><figcaption><span class="featured-title">${esc(t(p.title))}</span><span>${esc(p.year)} · ${esc(t(p.theme))}</span></figcaption></figure><div class="featured-dots">${photos.map((_,i)=>`<button data-featured-index="${i}" aria-label="${tr('查看第','Show featured photograph ')} ${i+1}" aria-pressed="${i===featuredSlide}"></button>`).join('')}</div></section>`}
 function showFeatured(index){const photos=featuredPhotos();if(!photos.length)return;featuredSlide=(index+photos.length)%photos.length;const p=photos[featuredSlide],frame=$('.featured-frame');if(!frame)return;frame.querySelectorAll('[data-featured-card]').forEach((b,i)=>{const current=i===featuredSlide;b.dataset.featuredPosition=featuredPosition(i,featuredSlide,photos.length);b.setAttribute('aria-label',current?tr('放大当前精选作品','Enlarge current featured photograph'):featuredPosition(i,featuredSlide,photos.length)==='previous'?tr('查看上一张精选作品','Show previous featured photograph'):tr('查看下一张精选作品','Show next featured photograph'));if(current){b.dataset.lightbox=safeUrl(photos[i].src,true);b.dataset.caption=t(photos[i].title);b.dataset.photoId=photos[i].id}else{delete b.dataset.lightbox;delete b.dataset.caption;delete b.dataset.photoId}});frame.querySelector('.featured-title').textContent=t(p.title);frame.querySelector('figcaption span:last-child').textContent=`${p.year} · ${t(p.theme)}`;$('.featured-heading span:last-child').textContent=`${String(featuredSlide+1).padStart(2,'0')} / ${String(photos.length).padStart(2,'0')}`;document.querySelectorAll('.featured-dots [data-featured-index]').forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.featuredIndex)===featuredSlide))}
 function scheduleFeatured(){clearTimeout(featuredTimer);if(route!=='photography')return;featuredTimer=setTimeout(()=>{if(route==='photography'&&!document.hidden&&!document.querySelector('dialog[open]'))showFeatured(featuredSlide+1);scheduleFeatured()},4800)}
 function photography(){const groups=photoGroups();if(!groups.length)return `<div class="page-heading"><h1>${tr('摄影作品集','Photography')}</h1></div><p class="empty">${tr('新的影像，正在路上。','New photographs are on the way.')}</p>`;if(!groups.some(([k])=>k===galleryKey))galleryKey=groups[0][0];let year='';const nav=groups.map(([k,g])=>{const y=year!==g.year?`<div class="gallery-year">${esc(g.year)}</div>`:'';year=g.year;return y+`<button data-gallery="${esc(k)}" class="${galleryKey===k?'active':''}" aria-current="${galleryKey===k?'true':'false'}">${esc(t(g.theme))}</button>`}).join(''),chosenIndex=groups.findIndex(([k])=>k===galleryKey),chosen=groups[chosenIndex][1],previous=groups[(chosenIndex-1+groups.length)%groups.length],next=groups[(chosenIndex+1)%groups.length],transition=(target,direction)=>`<button class="theme-transition ${direction}" data-gallery="${esc(target[0])}"><span>${direction==='previous'?'←':''} ${tr(direction==='previous'?'上一主题':'下一主题',direction==='previous'?'Previous theme':'Next theme')}</span><strong>${esc(target[1].year)} · ${esc(t(target[1].theme))}</strong><span>${direction==='next'?'→':''}</span></button>`;return `<div class="page-heading photography-heading"><div><div class="eyebrow">CHAPTER 03 / PHOTOGRAPHY</div><h1>${tr('摄影作品集','Photography')}</h1></div><span class="muted" style="font-size:13px">@橘子掉了一地</span></div>${featuredCarousel()}<div class="gallery-layout"><aside class="gallery-nav" aria-label="${tr('摄影年份与主题','Photo years and themes')}">${nav}</aside><section>${transition(previous,'previous')}<div class="gallery-title"><h2>${esc(t(chosen.theme))}</h2><div class="gallery-meta"><span>${chosen.year} · ${String(chosen.photos.length).padStart(2,'0')} ${tr('张作品','photographs')}</span><div class="sort-switch" role="group" aria-label="${tr('摄影作品排序','Photography sort')}"><button data-photo-sort="default" aria-pressed="${gallerySort==='default'}">${tr('默认排序','Default')}</button><button data-photo-sort="likes" aria-pressed="${gallerySort==='likes'}">${tr('按爱心数','Likes')}</button></div></div></div>${chosen.photos.map(p=>`<figure class="photo"><button data-lightbox="${esc(safeUrl(p.src,true))}" data-caption="${esc(t(p.title))}" data-photo-id="${esc(p.id)}"><img src="${esc(safeUrl(p.src,true))}" alt="${esc(t(p.alt))}" loading="lazy"></button><figcaption class="photo-caption">${cameraMarkup(p)}<span class="photo-name">${esc(t(p.title))}</span>${likeMarkup(p)}${downloadLink(p)}</figcaption></figure>`).join('')}${transition(next,'next')}</section></div>`}
 function showSlide(index){const count=data.profile.portraits.length;if(!count)return;slide=(index+count)%count;const img=$('#portrait-img');if(!img)return;img.src=safeUrl(data.profile.portraits[slide],true);img.alt=tr('刘翔的生活照片 ','A personal photograph of Xiang Liu ')+(slide+1);document.querySelectorAll('[data-index]').forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.index)===slide))}
 function render(reset=false){const hash=location.hash.slice(1).split('/');const next=['about','research','photography'].includes(hash[0])?hash[0]:'about';let key='';try{key=decodeURIComponent(hash.slice(1).join('/'))}catch{}if(key)galleryKey=key;const changed=route!==next,entering=route!==''&&changed;route=next;document.documentElement.lang=lang==='zh'?'zh-CN':'en';$('#main').innerHTML=route==='about'?about():route==='research'?research():photography();const labels=lang==='zh'?['基本信息','论文介绍','摄影作品集']:['About','Research','Photography'];document.querySelectorAll('[data-nav]').forEach((a,i)=>{a.textContent=labels[i];if(a.dataset.nav===route)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});$('#chapters').setAttribute('aria-label',tr('章节','Chapters'));$('#language').textContent=lang==='zh'?'EN':'中';$('#language').setAttribute('aria-label',tr('切换为英文','Switch to Chinese'));updateFooter();document.querySelectorAll('.dialog-close').forEach(b=>b.setAttribute('aria-label',tr('关闭','Close')));document.title=tr('刘翔 · ','Xiang Liu · ')+labels[['about','research','photography'].indexOf(route)];const port=$('.portrait');if(port){port.addEventListener('mouseenter',()=>hover=true);port.addEventListener('mouseleave',()=>hover=false);port.addEventListener('focusin',()=>hover=true);port.addEventListener('focusout',e=>{if(!port.contains(e.relatedTarget))hover=false});let startX;port.addEventListener('touchstart',e=>startX=e.changedTouches[0].clientX,{passive:true});port.addEventListener('touchend',e=>{const delta=e.changedTouches[0].clientX-startX;if(Math.abs(delta)>40)showSlide(slide+(delta<0?1:-1))},{passive:true})}updateThemeLabel();
  if(reset||changed)window.scrollTo({top:0,behavior:'instant'});
  observeReveals();
  if(entering)enterChapter();
  if(route==='photography'&&canVote&&!buttonsLoaded())loadLikes()
 }
 let chapterAnimation;
 function enterChapter(){
  const main=$('#main');
  main.focus({preventScroll:true});
  chapterAnimation?.cancel();
  if(reducedMotion.matches||!main.animate)return;
  chapterAnimation=main.animate([
   {opacity:0,transform:'translateY(12px)'},
   {opacity:1,transform:'none'}
  ],{duration:490,easing:'cubic-bezier(.2,.65,.25,1)'});
 }
 function toast(s){$('#toast').textContent=s;$('#toast').classList.add('show');clearTimeout(timer);timer=setTimeout(()=>$('#toast').classList.remove('show'),3000)}
 function updateThemeLabel(){const dark=document.documentElement.dataset.theme==='dark';$('#theme').setAttribute('aria-label',dark?tr('切换浅色主题','Switch to light theme'):tr('切换深色主题','Switch to dark theme'));$('#theme').title=$('#theme').getAttribute('aria-label');$('#theme').innerHTML=dark?icons.light:icons.dark}
 document.documentElement.dataset.theme=storage.get('xl-theme')==='dark'?'dark':'light';
 $('#theme').onclick=()=>{document.documentElement.dataset.theme=document.documentElement.dataset.theme==='dark'?'light':'dark';storage.set('xl-theme',document.documentElement.dataset.theme);updateThemeLabel()};
 $('#language').onclick=()=>{lang=lang==='zh'?'en':'zh';storage.set('xl-language',lang);render()};
 $('#back-top').onclick=()=>{
  window.scrollTo({top:0,behavior:reducedMotion.matches?'instant':'smooth'});
  $('#main').focus({preventScroll:true});
 };
 // Observe each item again after it leaves the viewport. Entries stay visible on the way up.
 const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
 let lastY=scrollY,scrollingDown=false;
 const activeReveals=new Map();
 const revealObserver='IntersectionObserver' in window ? new IntersectionObserver(entries=>{
  if(!scrollingDown||reducedMotion.matches)return;
  for(const entry of entries){
   const el=entry.target;
   if(!entry.isIntersecting||entry.boundingClientRect.top<0||activeReveals.has(el))continue;
   const animation=el.animate([
    {opacity:0,transform:'translateY(22px)'},
    {opacity:1,transform:'translateY(0)'}
   ],{duration:520,easing:'cubic-bezier(.22,1,.36,1)'});
   activeReveals.set(el,animation);
   animation.onfinish=()=>activeReveals.delete(el);
  }
 }):null;
 function stopReveals(){
  for(const animation of activeReveals.values())animation.cancel();
  activeReveals.clear();
 }
 function observeReveals(){
  stopReveals();
  lastY=scrollY;
  scrollingDown=false;
  if(!revealObserver)return;
  revealObserver.disconnect();
  if(reducedMotion.matches||!Element.prototype.animate)return;
  const items='.section-heading,.timeline li,.research-intro,.mentor,.honor-stage summary,.honor,.author-key,.citation,.paper-card,.gallery-title,.photo,.theme-transition';
  document.querySelectorAll(items).forEach(el=>revealObserver.observe(el));
 }
 reducedMotion.addEventListener('change',()=>{chapterAnimation?.cancel();observeReveals()});
 window.addEventListener('scroll',()=>{
  const y=Math.max(0,scrollY);
  if(y===lastY)return;
  scrollingDown=y>lastY;
  lastY=y;
  if(!scrollingDown)stopReveals();
 },{passive:true});
 window.addEventListener('hashchange',()=>{const jump=galleryJump;galleryJump=false;render(!jump);scheduleFeatured();if(jump)requestAnimationFrame(()=>$('.gallery-layout')?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'}))});
 document.addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.slide)showSlide(slide+Number(b.dataset.slide));
  if(b.dataset.index!==undefined)showSlide(Number(b.dataset.index));
  if(b.dataset.featuredCard!==undefined&&Number(b.dataset.featuredCard)!==featuredSlide){showFeatured(Number(b.dataset.featuredCard));scheduleFeatured();return}
  if(b.dataset.featuredSlide){showFeatured(featuredSlide+Number(b.dataset.featuredSlide));scheduleFeatured()}
  if(b.dataset.featuredIndex!==undefined){showFeatured(Number(b.dataset.featuredIndex));scheduleFeatured()}
  if(b.dataset.lightboxStep)stepPhotoLightbox(Number(b.dataset.lightboxStep));
  if(b.dataset.like)await likePhoto(b.dataset.like);
  if(b.id==='slide-pause'){paused=!paused;b.textContent=paused?'▷':'Ⅱ';b.setAttribute('aria-label',paused?tr('播放幻灯片','Play slideshow'):tr('暂停幻灯片','Pause slideshow'))}
  if(b.dataset.gallery){galleryKey=b.dataset.gallery;const nextHash='photography/'+encodeURIComponent(galleryKey);if(location.hash.slice(1)===nextHash){galleryJump=false;requestAnimationFrame(()=>$('.gallery-layout')?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'}))}else{galleryJump=true;location.hash=nextHash}}
  if(b.dataset.photoSort){gallerySort=b.dataset.photoSort;render()}
  if(b.dataset.copy){try{await navigator.clipboard.writeText(b.dataset.copy);toast(tr('已复制','Copied'))}catch{const el=document.createElement('textarea');el.value=b.dataset.copy;el.style.cssText='position:fixed;opacity:0';document.body.append(el);el.select();const ok=document.execCommand('copy');el.remove();toast(ok?tr('已复制','Copied'):tr('复制失败，请手动复制','Copy failed; please copy manually'))}}
  if(b.dataset.lightbox){if(b.dataset.photoId)showPhotoLightbox(b.dataset.photoId);else showImageLightbox(b.dataset.lightbox,b.dataset.caption)}
 });
 document.addEventListener('click',e=>{const b=e.target.closest('button[data-certificate]');if(!b)return;const d=$('#lightbox'),img=d.querySelector('img'),same=d.open&&img.getAttribute('src')===b.dataset.certificate;document.querySelectorAll('.certificate-button').forEach(button=>button.setAttribute('aria-expanded','false'));if(same){d.close();return}hideLightboxArrows();img.src=b.dataset.certificate;img.alt=b.dataset.caption;d.querySelector('.lightbox-caption').innerHTML=`<button class="certificate-popup-toggle" data-certificate="${esc(b.dataset.certificate)}" data-caption="${esc(b.dataset.caption)}" aria-label="${tr('关闭证书','Close certificate')}"><span aria-hidden="true">▧</span> ${tr('证书','CERT')}</button><span class="photo-name">${esc(b.dataset.caption)}</span><span></span>`;b.setAttribute('aria-expanded','true');if(!d.open)d.showModal()});
 document.addEventListener('keydown',e=>{if(!$('#lightbox').open||!lightboxPhotoId)return;if(e.key==='ArrowLeft'){e.preventDefault();stepPhotoLightbox(-1)}if(e.key==='ArrowRight'){e.preventDefault();stepPhotoLightbox(1)}});
 document.querySelectorAll('dialog').forEach(d=>{d.querySelector('.dialog-close').onclick=()=>d.close();d.addEventListener('close',()=>{if(d.id==='lightbox')hideLightboxArrows();document.querySelectorAll('.certificate-button').forEach(button=>button.setAttribute('aria-expanded','false'))});d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close()}})});
 setInterval(()=>{if(route==='about'&&!paused&&!hover&&!document.hidden&&!document.querySelector('dialog[open]'))showSlide(slide+1)},5500);
 normalizePhotoNames();
 render();
 scheduleFeatured();
 countVisitor();
})();
