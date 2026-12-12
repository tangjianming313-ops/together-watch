import React, { useMemo, useState } from "react";

type Source = { id: string; name: string; api: string; enabled: boolean };
type Movie = {
  id: string;
  sourceId: string;
  sourceName: string;
  name: string;
  type?: string;
  year?: string;
  pic?: string;
  note?: string;
  raw: Record<string, any>;
};
type Episode = { name: string; url: string };

const STORAGE_KEY = "tw-catalog-sources-v1";
const isHttpUrl = (value: string) => {
  try { const u = new URL(value); const host = u.hostname.toLowerCase(); const privateHost = host === "localhost" || host.endsWith(".local") || host === "::1" || host === "0.0.0.0" || /^127\\./.test(host) || /^10\\./.test(host) || /^192\\.168\\./.test(host) || /^169\\.254\\./.test(host) || /^172\\.(1[6-9]|2[0-9]|3[01])\\./.test(host); return (u.protocol === "http:" || u.protocol === "https:") && !privateHost; }
  catch { return false; }
};
const text = (value: unknown) => typeof value === "string" || typeof value === "number" ? String(value) : "";
const getList = (json: any): any[] => {
  const candidates = [json?.list, json?.data?.list, json?.data, json?.result?.list, json?.result];
  return candidates.find(Array.isArray) || [];
};
function apiUrl(base: string, params: Record<string, string>) {
  const url = new URL(base);
  Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
  return url.toString();
}
function parseEpisodes(raw: string): Episode[] {
  if (!raw) return [];
  return raw.split("$$").flatMap((line, index) => {
    const sep = line.indexOf("$");
    if (sep < 0) return [];
    const name = line.slice(0, sep).trim() || `线路 ${index + 1}`;
    return line.slice(sep + 1).split("#").flatMap((entry) => {
      const p = entry.indexOf("$");
      if (p < 0) return [];
      const episodeName = entry.slice(0, p).trim() || name;
      const url = entry.slice(p + 1).trim();
      return isHttpUrl(url) ? [{ name: episodeName, url }] : [];
    });
  });
}
function normalizeMovie(item: any, source: Source): Movie | null {
  const id = text(item?.vod_id ?? item?.id ?? item?.url);
  const name = text(item?.vod_name ?? item?.name ?? item?.title);
  if (!id || !name) return null;
  return {
    id, sourceId: source.id, sourceName: source.name, name,
    type: text(item?.type_name ?? item?.type), year: text(item?.vod_year ?? item?.year),
    pic: text(item?.vod_pic ?? item?.pic ?? item?.cover),
    note: text(item?.vod_remarks ?? item?.remarks), raw: item
  };
}

