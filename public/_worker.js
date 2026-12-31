// tvs-drpy: convert a tvs TVBox JSON subscription (CMS type-1 sites)
// into PandaTv DRPY format. Deployed on Cloudflare Pages (advanced mode).
//
// Env (Pages secrets):
//   TVS_FAMILY_URL  full family.json URL of the tvs subscription (contains token)
//   ACCESS_KEY      requests must carry ?key=<ACCESS_KEY>
//
// Endpoints:
//   /drpy.json?key=...        combined DRPY config (all sites, one import)
//   ...&src=<URL>             convert that TVBox JSON source instead of TVS_FAMILY_URL
//   /sites/<key>.js?key=...   single-site DRPY script
//   /                         info page
//   /health                   health check

const CACHE_TTL = 3600;

function siteScript(site, categories) {
  const title = site.name.replace(/[^\w\u4e00-\u9fff ]/g, '').trim() || site.key;
  const host = new URL(site.api).origin;
  const className = categories.map(c => c.name).join('&');
  const classUrl = categories.map(c => c.id).join('&');
  return `// ${title} - CMS采集站转DRPY (tvs-drpy)
var API = ${JSON.stringify(site.api)};
function vodList(data) {
  return (data.list || []).map(function(v) {
    return { vod_id: String(v.vod_id), vod_name: v.vod_name || '', vod_pic: v.vod_pic || '',
      vod_remarks: v.vod_remarks || '', vod_year: v.vod_year || '', type_name: v.type_name || '' };
  });
}
var rule = {
  title: ${JSON.stringify(title)},
  host: ${JSON.stringify(host)},
  class_name: ${JSON.stringify(className)},
  class_url: ${JSON.stringify(classUrl)},
  headers: { 'User-Agent': 'Mozilla/5.0' },
  '推荐': async function(input, ctx) {
    var data = await ctx.json(API + '?ac=detail&pg=1');
    return vodList(data);
  },
  '一级': async function(input, ctx) {
    var page = ctx.page || 1;
    var url = API + '?ac=detail&pg=' + page + (ctx.category ? '&t=' + encodeURIComponent(ctx.category) : '');
    var data = await ctx.json(url);
    return { list: vodList(data), page: page, pagecount: data.pagecount || page };
  },
  '搜索': async function(input, ctx) {
    var page = ctx.page || 1;
    var data = await ctx.json(API + '?ac=detail&wd=' + encodeURIComponent(ctx.keyword || '') + '&pg=' + page);
    return { list: vodList(data), page: page, pagecount: data.pagecount || page };
  },
  '二级': async function(input, ctx) {
    var data = await ctx.json(API + '?ac=detail&ids=' + encodeURIComponent(ctx.id));
    var v = (data.list || [])[0];
    if (!v) throw Error('详情为空');
    return { vod_id: String(v.vod_id), vod_name: v.vod_name || '', vod_pic: v.vod_pic || '',
      vod_year: v.vod_year || '', type_name: v.type_name || '', vod_remarks: v.vod_remarks || '',
      vod_content: (v.vod_content || '').replace(/<[^>]*>/g, ''),
      vod_play_from: v.vod_play_from || '', vod_play_url: v.vod_play_url || '' };
  },
  lazy: async function(input, ctx) {
    var url = String(input || '');
    if (!/^https?:\\/\\//i.test(url)) return { parse: 1, url: url };
    var type = /\\.m3u8(\\?|$)/i.test(url) ? 'hls' : /\\.mp4(\\?|$)/i.test(url) ? 'mp4' : undefined;
    return { parse: 0, url: url, type: type, header: { 'User-Agent': 'Mozilla/5.0' } };
  },
};
`;
}

async function fetchJson(url) {
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    cf: { cacheTtl: CACHE_TTL, cacheEverything: true },
  });
  if (!resp.ok) throw new Error(`upstream ${resp.status} for ${new URL(url).hostname}`);
  return resp.json();
}

async function siteCategories(site) {
  try {
    const data = await fetchJson(site.api + '?ac=list');
    const cats = (data.class || []).slice(0, 24).map(c => ({
      id: String(c.type_id),
      name: String(c.type_name).replace(/&/g, ''),
    }));
    if (cats.length) return cats;
  } catch { /* fall through to defaults */ }
  return [
    { id: '1', name: '电影' }, { id: '2', name: '电视剧' },
    { id: '3', name: '综艺' }, { id: '4', name: '动漫' },
  ];
}

async function loadSites(env, src) {
  const source = src || env.TVS_FAMILY_URL;
  if (!source) throw new Error('no source: pass ?src=<family.json URL> or set TVS_FAMILY_URL');
  let parsed;
  try { parsed = new URL(source); } catch { throw new Error('invalid src URL'); }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('src must be http(s)');
  }
  const family = await fetchJson(source);
  return (family.sites || []).filter(s => s.type === 1 && s.api);
}

async function buildConfig(env, src) {
  const sites = await loadSites(env, src);
  const entries = await Promise.all(sites.map(async site => {
    const title = site.name.replace(/[^\w\u4e00-\u9fff ]/g, '').trim() || site.key;
    return {
      key: 'cms-' + title,
      name: title,
      type: 3,
      api: 'assets://panda/drpy.js',
      ext: { script: siteScript(site, await siteCategories(site)) },
    };
  }));
  return { name: 'family CMS', sites: entries };
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === '/health') return json({ ok: true });

    if (url.pathname === '/') {
      return new Response(
        '<!doctype html><meta charset="utf-8"><title>tvs-drpy</title>' +
        '<h1>tvs-drpy</h1><p>TVBox JSON (CMS) → PandaTv DRPY 转换服务。</p>' +
        '<p>Panda 移动端：设置 → 线路 → 管理 → 添加 → DRPY 线路 → 填远程地址 ' +
        '<code>/drpy.json?key=&lt;ACCESS_KEY&gt;</code></p>',
        { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
      );
    }

    if (!env.ACCESS_KEY || url.searchParams.get('key') !== env.ACCESS_KEY) {
      return json({ error: 'unauthorized' }, 401);
    }

    try {
      const src = url.searchParams.get('src') || undefined;
      if (url.pathname === '/drpy.json') {
        return json(await buildConfig(env, src));
      }
      const single = url.pathname.match(/^\/sites\/(.+)\.js$/);
      if (single) {
        const wanted = decodeURIComponent(single[1]);
        const sites = await loadSites(env, src);
        const site = sites.find(s => s.key === wanted ||
          s.name.replace(/[^\w\u4e00-\u9fff ]/g, '').trim() === wanted);
        if (!site) return json({ error: 'site not found' }, 404);
        return new Response(siteScript(site, await siteCategories(site)), {
          headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      }
      return json({ error: 'not found' }, 404);
    } catch (err) {
      return json({ error: String(err && err.message || err) }, 502);
    }
  },
};
