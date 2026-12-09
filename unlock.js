(() => {
  "use strict";
  const prefix="job-dashboard-", enc=new TextEncoder(), dec=new TextDecoder(), subtle=globalThis.crypto?.subtle;
  const root=document.getElementById("dashboard-frame");
  const gate=document.getElementById("dashboard-gate");
  const form=document.getElementById("dashboard-unlock");
  const password=document.getElementById("dashboard-passcode");
  const remember=document.getElementById("dashboard-remember");
  const note=document.getElementById("dashboard-unlock-state");
  const lock=document.getElementById("dashboard-lock");
  const pinButton=document.getElementById("dashboard-set-pin");
  const pinDialog=document.getElementById("dashboard-pin-dialog");
  const pinInput=document.getElementById("dashboard-new-pin");
  const pinStatus=document.getElementById("dashboard-pin-note");
  const strongButton=document.getElementById("dashboard-use-passcode");
  const passLabel=document.getElementById("dashboard-passcode-label");
  let pinConfig=null, pinMode=false;
  const $b=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  let header, key, busy=false, revision="", etag="";
  const dbOp=async(write,v)=>{
    const db=await new Promise((resolve,reject)=>{
      const req=indexedDB.open(prefix+"keys-v1",1);
      req.onupgradeneeded=()=>req.result.createObjectStore("keys");
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error);
    });
    try{return await new Promise((resolve,reject)=>{
      const tx=db.transaction("keys",write?"readwrite":"readonly");
      const store=tx.objectStore("keys");
      const request=write?(v?store.put(v,"unlock"):store.delete("unlock")):store.get("unlock");
      tx.oncomplete=()=>resolve(request.result);
      tx.onerror=()=>reject(tx.error);
    });}finally{db.close();}
  };
  const b64=a=>btoa(String.fromCharCode(...new Uint8Array(a)));
  async function pinHash(pin,salt){
    const src=await subtle.importKey("raw",enc.encode(pin),"PBKDF2",false,["deriveBits"]);
    return b64(await subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt:$b(salt),iterations:600000},src,256));
  }
  function requireStrong(message){
    pinMode=false;strongButton.hidden=true;remember.parentElement.hidden=false;
    passLabel.textContent="Passcode";password.inputMode="text";
    note.textContent=message||"Use your strong dashboard passcode.";
    password.focus();
  }
  function requirePin(){
    pinMode=true;strongButton.hidden=false;remember.parentElement.hidden=true;
    passLabel.textContent="Device PIN";password.inputMode="numeric";
    note.textContent="Enter your four-digit PIN for this browser.";
    password.focus();
  }
  async function readPublic(path){
    const response=await fetch(path,{credentials:"same-origin",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw new Error("Feed unavailable");
    return response;
  }
  async function refresh(){
    if(!key||busy)return false;
    busy=true;
    try{
      const response=await readPublic("./live-data.enc.json");
      const tag=response.headers.get("ETag")||"";
      if(etag&&tag===etag)return true;
      const feed=await response.json();
      if(feed.version!==1||feed.kid!==header.kid||typeof feed.data!=="string"||feed.data.length>12000000)throw new Error("Invalid feed");
      if(revision===feed.data)return true;
      const cek=new Uint8Array(await subtle.decrypt({name:"RSA-OAEP"},key,$b(feed.wrappedKey)));
      const aes=await subtle.importKey("raw",cek,"AES-GCM",false,["decrypt"]);
      cek.fill(0);
      const plain=new Uint8Array(await subtle.decrypt({name:"AES-GCM",iv:$b(feed.iv),additionalData:enc.encode(prefix+"data-v1:"+header.kid)},aes,$b(feed.data)));
      const size=new DataView(plain.buffer).getUint32(0);
      if(size<1||size>plain.length-4)throw new Error("Invalid feed");
      const unzip=new Blob([plain.subarray(4,size+4)]).stream().pipeThrough(new DecompressionStream("gzip"));
      const snapshot=JSON.parse(await new Response(unzip).text());
      if(!Array.isArray(snapshot.records))throw new Error("Invalid dashboard records");
      window.dispatchEvent(new CustomEvent("dashboard:authenticated-data",{detail:snapshot}));
      revision=feed.data;etag=tag;
      root.classList.add("unlocked");root.hidden=false;root.inert=false;gate.hidden=true;lock.hidden=false;pinButton.hidden=false;
      return true;
    }finally{busy=false;}
  }
  form.addEventListener("submit",async event=>{
    event.preventDefault(); if(!header||busy)return;
    const pass=password.value.trim(); password.value="";
    if(!pass){note.textContent=pinMode?"Enter your device PIN.":"Enter your passcode.";return;}
    if(pinMode){
      if(!/^[0-9]{4}$/.test(pass)){note.textContent="Enter a four-digit PIN.";return;}
      if(!pinConfig){requireStrong();return;}
      busy=true;
      try{
        if((pinConfig.attempts||0)>=5 || await pinHash(pass,pinConfig.salt)!==pinConfig.hash){
          pinConfig.attempts=(pinConfig.attempts||0)+1;
          if(pinConfig.attempts>=5){pinConfig=null;await dbOp(true,null);requireStrong("Too many attempts. Enter your strong passcode.");}
          else{await dbOp(true,pinConfig);note.textContent="That PIN didn’t match.";password.focus();}
          return;
        }
        pinConfig.attempts=0;await dbOp(true,pinConfig);key=pinConfig.key;busy=false;
        await refresh();
      }catch{key=null;note.textContent="Couldn’t unlock the dashboard.";password.focus();}
      finally{busy=false;}
      return;
    }
    try{
      note.textContent="Unlocking…";
      const secret=await subtle.importKey("raw",enc.encode(pass),"PBKDF2",false,["deriveKey"]);
      const wrapping=await subtle.deriveKey({name:"PBKDF2",salt:$b(header.salt),iterations:600000,hash:"SHA-256"},secret,{name:"AES-GCM",length:256},false,["decrypt"]);
      const pkcs8=new Uint8Array(await subtle.decrypt({name:"AES-GCM",iv:$b(header.iv),additionalData:enc.encode(prefix+"key-v1:"+header.kid)},wrapping,$b(header.wrappedPrivateKey)));
      key=await subtle.importKey("pkcs8",pkcs8,{name:"RSA-OAEP",hash:"SHA-256"},false,["decrypt"]);
      pkcs8.fill(0);
      await refresh();
      if(pinConfig?.kind==="pin"){pinConfig.key=key;pinConfig.attempts=0;await dbOp(true,pinConfig).catch(()=>{});}
      else await dbOp(true,remember.checked?{kid:header.kid,key}:null).catch(()=>{});
    } catch {key=null;note.textContent="Could not unlock. Check the passcode or try again when the connection is available.";password.focus();}
  });
  strongButton.addEventListener("click",()=>requireStrong());
  pinButton.addEventListener("click",()=>{if(key){pinInput.value="";pinStatus.textContent="";pinDialog.showModal();pinInput.focus();}});
  document.getElementById("dashboard-pin-cancel").addEventListener("click",()=>pinDialog.close());
  document.getElementById("dashboard-pin-form").addEventListener("submit",async e=>{
    e.preventDefault();
    const value=pinInput.value;pinInput.value="";
    if(!key||!/^[0-9]{4}$/.test(value)){pinStatus.textContent="Enter four digits.";return;}
    try{
      const salt=b64(crypto.getRandomValues(new Uint8Array(16)));
      pinConfig={kind:"pin",key,kid:header.kid,salt,hash:await pinHash(value,salt),attempts:0};
      await dbOp(true,pinConfig);pinDialog.close();pinButton.textContent="Change device PIN";
    }catch{pinConfig=null;pinStatus.textContent="This browser couldn’t save a PIN.";}
  });
  lock.addEventListener("click",async()=>{key=null;if(pinConfig?.kind!=="pin")await dbOp(true,null).catch(()=>{});location.reload();});
  window.addEventListener("dashboard:request-encrypted-refresh",()=>refresh().catch(()=>{document.getElementById("feed-status").textContent="Private sync unavailable; last data still shown";}));
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)refresh().catch(()=>{});});
  setInterval(()=>{if(!document.hidden)refresh().catch(()=>{});},60000);
  (async()=>{
    const wanted=document.documentElement.dataset.encrypted==="true";
    if(!wanted)return;
    root.hidden=true;root.inert=true;gate.hidden=false;
    if(!subtle){note.textContent="Open the HTTPS dashboard in a modern browser to unlock it.";return;}
    try{
      header=await (await readPublic("./feed-key.json")).json();
      if(header.version!==1||!/^[a-f0-9]{64}$/.test(header.kid))throw Error("Invalid key header");
      const saved=await dbOp(false).catch(()=>null);
      if(saved?.kid===header.kid&&saved.key){
        if(saved.kind==="pin"){pinConfig=saved;pinButton.textContent="Change device PIN";requirePin();return;}
        key=saved.key;try{if(await refresh())return;}catch{key=null;}
      }
      note.textContent="Use your dashboard passcode to see the latest records.";
      password.focus();
    }catch{note.textContent="Private sync is unavailable right now. Reload to try again.";}
  })();
})();
