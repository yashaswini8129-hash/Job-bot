(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const storeKey = "job-dashboard-local-v1";
  const timeZone = "America/New_York";
  const fmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const month = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  const stamp = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone, timeZoneName: "short" });
  const dateParts = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone });
  const keys = ["date", "company", "role", "jobId", "source", "bot", "status"];
  const labels = ["Date", "Company", "Role", "Job ID", "Source", "Applied by", "Status"];
  const facets = [["source", "Source"], ["bot", "Applied by"], ["status", "Status"]];
  const stats = [["Submitted", "var(--blue)"], ["Rejected", "var(--red)"], ["Interviews", "var(--green)"], ["Assessments", "var(--amber)"], ["Offers", "var(--purple)"]];
  const defaultSnapshot = () => ({ updatedAt: "", goal: 100, scope: "Current round", records: [], bots: [] });
  const isStandalone = location.protocol === "file:";
  const encrypted = document.documentElement.dataset.encrypted === "true";
  let hosted = defaultSnapshot(), local = null, fetching = false, feedFailed = false, focusPage = false, toastTimer;
  const today = () => {
    const p = Object.fromEntries(dateParts.formatToParts(new Date()).map(({type,value}) => [type,value]));
    return p.year + "-" + p.month + "-" + p.day;
  };
  const dateAt = s => new Date(s + "T00:00:00Z");
  const shift = (s, days) => { const d = dateAt(s); d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10); };
  const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(+dateAt(s)) && dateAt(s).toISOString().slice(0,10) === s;
  const clean = (v, fallback = "") => typeof v === "number" || typeof v === "string" ? String(v).trim() || fallback : fallback;
  const words = s => s.toLowerCase().trim();
  const safeHref = s => {
    if (!s || !/^https?:\/\//i.test(s)) return "";
    try { const u = new URL(s);return u.protocol === "https:" || u.protocol === "http:" ? u.href : ""; } catch { return ""; }
  };
  const node = (tag, cls, str) => {const el = document.createElement(tag);if (cls) el.className=cls;if (str != null) el.textContent=str;return el;};
  const data = () => local || hosted;
  const state = { query:"",sets:{source:new Set(),bot:new Set(),status:new Set()},from:"",to:"",period:"all",month:today().slice(0,7)+"-01",sort:"date",direction:-1,page:1 };
  function normalize(raw) {
    if (Array.isArray(raw)) raw={records:raw};
    if (!raw || !Array.isArray(raw.records)) throw new Error("Expected a JSON snapshot with a records array.");
    const records=[], dedup=new Map();
    for (const x of raw.records) {
      if (!x || typeof x !== "object") continue;
      const company=clean(x.company),role=clean(x.role),date=clean(x.date).slice(0,10);
      if (!company || !role || !isDate(date)) continue;
      const source=clean(x.source,"Other"),jobId=clean(x.jobId);
      const kind=["outreach","connection","update"].includes(x.kind) ? x.kind : "application";
      const status=clean(x.status,kind==="application" ? "Unknown" : "Unverified");
      const item={date,company,role,jobId,source,bot:clean(x.bot,"Not recorded"),status,kind,url:safeHref(clean(x.url)),countsTowardGoal:x.countsTowardGoal===true||/^(true|1|yes)$/i.test(clean(x.countsTowardGoal)),notes:clean(x.notes)};
      const k=words([kind,company,jobId || role,kind==="update"?date+"|"+status:jobId?"":date].join("|"));
      if (!dedup.has(k)) { dedup.set(k,records.length);records.push(item); }
      else {
        const i=dedup.get(k), prior=records[i], current=date >= prior.date ? item : prior;
        records[i]={...current,countsTowardGoal:item.countsTowardGoal||prior.countsTowardGoal};
      }
    }
    if(raw.records.length && !records.length) throw new Error("Each record needs a date, company, and role.");
    const botRows=Array.isArray(raw.bots) ? raw.bots : [];
    const bots=botRows.filter(b=>b && clean(b.name)).map(b=>({name:clean(b.name),state:clean(b.state,"Waiting"),label:clean(b.label),detail:clean(b.detail)}));
    const goal=Number(raw.goal);const time=clean(raw.updatedAt);
    return {updatedAt:time && Number.isFinite(Date.parse(time))?time:"",goal:Number.isInteger(goal)&&goal>0?goal:100,scope:clean(raw.scope,"Current round"),records,bots};
  }
  function parseCSV(input) {
    const lines=[];let line=[],field="",quoted=false;
    for(let i=0;i<input.length;i++) {
      const c=input[i];
      if(c==='"'){if(quoted && input[i+1]==='"'){field+='"';i++;}else if(quoted || !field)quoted=!quoted;else field+=c;}
      else if(c===","&&!quoted){line.push(field);field="";}
      else if((c==="\n"||c==="\r")&&!quoted){if(c==="\r"&&input[i+1]==="\n")i++;line.push(field);if(line.some(Boolean))lines.push(line);line=[];field="";}
      else field+=c;
    }
    if(quoted)throw new Error("CSV has an unclosed quoted field.");
    line.push(field);if(line.some(Boolean))lines.push(line);
    const heads=lines.shift()||[];
    const aliases={"job id":"jobId","jobid":"jobId","job_id":"jobId","applied by":"bot","countstowardgoal":"countsTowardGoal","count toward goal":"countsTowardGoal"};
    const mapped=heads.map(v=>{const k=words(v.replace(/^\uFEFF/,""));return aliases[k]||k;});
    if(!["date","company","role"].every(k=>mapped.includes(k)))throw new Error("CSV must contain Date, Company, and Role columns.");
    return lines.map(r=>Object.fromEntries(mapped.map((k,i)=>[k,r[i]||""])));
  }
  const submitted = r => r.kind === "application" && /^(submitted|confirmed(?: submitted)?|rejected|interviews?|assessments?|offers?|withdrawn)$/.test(words(r.status));
  function totals(rows) {
    const a=rows.filter(r=>r.kind==="application"||r.kind==="update");
    return [a.filter(submitted).length,a.filter(r=>words(r.status)==="rejected").length,a.filter(r=>/^interviews?$/.test(words(r.status))).length,a.filter(r=>/^assessments?$/.test(words(r.status))).length,a.filter(r=>/^offers?$/.test(words(r.status))).length];
  }
  const range = r => (!state.from||r.date>=state.from)&&(!state.to||r.date<=state.to);
  function testRow(r,skip) {
    if (!range(r)) return false;
    const hay = words([r.company,r.role,r.jobId,r.source,r.bot,r.status,r.url,r.kind,r.notes].join(" "));
    if(state.query && !state.query.trim().toLowerCase().split(/\s+/).filter(Boolean).every(q=>hay.includes(q)))return false;
    return facets.every(([k])=>k===skip||!state.sets[k].size||state.sets[k].has(r[k]));
  }
  function badge(status, label) {
    const value = words(status);
    const k = /\bsent\b/.test(value) ? "sent" : value === "on hold" ? "waiting" : value.split(/[\s-]/)[0].replace(/[^a-z]/g,"");
    return node("span","pill "+k,label||status);
  }
  function put(parent, children) {parent.replaceChildren(...children);}
  function updateBanner() {
    const d=data(), time=d.updatedAt?stamp.format(new Date(d.updatedAt)):"";
    $("feed-status").textContent=local ? "Local data"+(time?" · "+time:"") : time ? "Updated "+time+(feedFailed?" · connection unavailable":"") : feedFailed?"No hosted snapshot loaded":"Hosted snapshot";
    if(isStandalone && !local) $("feed-status").textContent=time?"Offline snapshot · "+time:"Offline snapshot";
    $("sync").classList.toggle("warning",!!local||feedFailed||isStandalone);
    $("clear-local").hidden=!local;$("clear-local").textContent=isStandalone?"Use bundled data":"Use hosted data";$("refresh").disabled=fetching||!!local||isStandalone;$("refresh").hidden=isStandalone;
    const dates=d.records.map(r=>r.date).sort();
    $("coverage").textContent=dates.length ? "Tracking since "+stampDate(dates[0])+" · "+d.records.length+" records · dates in ET" : "Track applications and bot activity in one place.";
    $("bot-caption").textContent=time?"Snapshot as of "+time:"Latest reported activity";
  }
  const stampDate = s => dateAt(s).toLocaleDateString("en-US", { month:"short",day:"numeric",year:"numeric",timeZone:"UTC" });
  function renderMetrics(inPeriod) {
    const selected=totals(inPeriod);
    put($("stats"),stats.map(([label,col],i)=>{
      const el=node("article","metric");el.style.setProperty("--accent",col);
      el.append(node("b","",selected[i]),node("span","",label));return el;
    }));
    const d=data(), g=d.records.filter(r=>r.countsTowardGoal && submitted(r)).length, p=Math.round(g/d.goal*100);
    $("goal-count").textContent=g+" / "+d.goal+" confirmed";
    $("goal-percent").textContent=p+"%";
    $("goal-bar").max=d.goal;$("goal-bar").value=Math.min(g,d.goal);
    const out=d.records.filter(r=>r.kind==="outreach" && /^(?:email )?sent$|^confirmed$/.test(words(r.status))).length;
    const invites=d.records.filter(r=>r.kind==="connection" && /^(?:connection )?sent$|^(?:confirmed|pending)$/.test(words(r.status))).length;
    $("goal-notes").textContent=d.scope+" · "+out+" recruiter "+(out===1?"email":"emails")+" · "+invites+" LinkedIn "+(invites===1?"invite":"invites")+" across all tracked records";
    const from=state.from,to=state.to;
    $("period-name").textContent=from===to?(from?stampDate(from):"All dates"):from&&to?fmt.format(dateAt(from))+" to "+stampDate(to):from?"From "+stampDate(from):"Through "+stampDate(to);
    put($("period-metrics"),stats.flatMap(([label],i)=>[node("dt","",label),node("dd","",selected[i])]));
  }
  function renderCalendar() {
    const d=dateAt(state.month), year=d.getUTCFullYear(), m=d.getUTCMonth();
    $("month").textContent=month.format(d);
    const counts={};for(const r of data().records){if(!submitted(r)&&r.kind!=="update")continue;const c=counts[r.date]??={applications:0,updates:0};if(r.kind==="update")c.updates++;else c.applications++;}
    const cells=["S","M","T","W","T","F","S"].map(x=>node("span","weekday",x));
    for(let i=0;i<d.getUTCDay();i++)cells.push(node("span"));
    const length=new Date(Date.UTC(year,m+1,0)).getUTCDate(), now=today();
    for(let i=1;i<=length;i++){
      const date=new Date(Date.UTC(year,m,i)).toISOString().slice(0,10), v=counts[date], active=state.from===date&&state.to===date;
      const el=node("button","day"+(v?" has":"")+(date===now?" today":"")+(active?" chosen":""),i);
      el.type="button";const dayLabel=stampDate(date)+(v?", "+v.applications+" submissions, "+v.updates+" status updates":"");el.setAttribute("aria-label",dayLabel);el.title=dayLabel;el.setAttribute("aria-pressed",active);
      if(v)el.append(node("span","badge",v.applications+v.updates));el.onclick=()=>{setDates(active?"":date,active?"":date,active?"all":"day");focusAfter("days",()=>$("days").querySelector('[aria-pressed="true"]')||$("days").querySelector("button"));};cells.push(el);
    }
    put($("days"),cells);
    for(const b of $("quick").querySelectorAll("button")){const active=b.dataset.period===state.period;b.classList.toggle("active",active);b.setAttribute("aria-pressed",active);}
    $("from").value=state.from;$("to").value=state.to;$("from").max=state.to;$("to").min=state.from;
  }
  function focusAfter(id, resolve) { if($(id).contains(document.activeElement)||document.activeElement===document.body)resolve()?.focus({preventScroll:true}); }
  function renderChart(inPeriod) {
    const m={};for(const r of inPeriod.filter(submitted))m[r.date]=(m[r.date]||0)+1;
    if(!Object.keys(m).length){put($("chart"),[node("span","muted small","No submissions in this period.")]);$("chart-note").textContent="";return;}
    const ordered=Object.keys(m).sort(), last=ordered.at(-1), first=ordered[0];
    let start = shift(last,-6)>first ? shift(last,-6) : first;
    const days=[]; for(let s=start;s<=last;s=shift(s,1))days.push(s);
    const max=Math.max(1,...days.map(d=>m[d]||0));
    put($("chart"),days.map(d=>{
      const c=m[d]||0, group=node("div","bar-group");
      group.title=stampDate(d)+": "+c+" submissions";
      const bar=node("span","bar");bar.style.setProperty("--bar-height",(c/max*64)+"px");
      group.append(node("span","bar-num",c),bar,node("span","",fmt.format(dateAt(d)).split(" ").at(-1)));return group;
    }));
    $("chart-note").textContent=fmt.format(dateAt(start))+" – "+fmt.format(dateAt(last))+" · Latest seven calendar days with activity";
  }
  function renderFacets() {
    const active=document.activeElement?.dataset?.filterValue, activeKey=document.activeElement?.dataset?.filterKey;
    const all=data().records;
    put($("facets"),facets.map(([k,label])=>{
      const wrap=node("section","facet");wrap.append(node("h3","facet-title",label));const list=node("div","facet-list");wrap.append(list);
      const counts=new Map();const values=new Set([...all.map(r=>r[k]),...state.sets[k]]);
      for(const r of all)if(testRow(r,k))counts.set(r[k],(counts.get(r[k])||0)+1);
      for(const v of [...values].sort((a,b)=>a.localeCompare(b))){
        const selected=state.sets[k].has(v),b=node("button",selected?"active":"",v);
        b.type="button";b.dataset.filterKey=k;b.dataset.filterValue=v;b.setAttribute("aria-pressed",selected);b.append(node("span","facet-count",counts.get(v)||0));
        b.onclick=()=>{selected?state.sets[k].delete(v):state.sets[k].add(v);state.page=1;render();};list.append(b);
      }
      if(!list.childElementCount)list.append(node("span","small muted","No values yet"));
      return wrap;
    }));
    if(active) [...$("facets").querySelectorAll("button")].find(b=>b.dataset.filterValue===active&&b.dataset.filterKey===activeKey)?.focus({preventScroll:true});
  }
  function sorted(rows) {
    return [...rows].sort((a,b)=>(a[state.sort].localeCompare(b[state.sort],"en",{numeric:true,sensitivity:"base"})*state.direction)||(b.date.localeCompare(a.date))||a.company.localeCompare(b.company));
  }
  function renderResults(rows) {
    const active=document.activeElement?.dataset?.column;
    const tr=node("tr");
    keys.forEach((k,i)=>{
      const th=node("th"), b=node("button","",labels[i]+(k===state.sort?(state.direction===1?" ↑":" ↓"):""));
      th.scope="col";b.type="button";b.dataset.column=k;
      if(k===state.sort)th.setAttribute("aria-sort",state.direction===1?"ascending":"descending");
      b.onclick=()=>{state.direction=state.sort===k?-state.direction:(k==="date"?-1:1);state.sort=k;state.page=1;render();};th.append(b);tr.append(th);
    });
    put($("columns"),[tr]);
    if(active)$("columns").querySelector('button[data-column="'+active+'"]')?.focus({preventScroll:true});
    $("row-count").textContent=rows.length+" "+(rows.length===1?"row":"rows");
    $("export-csv").disabled=!rows.length;
    const limit=25, pages=Math.max(1,Math.ceil(rows.length/limit));state.page=Math.max(1,Math.min(state.page,pages));
    const output=rows.slice((state.page-1)*limit,state.page*limit).map(r=>{
      const tr=node("tr");
      tr.append(node("td","nowrap muted",fmt.format(dateAt(r.date))),node("td","",r.company));
      const role=node("td","role");
      if(r.url){const a=node("a","",r.role);a.href=r.url;a.target="_blank";a.rel="noopener noreferrer";role.append(a);}else role.append(document.createTextNode(r.role));
      if(r.notes)role.append(node("small","",r.notes));tr.append(role);
      const id=node("td","nowrap");if(r.jobId){const code=node("code","job",r.jobId);code.title=r.jobId;const copy=node("button","copy","Copy");copy.type="button";copy.setAttribute("aria-label","Copy job ID "+r.jobId);copy.onclick=()=>copyText(r.jobId);id.append(code,copy);}else id.textContent="—";
      tr.append(id,node("td","",r.source),node("td","",r.bot));const status=node("td");status.append(badge(r.status));tr.append(status);return tr;
    });
    if(!output.length){const tr=node("tr"), td=node("td","empty",data().records.length?"No records match these filters. Try resetting them or widening the date range.":(isStandalone?"No records loaded. Import a snapshot.":"No records loaded. Refresh or import a snapshot."));td.colSpan=keys.length;tr.append(td);output.push(tr);}
    put($("rows"),output);
    const pager=$("pager");
    if(pages===1){pager.replaceChildren();return;}
    const prev=node("button","","Previous"),next=node("button","","Next");
    prev.disabled=state.page===1;next.disabled=state.page===pages;
    prev.onclick=()=>{state.page--;focusPage=true;render();};next.onclick=()=>{state.page++;focusPage=true;render();};
    put(pager,[prev,node("span","small muted","Page "+state.page+" of "+pages),next]);
    if(focusPage){focusPage=false;(next.disabled?prev:next).focus({preventScroll:true});}
  }
  function renderBots(){
    const list=data().bots.map(b=>{const el=node("article","bot");el.append(node("strong","",b.name),badge(b.state,b.label));if(b.detail)el.append(node("p","",b.detail));return el;});
    put($("bots"),list.length?list:[node("span","small muted","No bot status in this snapshot.")]);
  }
  function render() {
    const inPeriod=data().records.filter(range);
    updateBanner();renderMetrics(inPeriod);renderCalendar();renderChart(inPeriod);renderFacets();renderResults(sorted(inPeriod.filter(r=>testRow(r))));renderBots();
  }
  function setDates(from,to,period) {
    state.from=from;state.to=to;state.period=period;state.page=1;
    if(from||to)state.month=(from||to).slice(0,7)+"-01";
    render();
  }
  function notify(s){const t=$("toast");t.textContent=s;t.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{t.hidden=true;},3600);}
  async function copyText(s){try{await navigator.clipboard.writeText(s);notify("Job ID copied");}catch{const a=node("textarea");a.value=s;a.style.position="fixed";a.style.opacity="0";const previous=document.activeElement;document.body.append(a);a.select();let ok=false;try{ok=document.execCommand("copy");}finally{a.remove();previous?.focus();}notify(ok?"Job ID copied":"Clipboard unavailable. Select the job ID to copy it.");}}
  function download(filename, str, mime) {
    const u=URL.createObjectURL(new Blob([str],{type:mime})),a=node("a");
    a.href=u;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),500);
  }
  const csvCell = v => '"' + String(v??"").replace(/^[\s\uFEFF]*[=+\-@]/,m=>"'"+m).replaceAll('"','""') + '"';
  function exportCsv(){
    const cols=["date","company","role","jobId","source","bot","status","url","kind","countsTowardGoal","notes"];
    const rows=sorted(data().records.filter(r=>testRow(r))).map(r=>cols.map(k=>csvCell(r[k])).join(","));
    download("job-dashboard-"+today()+".csv",[cols.join(","),...rows].join("\r\n"),"text/csv;charset=utf-8");
  }
  async function fetchSnapshot(show) {
    if(fetching || local || isStandalone || encrypted)return;
    fetching=true;$("refresh").disabled=true;
    try {
      const response=await fetch("./data.json",{cache:"no-store",credentials:"same-origin",signal:AbortSignal.timeout(10000)});
      if(!response.ok)throw new Error("snapshot unavailable");
      const next=normalize(await response.json());
      const changed=JSON.stringify(next)!==JSON.stringify(hosted);
      hosted=next; const wasFailed=feedFailed;feedFailed=false;
      if(changed||wasFailed)render();
      if(show)notify(changed?"Dashboard updated":"Already up to date");
    } catch {
      feedFailed=true;updateBanner();
      if(show)notify("Couldn’t load the hosted snapshot. Existing records were kept.");
    } finally {fetching=false;updateBanner();}
  }
  $("search").addEventListener("input",e=>{state.query=e.target.value;state.page=1;render();});
  $("reset").onclick=()=>{state.query="";$("search").value="";for(const s of Object.values(state.sets))s.clear();setDates("","","all");};
  $("quick").onclick=e=>{const p=e.target.closest("button")?.dataset.period;if(!p)return;const now=today(); if(p==="all")setDates("","","all");if(p==="today")setDates(now,now,p);if(p==="yesterday"){const s=shift(now,-1);setDates(s,s,p);}if(p==="week")setDates(shift(now,-6),now,p);};
  const moveMonth=n=>{const d=dateAt(state.month);d.setUTCMonth(d.getUTCMonth()+n);state.month=d.toISOString().slice(0,10);renderCalendar();};
  $("previous").onclick=()=>moveMonth(-1);$("next").onclick=()=>moveMonth(1);
  for(const id of ["from","to"])$(id).onchange=()=>{const a=$("from").value,b=$("to").value;if(a&&b&&a>b){notify("Start date must be on or before end date.");renderCalendar();return;}setDates(a,b,"range");};
  $("refresh").onclick=()=>encrypted?window.dispatchEvent(new Event("dashboard:request-encrypted-refresh")):fetchSnapshot(true);
  $("export-csv").onclick=exportCsv;
  $("export-json").onclick=()=>download("job-dashboard-"+today()+".json",JSON.stringify(data(),null,2)+"\n","application/json");
  $("import").onclick=()=>$("import-file").click();
  $("import-file").onchange=async e=>{
    const file=e.target.files?.[0];e.target.value="";if(!file)return;
    if(file.size>10*1024*1024){notify("Use a snapshot smaller than 10 MB.");return;}
    try{
      const content=(await file.text()).replace(/^\uFEFF/,"");
      const raw=/\.csv$/i.test(file.name)?{records:parseCSV(content),goal:data().goal,scope:"Local import",updatedAt:new Date().toISOString()}:JSON.parse(content);
      const next=normalize(raw);
      local=next;
      try{localStorage.setItem(storeKey,JSON.stringify(next));}catch{notify("Imported for this session only; browser storage is unavailable.");render();return;}
      $("reset").click();notify("Imported "+next.records.length+" records on this browser.");
    }catch(err){notify(clean(err?.message,"Couldn’t read this file."));}
  };
  $("clear-local").onclick=()=>{try{localStorage.removeItem(storeKey);}catch{}local=null;$("reset").click();fetchSnapshot(true);};
  document.addEventListener("keydown",e=>{if(e.key==="/"&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.target.closest("input,textarea,[contenteditable]")){e.preventDefault();$("search").focus();}});
  try{const embedded=$("initial-data");if(embedded)hosted=normalize(JSON.parse(embedded.textContent));}catch{}
  window.addEventListener("dashboard:authenticated-data",e=>{ hosted=normalize(e.detail); local=null; render(); $("feed-status").textContent="Private live snapshot · "+stamp.format(new Date(hosted.updatedAt)); });
  if(!encrypted){try{const saved=localStorage.getItem(storeKey);if(saved)local=normalize(JSON.parse(saved));}catch{}}
  render();fetchSnapshot(false);setInterval(()=>{if(document.visibilityState==="visible")fetchSnapshot(false);},60000);
})();
