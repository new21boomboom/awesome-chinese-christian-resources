import assert from 'node:assert/strict';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const base = 'https://gracemap.link';
const sections = [
  [1,'📖','bible-study','从不同译本、原文词典和注释入手查考经文。'],
  [5,'📱','apps-and-software','寻找手机读经、桌面研经与聚会投影工具。'],
  [7,'🎵','worship-music','查找诗歌、歌谱和伴奏。使用前请核对授权。'],
  [2,'🎓','online-learning','按学习目标选择课程、书籍和教会历史资料。'],
  [6,'📺','media-and-community','阅读新闻、收听广播、观看视频与参与交流。'],
  [3,'⛪','churches-and-organizations','认识华人教会、差会与基督教机构。'],
  [4,'🏫','seminaries','了解不同地区的神学教育、课程和入学要求。'],
];
const text = s => s.replace(/\s+/g,' ').trim().replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c])).replace(/[\\`*_[\]|]/g,'\\$&');
function entry(s) {
  const languages = s.tags.filter(t=>t.groupId===1 && t.enabled).map(t=>text(t.name));
  const costs = s.tags.filter(t=>t.groupId===5 && t.enabled && ['免费','部分免费','付费'].includes(t.name)).map(t=>t.name);
  const tags=[languages.join('、') || '语言待核实',...costs];
  return `- [${text(s.nameZh)}](<${new URL(s.url).href}>) · ${tags.join(' · ')}  \n  ${text(s.shortDescription)}`;
}
async function get(path) {
  const r = await fetch(base+'/api/v1/'+path,{signal:AbortSignal.timeout(30000)});
  assert(r.ok,`HTTP ${r.status} ${path}`);
  return r.json();
}
export async function collect(fetchJson=get, previous=0) {
  const {data:cats,ok}=await fetchJson('categories');
  assert(ok && cats.length===sections.length && sections.every(([id])=>cats.some(c=>c.id===id && c.enabled && c.name?.trim())), '分类变动，请核对目录映射');
  const all=new Map();
  let total, pages;
  for(let page=1;page===1 || page<=pages;page++) {
    const r=await fetchJson(`sites?fresh=1&pageSize=48&page=${page}`);
    const m=r.meta;
    assert(r.ok && m.page===page && Number.isInteger(m.total) && m.total>0 && m.pageSize===48 && m.totalPages===Math.ceil(m.total/48),'分页异常');
    total ??= m.total;
    pages ??= m.totalPages;
    assert(m.total===total && r.data.length===Math.min(48,total-48*(page-1)),'页数或记录数不一致');
    for(const s of r.data) {
      assert(s.published && !s.deletedAt && s.slug && !all.has(s.slug) && s.nameZh?.trim() && s.shortDescription?.trim() && Array.isArray(s.tags) && /^https?:\/\//i.test(s.url),'资源缺失、重复或未公开');
      assert(s.categories.length && s.categories.every(c=>cats.some(k=>k.id===c.id)),'无效分类');
      all.set(s.slug,s);
    }
  }
  assert(all.size===total && total>=previous*0.90,'目录不完整或降幅超过 10%，保留旧版本');
  return {cats,sites:[...all.values()]};
}
export function render({cats,sites}) {
  const files=new Map();
  const index=['<img src="assets/gracemap.png" width="76" alt="恩典导航">','','# 优质中文基督教资源大全','','**Awesome Chinese Christian Resources**','','[恩典导航](https://gracemap.link/) 整理的基督教资源清单，侧重中文，也包含适合进阶阅读的外语资料。点击资源名直达原网站，或进入分类页查看完整清单。','',`共 **${sites.length}** 个独立资源 · 更新于 {DATE}（北京时间）`,'','同一资源可以出现在多个分类。费用只标注已确认的信息，以官网为准。','','## 分类索引','','| 分类清单 | 条目 | 适合查找 |','| --- | ---: | --- |'];
  const picks=['','## 从这里开始'];
  for(const [id,emoji,key,guide] of sections){
    const name=text(cats.find(c=>c.id===id).name);
    const rows=sites.filter(s=>s.categories.some(c=>c.id===id));
    assert(rows.length,'空分类');
    const file=`lists/${key}.md`;
    index.push(`| ${emoji} [${name}](${file}) | ${rows.length} | ${guide} |`);
    picks.push('',`### ${emoji} ${name}`,'',...[...rows].sort((a,b)=>Number(b.featured)-Number(a.featured)).slice(0,2).map(entry));
    files.set(file,[`# ${emoji} ${name}`,'',guide,'',`[返回总目录](../README.md) · [在恩典导航浏览此分类](${base}/categories/${key})`,'',...rows.map(entry),''].join('\n'));
  }
  files.set('README.md',[...index,...picks,'','## 推荐与纠错','','欢迎[提交 Issue](https://github.com/new21boomboom/awesome-chinese-christian-resources/issues/new)，请附网站名称、官网链接、建议分类和一两句使用体验。请勿提交个人资料。维护者审核后才会收录。','','清单每天北京时间 03:00 从恩典导航公开目录检查更新。只有内容变化才更新日期。目录用于查找资料，收录不代表认可网站的全部观点。','','[同步与维护说明](CONTRIBUTING.md)',''].join('\n'));
  return files;
}
export async function sync(fetchJson=get, date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date())) {
  const read=async f=>readFile(f,'utf8').catch(e=>{if(e.code==='ENOENT')return '';throw e});
  const old=await read('README.md');
  const count=old.match(/共 \*\*(\d+)\*\* 个独立资源/);
  assert(!old || count,'无法识别旧清单数量');
  const files=render(await collect(fetchJson,Number(count?.[1] || 226)));
  const prevDate=old.match(/更新于 (\d{4}-\d\d-\d\d)/)?.[1] || date;
  const changed=[];
  for(const [file,content] of files)if(await read(file)!==content.replace('{DATE}',prevDate))changed.push(file);
  if(changed.length){
    await mkdir('lists',{recursive:true});
    for(const f of new Set([...changed,'README.md']))await writeFile(f,files.get(f).replace('{DATE}',date));
  }
  console.log(`${changed.length} files changed`);
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)await sync();