export function CatalogPage() {
  const [sources, setSources] = useState<Source[]>(() => {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"); } catch { return []; }
  });
  const [sourceName, setSourceName] = useState("");
  const [sourceApi, setSourceApi] = useState("");
  const [importText, setImportText] = useState("");
  const [keyword, setKeyword] = useState("");
  const [category, setCategory] = useState("全部");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("添加公开可访问的苹果 CMS JSON API，或导入兼容的 TVBox JSON 配置。");
  const [results, setResults] = useState<Movie[]>([]);
  const [selected, setSelected] = useState<Movie | null>(null);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [detailBusy, setDetailBusy] = useState(false);
  const [activeEpisode, setActiveEpisode] = useState("");

  const enabledSources = useMemo(() => sources.filter(s => s.enabled), [sources]);
  function save(next: Source[]) {
    setSources(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }
  function addSource() {
    const name = sourceName.trim();
    const api = sourceApi.trim();
    if (!name || !isHttpUrl(api)) { setStatus("请填写名称和完整的 HTTP(S) API 地址。"); return; }
    if (sources.some(s => s.api === api)) { setStatus("这个接口已经添加过。"); return; }
    save([...sources, { id: crypto.randomUUID(), name, api, enabled: true }]);
    setSourceName(""); setSourceApi("");
    setStatus("接口已保存在本机浏览器。");
  }
  function importSources() {
    try {
      const parsed = JSON.parse(importText);
      const entries = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.sites) ? parsed.sites : [];
      const incoming: Source[] = entries.flatMap((item: any) => {
        const api = text(item?.api ?? item?.url);
        const name = text(item?.name ?? item?.key ?? "影视接口");
        if (!isHttpUrl(api) || !name) return [];
        return [{ id: crypto.randomUUID(), name, api, enabled: true }];
      });
      if (!incoming.length) { setStatus("没有识别到有效接口。支持 [{name,api}] 或 TVBox 的 sites 数组。"); return; }
      const merged = [...sources];
      for (const item of incoming) if (!merged.some(s => s.api === item.api)) merged.push(item);
      save(merged); setImportText("");
      setStatus(`已导入 ${merged.length - sources.length} 个新接口。`);
    } catch { setStatus("JSON 格式错误，请检查配置内容。"); }
  }
  async function search() {
    const q = keyword.trim();
    if (!q) { setStatus("先输入片名。"); return; }
    if (!enabledSources.length) { setStatus("尚未添加启用的接口。"); return; }
    setBusy(true); setResults([]); setSelected(null); setEpisodes([]);
    const found: Movie[] = [];
    const errors: string[] = [];
    await Promise.all(enabledSources.map(async source => {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 9000);
      try {
        const url = apiUrl(source.api, { ac: "list", wd: q });
        const response = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const json = await response.json();
        getList(json).forEach(item => {
          const movie = normalizeMovie(item, source);
          if (movie) found.push(movie);
        });
      } catch (error: any) {
        errors.push(`${source.name}: ${error?.name === "AbortError" ? "超时" : (error?.message || "请求失败；也可能是接口未开放跨域")}`);
      } finally { window.clearTimeout(timer); }
    }));
    const unique = new Map<string, Movie>();
    found.forEach(item => {
      const key = item.name.replace(/\s/g, "").toLowerCase() + "|" + (item.year || "");
      if (!unique.has(key)) unique.set(key, item);
    });
    const all = [...unique.values()];
    setResults(all);
    setBusy(false);
    setStatus(`搜索完成：${all.length} 条去重结果，${enabledSources.length - errors.length}/${enabledSources.length} 个接口响应。${errors.length ? " 部分接口失败，可能是跨域限制、接口失效或限流。" : ""}`);
  }
  async function openMovie(movie: Movie) {
    setSelected(movie); setEpisodes([]); setActiveEpisode(""); setDetailBusy(true);
    try {
      const url = apiUrl(sources.find(s => s.id === movie.sourceId)!.api, { ac: "detail", ids: movie.id });
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const json = await response.json();
      const item = getList(json)[0] || json?.data?.[0] || json?.data || {};
      const parsed = parseEpisodes(text(item?.vod_play_url ?? item?.play_url ?? item?.url));
      setEpisodes(parsed);
      if (!parsed.length) setStatus("该条目没有返回可识别的 HTTP(S) 播放地址。");
    } catch (error: any) {
      setStatus(`获取分集失败：${error?.message || "请求失败"}。接口可能不支持跨域或详情格式不兼容。`);
    } finally { setDetailBusy(false); }
  }
  function bringToRoom(url: string) {
    if (!isHttpUrl(url)) return;
    location.href = "/?video=" + encodeURIComponent(url);
  }

  return <main className="shell catalog-shell">
    <header className="topbar">
      <a className="brand" href="/"><span className="brand-mark">TW</span><span>TOGETHER<span className="brand-light"> WATCH</span></span></a>
      <a className="secondary-btn compact" href="/">返回双人房间</a>
    </header>
    <section className="catalog-hero">
      <div className="eyebrow">MULTI-SOURCE VIDEO CATALOG</div>
      <h1>发现想看的，<br/><em>再一起播放。</em></h1>
      <p className="intro">管理公开影视数据源，跨源搜索影片。接口配置只保存在当前浏览器，不会自动上传到服务器。</p>
      <div className="catalog-search">
        <input className="text-input" value={keyword} onChange={e=>setKeyword(e.target.value)} onKeyDown={e=>e.key==="Enter"&&search()} placeholder="搜索电影、电视剧、动漫、综艺或短剧"/>
        <button className="primary-btn" disabled={busy} onClick={search}>{busy ? "搜索中…" : "搜索全部接口"}</button>
      </div>
      <div className="catalog-status" role="status">{status}</div>
    </section>
    <section className="catalog-grid">
      <aside className="panel source-manager">
        <div className="section-title"><h3>数据源管理</h3><span>{enabledSources.length}/{sources.length} 启用</span></div>
        <p className="catalog-hint">添加兼容苹果 CMS 的公开 JSON API。浏览器会直接请求来源站；若来源没有开放 CORS，搜索会失败，不会通过付费代理绕过。</p>
        <label className="field-label">接口名称</label>
        <input className="text-input" value={sourceName} onChange={e=>setSourceName(e.target.value)} placeholder="例如：公开影视源 A"/>
        <label className="field-label">API 地址</label>
        <input className="text-input" value={sourceApi} onChange={e=>setSourceApi(e.target.value)} placeholder="https://example.com/api.php/provide/vod/"/>
        <button className="primary-btn source-add" onClick={addSource}>添加接口</button>
        <div className="source-list">
          {!sources.length && <div className="source-empty">尚未配置接口。请添加单个接口，或导入 JSON 配置。</div>}
          {sources.map(source=><div className="source-row" key={source.id}>
            <label><input type="checkbox" checked={source.enabled} onChange={e=>save(sources.map(s=>s.id===source.id?{...s,enabled:e.target.checked}:s))}/><span>{source.name}</span></label>
            <button onClick={()=>save(sources.filter(s=>s.id!==source.id))}>删除</button>
          </div>)}
        </div>
        <details className="source-import">
          <summary>批量导入 JSON / TVBox 配置</summary>
          <textarea className="text-input import-area" value={importText} onChange={e=>setImportText(e.target.value)} placeholder={'[{"name":"源名称","api":"https://example.com/api.php/provide/vod/"}]\n或包含 sites 数组的 TVBox JSON'} />
          <button className="secondary-btn" onClick={importSources}>导入配置</button>
        </details>
      </aside>
      <section className="catalog-results">
        {selected ? <div className="panel detail-panel">
          <button className="secondary-btn compact" onClick={()=>{setSelected(null);setEpisodes([])}}>← 返回搜索结果</button>
          <h2>{selected.name}</h2>
          <p className="catalog-hint">{selected.sourceName} · {selected.type || "影视"} · {selected.year || "年份未知"} · {selected.note || "无备注"}</p>
          {detailBusy ? <p className="catalog-hint">正在读取分集…</p> : <div className="episode-list">
            {!episodes.length && <p className="catalog-hint">没有可识别的播放线路。可尝试其他来源，或检查该 API 的详情格式。</p>}
            {episodes.map((ep,i)=><div className="episode-row" key={ep.url+i}><span>{ep.name}</span><button className="primary-btn" onClick={()=>bringToRoom(ep.url)}>带入双人房间</button></div>)}
          </div>}
        </div> : <div className="result-heading"><div><div className="eyebrow">SEARCH RESULTS</div><h2>搜索结果</h2></div><span>{results.length} 条</span></div>}
        {!selected && <div className="movie-grid">
          {results.map(movie=><article className="movie-card" key={movie.sourceId+movie.id}>
            {movie.pic && isHttpUrl(movie.pic) ? <img src={movie.pic} alt="" loading="lazy" referrerPolicy="no-referrer"/> : <div className="movie-placeholder">TW</div>}
            <div className="movie-info"><b>{movie.name}</b><small>{movie.sourceName} · {movie.year || movie.type || "影视"}</small><button className="secondary-btn compact" onClick={()=>openMovie(movie)}>查看分集</button></div>
          </article>)}
        </div>}
      </section>
    </section>
    <footer><span>TOGETHER WATCH <span className="footer-muted">· CATALOG MVP</span></span><span>仅接入你有权使用且可公开访问的数据源</span></footer>
  </main>;
}
