import { createClient } from "npm:@supabase/supabase-js@2.112.4";
import { archiveStream, SourceUnavailable, type Snapshot } from "./archive.ts";

const base=Deno.env.get("SUPABASE_URL")!;
const anon=Deno.env.get("SUPABASE_ANON_KEY")!;
const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const prodOrigin="https://cgp-mvp-grc13.vercel.app";
const isQa=new URL(base).hostname==="lkozjnpfufdpzqtzdxhe.supabase.co";
const bucket="audit-evidence-packages";
const opts={persistSession:false,autoRefreshToken:false};
const elevated=createClient(base,key,{auth:opts});
const worker=async(action:string,p:Record<string,unknown>)=>{
  const {data,error}=await elevated.rpc("audit_evidence_package_worker",{action,p});
  if(error)throw Error("BACKEND_ERROR");
  return data;
};
const pathFor=(id:string,lease:string)=>id+"/"+lease+".zip";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const storageHeaders={Authorization:"Bearer "+key,apikey:key};
const urlFor=(storage:string,path:string)=>base+"/storage/v1/object/"+storage+"/"+path.split("/").map(encodeURIComponent).join("/");

async function purge(){
  for(const id of await worker("cleanup_list",{})??[]){
    const storage=elevated.storage.from(bucket);
    const {data,error}=await storage.list(id,{limit:100});
    if(error)continue;
    const names=(data??[]).filter(file=>file.name.endsWith(".zip")).map(file=>id+"/"+file.name);
    const deleted=names.length?await storage.remove(names):null;
    if(!deleted?.error)await worker("cleanup_done",{id});
  }
}
async function build(id:string,lease:string,snapshot:Snapshot){
  let failure:Record<string,unknown>={reason:"build_failed"};
  try{
    // Write through storage rather than buffering/returning the archive from the application origin.
    const body=archiveStream(snapshot,async(item)=>{
      const response=await fetch(urlFor("evidence-files",item.source),{headers:storageHeaders,signal:AbortSignal.timeout(35_000)});
      if(!response.ok||!response.body)throw new SourceUnavailable(item.code,item.name);
      return response.body;
    });
    const controller=new AbortController();
    let sourceFailure:unknown;
    const reader=body.getReader();
    const monitored=new ReadableStream<Uint8Array>({
      async pull(sink){
        try{
          const part=await reader.read();
          if(part.done)sink.close();else sink.enqueue(part.value);
        }catch(error){sourceFailure=error;sink.error(error);controller.abort();}
      },
      async cancel(){await reader.cancel().catch(()=>{});}
    });
    const timer=setTimeout(()=>controller.abort(),115_000);
    try {
      const response=await fetch(urlFor(bucket,pathFor(id,lease)),{
        method:"POST",headers:{...storageHeaders,"Content-Type":"application/zip","x-upsert":"true"},
        body:monitored,signal:controller.signal
      });
      if(!response.ok) {
        if(response.status===413) failure={reason:"size_limit"};
        await response.body?.cancel().catch(()=>{});
        throw Error("UPLOAD_FAILED");
      }
      await response.body?.cancel().catch(()=>{});
    }catch(error){throw sourceFailure??error;}finally{clearTimeout(timer);}
    const result=await worker("ready",{id,lease});
    if(!result?.ok)throw Error("LEASE_EXPIRED");
  }catch(error){
    if(error instanceof SourceUnavailable)failure={reason:"source_unavailable",code:error.code,fileName:error.fileName};
    else if(error instanceof Error && error.message==="SIZE_LIMIT")failure={reason:"size_limit"};
    await elevated.storage.from(bucket).remove([pathFor(id,lease)]).catch(()=>{});
    await worker("failed",{id,lease,failure}).catch(()=>{});
  }
}

Deno.serve(async(req:Request)=>{
  const origin=req.headers.get("origin")??"";
  const approved=origin===prodOrigin||isQa&&(
    /^https:\/\/cgp(?:-mvp)?-[a-z0-9-]+-grc13\.vercel\.app$/.test(origin)||
    /^http:\/\/(?:localhost|127\.0\.0\.1)(?::[0-9]+)?$/.test(origin)
  );
  const headers:Record<string,string>={
    "access-control-allow-origin":approved?origin:prodOrigin,
    "access-control-allow-headers":"authorization, apikey, content-type, x-client-info",
    "access-control-allow-methods":"POST, OPTIONS","vary":"Origin",
    "cache-control":"private, no-store","x-content-type-options":"nosniff"
  };
  const json=(data:unknown,status=200)=>Response.json(data,{status,headers});
  if(req.method==="OPTIONS")return new Response(null,{status:approved?204:403,headers});
  if(req.method!=="POST")return json({error:"METHOD"},405);
  try{
    const cleanup=req.headers.get("x-cgp-export-cleanup");
    if(cleanup){
      if(cleanup.length!==64 || !await worker("cleanup_verify",{token:cleanup}))return json({error:"DENIED"},403);
      await purge();
      return json({ok:true});
    }
    if(origin&&!approved)return json({error:"DENIED"},403);
    const authorization=req.headers.get("authorization");
    if(!authorization?.startsWith("Bearer "))return json({error:"DENIED"},401);
    const caller=createClient(base,anon,{auth:opts,global:{headers:{Authorization:authorization}}});
    const {data:user,error}=await caller.auth.getUser();
    if(error||!user.user)return json({error:"DENIED"},401);
    const {data:profile}=await caller.from("profiles").select("role,is_active").eq("user_id",user.user.id).maybeSingle();
    if(!profile?.is_active||profile.role!=="admin")return json({error:"DENIED"},403);
    const input=await req.json().catch(()=>null);
    if(!input||typeof input.id!=="string"||!uuid.test(input.id))return json({error:"INVALID"},400);
    const actor=user.user.id,id=input.id;
    if(input.action==="start"){
      const job=await worker("claim",{id,actor});
      if(!job)return json({error:"DENIED"},403);
      if(job.lease) EdgeRuntime.waitUntil(build(id,job.lease,job.snapshot));
      return json({status:job.status},202);
    }
    if(input.action==="download"){
      const scope=await worker("download",{actor,id});
      if(!scope)return json({error:"UNAVAILABLE"},403);
      const artifact=await fetch(urlFor(bucket,pathFor(id,scope.lease)),{headers:storageHeaders});
      if(!artifact.ok||!artifact.body)return json({error:"UNAVAILABLE"},404);
      if(!await worker("download",{actor,id})||!await worker("download_log",{actor,id})) {
        await artifact.body.cancel().catch(()=>{});
        return json({error:"UNAVAILABLE"},403);
      }
      const name="CGP-ECC-2-2024-"+(scope.mode==="audit"?"audit":"internal")+"-"+scope.to+".zip";
      return new Response(artifact.body,{headers:{...headers,"content-type":"application/zip",
        "content-disposition":'attachment; filename="'+name+'"'}});
    }
    return json({error:"INVALID"},400);
  }catch{return json({error:"UNAVAILABLE"},500);}
});
